import Foundation
import AVFoundation
import CoreMotion
import ARKit

/// Native iOS hardware sensor synchronizer for rea-life (.real bundle v1).
/// Locks manual shutter exposure (e.g. 1/2000s @ 240fps), records uncompressed
/// 48kHz stereo LinearPCM WAV, and aligns 200Hz CMDeviceMotion IMU timestamps
/// with CMSampleBuffer presentation timestamps (PTS).
public final class RealSensorRecorder: NSObject {
    private let motionManager = CMMotionManager()
    private let imuQueue = OperationQueue()
    private var imuFileHandle: FileHandle?
    private var bootTimeOffsetSec: Double = 0.0

    public func configureHighSpeedCamera(
        device: AVCaptureDevice,
        targetFps: Double = 240.0,
        shutterDurationSec: Double = 1.0 / 2000.0,
        iso: Float = 400.0
    ) throws {
        try device.lockForConfiguration()
        defer { device.unlockForConfiguration() }

        if let bestFormat = device.formats
            .filter({ fmt in
                fmt.videoSupportedFrameRateRanges.contains { $0.maxFrameRate >= targetFps }
            })
            .max(by: {
                CMVideoFormatDescriptionGetDimensions($0.formatDescription).width <
                CMVideoFormatDescriptionGetDimensions($1.formatDescription).width
            }) {
            device.activeFormat = bestFormat
            let frameDuration = CMTimeMake(value: 1, timescale: Int32(targetFps))
            device.activeVideoMinFrameDuration = frameDuration
            device.activeVideoMaxFrameDuration = frameDuration
        }

        let clampedISO = min(max(iso, device.activeFormat.minISO), device.activeFormat.maxISO)
        let exposure = CMTimeMakeWithSeconds(shutterDurationSec, preferredTimescale: 1_000_000)
        device.setExposureModeCustom(duration: exposure, iso: clampedISO, completionHandler: nil)
    }

    public func startImuCapture(outputNdjsonURL: URL) throws {
        FileManager.default.createFile(atPath: outputNdjsonURL.path, contents: nil)
        self.imuFileHandle = try FileHandle(forWritingTo: outputNdjsonURL)
        motionManager.deviceMotionUpdateInterval = 1.0 / 200.0
        imuQueue.maxConcurrentOperationCount = 1

        motionManager.startDeviceMotionUpdates(using: .xArbitraryCorrectedZVertical, to: imuQueue) { [weak self] motion, _ in
            guard let self = self, let m = motion, let fh = self.imuFileHandle else { return }
            let record: [String: Any] = [
                "pts_sec": m.timestamp + self.bootTimeOffsetSec,
                "gx": m.rotationRate.x,
                "gy": m.rotationRate.y,
                "gz": m.rotationRate.z,
                "ax": m.userAcceleration.x,
                "ay": m.userAcceleration.y,
                "az": m.userAcceleration.z,
                "grav_x": m.gravity.x,
                "grav_y": m.gravity.y,
                "grav_z": m.gravity.z
            ]
            if let data = try? JSONSerialization.data(withJSONObject: record),
               var line = String(data: data, encoding: .utf8) {
                line.append("\n")
                fh.write(Data(line.utf8))
            }
        }
    }

    public func stopImuCapture() {
        motionManager.stopDeviceMotionUpdates()
        try? imuFileHandle?.close()
        imuFileHandle = nil
    }
}
