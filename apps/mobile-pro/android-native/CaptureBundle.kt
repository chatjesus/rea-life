package real.mobile

import java.io.Closeable
import java.io.File
import java.io.Writer
import java.security.DigestOutputStream
import java.security.MessageDigest
import java.time.Instant
import java.util.UUID
import org.json.JSONObject

/** Supply calibration in the same coordinate system as the recorded sensor metadata. */
data class Intrinsics(val fx: Double, val fy: Double, val cx: Double, val cy: Double) {
    init {
        require(listOf(fx, fy, cx, cy).all { it.isFinite() })
        require(fx > 0 && fy > 0 && cx >= 0 && cy >= 0)
    }
}

internal data class Frame(
    val sensorNs: Long, val exposureNs: Long, val skewNs: Long?, val iso: Int?
)

internal class CameraLog(
    private val epochNs: Long, val realtime: Boolean, private val out: Writer
) {
    var count = 0L
        private set
    var first: Frame? = null
        private set
    private var sameExposure = true
    private var sameSkew = true

    fun add(frame: Frame) {
        require(frame.exposureNs > 0 && (frame.skewNs == null || frame.skewNs >= 0))
        if (first == null) first = frame
        sameExposure = sameExposure && frame.exposureNs == first?.exposureNs
        sameSkew = sameSkew && frame.skewNs == first?.skewNs
        val ms = if (realtime) (frame.sensorNs - epochNs) / 1e6 else null
        // Store absolute nanoseconds as a decimal string for JS readers beyond 2^53.
        out.write("""{"sensor_timestamp_ns":"${frame.sensorNs}","t_ms":$ms,"exposure_ns":${frame.exposureNs},"skew_ns":${frame.skewNs},"iso":${frame.iso}}""")
        out.write("\n")
        count++
    }

    fun calibration(k: Intrinsics?): Any {
        // Omitting the readout field would silently substitute 14.8 ms in v1.
        val f = first ?: return JSONObject.NULL
        val skew = f.skewNs ?: return JSONObject.NULL
        if (k == null || skew == 0L || !sameSkew) return JSONObject.NULL
        return JSONObject().put("fx", k.fx).put("fy", k.fy).put("cx", k.cx).put("cy", k.cy)
            .put("rolling_shutter_readout_ms", skew / 1e6)
            .put("shutter_exposure_ms", if (sameExposure) f.exposureNs / 1e6 else JSONObject.NULL)
    }
}

/** Writes only under a newly created, private staging directory. Close discards unfinished work. */
internal class CaptureBundle(
    private val parent: File, val epochNs: Long, realtime: Boolean, val channels: Int
) : Closeable {
    private val id = UUID.randomUUID().toString()
    private val created = Instant.now().toString()
    private val dir = File(parent, ".$id.partial")
    private val digest = MessageDigest.getInstance("SHA-256")
    private val resources = mutableListOf<Closeable>()
    private fun <T : Closeable> own(value: T) = value.also { resources.add(it) }
    val motion: MotionLog
    val camera: CameraLog
    val audio: PcmWave?
    var audioStartMs: Double? = null

    init {
        require(channels in 0..2)
        check(dir.mkdir()) { "Cannot create private bundle" }
        try {
            motion = MotionLog(epochNs, own(File(dir, "imu.ndjson").bufferedWriter()))
            val stream = DigestOutputStream(File(dir, "camera.ndjson").outputStream(), digest)
            camera = CameraLog(epochNs, realtime, own(stream.bufferedWriter()))
            audio = if (channels > 0) own(PcmWave(File(dir, "audio.wav"), channels)) else null
        } catch (e: Exception) {
            close()
            throw e
        }
    }

    private fun checkSize() {
        check(checkNotNull(dir.listFiles()).sumOf { it.length() } <= MAX_BYTES) { "Bundle too large" }
    }

    private var callbacks = 0

    fun checkProgress() {
        // Bound ongoing captures too, including sessions without audio.
        if (++callbacks % 512 == 0) checkSize()
    }

    private fun manifest(model: String, k: Intrinsics?, cameraDigest: String): JSONObject {
        val notes = listOfNotNull(
            "camera_log=camera.ndjson", "camera_sha256=$cameraDigest", "frames=${camera.count}",
            "camera_clock=${if (camera.realtime) "boottime" else "unknown"}",
            "first_exposure_ns=${camera.first?.exposureNs}", "first_skew_ns=${camera.first?.skewNs}",
            audio?.let { "audio_hz=$SAMPLE_RATE channels=$channels audio_frames=${it.frames}" },
            audio?.let { "estimated_audio_start_ms=$audioStartMs" },
            "imu_clock=boottime", "imu_time=gyro",
            "imu_requested_hz=${1_000_000 / PERIOD_US}", "imu_observed_hz=${motion.hz}",
            "imu_pairs=${motion.count}", "unpaired_events=${motion.unmatched}",
            "max_pair_offset_ns=${motion.maxOffsetNs}", "accel=m/s^2_with_gravity", "gyro=rad/s"
        )
        val streams = JSONObject().put("imu_ndjson_file", "imu.ndjson")
        if (audio != null) streams.put("audio_file", "audio.wav")
        return JSONObject().put("format", "rea-life.bundle/v1").put("bundle_id", id)
            .put("created_at", created)
            .put("device", JSONObject().put("model", model.ifBlank { "unknown" }).put("platform", "android"))
            .put("streams", streams)
            .put("camera", camera.calibration(k)).put("notes", notes.joinToString(" "))
    }

    fun finish(model: String, k: Intrinsics?): File {
        check(resources.isNotEmpty())
        check(camera.count > 0 && motion.count >= 2 && (audio == null || audio.frames > 0)) { "Incomplete capture" }
        while (resources.isNotEmpty()) resources.removeAt(resources.lastIndex).close()
        val hash = digest.digest().joinToString("") { "%02x".format(it) }
        File(dir, "manifest.json").writeText(manifest(model, k, hash).toString())
        checkSize()
        val result = File(parent, "$id.real")
        check(!result.exists() && dir.renameTo(result)) { "Could not publish bundle" }
        return result
    }

    override fun close() {
        resources.forEach { runCatching { it.close() } }
        resources.clear()
        if (dir.exists()) dir.deleteRecursively()
    }
}
