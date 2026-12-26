# Android sensor capture

Copy the three Kotlin files into an Android host source set (`real.mobile`, API 26+).
This is a native Camera2 component like the iOS recorder. It records sensor metadata,
IMU and optional audio. The host supplies a regular Camera2 session with a configured,
visible preview. It owns camera permissions, surfaces, session lifecycle and any video
encoder. Do not run a competing camera owner such as VisionCamera on the same device.

## Record with consent

Declare `android.permission.CAMERA` and, for audio, `android.permission.RECORD_AUDIO`.
Ask for each runtime permission in the foreground before starting a user-initiated
recording. Show recording status and a stop control. Keep the screen awake during
capture. The recorder writes only to app-private, non-backed-up storage. Share only
after the user reviews the bundle.

Use one background `Handler` for the entire lifecycle. The recorder replaces the
session's repeating request. Restore your preview request after stopping it.
For example, run each action below in a separate callback on that handler.

```kotlin
// When the user chooses Record
val recorder = RealSensorRecorder(context, handler, session, preview) { error ->
    reportFailure(error) // Async failure has already stopped and discarded this capture.
}
recorder.start(channels = 1, exposureNs = 500_000L, iso = 400, frameNs = 33_333_333L)

// When the user chooses Save
val directory = recorder.finish() // Pass measured Intrinsics only if available.

// If the user cancels or the host pauses, disconnects or loses the preview
recorder.close()
```

Catch synchronous exceptions from start and finish. On cancellation, call close before
closing the session or shutting down its handler. Each recording needs a new instance.
An interrupted process can leave a private `.partial` directory. Only export completed
`.real` directories. The recorder checks aggregate size during capture and refuses
to publish above 512 MiB.

## Reading the data

- **Camera.** Manual sensor support and AE off are required. The example requests
  1/2000 s. Inspect the returned exposure, skew and ISO in `camera.ndjson`. The HAL
  can round settings. Frame rate depends on the stream configuration. Constrained
  high-speed sessions are unsupported. The log retains each timestamp as decimal
  nanoseconds, including values beyond JavaScript's safe integer range.
- **Time.** The origin is elapsed realtime at capture start. For a
  [REALTIME camera](https://developer.android.com/reference/android/hardware/camera2/CameraCharacteristics#SENSOR_INFO_TIMESTAMP_SOURCE),
  `t_ms` is the offset to the start of first-row exposure. For UNKNOWN it is null.
  Keep the raw timestamps in their own domain. A capture ends at the last processed
  callback. In-flight requests can complete after the stop action.
- **Calibration.** Supply intrinsics in pixels for the same sensor geometry as the
  [reported skew](https://developer.android.com/reference/android/hardware/camera2/CaptureResult#SENSOR_ROLLING_SHUTTER_SKEW).
  Without calibration or a stable positive skew the v1 camera block is null. Omitting
  its readout field alone would invent a 14.8 ms default. A changing exposure is
  represented by a null scalar. The v1 notes include the camera log's SHA-256.
  Existing readers ignore the extra file. Verify its digest separately when using it.
- **Motion.** Both sensors request 5,000 µs. Each row in `imu.ndjson` pairs one
  gyroscope reading (rad/s) with one accelerometer reading (m/s² including gravity)
  in Android device axes. Both `t_ms` and `pts_sec` refer to the gyro sample.
  Add `accel_offset_ns` to recover the acceleration time. Pairing is chronological
  with a 2.5 ms tolerance and a 64-event buffer per sensor. Notes report the observed
  pair rate, maximum observed offset and unmatched events. Hardware losses before
  delivery cannot be counted.
- **Audio.** Choose 1 or 2 channels for 48 kHz PCM16 WAV. The estimated frame-zero
  offset uses the first available [BOOTTIME timestamp](https://developer.android.com/reference/android/media/AudioRecord#getTimestamp(android.media.AudioTimestamp,%20int))
  and the nominal rate. A missing timestamp stays null. Device processing, clock drift
  or buffer overrun can affect alignment. Choose 0 to omit audio entirely. This
  sensor-only bundle passes manifest admission. The current `open_capture` probe
  needs a media file, so use an audio-enabled capture for that workflow.

## Reproduce the checks

Use a JDK, Kotlin 2.1+, an Android SDK, Node 22, Python 3 and FFmpeg.
Run from the repository root after `npm ci` and `npm run build`.
For JVM tests, set `ANDROID_JSON_JAR` to the standalone
[Android JSON implementation](https://repo.maven.apache.org/maven2/com/vaadin/external/google/android-json/0.0.20131108.vaadin1/android-json-0.0.20131108.vaadin1.jar).
Android provides these classes on device.

```sh
dir=apps/mobile-pro/android-native
sdk="$ANDROID_HOME/platforms/android-35/android.jar"
out=$(mktemp -d)
kotlinc -language-version 2.1 -api-version 2.1 -jvm-target 17 -Werror -cp "$sdk" \
  "$dir"/*.kt "$dir/test/BundleCheck.kt" -include-runtime -d "$out/check.jar"
java -cp "$out/check.jar:$ANDROID_JSON_JAR:$sdk" real.mobile.BundleCheckKt \
  "$out/cases" examples/sample_phone_capture.real/audio.wav
node "$dir/test/check-bundles.mjs" "$out/cases"
```

The checks replay the repository's existing mono fixture and require byte equality,
validate stereo header fields, exercise out-of-order delivery and missed events, and
open eight media bundles through REAL. A ninth case checks microphone opt-out.

## Device acceptance

1. With a consenting user, try a denied permission and a device without manual
   sensor control. Check that capture fails without publishing a directory.
2. Record a stationary scene for 10 seconds. Compare returned exposure and ISO
   with the request. Compare audio frames divided by 48,000 with elapsed time.
   Inspect `imu_observed_hz`, offsets and gaps. Record the actual device and result.
3. Check that cancellation and activity pause release the microphone and return
   control of the camera to the host. Restart and open the saved folder in REAL.
   Verify stereo on hardware that advertises stereo input before relying on it.
