package real.mobile

import java.io.File
import java.io.StringWriter
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.random.Random

private const val EPOCH = 9_459_213_499_128_034L
private val values = floatArrayOf(1f, 2f, 3f)

private fun checkWave() {
    for (channels in 1..2) {
        val length = SAMPLE_RATE * channels * 2
        val header = pcmHeader(channels, length.toLong())
        val b = ByteBuffer.wrap(header).order(ByteOrder.LITTLE_ENDIAN)
        check(header.size == 44 && String(header, 0, 4) == "RIFF" && b.getInt(4) == length + 36)
        check(String(header, 8, 8) == "WAVEfmt " && b.getInt(16) == 16)
        check(b.getShort(20).toInt() == 1 && b.getShort(22).toInt() == channels)
        check(b.getInt(24) == SAMPLE_RATE && b.getInt(28) == length)
        check(b.getShort(32).toInt() == channels * 2 && b.getShort(34).toInt() == 16)
        check(String(header, 36, 4) == "data" && b.getInt(40) == length)
    }
    check(runCatching { pcmHeader(2, 6) }.isFailure)
    check(runCatching { pcmHeader(1, MAX_BYTES + 2) }.isFailure)
    check(runCatching { pcmHeader(0, 0) }.isFailure)
    check(firstFrameMs(EPOCH, EPOCH + 11_500_000, 480) == 1.5)
    check(firstFrameMs(EPOCH, EPOCH + 3_000_000, -1) == null)
    check(firstFrameMs(EPOCH, 0, 480) == null)
}

private fun checkMotion() {
    val rows = StringWriter()
    val stream = MotionLog(EPOCH, rows)
    val recycled = floatArrayOf(7f, 8f, 9f)
    stream.add(false, EPOCH, recycled)
    recycled[0] = Float.NaN
    stream.add(true, EPOCH, values)
    check(rows.toString().contains("\"ax\":7.0"))
    stream.add(false, EPOCH, values) // Duplicate
    stream.add(false, EPOCH + 1, recycled)
    stream.add(true, EPOCH - 1, values)
    check(stream.count == 1L && stream.hz == null && stream.unmatched == 3L)

    val burst = MotionLog(EPOCH, StringWriter())
    repeat(66) { burst.add(true, EPOCH + it * 5_000_000L, values) }
    repeat(66) { burst.add(false, EPOCH + it * 5_000_000L, values) }
    check(burst.count == 64L && burst.unmatched == 4L)
    val random = Random(312)
    repeat(50) {
        val log = MotionLog(EPOCH, StringWriter())
        var expected = 0
        repeat(200) { index ->
            val now = EPOCH + index * 5_000_000L
            val delta = random.nextLong(0, 2_500_001)
            val acc = random.nextInt(6) != 0
            val gyro = random.nextInt(7) != 0
            if (acc && gyro) expected++
            if (acc) log.add(false, now + delta, values)
            if (gyro) log.add(true, now, values)
        }
        check(log.count.toInt() == expected && log.maxOffsetNs <= 2_500_000)
    }
}

fun main(args: Array<String>) {
    val base = File(args[0])
    // Replay the existing sample_phone_capture mono fixture through the same
    // direct buffer path as AudioRecord. No microphone or playback is involved.
    val wav = File(args[1]).readBytes()
    check(wav.copyOfRange(0, 44).contentEquals(pcmHeader(1, wav.size - 44L)))
    check(base.mkdirs()) { "Use a new output directory" }
    checkWave()
    checkMotion()
    check(runCatching { Intrinsics(Double.NaN, 1.0, 0.0, 0.0) }.isFailure)
    for (channels in 0..2) {
        CaptureBundle(base, EPOCH, true, channels).use {
            check(runCatching { it.finish("empty", null) }.isFailure)
        }
        check(checkNotNull(base.list()).isEmpty())
    }

    val scenarios = listOf("realtime", "unknown", "no-skew", "global", "no-calibration",
        "dropped", "variable-skew", "variable-exposure", "no-mic")
    for (name in scenarios) {
        val root = File(base, name)
        check(root.mkdir())
        val channels = if (name == "no-mic") 0 else 1
        CaptureBundle(root, EPOCH, name != "unknown", channels).use { bundle ->
            bundle.audio?.let { file ->
                val buffer = ByteBuffer.allocateDirect(8192)
                var start = 44
                while (start < wav.size) {
                    val bytes = minOf(buffer.capacity(), wav.size - start)
                    buffer.clear()
                    buffer.put(wav, start, bytes)
                    file.append(buffer, bytes)
                    start += bytes
                }
                check(file.frames == 48_000L)
                bundle.audioStartMs = firstFrameMs(EPOCH, EPOCH + 11_500_000, 480)
            }
            for (index in 0..200) {
                val time = EPOCH + index * 5_000_000L
                if (name != "dropped" || index != 83) bundle.motion.add(false, time + 200_000, values)
                bundle.motion.add(true, time, values)
            }
            val skew = when (name) {
                "global" -> 0L
                "no-skew" -> null
                else -> 8_125_000L
            }
            val first = Frame(EPOCH + 4_166_667, 500_000, skew, 320)
            bundle.camera.add(first)
            bundle.camera.add(first.copy(
                sensorNs = EPOCH + 41_000_001,
                exposureNs = if (name == "variable-exposure") 480_000 else first.exposureNs,
                skewNs = if (name == "variable-skew") 8_225_000 else skew
            ))
            val calibration = if (name == "no-calibration") null else Intrinsics(1200.0, 1200.0, 960.0, 540.0)
            val result = bundle.finish("fixture \"$name\"", calibration)
            val sound = File(result, "audio.wav")
            if (channels == 0) check(!sound.exists()) else check(sound.readBytes().contentEquals(wav))
            check(runCatching { bundle.finish("again", calibration) }.isFailure)
        }
    }
    println("Passed clock, PCM header, IMU, cleanup and ${scenarios.size} export cases")
}
