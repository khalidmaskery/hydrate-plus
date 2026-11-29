package com.hydrateplus.app

import androidx.activity.result.ActivityResult
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.DistanceRecord
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.HeartRateRecord
import androidx.health.connect.client.records.OxygenSaturationRecord
import androidx.health.connect.client.records.Record
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.records.TotalCaloriesBurnedRecord
import androidx.health.connect.client.request.AggregateGroupByPeriodRequest
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.Period
import java.time.ZoneId
import kotlin.reflect.KClass

/**
 * Reads the Galaxy Fit3 data that Samsung Health shares to Health Connect.
 * Read-only: this plugin never writes health data. JS name: HealthBridge.
 */
@CapacitorPlugin(name = "HealthBridge")
class HealthBridgePlugin : Plugin() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private val perms: Set<String> = setOf(
        HealthPermission.getReadPermission(StepsRecord::class),
        HealthPermission.getReadPermission(DistanceRecord::class),
        HealthPermission.getReadPermission(TotalCaloriesBurnedRecord::class),
        HealthPermission.getReadPermission(ExerciseSessionRecord::class),
        HealthPermission.getReadPermission(SleepSessionRecord::class),
        HealthPermission.getReadPermission(HeartRateRecord::class),
        HealthPermission.getReadPermission(OxygenSaturationRecord::class)
    )

    private fun sdkStatus(): String = when (HealthConnectClient.getSdkStatus(context)) {
        HealthConnectClient.SDK_AVAILABLE -> "available"
        HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> "update_required"
        else -> "unavailable"
    }

    /** Is Health Connect usable, and have the read permissions been granted? */
    @PluginMethod
    fun status(call: PluginCall) {
        val ret = JSObject()
        val s = sdkStatus()
        ret.put("status", s)
        if (s != "available") {
            ret.put("granted", false)
            ret.put("grantedCount", 0)
            call.resolve(ret)
            return
        }
        scope.launch {
            try {
                val granted = HealthConnectClient.getOrCreate(context).permissionController.getGrantedPermissions()
                ret.put("granted", granted.containsAll(perms))
                ret.put("grantedCount", granted.intersect(perms).size)
                call.resolve(ret)
            } catch (e: Exception) {
                call.reject(e.message ?: "Could not check Health Connect")
            }
        }
    }

    /** Opens the Health Connect permission screen. */
    @PluginMethod
    fun requestAccess(call: PluginCall) {
        if (sdkStatus() != "available") {
            call.reject("Health Connect is not available on this phone")
            return
        }
        val contract = PermissionController.createRequestPermissionResultContract()
        val intent = contract.createIntent(context, perms)
        startActivityForResult(call, intent, "accessResult")
    }

    @ActivityCallback
    private fun accessResult(call: PluginCall?, result: ActivityResult?) {
        if (call == null) return
        scope.launch {
            try {
                val granted = HealthConnectClient.getOrCreate(context).permissionController.getGrantedPermissions()
                val ret = JSObject()
                ret.put("status", "available")
                ret.put("granted", granted.containsAll(perms))
                ret.put("grantedCount", granted.intersect(perms).size)
                call.resolve(ret)
            } catch (e: Exception) {
                call.reject(e.message ?: "Could not read the permission result")
            }
        }
    }

    /** Opens Health Connect's own settings, where permissions can be changed or revoked. */
    @PluginMethod
    fun openSettings(call: PluginCall) {
        try {
            val intent = android.content.Intent(HealthConnectClient.ACTION_HEALTH_CONNECT_SETTINGS)
            intent.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(intent)
            call.resolve()
        } catch (e: Exception) {
            call.reject(e.message ?: "Could not open Health Connect")
        }
    }

    private suspend fun <T : Record> readAll(hc: HealthConnectClient, type: KClass<T>, range: TimeRangeFilter): List<T> {
        val out = ArrayList<T>()
        var token: String? = null
        do {
            val resp = hc.readRecords(ReadRecordsRequest(recordType = type, timeRangeFilter = range, pageSize = 5000, pageToken = token))
            out.addAll(resp.records)
            token = resp.pageToken
        } while (!token.isNullOrEmpty())
        return out
    }

    private fun percentile(sorted: List<Long>, p: Double): Long {
        val idx = ((sorted.size - 1) * p).toInt().coerceIn(0, sorted.size - 1)
        return sorted[idx]
    }

    /** One entry per local day, oldest first. Missing readings are simply left out of the day. */
    @PluginMethod
    fun readSummary(call: PluginCall) {
        val days = (call.getInt("days", 21) ?: 21).coerceIn(1, 30)
        scope.launch {
            try {
                if (sdkStatus() != "available") {
                    call.reject("Health Connect is not available on this phone")
                    return@launch
                }
                val hc = HealthConnectClient.getOrCreate(context)
                val granted = hc.permissionController.getGrantedPermissions()
                fun has(c: KClass<out Record>) = granted.contains(HealthPermission.getReadPermission(c))

                val zone = ZoneId.systemDefault()
                val today = LocalDate.now(zone)
                val first = today.minusDays((days - 1).toLong())
                val startLdt = first.atStartOfDay()
                val endLdt = today.plusDays(1).atStartOfDay()
                val startInstant = first.minusDays(1).atStartOfDay(zone).toInstant()
                val endInstant = endLdt.atZone(zone).toInstant()

                val perDay = LinkedHashMap<LocalDate, JSObject>()
                for (i in 0 until days) {
                    val d = first.plusDays(i.toLong())
                    val o = JSObject()
                    o.put("date", d.toString())
                    perDay[d] = o
                }
                val missing = JSArray()
                var latest = 0L

                // Daily totals. Aggregation also removes duplicates when several apps write the same data.
                val metrics = HashSet<androidx.health.connect.client.aggregate.AggregateMetric<*>>()
                if (has(StepsRecord::class)) metrics.add(StepsRecord.COUNT_TOTAL) else missing.put("steps")
                if (has(DistanceRecord::class)) metrics.add(DistanceRecord.DISTANCE_TOTAL) else missing.put("distance")
                if (has(TotalCaloriesBurnedRecord::class)) metrics.add(TotalCaloriesBurnedRecord.ENERGY_TOTAL) else missing.put("calories")
                if (has(ExerciseSessionRecord::class)) metrics.add(ExerciseSessionRecord.EXERCISE_DURATION_TOTAL) else missing.put("exercise")
                if (metrics.isNotEmpty()) {
                    val grouped = hc.aggregateGroupByPeriod(
                        AggregateGroupByPeriodRequest(
                            metrics = metrics,
                            timeRangeFilter = TimeRangeFilter.between(startLdt, endLdt),
                            timeRangeSlicer = Period.ofDays(1)
                        )
                    )
                    for (g in grouped) {
                        val o = perDay[g.startTime.toLocalDate()] ?: continue
                        g.result[StepsRecord.COUNT_TOTAL]?.let { o.put("steps", it) }
                        g.result[DistanceRecord.DISTANCE_TOTAL]?.let { o.put("distanceM", Math.round(it.inMeters)) }
                        g.result[TotalCaloriesBurnedRecord.ENERGY_TOTAL]?.let { o.put("kcal", Math.round(it.inKilocalories)) }
                        g.result[ExerciseSessionRecord.EXERCISE_DURATION_TOTAL]?.let { o.put("exMin", it.toMinutes()) }
                    }
                }

                // Sleep: each session belongs to the day you woke up.
                val mainSleep = HashMap<LocalDate, Pair<Instant, Instant>>()
                if (has(SleepSessionRecord::class)) {
                    val longest = HashMap<LocalDate, Long>()
                    for (s in readAll(hc, SleepSessionRecord::class, TimeRangeFilter.between(startInstant, endInstant))) {
                        val wake = s.endTime.atZone(zone).toLocalDate()
                        val o = perDay[wake] ?: continue
                        var asleep = Duration.between(s.startTime, s.endTime).toMinutes()
                        var deep = 0L
                        var rem = 0L
                        var awake = 0L
                        for (st in s.stages) {
                            val m = Duration.between(st.startTime, st.endTime).toMinutes()
                            when (st.stage) {
                                SleepSessionRecord.STAGE_TYPE_DEEP -> deep += m
                                SleepSessionRecord.STAGE_TYPE_REM -> rem += m
                                1, 3, 7 -> awake += m // awake, out of bed, awake in bed
                            }
                        }
                        asleep = (asleep - awake).coerceAtLeast(0)
                        o.put("sleepMin", (o.optLong("sleepMin", 0L)) + asleep)
                        if (deep > 0) o.put("deepMin", o.optLong("deepMin", 0L) + deep)
                        if (rem > 0) o.put("remMin", o.optLong("remMin", 0L) + rem)
                        if (asleep >= (longest[wake] ?: 0L)) {
                            longest[wake] = asleep
                            o.put("sleepStartMs", s.startTime.toEpochMilli())
                            o.put("sleepEndMs", s.endTime.toEpochMilli())
                            mainSleep[wake] = Pair(s.startTime, s.endTime)
                        }
                        latest = maxOf(latest, s.endTime.toEpochMilli())
                    }
                } else missing.put("sleep")

                // Heart rate: resting estimate = lowest 10% of readings during the main sleep,
                // otherwise the lowest 5% of the day.
                if (has(HeartRateRecord::class)) {
                    val all = HashMap<LocalDate, MutableList<Long>>()
                    val asleep = HashMap<LocalDate, MutableList<Long>>()
                    for (rec in readAll(hc, HeartRateRecord::class, TimeRangeFilter.between(startInstant, endInstant))) {
                        for (sm in rec.samples) {
                            val bpm = sm.beatsPerMinute
                            if (bpm < 30 || bpm > 220) continue
                            val d = sm.time.atZone(zone).toLocalDate()
                            all.getOrPut(d) { ArrayList() }.add(bpm)
                            latest = maxOf(latest, sm.time.toEpochMilli())
                            for ((wake, w) in mainSleep) {
                                if (!sm.time.isBefore(w.first) && !sm.time.isAfter(w.second)) asleep.getOrPut(wake) { ArrayList() }.add(bpm)
                            }
                        }
                    }
                    for ((d, list) in all) {
                        val o = perDay[d] ?: continue
                        list.sort()
                        o.put("hrCount", list.size)
                        o.put("hrAvg", Math.round(list.average()))
                        val rest = asleep[d]?.takeIf { it.size >= 5 }?.let { it.sort(); percentile(it, 0.10) }
                            ?: if (list.size >= 20) percentile(list, 0.05) else null
                        if (rest != null) o.put("restHr", rest)
                    }
                } else missing.put("heartRate")

                // Blood oxygen
                if (has(OxygenSaturationRecord::class)) {
                    val byDay = HashMap<LocalDate, MutableList<Double>>()
                    for (rec in readAll(hc, OxygenSaturationRecord::class, TimeRangeFilter.between(startInstant, endInstant))) {
                        val v = rec.percentage.value
                        if (v < 70 || v > 100) continue
                        byDay.getOrPut(rec.time.atZone(zone).toLocalDate()) { ArrayList() }.add(v)
                        latest = maxOf(latest, rec.time.toEpochMilli())
                    }
                    for ((d, list) in byDay) {
                        val o = perDay[d] ?: continue
                        o.put("spo2Count", list.size)
                        o.put("spo2Avg", Math.round(list.average() * 10.0) / 10.0)
                        o.put("spo2Min", list.minOrNull() ?: 0.0)
                    }
                } else missing.put("bloodOxygen")

                val arr = JSArray()
                for (o in perDay.values) arr.put(o)
                val ret = JSObject()
                ret.put("days", arr)
                ret.put("missing", missing)
                ret.put("latestMs", latest)
                ret.put("generatedMs", System.currentTimeMillis())
                call.resolve(ret)
            } catch (e: Exception) {
                call.reject(e.message ?: "Could not read health data")
            }
        }
    }
}
