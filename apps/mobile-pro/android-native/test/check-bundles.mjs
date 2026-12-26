import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { PhysicalSession } from "../../../../dist/application/PhysicalSession.js";
import { admitCaptureTarget } from "../../../../dist/domain/captureBundle.js";

const root = resolve(process.argv[2]);
const cases = readdirSync(root).sort();
assert.equal(cases.length, 9);
const records = (s) => s.trim().split("\n").map((line) => JSON.parse(line));
for (const name of cases) {
  const folder = join(root, name);
  const dirs = readdirSync(folder);
  assert.equal(dirs.length, 1);
  const bundle = join(folder, dirs[0]);
  assert.ok(bundle.endsWith(".real"));
  const result = await admitCaptureTarget("android-fixture", bundle);
  assert.ok(result.ok, JSON.stringify(result.error));
  const { kind, manifest: m, imuPath, primaryAudioPath } = result.value;
  assert.equal(kind, "bundle");
  assert.equal(m.device.platform, "android");
  assert.equal(m.device.model, `fixture "${name}"`);
  if (name === "no-mic") {
    assert.equal(primaryAudioPath, null);
  } else {
    assert.equal(primaryAudioPath, join(bundle, "audio.wav"));
    assert.ok(m.notes.includes("audio_hz=48000 channels=1 audio_frames=48000 estimated_audio_start_ms=1.5"));
    const session = new PhysicalSession();
    const res = await session.executeTool("open_capture", { path: bundle });
    assert.ok(res.ok, JSON.stringify(res.error));
    assert.equal(res.value.evidence.authority, "sensor-bundle");
    assert.equal(res.value.evidence.normalized_result.has_imu, true);
    const closed = await session.executeTool("close_capture", {});
    assert.ok(closed.ok && closed.value.retained_evidence_count === 1);
  }
  assert.equal(m.streams.video_file, null);
  const rows = records(readFileSync(imuPath, "utf8"));
  assert.equal(rows.length, name === "dropped" ? 200 : 201);
  assert.equal(rows.at(-1).t_ms, 1000);
  assert.ok(m.notes.includes(`imu_observed_hz=${rows.length - 1}.0`));
  assert.ok(m.notes.includes(`unpaired_events=${name === "dropped" ? 1 : 0}`));
  rows.forEach((row, i) => {
    assert.equal(row.accel_offset_ns, 200_000);
    assert.ok(Math.abs(row.pts_sec * 1000 - row.t_ms) < 1e-9);
    if (i) assert.ok(row.t_ms > rows[i - 1].t_ms);
  });
  const raw = readFileSync(join(bundle, "camera.ndjson"));
  const digest = createHash("sha256").update(raw).digest("hex");
  assert.ok(m.notes.includes(`camera_sha256=${digest}`));
  const frames = records(raw.toString("utf8"));
  assert.equal(frames.length, 2);
  assert.equal(BigInt(frames[0].sensor_timestamp_ns), 9_459_213_499_128_034n + 4_166_667n);
  assert.equal(frames[0].t_ms, name === "unknown" ? null : 4.166667);
  assert.equal(frames[0].skew_ns, name === "global" ? 0 : name === "no-skew" ? null : 8_125_000);
  if (["no-calibration", "variable-skew", "no-skew", "global"].includes(name)) {
    assert.equal(m.camera, null);
  } else {
    assert.equal(m.camera.rolling_shutter_readout_ms, 8.125);
    assert.equal(m.camera.shutter_exposure_ms, name === "variable-exposure" ? null : 0.5);
  }
  console.log(name, rows.length, "IMU pairs, camera log verified");
}
