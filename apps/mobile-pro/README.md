# REAL Mobile Pro (`apps/mobile-pro`) — Native 240fps + 48kHz PCM + 200Hz IMU + LiDAR Companion

While `real pair` (`apps/web-camera-pair`) connects any smartphone in 5 seconds via browser with zero installation, **`apps/mobile-pro`** provides the native iOS/Android hardware capture layer (`Expo` + `react-native-vision-camera` + `RealSensorRecorder.swift`) for hardware capabilities sandboxed browsers cannot unlock:

1. **Locked Manual High-Speed Shutter (`1/2000s` – `1/8000s`) @ `120/240fps`**: Eliminates motion blur on riffle-shuffled card edges, rolling dice pips, rotating fan blades, and CMOS rolling-shutter scanlines (`~30kHz` optical oscilloscope).
2. **Uncompressed `48kHz` Stereo LinearPCM (`audio.wav`)**: Captures raw multi-mic acoustic arrival phase (GCC-PHAT TDOA) and sub-millisecond impact transients without AAC frame smearing.
3. **Hardware-Timestamped `200Hz` 6-Axis IMU (`imu.ndjson`)**: Synchronizes `CMDeviceMotion` monotonic timestamps to `CMSampleBuffer` video presentation timestamps (`PTS`) for exact exposure-window motion-blur PSF deconvolution.
4. **Apple `ARKit` LiDAR Depth Mesh (`depth/`)**: Exports millimeter-scale metric depth maps for crumpled-paper 3D surface unwarping, room solar-blind raycasting, and 3D CAD part dimensioning.

Exports standard `rea-life.bundle/v1` (`*.real`) directories over LAN WebSocket directly to `real pair` or AirDrop.

## Android native recording

The [Camera2 companion](android-native/README.md) writes a local `.real` directory
from a regular preview session. It records returned exposure and rolling-shutter
metadata, pairs IMU readings at their observed timestamps and optionally captures
48 kHz PCM audio. See the device checklist for calibration and timing limits.
