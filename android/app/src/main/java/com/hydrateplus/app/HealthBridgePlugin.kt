package com.hydrateplus.app

import androidx.activity.result.ActivityResult
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.DistanceRecord
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.HeartRateRecord
import androidx.health.connect.client.records.HeartRateVariabilityRmssdRecord
import androidx.health.connect.client.records.OxygenSaturationRecord
import androidx.health.connect.client.records.Record
import androidx.health.connect.client.records.RestingHeartRateRecord
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.records.TotalCaloriesBurnedRecord
import androidx.health.connect.client.records.Vo2MaxRecord
import androidx.health.connect.client.request.AggregateGroupByDurationRequest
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
import org.json.JSONObject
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

    /** Needed for the scores. */
    private val corePerms: Set<String> = setOf(
        HealthPermission.getReadPermission(StepsRecord::class),
        HealthPermission.getReadPermission(DistanceRecord::class),
        HealthPermission.getReadPermission(TotalCaloriesBurnedRecord::class),
        HealthPermission.getReadPermission(ExerciseSessionRecord::class),
        HealthPermission.getReadPermission(SleepSessionRecord::class),
        HealthPermission.getReadPermission(HeartRateRecord::class),
        HealthPermission.getReadPermission(OxygenSaturationRecord::class)
    )

    /** Used when a device shares them; the Fit3 may not. */
    private val extraPerms: Set<String> = setOf(
        HealthPermission.getReadPermission(Vo2MaxRecord::class),
        HealthPermission.getReadPermission(HeartRateVariabilityRmssdRecord::class),
        HealthPermission.getReadPermission(RestingHeartRateRecord::class)
    )

    private val allPerms: Set<String> = corePerms + extraPerms

    private fun sdkStatus(): String = when (HealthConnectClient.getSdkStatus(context)) {
        HealthConnectClient.SDK_AVAILABLE -> "available"
        HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> "update_required"
        else -> "unavailable"
    }

    private fun grantInfo(granted: Set<String>): JSObject {
        val ret = JSObject()
        ret.put("status", "available")
        ret.put("granted", granted.containsAll(corePerms))
        ret.put("grantedCount", granted.intersect(allPerms).size)
        ret.put("total", allPerms.size)
        ret.put("extraMissing", !granted.containsAll(extraPerms))
        return ret
    }

    /** Is Health Connect usable, and have the read permissions been granted? */
    @PluginMethod
    fun status(call: PluginCall) {
        val s = sdkStatus()
        if (s != "available") {
            val ret = JSObject()
            ret.put("status", s)
            ret.put("granted", false)
            ret.put("grantedCount", 0)
            call.resolve(ret)
            return
        }
        scope.launch {
            try {
                call.resolve(grantInfo(HealthConnectClient.getOrCreate(context).permissionController.getGrantedPermissions()))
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
        val intent = contract.createIntent(context, allPerms)
        startActivityForResult(call, intent, "accessResult")
    }

    @ActivityCallback
    private fun accessResult(call: PluginCall?, result: ActivityResult?) {
        if (call == null) return
        scope.launch {
            try {
                call.resolve(grantInfo(HealthConnectClient.getOrCreate(context).permissionController.getGrantedPermissions()))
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

    private fun isAwake(stage: Int): Boolean =
        stage == SleepSessionRecord.STAGE_TYPE_AWAKE || stage == SleepSessionRecord.STAGE_TYPE_OUT_OF_BED || stage == SleepSessionRecord.STAGE_TYPE_AWAKE_IN_BED

    /** 0 awake, 1 light, 2 deep, 3 REM, 4 asleep (stage not given). */
    private fun stageCode(stage: Int): Int = when (stage) {
        SleepSessionRecord.STAGE_TYPE_LIGHT -> 1
        SleepSessionRecord.STAGE_TYPE_DEEP -> 2
        SleepSessionRecord.STAGE_TYPE_REM -> 3
        else -> if (isAwake(stage)) 0 else 4
    }

    private fun asleepMinutes(s: SleepSessionRecord): Long {
        var awake = 0L
        for (st in s.stages) if (isAwake(st.stage)) awake += Duration.between(st.startTime, st.endTime).toMinutes()
        return (Duration.between(s.startTime, s.endTime).toMinutes() - awake).coerceAtLeast(0)
    }

    private fun workoutName(type: Int): String = when (type) {
        ExerciseSessionRecord.EXERCISE_TYPE_WALKING -> "Walking"
        ExerciseSessionRecord.EXERCISE_TYPE_RUNNING -> "Running"
        ExerciseSessionRecord.EXERCISE_TYPE_RUNNING_TREADMILL -> "Treadmill run"
        ExerciseSessionRecord.EXERCISE_TYPE_BIKING -> "Cycling"
        ExerciseSessionRecord.EXERCISE_TYPE_BIKING_STATIONARY -> "Indoor cycling"
        ExerciseSessionRecord.EXERCISE_TYPE_HIKING -> "Hiking"
        ExerciseSessionRecord.EXERCISE_TYPE_SWIMMING_POOL -> "Pool swim"
        ExerciseSessionRecord.EXERCISE_TYPE_SWIMMING_OPEN_WATER -> "Open water swim"
        ExerciseSessionRecord.EXERCISE_TYPE_STRENGTH_TRAINING -> "Strength training"
        ExerciseSessionRecord.EXERCISE_TYPE_WEIGHTLIFTING -> "Weightlifting"
        ExerciseSessionRecord.EXERCISE_TYPE_YOGA -> "Yoga"
        ExerciseSessionRecord.EXERCISE_TYPE_PILATES -> "Pilates"
        ExerciseSessionRecord.EXERCISE_TYPE_ELLIPTICAL -> "Elliptical"
        ExerciseSessionRecord.EXERCISE_TYPE_ROWING_MACHINE -> "Rowing machine"
        ExerciseSessionRecord.EXERCISE_TYPE_HIGH_INTENSITY_INTERVAL_TRAINING -> "HIIT"
        ExerciseSessionRecord.EXERCISE_TYPE_STAIR_CLIMBING -> "Stair climbing"
        else -> "Workout"
    }

    /**
     * One entry per local day, oldest first, plus recent workouts and cardio fitness readings.
     * Missing readings are left out. Detailed series (stages, hourly heart rate, sleeping heart rate)
     * are only sent for the last 14 days to keep the payload small.
     */
    @PluginMethod
    fun readSummary(call: PluginCall) {
        val days = (call.getInt("days", 30) ?: 30).coerceIn(1, 30)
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
                val detailFrom = today.minusDays(13)
                val startLdt = first.atStartOfDay()
                val endLdt = today.plusDays(1).atStartOfDay()
                val firstInstant = first.atStartOfDay(zone).toInstant()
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

                // Steps per hour, for "stay active" and the hourly chart.
                if (has(StepsRecord::class)) {
                    val hourly = hc.aggregateGroupByDuration(
                        AggregateGroupByDurationRequest(
                            metrics = setOf(StepsRecord.COUNT_TOTAL),
                            timeRangeFilter = TimeRangeFilter.between(firstInstant, endInstant),
                            timeRangeSlicer = Duration.ofHours(1)
                        )
                    )
                    val byDay = HashMap<LocalDate, LongArray>()
                    for (g in hourly) {
                        val v = g.result[StepsRecord.COUNT_TOTAL] ?: continue
                        val z = g.startTime.atZone(zone)
                        byDay.getOrPut(z.toLocalDate()) { LongArray(24) }[z.hour] += v
                    }
                    for ((d, a) in byDay) {
                        val o = perDay[d] ?: continue
                        val ja = JSArray()
                        for (x in a) ja.put(x)
                        o.put("stepsHourly", ja)
                    }
                }

                // Sleep: each session belongs to the day you woke up. The longest one is the main sleep.
                val mainSleep = HashMap<LocalDate, Pair<Instant, Instant>>()
                if (has(SleepSessionRecord::class)) {
                    val sessions = HashMap<LocalDate, MutableList<SleepSessionRecord>>()
                    for (s in readAll(hc, SleepSessionRecord::class, TimeRangeFilter.between(startInstant, endInstant))) {
                        val wake = s.endTime.atZone(zone).toLocalDate()
                        if (perDay[wake] == null) continue
                        sessions.getOrPut(wake) { ArrayList() }.add(s)
                        latest = maxOf(latest, s.endTime.toEpochMilli())
                    }
                    for ((wake, list) in sessions) {
                        val o = perDay[wake] ?: continue
                        var total = 0L
                        var main: SleepSessionRecord? = null
                        var mainAsleep = -1L
                        for (s in list) {
                            val a = asleepMinutes(s)
                            total += a
                            if (a > mainAsleep) { mainAsleep = a; main = s }
                        }
                        val m = main ?: continue
                        o.put("sleepMin", total)
                        o.put("mainSleepMin", mainAsleep)
                        o.put("napMin", total - mainAsleep)
                        o.put("sleepStartMs", m.startTime.toEpochMilli())
                        o.put("sleepEndMs", m.endTime.toEpochMilli())
                        o.put("inBedMin", Duration.between(m.startTime, m.endTime).toMinutes())
                        mainSleep[wake] = Pair(m.startTime, m.endTime)

                        val st = m.stages.sortedBy { it.startTime }
                        if (st.isNotEmpty()) {
                            var light = 0L
                            var deep = 0L
                            var rem = 0L
                            var awake = 0L
                            var awakeCount = 0
                            val firstSleep = st.firstOrNull { !isAwake(it.stage) }
                            val lastSleep = st.lastOrNull { !isAwake(it.stage) }
                            val seg = JSArray()
                            for (x in st) {
                                val mins = Duration.between(x.startTime, x.endTime).toMinutes()
                                val code = stageCode(x.stage)
                                when (code) {
                                    0 -> awake += mins
                                    1 -> light += mins
                                    2 -> deep += mins
                                    3 -> rem += mins
                                }
                                if (code == 0 && firstSleep != null && lastSleep != null &&
                                    x.startTime.isAfter(firstSleep.startTime) && x.startTime.isBefore(lastSleep.startTime)) awakeCount++
                                if (!wake.isBefore(detailFrom)) {
                                    val a = JSArray()
                                    a.put(Duration.between(m.startTime, x.startTime).toMinutes())
                                    a.put(mins)
                                    a.put(code)
                                    seg.put(a)
                                }
                            }
                            o.put("stagesOk", light + deep + rem > 0)
                            o.put("lightMin", light)
                            o.put("deepMin", deep)
                            o.put("remMin", rem)
                            o.put("awakeMin", awake)
                            o.put("awakeCount", awakeCount)
                            if (firstSleep != null) o.put("latencyMin", Duration.between(m.startTime, firstSleep.startTime).toMinutes().coerceAtLeast(0))
                            if (seg.length() > 0) o.put("stages", seg)
                        }
                    }
                } else missing.put("sleep")

                // Heart rate samples, kept for sleep, hourly and workout summaries.
                val samples = ArrayList<LongArray>()
                if (has(HeartRateRecord::class)) {
                    for (rec in readAll(hc, HeartRateRecord::class, TimeRangeFilter.between(startInstant, endInstant))) {
                        for (sm in rec.samples) {
                            val bpm = sm.beatsPerMinute
                            if (bpm < 30 || bpm > 220) continue
                            samples.add(longArrayOf(sm.time.toEpochMilli(), bpm))
                            latest = maxOf(latest, sm.time.toEpochMilli())
                        }
                    }
                    samples.sortBy { it[0] }

                    val all = HashMap<LocalDate, MutableList<Long>>()
                    val hourly = HashMap<LocalDate, Array<LongArray>>() // per hour: sum, count, min, max
                    for (s in samples) {
                        val z = Instant.ofEpochMilli(s[0]).atZone(zone)
                        val d = z.toLocalDate()
                        all.getOrPut(d) { ArrayList() }.add(s[1])
                        if (!d.isBefore(detailFrom)) {
                            val b = hourly.getOrPut(d) { Array(24) { longArrayOf(0, 0, 999, 0) } }[z.hour]
                            b[0] += s[1]; b[1] += 1
                            if (s[1] < b[2]) b[2] = s[1]
                            if (s[1] > b[3]) b[3] = s[1]
                        }
                    }

                    // Sleeping heart rate: resting estimate (lowest 10%), average, lowest and when it happened.
                    for ((wake, w) in mainSleep) {
                        val o = perDay[wake] ?: continue
                        val s0 = w.first.toEpochMilli()
                        val s1 = w.second.toEpochMilli()
                        val inS = samples.filter { it[0] in s0..s1 }
                        if (inS.size < 5) continue
                        val bpms = inS.map { it[1] }.sorted()
                        o.put("restHr", percentile(bpms, 0.10))
                        o.put("sleepHrAvg", Math.round(bpms.average()))
                        val low = inS.minByOrNull { it[1] }!!
                        o.put("sleepHrLow", low[1])
                        o.put("sleepHrLowMs", low[0])
                        if (!wake.isBefore(detailFrom)) {
                            val n = ((s1 - s0) / 600000L + 1).toInt().coerceIn(1, 120)
                            val sum = LongArray(n)
                            val cnt = IntArray(n)
                            for (x in inS) {
                                val i = ((x[0] - s0) / 600000L).toInt().coerceIn(0, n - 1)
                                sum[i] += x[1]; cnt[i]++
                            }
                            val ja = JSArray()
                            for (i in 0 until n) if (cnt[i] > 0) ja.put(Math.round(sum[i].toDouble() / cnt[i])) else ja.put(JSONObject.NULL)
                            o.put("sleepHr", ja)
                        }
                    }

                    for ((d, list) in all) {
                        val o = perDay[d] ?: continue
                        list.sort()
                        o.put("hrCount", list.size)
                        o.put("hrAvg", Math.round(list.average()))
                        o.put("hrMin", list.first())
                        o.put("hrMax", list.last())
                        if (!o.has("restHr") && list.size >= 20) o.put("restHr", percentile(list, 0.05))
                        hourly[d]?.let { h ->
                            val ja = JSArray()
                            for (b in h) {
                                if (b[1] == 0L) ja.put(JSONObject.NULL) else {
                                    val a = JSArray()
                                    a.put(Math.round(b[0].toDouble() / b[1])); a.put(b[2]); a.put(b[3])
                                    ja.put(a)
                                }
                            }
                            o.put("hrHourly", ja)
                        }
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

                // Heart rate variability, if the band shares it.
                if (has(HeartRateVariabilityRmssdRecord::class)) {
                    val byDay = HashMap<LocalDate, MutableList<Double>>()
                    for (rec in readAll(hc, HeartRateVariabilityRmssdRecord::class, TimeRangeFilter.between(startInstant, endInstant))) {
                        val v = rec.heartRateVariabilityMillis
                        if (v <= 0 || v > 300) continue
                        byDay.getOrPut(rec.time.atZone(zone).toLocalDate()) { ArrayList() }.add(v)
                    }
                    for ((d, list) in byDay) perDay[d]?.put("hrv", Math.round(list.average() * 10.0) / 10.0)
                } else missing.put("hrv")

                // Device resting heart rate, used only when we could not estimate one.
                if (has(RestingHeartRateRecord::class)) {
                    for (rec in readAll(hc, RestingHeartRateRecord::class, TimeRangeFilter.between(startInstant, endInstant))) {
                        val o = perDay[rec.time.atZone(zone).toLocalDate()] ?: continue
                        if (!o.has("restHr") && rec.beatsPerMinute in 30..150) o.put("restHr", rec.beatsPerMinute)
                    }
                }

                // Workouts, with heart rate during each one.
                val workouts = JSArray()
                if (has(ExerciseSessionRecord::class)) {
                    for (s in readAll(hc, ExerciseSessionRecord::class, TimeRangeFilter.between(firstInstant, endInstant))) {
                        val w = JSObject()
                        val a = s.startTime.toEpochMilli()
                        val b = s.endTime.toEpochMilli()
                        w.put("startMs", a)
                        w.put("endMs", b)
                        w.put("type", workoutName(s.exerciseType))
                        s.title?.takeIf { it.isNotBlank() }?.let { w.put("title", it) }
                        val hs = samples.filter { it[0] in a..b }
                        if (hs.isNotEmpty()) {
                            w.put("hrAvg", Math.round(hs.map { it[1] }.average()))
                            w.put("hrMax", hs.maxOf { it[1] })
                        }
                        workouts.put(w)
                    }
                }

                // Cardio fitness (VO2 max), if shared.
                val vo2 = JSArray()
                if (has(Vo2MaxRecord::class)) {
                    for (rec in readAll(hc, Vo2MaxRecord::class, TimeRangeFilter.between(startInstant, endInstant))) {
                        val v = rec.vo2MillilitersPerMinuteKilogram
                        if (v < 10 || v > 90) continue
                        val a = JSArray()
                        a.put(rec.time.toEpochMilli())
                        a.put(Math.round(v * 10.0) / 10.0)
                        vo2.put(a)
                    }
                } else missing.put("vo2max")

                val arr = JSArray()
                for (o in perDay.values) arr.put(o)
                val ret = JSObject()
                ret.put("days", arr)
                ret.put("workouts", workouts)
                ret.put("vo2", vo2)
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
