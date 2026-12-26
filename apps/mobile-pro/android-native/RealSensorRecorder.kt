package real.mobile

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.hardware.camera2.CameraCaptureSession
import android.hardware.camera2.CameraCharacteristics as C
import android.hardware.camera2.CameraConstrainedHighSpeedCaptureSession
import android.hardware.camera2.CameraDevice
import android.hardware.camera2.CameraManager
import android.hardware.camera2.CaptureFailure
import android.hardware.camera2.CaptureRequest
import android.hardware.camera2.CaptureResult
import android.hardware.camera2.TotalCaptureResult
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.AudioTimestamp
import android.media.MediaRecorder
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.Surface
import java.io.Closeable
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder

/** One foreground capture. Call start, finish and close on the same background handler.
 * The host owns the already configured regular Camera2 session and preview surface.
 * close() cancels and discards. A successful finish() transfers the bundle to the host.
 */
class RealSensorRecorder(
    context: Context,
    private val handler: Handler,
    private val session: CameraCaptureSession,
    private val preview: Surface,
    private val onError: (Exception) -> Unit
) : Closeable {
    private val app = context.applicationContext
    private val sensors = checkNotNull(app.getSystemService(SensorManager::class.java))
    private var files: CaptureBundle? = null
    private var mic: AudioRecord? = null
    private val buffer = ByteBuffer.allocateDirect(8192)
    private var repeating = false
    private var used = false

    private fun checkWorker() {
        check(Looper.myLooper() === handler.looper && handler.looper !== Looper.getMainLooper())
    }

    /** Choose 0 channels for no microphone, 1 for mono or 2 for stereo. */
    fun start(channels: Int, exposureNs: Long, iso: Int, frameNs: Long) {
        checkWorker()
        check(!used)
        require(channels in 0..2 && frameNs >= exposureNs && exposureNs > 0)
        require(session !is CameraConstrainedHighSpeedCaptureSession && preview.isValid)
        if (app.checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            throw SecurityException("Missing camera permission")
        }
        val camera = session.device
        val manager = checkNotNull(app.getSystemService(CameraManager::class.java))
        val c = manager.getCameraCharacteristics(camera.id)
        val features = requireNotNull(c.get(C.REQUEST_AVAILABLE_CAPABILITIES))
        require(C.REQUEST_AVAILABLE_CAPABILITIES_MANUAL_SENSOR in features) { "Manual sensor control unavailable" }
        require(c.get(C.CONTROL_AE_AVAILABLE_MODES)?.contains(C.CONTROL_AE_MODE_OFF) == true)
        require(c.get(C.SENSOR_INFO_EXPOSURE_TIME_RANGE)?.contains(exposureNs) == true)
        require(c.get(C.SENSOR_INFO_SENSITIVITY_RANGE)?.contains(iso) == true)
        require(frameNs <= requireNotNull(c.get(C.SENSOR_INFO_MAX_FRAME_DURATION)))
        val realtime = c.get(C.SENSOR_INFO_TIMESTAMP_SOURCE) == C.SENSOR_INFO_TIMESTAMP_SOURCE_REALTIME
        val request = camera.createCaptureRequest(CameraDevice.TEMPLATE_RECORD).apply {
            addTarget(preview)
            set(CaptureRequest.CONTROL_AE_MODE, CaptureRequest.CONTROL_AE_MODE_OFF)
            set(CaptureRequest.SENSOR_EXPOSURE_TIME, exposureNs)
            set(CaptureRequest.SENSOR_SENSITIVITY, iso)
            set(CaptureRequest.SENSOR_FRAME_DURATION, frameNs)
        }.build()

        used = true
        try {
            if (channels > 0) mic = openMic(channels)
            files = CaptureBundle(app.noBackupFilesDir, SystemClock.elapsedRealtimeNanos(), realtime, channels)
            for (type in intArrayOf(Sensor.TYPE_ACCELEROMETER, Sensor.TYPE_GYROSCOPE)) {
                val sensor = requireNotNull(sensors.getDefaultSensor(type)) { "Missing IMU sensor $type" }
                check(sensors.registerListener(listener, sensor, PERIOD_US, 0, handler))
            }
            mic?.let {
                it.startRecording()
                check(it.recordingState == AudioRecord.RECORDSTATE_RECORDING)
                check(handler.post(poll))
            }
            session.setRepeatingRequest(request, callbacks, handler)
            repeating = true
        } catch (e: Exception) {
            close()
            throw e
        }
    }

    private fun openMic(channels: Int): AudioRecord {
        if (app.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            throw SecurityException("Missing microphone permission")
        }
        check(ByteOrder.nativeOrder() == ByteOrder.LITTLE_ENDIAN)
        val mask = if (channels == 1) AudioFormat.CHANNEL_IN_MONO else AudioFormat.CHANNEL_IN_STEREO
        val bits = AudioFormat.ENCODING_PCM_16BIT
        val minimum = AudioRecord.getMinBufferSize(SAMPLE_RATE, mask, bits)
        require(minimum > 0) { "Requested audio format unavailable" }
        val format = AudioFormat.Builder().setEncoding(bits)
            .setChannelMask(mask).setSampleRate(SAMPLE_RATE).build()
        val input = AudioRecord.Builder().setAudioSource(MediaRecorder.AudioSource.MIC)
            .setAudioFormat(format).setBufferSizeInBytes(maxOf(minimum, SAMPLE_RATE * channels / 2)).build()
        if (input.state != AudioRecord.STATE_INITIALIZED || input.channelCount != channels ||
            input.sampleRate != SAMPLE_RATE || input.audioFormat != bits
        ) {
            input.release()
            error("Unexpected audio format")
        }
        return input
    }

    private inline fun record(block: (CaptureBundle) -> Unit) {
        val bundle = files ?: return // Ignore late events after cancellation or finish.
        try {
            block(bundle)
            bundle.checkProgress()
        } catch (e: Exception) {
            close()
            onError(e)
        }
    }

    private val listener = object : SensorEventListener {
        override fun onAccuracyChanged(sensor: Sensor, accuracy: Int) = Unit
        override fun onSensorChanged(event: SensorEvent) = record {
            it.motion.add(event.sensor.type == Sensor.TYPE_GYROSCOPE, event.timestamp, event.values)
        }
    }

    private val callbacks = object : CameraCaptureSession.CaptureCallback() {
        override fun onCaptureCompleted(
            session: CameraCaptureSession, request: CaptureRequest, result: TotalCaptureResult
        ) = record {
            check(result.get(CaptureResult.CONTROL_AE_MODE) == CaptureResult.CONTROL_AE_MODE_OFF) {
                "Camera did not report manual exposure"
            }
            it.camera.add(Frame(
                checkNotNull(result.get(CaptureResult.SENSOR_TIMESTAMP)),
                checkNotNull(result.get(CaptureResult.SENSOR_EXPOSURE_TIME)),
                result.get(CaptureResult.SENSOR_ROLLING_SHUTTER_SKEW),
                result.get(CaptureResult.SENSOR_SENSITIVITY)
            ))
        }

        override fun onCaptureFailed(
            session: CameraCaptureSession, request: CaptureRequest, failure: CaptureFailure
        ) = record { error("Capture failed with reason ${failure.reason}") }

        override fun onCaptureSequenceAborted(session: CameraCaptureSession, sequenceId: Int) =
            record { error("Camera sequence aborted") }

        override fun onCaptureSequenceCompleted(session: CameraCaptureSession, sequenceId: Int, lastFrame: Long) =
            record { error("Camera sequence ended unexpectedly") }
    }

    private val poll = object : Runnable {
        override fun run() = record {
            drainAudio(it)
            check(handler.postDelayed(this, 8L))
        }
    }

    private fun drainAudio(bundle: CaptureBundle) {
        val input = mic ?: return
        val output = checkNotNull(bundle.audio)
        if (bundle.audioStartMs == null) {
            val t = AudioTimestamp()
            if (input.getTimestamp(t, AudioTimestamp.TIMEBASE_BOOTTIME) == AudioRecord.SUCCESS) {
                bundle.audioStartMs = firstFrameMs(bundle.epochNs, t.nanoTime, t.framePosition)
            }
        }
        repeat(8) { // Bound each poll so queued camera and motion events still run.
            val n = input.read(buffer, buffer.capacity(), AudioRecord.READ_NON_BLOCKING)
            check(n >= 0) { "AudioRecord.read failed with $n" }
            if (n == 0) return
            output.append(buffer, n)
        }
    }

    fun finish(intrinsics: Intrinsics? = null): File {
        checkWorker()
        val bundle = checkNotNull(files)
        try {
            drainAudio(bundle)
            stopInputs()
            return bundle.finish(Build.MODEL, intrinsics)
        } finally {
            close()
        }
    }

    private fun stopInputs() {
        handler.removeCallbacks(poll)
        try {
            mic?.let { input ->
                mic = null
                try {
                    if (input.recordingState == AudioRecord.RECORDSTATE_RECORDING) input.stop()
                } finally {
                    input.release()
                }
            }
        } finally {
            try {
                sensors.unregisterListener(listener)
            } finally {
                if (repeating) {
                    repeating = false
                    session.stopRepeating()
                }
            }
        }
    }

    override fun close() {
        checkWorker()
        val bundle = files
        files = null
        runCatching { stopInputs() }
        bundle?.close()
    }
}
