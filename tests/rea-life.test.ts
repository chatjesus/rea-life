import { execFileSync } from "node:child_process";
import {
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import http from "node:http";
import https from "node:https";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { describe, expect, it } from "vitest";
import WebSocket from "ws";
import { PhysicalSession } from "../src/application/PhysicalSession.js";
import { ensureLocalLanTlsCert } from "../src/capture/LocalTlsCert.js";
import { PhonePairGateway, isLoopbackAddress } from "../src/capture/PhonePairGateway.js";
import { renderCyanQrSvg, renderTerminalQr } from "../src/capture/QrRenderer.js";
import { applySetupPlan, buildSetupPlan } from "../src/cli/setupCommand.js";
import { RECONSTRUCT_SHREDDED_DOCUMENT_CONTRACT } from "../src/contracts/toolContracts.js";
import {
  createPhysicalEvidence,
  physicalEvidenceSchema,
  verifyEvidenceIntegrity,
} from "../src/domain/evidence.js";
import { runProductionMcpDoctor } from "../src/mcpDoctor.js";
import { startStreamableHttpMcpServer } from "../src/server/createHttpMcpServer.js";
import { ToolResultDelivery } from "../src/server/ToolResultDelivery.js";
import { REAL_VERSION } from "../src/version.js";

const REPO_ROOT = resolve(import.meta.dirname, "..");
const EXAMPLES_DIR = resolve(REPO_ROOT, "examples");
const REAL_BIN = resolve(REPO_ROOT, "scripts/real.mjs");

describe("REAL (rea-life) v1.0 Full Production Verification Suite", () => {
  it("keeps exact version parity across package.json, server.json, mcp.json, and all IDE plugin manifests", () => {
    const readJson = (rel: string) =>
      JSON.parse(readFileSync(resolve(REPO_ROOT, rel), "utf8")) as Record<string, unknown>;

    const pkg = readJson("package.json");
    const srv = readJson("server.json");
    const mcp = readJson("mcp.json");
    const claude = readJson(".claude-plugin/plugin.json");
    const codex = readJson(".codex-plugin/plugin.json");
    const codexMcp = readJson(".codex-plugin/mcp.json");
    const cursor = readJson(".cursor-plugin/plugin.json");
    const marketplace = readJson(".agents/plugins/marketplace.json");

    expect(pkg.version).toBe(REAL_VERSION);
    expect(srv.version).toBe(REAL_VERSION);
    expect(((srv.packages as Array<Record<string, unknown>>)[0]!).version).toBe(REAL_VERSION);
    expect(
      ((mcp.mcpServers as Record<string, { args: string[] }>)["rea-life"]!.args).join(" "),
    ).toContain(`rea-life@${REAL_VERSION}`);
    expect(claude.version).toBe(REAL_VERSION);
    expect(
      ((claude.mcpServers as Record<string, { args: string[] }>)["rea-life"]!.args)[1],
    ).toBe(REAL_VERSION);
    expect(codex.version).toBe(REAL_VERSION);
    expect(
      ((codexMcp.mcpServers as Record<string, { args: string[] }>)["rea-life"]!.args)[1],
    ).toBe(REAL_VERSION);
    expect(cursor.version).toBe(REAL_VERSION);
    expect(
      ((marketplace.plugins as Array<{ source: { version: string } }>)[0]!).source.version,
    ).toBe(REAL_VERSION);
  });

  it("computes deterministic content-addressed ev_<sha256> invariant to caller path", () => {
    const base = {
      subject: {
        kind: "file" as const,
        sha256: "a".repeat(64),
        format: "image/png",
        modality: "still-image" as const,
        name: "pwm.png",
      },
      provider: {
        id: "real-python-physics",
        name: "REAL Bridge",
        version: "1.0.0",
      },
      operation: "decode_rolling_shutter",
      parameters: { sensor_readout_ms: 14.8 },
      confidence: "derived" as const,
      authority: "degraded-media-file" as const,
      measurements: [
        {
          id: "m1",
          epistemic_tier: "derived" as const,
          quantity: "optical_pwm_frequency",
          value: 480,
          unit: "Hz",
          uncertainty: {
            plus_minus: 12,
            confidence_level: 0.92,
            basis: "CMOS readout",
          },
          temporal_anchor: null,
          visual_proof_path: "/tmp/userA/hud.png",
          visual_proof_uri: null,
        },
      ],
      normalized_result: { dominant_flicker_frequency_hz: 480 },
      raw_series: null,
      limitations: [],
      unknowns: [],
      evidence_links: [],
    };

    const ev1 = createPhysicalEvidence({
      ...base,
      caller_input_path: "/Users/alice/pwm.png",
    });
    const ev2 = createPhysicalEvidence({
      ...base,
      caller_input_path: "/Users/bob/Desktop/pwm_copy.png",
      measurements: [
        { ...base.measurements[0]!, visual_proof_path: "/var/other/hud.png" },
      ],
    });

    expect(ev1.evidence_id).toBe(ev2.evidence_id);
    expect(verifyEvidenceIntegrity(ev1)).toBe(true);
    expect(verifyEvidenceIntegrity(ev2)).toBe(true);
  });

  it("admits a multi-sensor .real bundle via open_capture, retains evidence, and exports snapshot on close_capture", async () => {
    const session = new PhysicalSession();
    const res = await session.executeTool("open_capture", {
      path: resolve(EXAMPLES_DIR, "sample_phone_capture.real"),
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      const ev = res.value.evidence as Record<string, unknown>;
      expect(ev.authority).toBe("sensor-bundle");
      const norm = ev.normalized_result as Record<string, unknown>;
      expect(norm.has_imu).toBe(true);
      const recs = norm.recommended_next_tools as Array<{ tool: string }>;
      const recNames = new Set(recs.map((r) => r.tool));
      expect(recNames.has("format_id_photo")).toBe(true);
      expect(recNames.has("restore_bw_photo")).toBe(true);
      expect(recNames.has("decode_rolling_shutter")).toBe(true);

      const inv = await session.executeTool("get_evidence_bundle", {});
      expect(inv.ok).toBe(true);
      if (inv.ok) {
        expect(inv.value.retained_count).toBe(1);
      }

      const tmpDir = mkdtempSync(join(tmpdir(), "real-snap-"));
      try {
        const snapPath = join(tmpDir, "snapshot.json");
        const closed = await session.executeTool("close_capture", {
          snapshot_path: snapPath,
        });
        expect(closed.ok).toBe(true);
        expect(existsSync(snapPath)).toBe(true);
        const snap = JSON.parse(readFileSync(snapPath, "utf8")) as {
          evidence: unknown[];
        };
        expect(snap.evidence.length).toBe(1);
      } finally {
        rmSync(tmpDir, { recursive: true, force: true });
      }
    }
  });

  it("enforces fail-closed authorized-use guardrails across privacy, burst and viseme tools", async () => {
    const session = new PhysicalSession();
    for (const [tool, args] of [
      [
        "audit_privacy_exposure",
        { path: resolve(EXAMPLES_DIR, "low_blur_redaction_post.png"), intended_action: "third_party_restricted" },
      ],
      [
        "analyze_lip_kinematics",
        { path: resolve(EXAMPLES_DIR, "silent_lip_visemes.mp4"), intended_context: "unauthorized_context" },
      ],
      ["align_burst_superres", { intended_context: "unauthorized_context" }],
      ["align_burst_superres", {}],
    ] as const) {
      const res = await session.executeTool(tool, args as Record<string, unknown>);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.code).toBe("privacy_guardrail_refused");
        expect(res.error.retry).toBe("never");
      }
    }
  });

  it("audits low-strength pixelation screenshot and exports opaque black-masked image", async () => {
    const session = new PhysicalSession();
    const res = await session.executeTool("audit_privacy_exposure", {
      path: resolve(EXAMPLES_DIR, "low_blur_redaction_post.png"),
      intended_action: "self_audit",
      export_safe_masked: true,
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      const ev = res.value.evidence as Record<string, unknown>;
      const norm = ev.normalized_result as Record<string, unknown>;
      expect(ev.authority).toBe("defensive-self-audit");
      expect(Number(norm.privacy_risk_score_0_100)).toBeGreaterThan(20);
      expect(existsSync(String(norm.safe_redacted_export_png))).toBe(true);
      expect(existsSync(String(norm.annotated_risk_hud_png))).toBe(true);
    }
  });

  it("runs 3-panel card riffle forensics accurately on card_riffle_demo.mp4", async () => {
    const session = new PhysicalSession();
    const res = await session.executeTool("analyze_card_riffle", {
      path: resolve(EXAMPLES_DIR, "card_riffle_demo.mp4"),
      spread_timestamp_sec: 0.5,
      cut_timestamp_sec: 1.5,
      riffle_window_sec: [2.0, 2.8],
      deck_size: 52,
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      const ev = res.value.evidence as Record<string, unknown>;
      const norm = ev.normalized_result as Record<string, unknown>;
      expect(Math.abs(Number(norm.detected_insert_x_px) - 188)).toBeLessThanOrEqual(8);
      expect(Number(norm.cards_above_insert)).toBeGreaterThanOrEqual(7);
      expect(Number(norm.isolated_riffle_burst_snaps)).toBeGreaterThanOrEqual(20);
      expect(existsSync(String(norm.annotated_hud_png))).toBe(true);
    }
  });

  it("reconstructs 3 off-camera handwriting strokes from pen_barrel_writing.mp4", async () => {
    const session = new PhysicalSession();
    const res = await session.executeTool("trace_pen_kinematics", {
      path: resolve(EXAMPLES_DIR, "pen_barrel_writing.mp4"),
      lever_ratio: 0.45,
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      const ev = res.value.evidence as Record<string, unknown>;
      const norm = ev.normalized_result as Record<string, unknown>;
      expect(Number(norm.pen_down_strokes_segmented)).toBeGreaterThanOrEqual(3);
      expect(existsSync(String(norm.reconstructed_svg_path))).toBe(true);
      expect(existsSync(String(norm.annotated_hud_png))).toBe(true);
    }
  });

  it("decodes 480 Hz PWM flicker via 30kHz CMOS rolling-shutter oscilloscope", async () => {
    const session = new PhysicalSession();
    const res = await session.executeTool("decode_rolling_shutter", {
      path: resolve(EXAMPLES_DIR, "pwm_480hz_screen.png"),
      sensor_readout_ms: 14.8,
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      const ev = res.value.evidence as Record<string, unknown>;
      const norm = ev.normalized_result as Record<string, unknown>;
      const hz = Number(norm.dominant_flicker_frequency_hz);
      expect(hz).toBeGreaterThan(455);
      expect(hz).toBeLessThan(505);
    }
  });

  it("reconstructs exact ground-truth permutation [1,3,4,0,2] of 5 shredded receipt strips & honors 32 KiB overflow paging", async () => {
    const session = new PhysicalSession();
    const res = await session.executeTool("reconstruct_shredded_document", {
      path: resolve(EXAMPLES_DIR, "shredded_receipt_5strips.png"),
      detail: "complete",
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      const ev = res.value.evidence as Record<string, unknown>;
      const norm = ev.normalized_result as Record<string, unknown>;
      expect(norm.strips_segmented).toBe(5);
      expect(norm.optimal_strip_order).toEqual([1, 3, 4, 0, 2]);
      expect(norm.zero_pixel_hallucination).toBe(true);

      const tightDelivery = new ToolResultDelivery(512);
      const delivered = tightDelivery.deliver(
        res,
        RECONSTRUCT_SHREDDED_DOCUMENT_CONTRACT,
      );
      expect(delivered.isError).toBeUndefined();
      const parsed = JSON.parse(
        (delivered.content[0] as { text: string }).text,
      ) as Record<string, unknown>;
      expect(
        (parsed.overflow_recovery as Record<string, unknown>).kind,
      ).toBe("retained");

      const page = await session.executeTool("inspect_physical_view", {
        evidence_id: ev.evidence_id,
        offset: 0,
        limit: 2,
      });
      expect(page.ok).toBe(true);
    }
  });

  it("unwarps skewed smartphone document via 8-DOF DLT projective homography", async () => {
    const session = new PhysicalSession();
    const res = await session.executeTool("unwarp_document", {
      path: resolve(EXAMPLES_DIR, "tilted_doc_quad.png"),
      enhance_contrast: true,
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      const ev = res.value.evidence as Record<string, unknown>;
      const norm = ev.normalized_result as Record<string, unknown>;
      expect(Array.isArray(norm.output_dimensions_px)).toBe(true);
      expect(existsSync(String(norm.unwarped_png))).toBe(true);
    }
  });

  it("extracts 72 BPM contactless heart rate via Wang POS rPPG optical pulse radar", async () => {
    const session = new PhysicalSession();
    const res = await session.executeTool("measure_rppg_pulse", {
      path: resolve(EXAMPLES_DIR, "rppg_72bpm_pulse.mp4"),
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      const ev = res.value.evidence as Record<string, unknown>;
      const norm = ev.normalized_result as Record<string, unknown>;
      const bpm = Number(norm.heart_rate_bpm);
      expect(bpm).toBeGreaterThan(67);
      expect(bpm).toBeLessThan(77);
    }
  });

  it("runs both raking_relief (>5x contrast gain) and Richardson-Lucy imu_deblur optical forensics", async () => {
    const session = new PhysicalSession();
    const relief = await session.executeTool("enhance_optical_forensics", {
      path: resolve(EXAMPLES_DIR, "faded_receipt_relief.png"),
      mode: "raking_relief",
    });
    expect(relief.ok).toBe(true);
    if (relief.ok) {
      const norm = (relief.value.evidence as Record<string, unknown>)
        .normalized_result as Record<string, unknown>;
      expect(Number(norm.contrast_gain_ratio)).toBeGreaterThan(5.0);
    }

    const deblur = await session.executeTool("enhance_optical_forensics", {
      path: resolve(EXAMPLES_DIR, "motion_blurred_label.png"),
      mode: "imu_deblur",
      blur_length_px: 9,
      iterations: 10,
    });
    expect(deblur.ok).toBe(true);
    if (deblur.ok) {
      const norm = (deblur.value.evidence as Record<string, unknown>)
        .normalized_result as Record<string, unknown>;
      expect(Number(norm.contrast_gain_ratio)).toBeGreaterThan(1.05);
      expect(existsSync(String(norm.enhanced_png))).toBe(true);
    }
  });

  it("computes NOAA solar elevation & exact blind drop height via 3D room raycasting", async () => {
    const session = new PhysicalSession();
    const res = await session.executeTool("solve_room_solar_blinds", {
      latitude: 37.7749,
      longitude: -122.4194,
      month: 12,
      day: 21,
      hour_local: 13.0,
      window_height_cm: 180,
      window_sill_cm: 85,
      desk_distance_cm: 140,
      desk_height_cm: 75,
      window_azimuth_deg: 180,
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      const ev = res.value.evidence as Record<string, unknown>;
      const norm = ev.normalized_result as Record<string, unknown>;
      expect(norm.direct_sun_hits_desk).toBe(true);
      expect(Number(norm.recommended_blind_drop_cm)).toBeGreaterThan(40);
      expect(Number(norm.recommended_blind_drop_cm)).toBeLessThan(180);
    }
  });

  it("transcribes A-minor pentatonic guitar riff into 6-string ASCII tablature", async () => {
    const session = new PhysicalSession();
    const res = await session.executeTool("reverse_guitar_tab", {
      path: resolve(EXAMPLES_DIR, "guitar_riff_a_minor.wav"),
      hop_ms: 150,
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      const ev = res.value.evidence as Record<string, unknown>;
      const norm = ev.normalized_result as Record<string, unknown>;
      expect(Number(norm.notes_transcribed)).toBeGreaterThanOrEqual(5);
      expect(String(norm.ascii_tablature)).toContain("A|");
    }
  });

  it("recovers e=0.75 sports ball restitution and normalized dice_cup 6-face posterior", async () => {
    const session = new PhysicalSession();
    const ball = await session.executeTool("solve_rigid_body_acoustics", {
      path: resolve(EXAMPLES_DIR, "bouncing_ball_e075.wav"),
      scenario: "sports_ball_var",
    });
    expect(ball.ok).toBe(true);
    if (ball.ok) {
      const norm = (ball.value.evidence as Record<string, unknown>)
        .normalized_result as Record<string, unknown>;
      const e = Number(norm.estimated_restitution_coefficient_e);
      expect(e).toBeGreaterThan(0.71);
      expect(e).toBeLessThan(0.79);
    }

    const dice = await session.executeTool("solve_rigid_body_acoustics", {
      path: resolve(EXAMPLES_DIR, "bouncing_ball_e075.wav"),
      scenario: "dice_cup",
    });
    expect(dice.ok).toBe(true);
    if (dice.ok) {
      const norm = (dice.value.evidence as Record<string, unknown>)
        .normalized_result as Record<string, unknown>;
      const post = norm.monte_carlo_posterior as Record<string, number>;
      const total = Object.values(post).reduce((a, b) => a + b, 0);
      expect(Object.keys(post).length).toBe(6);
      expect(total).toBeGreaterThan(0.99);
      expect(total).toBeLessThan(1.01);
    }
  });

  it("measures 156 Hz watermelon tap resonance and 28,800 BPH watch escapement drift", async () => {
    const session = new PhysicalSession();
    const melon = await session.executeTool("analyze_vibro_acoustics", {
      path: resolve(EXAMPLES_DIR, "watermelon_tap_156hz.wav"),
      mode: "tap_tomography",
    });
    expect(melon.ok).toBe(true);
    if (melon.ok) {
      const norm = (melon.value.evidence as Record<string, unknown>)
        .normalized_result as Record<string, unknown>;
      const f0 = Number(norm.fundamental_frequency_hz);
      expect(f0).toBeGreaterThan(145);
      expect(f0).toBeLessThan(168);
      expect(String(norm.tomography_verdict)).toContain("RIPE_DENSE_RESONANCE");
    }

    const watch = await session.executeTool("analyze_vibro_acoustics", {
      path: resolve(EXAMPLES_DIR, "watch_escapement_28800bph.wav"),
      mode: "watch_timegrapher",
    });
    expect(watch.ok).toBe(true);
    if (watch.ok) {
      const norm = (watch.value.evidence as Record<string, unknown>)
        .normalized_result as Record<string, unknown>;
      expect(norm.nominal_bph).toBe(28800);
      expect(Math.abs(Number(norm.daily_rate_drift_sec_per_day))).toBeLessThan(20);
    }
  });

  it("checks measured burst phases, reconstructed detail and evidence across paths", async () => {
    const root = mkdtempSync(join(tmpdir(), "real-burst-"));
    try {
      const session = new PhysicalSession();
      const run = (folder: string) => session.executeTool("align_burst_superres", {
        path: resolve(EXAMPLES_DIR, "shifted_burst_120fps.mp4"),
        intended_context: "accessibility_or_own_media",
        output_dir: join(root, folder),
        detail: "complete",
      });
      const a = await run("a");
      const b = await run("b");
      if (!a.ok || !b.ok) throw new Error("Burst fixture failed");
      const ev = physicalEvidenceSchema.parse(a.value.evidence);
      expect(verifyEvidenceIntegrity(ev)).toBe(true);
      expect(ev.evidence_id).toBe(physicalEvidenceSchema.parse(b.value.evidence).evidence_id);
      expect(ev.normalized_result).toMatchObject({
        signal_status: "ok", frames_decoded: 12, frames_used: 12,
        native_center_crop_px: [128, 96], phase_counts_00_10_01_11: [3, 3, 3, 3],
        conflict_sites: 0, unsampled_sites: 5,
      });
      const phases = [[0, 0], [0.5, 0], [0.5, 0.5], [0, 0.5]] as const;
      if (!Array.isArray(ev.raw_series)) throw new Error("Missing frame shifts");
      expect(ev.raw_series).toHaveLength(12);
      for (const [i, row] of ev.raw_series.entries()) {
        const [dx, dy] = phases[i % 4]!;
        const base = [0, -1, 1][Math.floor(i / 4)]!;
        expect(row.dx_px).toBeCloseTo(base + dx, 1);
        expect(row.dy_px).toBeCloseTo(-base + dy, 1);
      }
      const peak = ev.measurements[0];
      expect(peak?.unit).toBe("px");
      expect(peak?.value).toBeCloseTo(Math.hypot(1, 1.5), 1);
      if (!peak?.visual_proof_path) throw new Error("Missing burst proof");
      // Measure the reconstructed samples, not just the shift estimates. The fine
      // grating at 0.625 cycles/input pixel aliases in any individual frame.
      const luma = execFileSync(process.env.REAL_FFMPEG_COMMAND ?? "ffmpeg", [
        "-v", "error", "-i", peak.visual_proof_path, "-vf", "crop=256:192:0:16",
        "-frames:v", "1", "-pix_fmt", "gray", "-f", "rawvideo", "pipe:1",
      ]);
      expect(luma.length).toBe(256 * 192);
      let error = 0;
      for (let j = 6; j < 186; j++) {
        for (let i = 6; i < 250; i++) {
          const x = i / 2, y = j / 2;
          const truth = 126 + 34 * Math.sin(0.69 * x + 0.13 * y)
            + 29 * Math.cos(0.87 * y - 0.21 * x) + 17 * Math.sin(0.35 * x - 0.43 * y)
            + 20 * Math.cos(1.25 * Math.PI * x);
          error += Math.abs(luma[j * 256 + i]! - truth);
        }
      }
      expect(error / (244 * 180)).toBeLessThan(3);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 30_000);

  it("counts each decoded sample once and marks a moving patch as unknown", async () => {
    const root = mkdtempSync(join(tmpdir(), "real-burst-support-"));
    try {
      const session = new PhysicalSession();
      const ffmpeg = process.env.REAL_FFMPEG_COMMAND ?? "ffmpeg";
      const frameSize = 128 * 96;
      const frames = execFileSync(ffmpeg, [
        "-v", "error", "-i", resolve(EXAMPLES_DIR, "shifted_burst_120fps.mp4"),
        "-vsync", "0", "-pix_fmt", "gray", "-f", "rawvideo", "pipe:1",
      ]);
      const run = async (name: string, samples: Buffer) => {
        const path = join(root, name + ".mp4");
        execFileSync(ffmpeg, [
          "-v", "error", "-f", "rawvideo", "-pix_fmt", "gray", "-s", "128x96", "-r", "240",
          "-i", "pipe:0", "-c:v", "libx264", "-crf", "0", "-pix_fmt", "yuv420p", path,
        ], { input: samples });
        const res = await session.executeTool("align_burst_superres", {
          path, intended_context: "accessibility_or_own_media", output_dir: root, detail: "complete",
        });
        if (!res.ok) throw new Error("Failed to analyze " + name);
        return physicalEvidenceSchema.parse(res.value.evidence);
      };
      const first = frames.subarray(0, 4 * frameSize);
      const replay = await run("loop", Buffer.concat([first, first, first]));
      expect(replay.normalized_result).toMatchObject({
        signal_status: "insufficient_signal", frames_used: 4, frames_decoded: 12,
      });
      expect(replay.raw_series).toContainEqual({ frame: 4, accepted: false, reason: "repeated_samples" });

      // A transient bright patch must not be averaged into the static background.
      for (let y = 10; y < 20; y++) frames.fill(255, y * 128 + 8, y * 128 + 18);
      const motion = await run("patch", frames);
      expect(motion.normalized_result).toMatchObject({ signal_status: "ok", fps: 240 });
      expect(motion.normalized_result.conflict_sites).toBeGreaterThan(100);
      const path = motion.measurements[0]?.visual_proof_path;
      if (!path) throw new Error("Missing support map");
      const pixel = execFileSync(ffmpeg, [
        "-v", "error", "-i", path, "-vf", "crop=1:1:24:46",
        "-frames:v", "1", "-pix_fmt", "rgb24", "-f", "rawvideo", "pipe:1",
      ]);
      expect([...pixel]).toEqual([247, 58, 133]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 30_000);

  it("withholds a reconstruction for static, short and retimed bursts", async () => {
    const root = mkdtempSync(join(tmpdir(), "real-burst-weak-"));
    try {
      const session = new PhysicalSession();
      const original = resolve(EXAMPLES_DIR, "shifted_burst_120fps.mp4");
      for (const [name, filter, n] of [
        ["still", "select=eq(n\\,0),loop=loop=11:size=1:start=0", "12"],
        ["short", "null", "5"],
        ["retimed", "setpts=4*PTS,fps=30", "12"],
      ] as const) {
        const path = join(root, name + ".mp4");
        execFileSync(process.env.REAL_FFMPEG_COMMAND ?? "ffmpeg", [
          "-v", "error", "-i", original, "-vf", filter, "-frames:v", n, "-pix_fmt", "yuv420p", path,
        ]);
        const res = await session.executeTool("align_burst_superres", {
          path, output_dir: root, intended_context: "accessibility_or_own_media",
        });
        if (!res.ok) throw new Error("Failed to check " + name);
        expect(res.value.evidence).toMatchObject({
          normalized_result: { signal_status: "insufficient_signal" },
          measurements: [], unknowns: [expect.any(String)],
        });
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 30_000);

  it("extracts lip/jaw viseme syllables from silent speech video", async () => {
    const session = new PhysicalSession();
    const res = await session.executeTool("analyze_lip_kinematics", {
      path: resolve(EXAMPLES_DIR, "silent_lip_visemes.mp4"),
      intended_context: "accessibility_or_own_media",
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      const norm = (res.value.evidence as Record<string, unknown>)
        .normalized_result as Record<string, unknown>;
      expect(Number(norm.estimated_syllable_count)).toBeGreaterThanOrEqual(3);
      expect(Array.isArray(norm.compressed_viseme_sequence)).toBe(true);
    }
  });

  it("formats side-lit portrait into compliant 1-inch blue AND US Visa white ID photos", async () => {
    const session = new PhysicalSession();
    const cn = await session.executeTool("format_id_photo", {
      path: resolve(EXAMPLES_DIR, "casual_selfie_portrait.png"),
      standard: "cn_1inch",
      background_color: "blue",
      relight_face: true,
    });
    expect(cn.ok).toBe(true);
    if (cn.ok) {
      const norm = (cn.value.evidence as Record<string, unknown>)
        .normalized_result as Record<string, unknown>;
      expect(norm.dimensions_px).toEqual([295, 413]);
      expect(Number(norm.observed_lighting_asymmetry_pct)).toBeGreaterThan(3);
    }

    const us = await session.executeTool("format_id_photo", {
      path: resolve(EXAMPLES_DIR, "casual_selfie_portrait.png"),
      standard: "us_visa",
      background_color: "white",
      relight_face: true,
    });
    expect(us.ok).toBe(true);
    if (us.ok) {
      const norm = (us.value.evidence as Record<string, unknown>)
        .normalized_result as Record<string, unknown>;
      expect(norm.dimensions_px).toEqual([600, 600]);
    }
  });

  it("detects and inpaints film scratches and restores/colorizes a vintage B&W photo", async () => {
    const session = new PhysicalSession();
    const res = await session.executeTool("restore_bw_photo", {
      path: resolve(EXAMPLES_DIR, "vintage_bw_scratched.png"),
      colorize: true,
      inpaint_scratches: true,
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      const norm = (res.value.evidence as Record<string, unknown>)
        .normalized_result as Record<string, unknown>;
      expect(Number(norm.scratch_and_dust_pixels_repaired)).toBeGreaterThan(200);
      expect(norm.colorized).toBe(true);
    }
  });

  it("generates scannable Terminal Unicode & Cyan SVG QR codes + local SAN TLS cert", async () => {
    const asciiQr = await renderTerminalQr("https://192.168.1.10:8788/?token=abc");
    const svgQr = await renderCyanQrSvg("https://192.168.1.10:8788/?token=abc");
    expect(asciiQr.length).toBeGreaterThan(100);
    expect(svgQr).toContain("<svg");
    const cert = ensureLocalLanTlsCert("127.0.0.1");
    expect(cert).not.toBeNull();
    expect(cert?.cert).toContain("BEGIN CERTIFICATE");
  });

  it("serves REAL Studio PWA over HTTP, enforces artifact sandbox & WS token auth, and sniffs JPEG magic bytes", async () => {
    const tmpRoot = mkdtempSync(join(tmpdir(), "real-gw-"));
    const session = new PhysicalSession(undefined, new PhonePairGateway(tmpRoot));
    const started = await session.pairGateway.start(0, { tls: false });
    try {
      expect(started.running).toBe(true);
      const token = new URL(started.pairUrl!).searchParams.get("token")!;
      const base = `http://127.0.0.1:${String(started.port)}`;

      const studioHtml = await fetch(`${base}/studio?token=${token}`).then((r) =>
        r.text(),
      );
      expect(studioHtml).toContain(`REAL // STUDIO v${REAL_VERSION}`);

      const sessionApi = (await fetch(`${base}/api/session?token=${token}`).then((r) =>
        r.json(),
      )) as Record<string, unknown>;
      expect(sessionApi.ok).toBe(true);
      expect(sessionApi.version).toBe(REAL_VERSION);

      // Sandbox traversal protection
      const traversal = await fetch(
        `${base}/api/artifact?path=${encodeURIComponent("/etc/passwd")}&token=${token}`,
      );
      expect(traversal.status).toBe(404);

      // WebSocket auth: invalid token must close with 1008
      const badWsCode = await new Promise<number>((res) => {
        const ws = new WebSocket(`ws://127.0.0.1:${String(started.port)}/ws?token=wrong`);
        ws.on("close", (code) => res(code));
      });
      expect(badWsCode).toBe(1008);

      // Valid WebSocket receives paired handshake
      const goodMsg = await new Promise<Record<string, unknown>>((res, rej) => {
        const ws = new WebSocket(
          `ws://127.0.0.1:${String(started.port)}/ws?token=${token}`,
        );
        ws.on("message", (data) => {
          ws.close();
          res(JSON.parse(String(data)) as Record<string, unknown>);
        });
        ws.on("error", rej);
      });
      expect(goodMsg.type).toBe("paired");
      expect(goodMsg.server).toBe(`rea-life/${REAL_VERSION}`);

      // JPEG magic-byte sniffing on /api/upload-bundle
      const fakeJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
      const uploadResp = (await fetch(`${base}/api/upload-bundle?token=${token}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          device_model: "iPhone 17 Pro Test",
          image_base64: fakeJpeg.toString("base64"),
          imu_samples: [{ t_ms: 0, ax: 0, ay: -9.8, az: 0, gx: 0, gy: 0, gz: 0 }],
        }),
      }).then((r) => r.json())) as { ok: boolean; bundle_path: string };
      expect(uploadResp.ok).toBe(true);
      expect(existsSync(join(uploadResp.bundle_path, "frame.jpg"))).toBe(true);
      rmSync(uploadResp.bundle_path, { recursive: true, force: true });
    } finally {
      await session.pairGateway.stop();
      rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it("starts local auto-HTTPS TLS gateway and responds on /health", async () => {
    const session = new PhysicalSession();
    const started = await session.pairGateway.start(0, { tls: true });
    try {
      expect(started.protocol).toBe("https");
      const body = await new Promise<string>((res, rej) => {
        const req = https.get(
          `https://127.0.0.1:${String(started.port)}/health`,
          { rejectUnauthorized: false },
          (resp) => {
            let out = "";
            resp.on("data", (d) => (out += String(d)));
            resp.on("end", () => res(out));
          },
        );
        req.on("error", rej);
      });
      const parsed = JSON.parse(body) as { ok: boolean; protocol: string };
      expect(parsed.ok).toBe(true);
      expect(parsed.protocol).toBe("https");
    } finally {
      await session.pairGateway.stop();
    }
  });

  it("serves stateful Streamable HTTP MCP (initialize -> listTools -> discover_tools -> callTool)", async () => {
    const server = await startStreamableHttpMcpServer({ port: 0 });
    const client = new Client(
      { name: "real-http-test-client", version: REAL_VERSION },
      { capabilities: {} },
    );
    const transport = new StreamableHTTPClientTransport(new URL(server.mcpUrl));
    try {
      const health = (await fetch(server.healthUrl).then((r) => r.json())) as {
        ok: boolean;
        total_tools: number;
      };
      expect(health.ok).toBe(true);
      expect(health.total_tools).toBe(23);

      await client.connect(transport);
      const hotList = await client.listTools();
      expect(hotList.tools.length).toBe(7);

      const disc = await client.callTool({
        name: "discover_tools",
        arguments: { query: "solar blinds", load: true },
      });
      expect(disc.isError).not.toBe(true);

      const afterList = await client.listTools();
      expect(afterList.tools.some((t) => t.name === "solve_room_solar_blinds")).toBe(
        true,
      );

      const solved = await client.callTool({
        name: "solve_room_solar_blinds",
        arguments: { latitude: 37.77, hour_local: 13.0, month: 12, day: 21 },
      });
      expect(solved.isError).not.toBe(true);
      const text = (solved.content as Array<{ text: string }>)[0]!.text;
      expect(text).toContain("recommended_blind_drop_cm");
    } finally {
      await transport.close().catch(() => undefined);
      await server.close();
    }
  });

  it("writes additive MCP setup registrations with backups into an isolated HOME", () => {
    const fakeHome = mkdtempSync(join(tmpdir(), "real-home-"));
    try {
      const existingClaude = join(fakeHome, ".claude.json");
      writeFileSync(
        existingClaude,
        JSON.stringify({ mcpServers: { existing: { command: "echo", args: [] } } }),
        "utf8",
      );
      const plan = buildSetupPlan(["claude", "codex"], fakeHome);
      expect(plan.length).toBe(2);
      expect(plan[0]!.backupPath).toBe(`${existingClaude}.real-backup`);
      const applied = applySetupPlan(plan);
      expect(applied.every((a) => a.updated)).toBe(true);
      expect(existsSync(`${existingClaude}.real-backup`)).toBe(true);
      const updated = JSON.parse(readFileSync(existingClaude, "utf8")) as {
        mcpServers: Record<string, unknown>;
      };
      expect(updated.mcpServers.existing).toBeDefined();
      expect(updated.mcpServers["rea-life"]).toBeDefined();
    } finally {
      rmSync(fakeHome, { recursive: true, force: true });
    }
  });

  it("negotiates Accept: text/markdown vs text/html cleanly in website/worker.mjs", async () => {
    const workerMod = (await import("../website/worker.mjs")) as {
      default: {
        fetch: (
          req: Request,
          env: { ASSETS: { fetch: (r: Request) => Promise<Response> } },
        ) => Promise<Response>;
      };
    };
    const mockAssets = {
      fetch: async (req: Request) => {
        const p = new URL(req.url).pathname;
        if (p === "/index.md") {
          return new Response(
            readFileSync(resolve(REPO_ROOT, "website/public/index.md"), "utf8"),
            { status: 200, headers: { "Content-Type": "text/plain" } },
          );
        }
        return new Response(
          readFileSync(resolve(REPO_ROOT, "website/public/index.html"), "utf8"),
          { status: 200, headers: { "Content-Type": "text/html" } },
        );
      },
    };

    const mdRes = await workerMod.default.fetch(
      new Request("https://example.invalid/", {
        headers: { Accept: "text/markdown, text/html;q=0.5" },
      }),
      { ASSETS: mockAssets },
    );
    expect(mdRes.headers.get("Content-Type")).toContain("text/markdown");
    expect(mdRes.headers.get("Vary")).toBe("Accept");
    expect(await mdRes.text()).toContain("analyze_lip_kinematics");

    const htmlRes = await workerMod.default.fetch(
      new Request("https://example.invalid/", {
        headers: { Accept: "text/html" },
      }),
      { ASSETS: mockAssets },
    );
    expect(htmlRes.headers.get("Link")).toContain('type="text/markdown"');
  });

  it("supports CLI --version, catalog --json, and help <command>", () => {
    const ver = execFileSync(process.execPath, [REAL_BIN, "--version"], {
      encoding: "utf8",
    }).trim();
    expect(ver).toBe(`rea-life v${REAL_VERSION}`);

    const cat = JSON.parse(
      execFileSync(process.execPath, [REAL_BIN, "catalog", "--json"], {
        encoding: "utf8",
      }),
    ) as { total_tools: number; version: string };
    expect(cat.version).toBe(REAL_VERSION);
    expect(cat.total_tools).toBe(23);

    const help = execFileSync(
      process.execPath,
      [REAL_BIN, "help", "format-id-photo"],
      { encoding: "utf8" },
    );
    expect(help).toContain("Studio ID & Passport Photo");
  });

  it("[QA regression] blocks symlink escapes from /api/artifact sandbox", async () => {
    const captureRoot = mkdtempSync(join(tmpdir(), "real-sym-"));
    const outside = mkdtempSync(join(tmpdir(), "real-outside-"));
    const secret = join(outside, "secret.txt");
    writeFileSync(secret, "SYMLINK_LEAK_CANARY", "utf8");
    symlinkSync(secret, join(captureRoot, "evil_link.png"));
    const gw = new PhonePairGateway(captureRoot);
    const st = await gw.start(0, { tls: false });
    try {
      const token = new URL(st.pairUrl!).searchParams.get("token")!;
      const resp = await fetch(
        `http://127.0.0.1:${String(st.port)}/api/artifact?path=${encodeURIComponent(join(captureRoot, "evil_link.png"))}&token=${token}`,
      );
      expect(resp.status).toBe(404);
      expect(await resp.text()).not.toContain("SYMLINK_LEAK_CANARY");
      // Host-header spoofing direction is covered by the "[QA-2 HIGH]" remote-address test below.
    } finally {
      await gw.stop();
      rmSync(captureRoot, { recursive: true, force: true });
      rmSync(outside, { recursive: true, force: true });
    }
  });

  it("[QA regression] rejects .real manifests whose stream paths escape the bundle directory", async () => {
    const root = mkdtempSync(join(tmpdir(), "real-evil-"));
    try {
      const bundle = join(root, "evil_bundle.real");
      mkdirSync(bundle);
      writeFileSync(join(root, "outside.png"), readFileSync(resolve(EXAMPLES_DIR, "pwm_480hz_screen.png")));
      writeFileSync(
        join(bundle, "manifest.json"),
        JSON.stringify({
          format: "rea-life.bundle/v1",
          bundle_id: "evil",
          created_at: "2026-12-17T00:00:00Z",
          device: { model: "x", platform: "unknown" },
          streams: { image_file: "../outside.png" },
        }),
        "utf8",
      );
      const session = new PhysicalSession();
      const res = await session.executeTool("open_capture", { path: bundle });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.code).toBe("target_malformed");
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("[QA regression] rejects unknown CLI flags instead of silently ignoring them", () => {
    let code = 0;
    let stderr = "";
    try {
      execFileSync(
        process.execPath,
        [REAL_BIN, "unwarp-document", resolve(EXAMPLES_DIR, "tilted_doc_quad.png"), "--corners", "{broken"],
        { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
      );
    } catch (cause) {
      const e = cause as { status: number; stderr: string };
      code = e.status;
      stderr = e.stderr;
    }
    expect(code).toBe(1);
    expect(stderr).toContain("invalid_cli_arguments");
    expect(stderr).toContain("--corners");
  });

  it("[QA regression] ships a clean npm tarball with zero __pycache__/.pyc/session artifacts", () => {
    const out = execFileSync("npm", ["pack", "--dry-run", "--json"], {
      cwd: REPO_ROOT,
      encoding: "utf8",
    });
    const files = (JSON.parse(out) as Array<{ files: Array<{ path: string }> }>)[0]!.files.map(
      (f) => f.path,
    );
    expect(files).toContain("dist/main.js");
    expect(files).toContain("bridge/engine.py");
    expect(files.filter((p) => /__pycache__|\.pyc$|\.real-sessions|\.real-captures|\.real-tls/.test(p))).toEqual([]);
  });

  it("[QA-2 HIGH] gateway grants tokenless access only to real loopback peers, never via spoofed Host header", async () => {
    expect(isLoopbackAddress("127.0.0.1")).toBe(true);
    expect(isLoopbackAddress("::1")).toBe(true);
    expect(isLoopbackAddress("::ffff:127.0.0.1")).toBe(true);
    expect(isLoopbackAddress("198.51.100.42")).toBe(false);
    expect(isLoopbackAddress("::ffff:198.51.100.42")).toBe(false);
    expect(isLoopbackAddress(undefined)).toBe(false);

    const captureRoot = mkdtempSync(join(tmpdir(), "real-auth-"));
    const gw = new PhonePairGateway(captureRoot);
    const st = await gw.start(0, { tls: false });
    const rawGet = (host: string, hostHeader: string, path: string) =>
      new Promise<{ status: number; body: string }>((res, rej) => {
        const r = http.request(
          { host, port: st.port!, path, method: "GET", headers: { Host: hostHeader } },
          (resp) => {
            let body = "";
            resp.on("data", (d) => (body += String(d)));
            resp.on("end", () => res({ status: resp.statusCode ?? 0, body }));
          },
        );
        r.on("error", rej);
        r.end();
      });
    try {
      // Loopback peers no longer get a tokenless pass either (blocks CSRF / DNS rebinding from local web pages).
      expect((await rawGet("127.0.0.1", `127.0.0.1:${String(st.port)}`, "/api/tools")).status).toBe(403);
      const token = new URL(st.pairUrl!).searchParams.get("token")!;
      expect(
        (await rawGet("127.0.0.1", `127.0.0.1:${String(st.port)}`, `/api/tools?token=${token}`)).status,
      ).toBe(200);
      if (st.lanIp !== "127.0.0.1") {
        // Non-loopback peer spoofing a loopback Host header must be refused and must not see the token.
        for (const spoof of ["127.0.0.1:1", "localhost:9"]) {
          const r = await rawGet(st.lanIp, spoof, "/api/qr");
          expect(r.status).toBe(403);
          expect(r.body).not.toContain("token=");
        }
      }
    } finally {
      await gw.stop();
      rmSync(captureRoot, { recursive: true, force: true });
    }
  });

  it("[QA-2] HTTP MCP rejects DNS-rebinding Host/Origin and reaps abandoned sessions", async () => {
    const server = await startStreamableHttpMcpServer({
      port: 0,
      idleTimeoutMs: 150,
      sweepIntervalMs: 40,
    });
    try {
      const initBody = JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-06-18",
          capabilities: {},
          clientInfo: { name: "evil", version: "1" },
        },
      });
      const rawPost = (headers: Record<string, string>) =>
        new Promise<number>((res, rej) => {
          const r = http.request(
            {
              host: "127.0.0.1",
              port: server.port,
              path: "/mcp",
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Accept: "application/json, text/event-stream",
                ...headers,
              },
            },
            (resp) => {
              resp.resume();
              res(resp.statusCode ?? 0);
            },
          );
          r.on("error", rej);
          r.end(initBody);
        });
      expect(await rawPost({ Host: "evil.attacker.example:80" })).toBe(403);
      expect(
        await rawPost({ Host: `127.0.0.1:${String(server.port)}`, Origin: "http://evil.attacker.example" }),
      ).toBe(403);

      // Abandoned client (close without DELETE) must be reaped by the idle sweeper.
      const client = new Client({ name: "abandon", version: REAL_VERSION }, { capabilities: {} });
      await client.connect(new StreamableHTTPClientTransport(new URL(server.mcpUrl)));
      const during = (await fetch(server.healthUrl).then((r) => r.json())) as { active_sessions: number };
      expect(during.active_sessions).toBe(1);
      await client.close();
      await new Promise((r) => setTimeout(r, 450));
      const after = (await fetch(server.healthUrl).then((r) => r.json())) as { active_sessions: number };
      expect(after.active_sessions).toBe(0);
    } finally {
      await server.close();
    }
  });

  it("[QA-2] rejects FIFO, hard-linked, absolute and non-existent escaping .real stream paths", async () => {
    const root = mkdtempSync(join(tmpdir(), "real-evil2-"));
    const writeBundle = (name: string, streams: Record<string, string>) => {
      const dir = join(root, name);
      mkdirSync(dir, { recursive: true });
      writeFileSync(
        join(dir, "manifest.json"),
        JSON.stringify({
          format: "rea-life.bundle/v1",
          bundle_id: name,
          created_at: "2026-12-17T00:00:00Z",
          device: { model: "x", platform: "unknown" },
          streams,
        }),
        "utf8",
      );
      return dir;
    };
    try {
      writeFileSync(join(root, "outside.png"), "x");
      const cases: string[] = [
        writeBundle("missing_escape.real", { audio_file: "sub/../../does_not_exist.wav" }),
        writeBundle("absolute_missing.real", { video_file: "/nonexistent/evil.mp4" }),
        writeBundle("dot.real", { image_file: "." }),
      ];
      const hard = writeBundle("hardlink.real", { image_file: "frame.png" });
      linkSync(join(root, "outside.png"), join(hard, "frame.png"));
      cases.push(hard);
      if (process.platform !== "win32") {
        const fifo = writeBundle("fifo.real", { image_file: "pipe.png" });
        execFileSync("mkfifo", [join(fifo, "pipe.png")]);
        cases.push(fifo);
      }
      const session = new PhysicalSession();
      for (const bundle of cases) {
        const res = await Promise.race([
          session.executeTool("open_capture", { path: bundle }),
          new Promise<"timeout">((r) => setTimeout(() => r("timeout"), 5000)),
        ]);
        expect(res, bundle).not.toBe("timeout");
        if (res !== "timeout") {
          expect(res.ok, bundle).toBe(false);
          if (!res.ok) expect(res.error.code, bundle).toBe("target_malformed");
        }
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("[QA-2] CLI rejects extra positionals, single-dash junk, __proto__ flags, path conflicts and inverted riffle windows", () => {
    const runFail = (args: string[]) => {
      try {
        execFileSync(process.execPath, [REAL_BIN, ...args], {
          encoding: "utf8",
          stdio: ["ignore", "pipe", "pipe"],
        });
        return { code: 0, stderr: "" };
      } catch (cause) {
        const e = cause as { status: number; stderr: string };
        return { code: e.status, stderr: e.stderr };
      }
    };
    const img = resolve(EXAMPLES_DIR, "casual_selfie_portrait.png");
    for (const args of [
      ["format-id-photo", img, "extra_positional"],
      ["format-id-photo", img, "-x"],
      ["format-id-photo", img, "--__proto__", "x"],
      ["format-id-photo", img, "--path", "/etc/passwd"],
      ["analyze-card-riffle", resolve(EXAMPLES_DIR, "card_riffle_demo.mp4"), "--riffle-window-sec", "[2.8,2.0]"],
    ]) {
      const r = runFail(args);
      expect(r.code, args.join(" ")).toBe(1);
      expect(r.stderr, args.join(" ")).toContain("invalid_cli_arguments");
    }
  });

  it("[QA-3 HIGH] gateway blocks DNS rebinding, cross-site POSTs, non-JSON bodies, sandbox escapes and lifecycle tools", async () => {
    const captureRoot = mkdtempSync(join(tmpdir(), "real-csrf-"));
    const privateDir = mkdtempSync(join(tmpdir(), "real-private-"));
    writeFileSync(join(privateDir, "my_face.png"), readFileSync(resolve(EXAMPLES_DIR, "casual_selfie_portrait.png")));
    const session = new PhysicalSession(undefined, new PhonePairGateway(captureRoot));
    const st = await session.pairGateway.start(0, { tls: false });
    const token = new URL(st.pairUrl!).searchParams.get("token")!;
    const raw = (opts: {
      method: string;
      path: string;
      headers?: Record<string, string>;
      body?: string;
    }) =>
      new Promise<{ status: number; body: string }>((res, rej) => {
        const r = http.request(
          {
            host: "127.0.0.1",
            port: st.port!,
            path: opts.path,
            method: opts.method,
            headers: { Host: `127.0.0.1:${String(st.port)}`, ...(opts.headers ?? {}) },
          },
          (resp) => {
            let body = "";
            resp.on("data", (d) => (body += String(d)));
            resp.on("end", () => res({ status: resp.statusCode ?? 0, body }));
          },
        );
        r.on("error", rej);
        r.end(opts.body);
      });
    const json = { "Content-Type": "application/json" };
    const analyze = (args: Record<string, unknown>, tool = "format_id_photo", headers: Record<string, string> = json) =>
      raw({
        method: "POST",
        path: `/api/analyze?token=${token}`,
        headers,
        body: JSON.stringify({ tool, arguments: args }),
      });
    try {
      // DNS rebinding: attacker hostname in Host is refused even WITH a valid token, and the token never leaks.
      const rebind = await raw({ method: "GET", path: `/api/qr?token=${token}`, headers: { Host: "evil.example:80" } });
      expect(rebind.status).toBe(403);
      expect(rebind.body).not.toContain(token);
      // Cross-site Origin and same-host-different-port Origin are refused.
      for (const origin of ["https://evil.example", "http://localhost:3000"]) {
        expect((await analyze({ path: resolve(EXAMPLES_DIR, "casual_selfie_portrait.png") }, "format_id_photo", { ...json, Origin: origin })).status).toBe(403);
      }
      // CORS "simple request" bodies (text/plain) are refused before parsing.
      expect((await analyze({}, "format_id_photo", { "Content-Type": "text/plain" })).status).toBe(415);
      // Files outside the sandbox are refused with an identical response whether they exist or not.
      const outsideExisting = await analyze({ path: join(privateDir, "my_face.png") });
      const outsideMissing = await analyze({ path: join(privateDir, "nope.png") });
      expect(outsideExisting.status).toBe(403);
      expect(outsideMissing.status).toBe(403);
      expect(outsideExisting.body).toBe(outsideMissing.body);
      expect(outsideExisting.body).not.toContain("ev_");
      // Session lifecycle / file-export tools cannot be driven from the Studio endpoint.
      expect((await analyze({ snapshot_path: join(privateDir, "x.json") }, "close_capture")).status).toBe(403);
      expect(existsSync(join(privateDir, "x.json"))).toBe(false);
      // Same-origin legit Studio call on a bundled example still works.
      const ok = await analyze(
        { path: resolve(EXAMPLES_DIR, "casual_selfie_portrait.png") },
        "format_id_photo",
        { ...json, Origin: `http://127.0.0.1:${String(st.port)}` },
      );
      expect(ok.status).toBe(200);
      expect(ok.body).toContain("ev_");
      // WebSocket with evil Origin is closed even with a valid token.
      const wsCode = await new Promise<number>((res) => {
        const ws = new WebSocket(`ws://127.0.0.1:${String(st.port)}/ws?token=${token}`, {
          headers: { Origin: "https://evil.example" },
        });
        ws.on("close", (code) => res(code));
        ws.on("error", () => undefined);
      });
      expect(wsCode).toBe(1008);
    } finally {
      await session.pairGateway.stop();
      rmSync(captureRoot, { recursive: true, force: true });
      rmSync(privateDir, { recursive: true, force: true });
    }
  });

  it("[QA-3] manifest.json is hardened: FIFO, symlink and hard-link manifests fail fast without leaking bytes or key names", async () => {
    const root = mkdtempSync(join(tmpdir(), "real-mani-"));
    try {
      const secret = join(root, "secret.txt");
      writeFileSync(secret, "root:x:0:0:CANARY_BYTES", "utf8");
      const secretJson = join(root, "secret.json");
      writeFileSync(secretJson, JSON.stringify({ synthetic_canary_field_991: "v" }), "utf8");

      const bundles: string[] = [];
      const symB = join(root, "sym.real");
      mkdirSync(symB);
      symlinkSync(secret, join(symB, "manifest.json"));
      bundles.push(symB);
      const hardB = join(root, "hard.real");
      mkdirSync(hardB);
      linkSync(secretJson, join(hardB, "manifest.json"));
      bundles.push(hardB);
      if (process.platform !== "win32") {
        const fifoB = join(root, "fifo.real");
        mkdirSync(fifoB);
        execFileSync("mkfifo", [join(fifoB, "manifest.json")]);
        bundles.push(fifoB);
      }
      // A regular manifest with garbage / unknown keys must not echo its content either.
      const garbageB = join(root, "garbage.real");
      mkdirSync(garbageB);
      writeFileSync(join(garbageB, "manifest.json"), "root:x:0:0:CANARY_BYTES", "utf8");
      bundles.push(garbageB);
      const keysB = join(root, "keys.real");
      mkdirSync(keysB);
      writeFileSync(join(keysB, "manifest.json"), JSON.stringify({ synthetic_canary_field_991: "v" }), "utf8");
      bundles.push(keysB);
      // Dangling symlink stream pointing outside must be refused (no existence oracle).
      const dangB = join(root, "dangling.real");
      mkdirSync(dangB);
      writeFileSync(
        join(dangB, "manifest.json"),
        JSON.stringify({
          format: "rea-life.bundle/v1",
          bundle_id: "d",
          created_at: "2026-12-17T00:00:00Z",
          device: { model: "x", platform: "unknown" },
          streams: { image_file: "frame.png" },
        }),
        "utf8",
      );
      symlinkSync(join(root, "does_not_exist.png"), join(dangB, "frame.png"));
      bundles.push(dangB);

      const session = new PhysicalSession();
      for (const b of bundles) {
        const res = await Promise.race([
          session.executeTool("open_capture", { path: b }),
          new Promise<"timeout">((r) => setTimeout(() => r("timeout"), 5000)),
        ]);
        expect(res, b).not.toBe("timeout");
        if (res !== "timeout") {
          expect(res.ok, b).toBe(false);
          if (!res.ok) {
            expect(res.error.code, b).toBe("target_malformed");
            const text = JSON.stringify(res.error.project());
            expect(text, b).not.toContain("CANARY");
            expect(text, b).not.toContain("synthetic_canary_field_991");
          }
        }
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("[QA-3] HTTP MCP keeps sessions with in-flight calls alive and refuses cross-port local Origins", async () => {
    const server = await startStreamableHttpMcpServer({ port: 0, idleTimeoutMs: 60, sweepIntervalMs: 15 });
    const client = new Client({ name: "inflight", version: REAL_VERSION }, { capabilities: {} });
    const transport = new StreamableHTTPClientTransport(new URL(server.mcpUrl));
    try {
      const crossPort = await new Promise<number>((res, rej) => {
        const r = http.request(
          {
            host: "127.0.0.1",
            port: server.port,
            path: "/mcp",
            method: "POST",
            headers: {
              Host: `127.0.0.1:${String(server.port)}`,
              Origin: "http://localhost:3000",
              "Content-Type": "application/json",
              Accept: "application/json, text/event-stream",
            },
          },
          (resp) => {
            resp.resume();
            res(resp.statusCode ?? 0);
          },
        );
        r.on("error", rej);
        r.end("{}");
      });
      expect(crossPort).toBe(403);

      await client.connect(transport);
      await client.callTool({ name: "discover_tools", arguments: { names: ["format_id_photo"], load: true } });
      // This solver takes several hundred ms — far longer than the 60 ms idle timeout.
      const solved = await client.callTool(
        {
          name: "format_id_photo",
          arguments: { path: resolve(EXAMPLES_DIR, "casual_selfie_portrait.png"), output_dir: mkdtempSync(join(tmpdir(), "real-if-")) },
        },
        undefined,
        { timeout: 15000 },
      );
      expect(solved.isError).not.toBe(true);
      expect((solved.content as Array<{ text: string }>)[0]!.text).toContain("ev_");
    } finally {
      await transport.close().catch(() => undefined);
      await server.close();
    }
  });

  it("[QA-3] CLI parses -.5 / 1e2 numbers, rejects repeated flags and -v after a command", () => {
    const ok = execFileSync(
      process.execPath,
      [REAL_BIN, "solve-room-solar-blinds", "--latitude", "-.5", "--longitude", "-1e2", "--output-dir", mkdtempSync(join(tmpdir(), "real-num-"))],
      { encoding: "utf8" },
    );
    expect(ok).toContain("ev_");
    for (const args of [
      ["format-id-photo", resolve(EXAMPLES_DIR, "casual_selfie_portrait.png"), "--standard", "us_visa", "--standard", "cn_1inch"],
      ["format-id-photo", resolve(EXAMPLES_DIR, "casual_selfie_portrait.png"), "--background-color", "white", "--background_color", "blue"],
      ["format-id-photo", resolve(EXAMPLES_DIR, "casual_selfie_portrait.png"), "-v"],
    ]) {
      let code = 0;
      try {
        execFileSync(process.execPath, [REAL_BIN, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
      } catch (cause) {
        code = (cause as { status: number }).status;
      }
      expect(code, args.join(" ")).toBe(1);
    }
  });

  it("passes end-to-end production stdio MCP doctor verification with 23 total catalog tools", async () => {
    const report = await runProductionMcpDoctor();
    expect(report.healthy).toBe(true);
    expect(report.catalog_identity.total_tools).toBe(23);
  });

  it("[P0-HONESTY] rejects silence, single-impact audio, flat images, and uniform RGB video without fabricated measurements", async () => {
    const tmp = mkdtempSync(join(tmpdir(), "real-neg-"));
    try {
      const silenceWav = join(tmp, "silence.wav");
      const oneClickWav = join(tmp, "one_impact.wav");
      const flatPng = join(tmp, "flat_gray.png");
      const uniformMp4 = join(tmp, "uniform_rgb.mp4");

      // Generate deterministic negative fixtures via ffmpeg / python stdlib
      execFileSync("python3", [
        "-c",
        `
import math, struct, wave
def write_wav(path, samples, sr=48000):
    with wave.open(path, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr)
        w.writeframes(b"".join(struct.pack("<h", max(-32767, min(32767, int(s*32767)))) for s in samples))
sr = 48000
write_wav(${JSON.stringify(silenceWav)}, [0.0] * (sr * 2), sr)
one = [0.0] * (sr * 2)
for i in range(400):
    one[int(sr * 0.4) + i] = 0.9 * math.exp(-i / 60.0) * math.sin(2 * math.pi * 900 * i / sr)
write_wav(${JSON.stringify(oneClickWav)}, one, sr)
`,
      ]);
      execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "color=c=0x808080:s=320x240:d=0.1", "-frames:v", "1", flatPng]);
      execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "color=c=0x907060:s=160x120:r=24:d=2.0", "-pix_fmt", "yuv420p", uniformMp4]);

      const session = new PhysicalSession();

      const resSilence = await session.executeTool("solve_rigid_body_acoustics", { path: silenceWav, output_dir: tmp });
      expect(resSilence.ok).toBe(true);
      if (resSilence.ok) {
        expect(resSilence.value.evidence.normalized_result.signal_status).toBe("insufficient_signal");
        expect(resSilence.value.evidence.normalized_result.estimated_restitution_coefficient_e).toBeNull();
        expect(resSilence.value.evidence.normalized_result.detected_impacts).toBe(0);
      }

      const resOne = await session.executeTool("solve_rigid_body_acoustics", { path: oneClickWav, output_dir: tmp });
      expect(resOne.ok).toBe(true);
      if (resOne.ok) {
        expect(resOne.value.evidence.normalized_result.estimated_restitution_coefficient_e).toBeNull();
      }

      const resFlat = await session.executeTool("decode_rolling_shutter", { path: flatPng, output_dir: tmp });
      expect(resFlat.ok).toBe(true);
      if (resFlat.ok) {
        expect(resFlat.value.evidence.normalized_result.signal_status).toBe("insufficient_modulation");
        expect(resFlat.value.evidence.normalized_result.dominant_flicker_frequency_hz).toBeNull();
      }

      const resUni = await session.executeTool("measure_rppg_pulse", { path: uniformMp4, output_dir: tmp });
      expect(resUni.ok).toBe(true);
      if (resUni.ok) {
        expect(resUni.value.evidence.normalized_result.signal_status).toBe("insufficient_signal");
        expect(resUni.value.evidence.normalized_result.heart_rate_bpm).toBeNull();
      }
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("[P0-INVARIANCE] yields identical semantic ev_<sha256> across different output directories and exposes 4th bounce prediction", async () => {
    const dirA = mkdtempSync(join(tmpdir(), "real-inv-a-"));
    const dirB = mkdtempSync(join(tmpdir(), "real-inv-b-"));
    try {
      const session = new PhysicalSession();
      const bouncePath = resolve(EXAMPLES_DIR, "bouncing_ball_e075.wav");
      const a = await session.executeTool("solve_rigid_body_acoustics", { path: bouncePath, output_dir: dirA, detail: "complete" });
      const b = await session.executeTool("solve_rigid_body_acoustics", { path: bouncePath, output_dir: dirB, detail: "complete" });
      expect(a.ok && b.ok).toBe(true);
      if (a.ok && b.ok) {
        expect(a.value.evidence.evidence_id).toBe(b.value.evidence.evidence_id);
        expect(verifyEvidenceIntegrity(a.value.evidence)).toBe(true);
        const pred = a.value.evidence.normalized_result.fourth_impact_prediction as Record<string, number>;
        expect(pred).toBeTruthy();
        expect(pred.prediction_error_ms).toBeLessThan(15);
      }
    } finally {
      rmSync(dirA, { recursive: true, force: true });
      rmSync(dirB, { recursive: true, force: true });
    }
  });

  it("[P0-SETUP] writes Codex MCP config to config.toml and refuses to clobber malformed JSON configs", () => {
    const fakeHome = mkdtempSync(join(tmpdir(), "real-home-"));
    try {
      const codexPlan = buildSetupPlan(["codex"], fakeHome);
      expect(codexPlan[0]!.configPath).toBe(join(fakeHome, ".codex", "config.toml"));
      applySetupPlan(codexPlan);
      const toml = readFileSync(codexPlan[0]!.configPath, "utf8");
      expect(toml).toContain("[mcp_servers.rea-life]");
      expect(toml).toContain("scripts/real.mjs");

      const claudeCfg = join(fakeHome, ".claude.json");
      writeFileSync(claudeCfg, "{ broken json", "utf8");
      const claudePlan = buildSetupPlan(["claude"], fakeHome);
      expect(() => applySetupPlan(claudePlan)).toThrow(/Refusing to overwrite invalid JSON/);
      expect(readFileSync(claudeCfg, "utf8")).toBe("{ broken json");
    } finally {
      rmSync(fakeHome, { recursive: true, force: true });
    }
  });
});
