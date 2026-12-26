package real.mobile

import java.io.Closeable
import java.io.File
import java.io.RandomAccessFile
import java.io.Writer
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.ArrayDeque
import kotlin.math.abs

internal const val SAMPLE_RATE = 48_000
internal const val PERIOD_US = 5_000
internal const val MAX_BYTES = 512L * 1024 * 1024

// AudioRecord's position counts frames (not samples or bytes), even for stereo.
internal fun firstFrameMs(epochNs: Long, bootNs: Long, framePosition: Long): Double? {
    if (framePosition < 0 || bootNs <= 0) return null
    return (bootNs - epochNs) / 1e6 - framePosition * 1000.0 / SAMPLE_RATE
}

internal fun pcmHeader(channels: Int, size: Long): ByteArray {
    require(channels in 1..2)
    val alignment = channels * 2
    require(size in 0..MAX_BYTES && size % alignment == 0L)
    return ByteBuffer.allocate(44).order(ByteOrder.LITTLE_ENDIAN).apply {
        put("RIFF".toByteArray())
        putInt(36 + size.toInt())
        put("WAVEfmt ".toByteArray())
        putInt(16)
        putShort(1) // PCM
        putShort(channels.toShort())
        putInt(SAMPLE_RATE)
        putInt(SAMPLE_RATE * alignment)
        putShort(alignment.toShort())
        putShort(16)
        put("data".toByteArray())
        putInt(size.toInt())
    }.array()
}

internal class PcmWave(path: File, private val channels: Int) : Closeable {
    private val file = RandomAccessFile(path, "rw")
    private var size = 0L
    val frames get() = size / (channels * 2)

    // Android PCM16 is native endian. The recorder checks for little endian.
    fun append(bytes: ByteBuffer, count: Int) {
        require(count in 1..bytes.capacity() && count % (channels * 2) == 0)
        check(size + count <= MAX_BYTES) { "Recording too large" }
        if (size == 0L) file.seek(44)
        // AudioRecord always writes from byte zero and leaves the position unchanged.
        bytes.clear()
        bytes.limit(count)
        while (bytes.hasRemaining()) check(file.channel.write(bytes) > 0) { "Short PCM write" }
        size += count
    }

    override fun close() {
        file.use {
            it.seek(0)
            it.write(pcmHeader(channels, size))
            it.setLength(size + 44)
        }
    }
}

private data class Reading(val ns: Long, val x: Float, val y: Float, val z: Float)

// The two sensors are independent. Match in timestamp order within half a requested
// period, once per reading. Avoid reusing old acceleration after a gap or stall.
internal class MotionLog(private val epochNs: Long, private val out: Writer) {
    private val accel = ArrayDeque<Reading>()
    private val gyro = ArrayDeque<Reading>()
    private var lastAccel = -1L
    private var lastGyro = -1L
    private var first = 0L
    private var last = 0L
    private var discarded = 0L
    var count = 0L
        private set
    var maxOffsetNs = 0L
        private set
    val unmatched get() = discarded + accel.size + gyro.size
    val hz get() = if (count > 1) (count - 1) * 1e9 / (last - first) else null

    fun add(isGyro: Boolean, ns: Long, values: FloatArray) {
        if (ns < epochNs || ns <= (if (isGyro) lastGyro else lastAccel) ||
            values.size < 3 || !values[0].isFinite() || !values[1].isFinite() || !values[2].isFinite()
        ) {
            discarded++
            return
        }
        if (isGyro) lastGyro = ns else lastAccel = ns
        val queue = if (isGyro) gyro else accel
        // Copy scalars before Android recycles SensorEvent.values.
        queue.addLast(Reading(ns, values[0], values[1], values[2]))
        if (queue.size > 64) {
            queue.removeFirst()
            discarded++
        }
        while (accel.isNotEmpty() && gyro.isNotEmpty()) {
            val a = accel.first
            val g = gyro.first
            val offset = a.ns - g.ns
            if (abs(offset) > PERIOD_US * 500L) {
                (if (offset < 0) accel else gyro).removeFirst()
                discarded++
                continue
            }
            accel.removeFirst()
            gyro.removeFirst()
            val t = g.ns - epochNs
            out.write("""{"t_ms":${t / 1e6},"pts_sec":${t / 1e9},"accel_offset_ns":$offset,"ax":${a.x},"ay":${a.y},"az":${a.z},"gx":${g.x},"gy":${g.y},"gz":${g.z}}""")
            out.write("\n")
            if (count == 0L) first = g.ns
            last = g.ns
            count++
            maxOffsetNs = maxOf(maxOffsetNs, abs(offset))
        }
    }
}
