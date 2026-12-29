import { z } from "zod";
import { defineToolContract, type ToolContract } from "./toolContractTypes.js";

const detailOption = z
  .enum(["summary", "complete"])
  .default("summary")
  .describe(
    "Delivery detail: 'summary' fits the 32 KiB agent budget and retains full series in session; 'complete' returns full series within transport bounds.",
  );

const optionalTargetPath = z
  .string()
  .min(1)
  .optional()
  .describe(
    "Path to a .real smartphone sensor bundle, video (.mov/.mp4), audio (.wav), or image (.png/.jpg). Omit to analyze the currently opened session capture.",
  );

export const CAPTURE_SESSION_CONTRACT = defineToolContract({
  name: "capture_session",
  title: "Inspect Active Physical Capture Session",
  description:
    "Report active capture target, paired smartphone camera gateway status, retained Evidence IDs, and available physical solver bridges (ffmpeg, python3).",
  family: "capture",
  hot: true,
  cli: true,
  idempotent: true,
  readOnly: true,
  returnsTargetContent: false,
  inputShape: {},
  schemaFactory: (s) => z.object(s),
  examples: [{ title: "Check current session and phone pairing", input: {} }],
});

export const OPEN_CAPTURE_CONTRACT = defineToolContract({
  name: "open_capture",
  title: "Open & Probe Physical Capture (First-Contact Router)",
  description:
    "Open a .real smartphone sensor bundle, video (.mov/.mp4), audio (.wav), or image (.png/.jpg) as the active session target. Runs first-contact physical probing (FPS, resolution, shutter sharpness, 48kHz audio transients, IMU/LiDAR presence) and ranks recommended physical reverse-engineering tools.",
  family: "capture",
  hot: true,
  cli: true,
  cliPositional: "path",
  idempotent: false,
  readOnly: false,
  returnsTargetContent: false,
  inputShape: {
    path: z
      .string()
      .min(1)
      .describe("Local path to .real bundle directory, video, audio, or image."),
    detail: detailOption,
  },
  schemaFactory: (s) => z.object(s),
  examples: [
    {
      title: "Open a smartphone video and probe sensor quality",
      input: { path: "./examples/pwm_480hz_screen.png" },
    },
  ],
});

export const PAIR_PHONE_CAMERA_CONTRACT = defineToolContract({
  name: "pair_phone_camera",
  title: "Pair Smartphone Camera & Sensor Probe via QR Code",
  description:
    "Start or inspect the local LAN smartphone pairing & REAL Studio gateway (optional auto-HTTPS for iOS Safari getUserMedia + 200Hz IMU). Generates a one-time pairing URL & QR code so any smartphone browser can beam high-FPS camera video, uncompressed 48kHz WAV audio, and 200Hz 6-axis IMU into this session.",
  family: "capture",
  hot: true,
  cli: true,
  idempotent: false,
  readOnly: false,
  returnsTargetContent: false,
  inputShape: {
    action: z
      .enum(["start", "status", "latest_capture", "stop"])
      .default("start")
      .describe("Gateway lifecycle action."),
    port: z
      .number()
      .int()
      .min(1024)
      .max(65535)
      .default(8788)
      .describe("Local LAN HTTP/HTTPS/WebSocket port for smartphone pairing."),
    tls: z
      .boolean()
      .default(false)
      .describe("Enable local auto-generated HTTPS certificate (recommended for live iOS Safari inline camera + IMU)."),
  },
  schemaFactory: (s) => z.object(s),
  examples: [
    {
      title: "Launch HTTPS QR pairing gateway for iPhone/Android camera",
      input: { action: "start", port: 8788, tls: true },
    },
  ],
});

export const CLOSE_CAPTURE_CONTRACT = defineToolContract({
  name: "close_capture",
  title: "Close Active Capture Session",
  description:
    "Close the active physical capture target and optionally export retained Evidence records to a JSON snapshot file.",
  family: "capture",
  hot: true,
  cli: true,
  idempotent: false,
  readOnly: false,
  returnsTargetContent: false,
  inputShape: {
    snapshot_path: z
      .string()
      .optional()
      .describe("Optional file path to export all retained Evidence records before closing."),
  },
  schemaFactory: (s) => z.object(s),
  examples: [{ title: "Close active capture", input: {} }],
});

export const GET_EVIDENCE_BUNDLE_CONTRACT = defineToolContract({
  name: "get_evidence_bundle",
  title: "List or Read Retained Physical Evidence",
  description:
    "List all content-addressed PhysicalEvidence records (`ev_<sha256>`) retained in this session, or fetch one record by evidence_id.",
  family: "capture",
  hot: true,
  cli: true,
  idempotent: true,
  readOnly: true,
  returnsTargetContent: true,
  inputShape: {
    evidence_id: z
      .string()
      .optional()
      .describe("Specific ev_<sha256> identifier to retrieve. Omit to list session inventory."),
    detail: detailOption,
  },
  schemaFactory: (s) => z.object(s),
  examples: [{ title: "List retained evidence summaries", input: { detail: "summary" } }],
});

export const INSPECT_PHYSICAL_VIEW_CONTRACT = defineToolContract({
  name: "inspect_physical_view",
  title: "Page Retained Physical Evidence Series",
  description:
    "Cursor-paginate raw time-series, frame trajectories, acoustic onset arrays, or puzzle adjacency matrices inside a retained PhysicalEvidence record that exceeded the 32 KiB inline agent budget.",
  family: "capture",
  hot: true,
  cli: true,
  idempotent: true,
  readOnly: true,
  returnsTargetContent: true,
  inputShape: {
    evidence_id: z.string().regex(/^ev_[0-9a-f]{64}$/),
    offset: z.number().int().min(0).default(0),
    limit: z.number().int().min(1).max(200).default(50),
  },
  schemaFactory: (s) => z.object(s),
  examples: [
    {
      title: "Page raw acoustic transient peaks",
      input: {
        evidence_id:
          "ev_0000000000000000000000000000000000000000000000000000000000000000",
        offset: 0,
        limit: 50,
      },
    },
  ],
});

export const ANALYZE_CARD_RIFFLE_CONTRACT = defineToolContract({
  name: "analyze_card_riffle",
  title: "3-Panel Card Shuffle Forensics (Protruding Insert + 4x Edge Zoom + 48kHz Burst)",
  description:
    "Track a playing card across spread, cut, and riffle-shuffle phases: detects the protruding inserted card column, counts dark card-edge valleys strictly above vs below insertion, zooms 4x into the cut packet stack to count layers, isolates the contiguous 48kHz riffle burst, and renders a 3-panel Cyan Forensic Dossier HUD PNG.",
  family: "kinematics",
  hot: false,
  cli: true,
  cliPositional: "path",
  idempotent: true,
  readOnly: true,
  returnsTargetContent: true,
  inputShape: {
    path: optionalTargetPath,
    spread_timestamp_sec: z.number().nonnegative().optional(),
    cut_timestamp_sec: z.number().nonnegative().optional(),
    riffle_window_sec: z
      .tuple([z.number().nonnegative(), z.number().nonnegative()])
      .refine(([start, end]) => end > start, {
        message: "riffle_window_sec end must be greater than start",
      })
      .optional(),
    deck_size: z.number().int().min(2).max(200).default(52),
    output_dir: z.string().optional(),
    detail: detailOption,
  },
  schemaFactory: (s) => z.object(s),
  examples: [
    {
      title: "Deduce card position with 3-panel forensic HUD",
      input: {
        path: "./examples/card_riffle_demo.mp4",
        spread_timestamp_sec: 5.8,
        cut_timestamp_sec: 12.0,
        riffle_window_sec: [13.2, 17.4],
      },
    },
  ],
});

export const TRACE_PEN_KINEMATICS_CONTRACT = defineToolContract({
  name: "trace_pen_kinematics",
  title: "Hardware-Free Smart Pen (Off-Camera Handwriting from Pen Barrel & Scratch Audio)",
  description:
    "Turn any ordinary pen into a hardware-free smart pen: tracks upper pen-barrel lever kinematics across video frames and fuses 48kHz pen-on-paper friction audio envelope to segment pen-down vs pen-up strokes and export a reconstructed 2D stroke SVG + HUD trajectory frame.",
  family: "kinematics",
  hot: false,
  cli: true,
  cliPositional: "path",
  idempotent: true,
  readOnly: true,
  returnsTargetContent: true,
  inputShape: {
    path: optionalTargetPath,
    lever_ratio: z.number().positive().default(0.45),
    output_dir: z.string().optional(),
    detail: detailOption,
  },
  schemaFactory: (s) => z.object(s),
  examples: [
    {
      title: "Digitize off-camera desk handwriting from pen barrel video",
      input: { path: "./examples/pen_barrel_writing.mp4" },
    },
  ],
});

export const SOLVE_RIGID_BODY_ACOUSTICS_CONTRACT = defineToolContract({
  name: "solve_rigid_body_acoustics",
  title: "3D Sports VAR & Rigid-Body Bounce Acoustics Solver",
  description:
    "Reverse engineer tabletop rigid-body & sports events (dice cup physics, coin toss, tennis/ping-pong VAR) from 48kHz collision bounce intervals (Δt_i) to compute exact apex heights (1/8 g Δt²), coefficient of restitution (e), and offline physical distributions.",
  family: "acoustics",
  hot: false,
  cli: true,
  cliPositional: "path",
  idempotent: true,
  readOnly: true,
  returnsTargetContent: true,
  inputShape: {
    path: optionalTargetPath,
    scenario: z
      .enum(["dice_cup", "coin_toss", "sports_ball_var"])
      .default("sports_ball_var"),
    gravity_mps2: z.number().positive().default(9.80665),
    output_dir: z.string().optional(),
    detail: detailOption,
  },
  schemaFactory: (s) => z.object(s),
  examples: [
    {
      title: "Reconstruct bounce heights and restitution e from impact audio",
      input: { path: "./examples/bouncing_ball_e075.wav", scenario: "sports_ball_var" },
    },
  ],
});

export const RECONSTRUCT_SHREDDED_DOCUMENT_CONTRACT = defineToolContract({
  name: "reconstruct_shredded_document",
  title: "Shredded & Torn Document Puzzle Solver (Zero-Hallucination Ink 2-Opt)",
  description:
    "Segment scattered paper strips from an overhead smartphone photo, match left/right boundary ink curves and blank outer-margin constraints without hallucinating pixels, solve exact global permutation via multi-start 2-opt TSP, and output the stitched reconstruction PNG.",
  family: "reconstruction",
  hot: false,
  cli: true,
  cliPositional: "path",
  idempotent: true,
  readOnly: true,
  returnsTargetContent: true,
  inputShape: {
    path: optionalTargetPath,
    background: z.enum(["auto", "dark", "light"]).default("auto"),
    output_dir: z.string().optional(),
    detail: detailOption,
  },
  schemaFactory: (s) => z.object(s),
  examples: [
    {
      title: "Reconstruct 5 shuffled shredded receipt strips",
      input: { path: "./examples/shredded_receipt_5strips.png" },
    },
  ],
});

export const UNWARP_DOCUMENT_CONTRACT = defineToolContract({
  name: "unwarp_document",
  title: "8-DOF Projective Homography Document Unwarp & Shadow Flattener",
  description:
    "Detect the 4 corners of a tilted, skewed, or shadowed document/receipt/whiteboard from a smartphone photo, solve the exact 8-DOF Direct Linear Transform projective homography H, bilinearly unwarp to a crisp flat scan, and divide out uneven phone shadows.",
  family: "reconstruction",
  hot: false,
  cli: true,
  cliPositional: "path",
  idempotent: true,
  readOnly: true,
  returnsTargetContent: true,
  inputShape: {
    path: optionalTargetPath,
    enhance_contrast: z.boolean().default(true),
    output_dir: z.string().optional(),
    detail: detailOption,
  },
  schemaFactory: (s) => z.object(s),
  examples: [
    {
      title: "Unwarp a skewed smartphone document photo",
      input: { path: "./examples/tilted_doc_quad.png", enhance_contrast: true },
    },
  ],
});

export const DECODE_ROLLING_SHUTTER_CONTRACT = defineToolContract({
  name: "decode_rolling_shutter",
  title: "30kHz CMOS Rolling-Shutter Optical Oscilloscope (PWM Flicker Decoder)",
  description:
    "Leverage smartphone CMOS row-by-row sequential readout (~14.8ms across rows) to turn a single camera frame into a ~50kHz optical oscilloscope. Measures OLED/LED PWM flicker Hz, modulation depth %, and IEEE Std 1789-2015 eye-strain hazard tier.",
  family: "optics",
  hot: false,
  cli: true,
  cliPositional: "path",
  idempotent: true,
  readOnly: true,
  returnsTargetContent: true,
  inputShape: {
    path: optionalTargetPath,
    sensor_readout_ms: z.number().positive().default(14.8),
    output_dir: z.string().optional(),
    detail: detailOption,
  },
  schemaFactory: (s) => z.object(s),
  examples: [
    {
      title: "Measure 480Hz OLED/LED PWM flicker and eye-strain risk",
      input: { path: "./examples/pwm_480hz_screen.png", sensor_readout_ms: 14.8 },
    },
  ],
});

export const ENHANCE_OPTICAL_FORENSICS_CONTRACT = defineToolContract({
  name: "enhance_optical_forensics",
  title: "Optical Forensics: Richardson-Lucy Motion Deblur & Raking-Light Relief",
  description:
    "Recover unreadable camera shots via two deterministic physical modes: (1) `raking_relief` amplifies faint pen indentations on blank notepads and faded thermal receipts via local high-pass relief shading; (2) `imu_deblur` runs iterative Richardson-Lucy directional PSF deconvolution on motion-blurred text/labels.",
  family: "optics",
  hot: false,
  cli: true,
  cliPositional: "path",
  idempotent: true,
  readOnly: true,
  returnsTargetContent: true,
  inputShape: {
    path: optionalTargetPath,
    mode: z.enum(["raking_relief", "imu_deblur"]).default("raking_relief"),
    blur_length_px: z.number().int().min(3).max(25).default(9),
    iterations: z.number().int().min(3).max(20).default(10),
    output_dir: z.string().optional(),
    detail: detailOption,
  },
  schemaFactory: (s) => z.object(s),
  examples: [
    {
      title: "Reveal faded thermal receipt or notepad pen impression",
      input: { path: "./examples/faded_receipt_relief.png", mode: "raking_relief" },
    },
  ],
});

export const ALIGN_BURST_SUPERRES_CONTRACT = defineToolContract({
  name: "align_burst_superres",
  title: "Align a Handheld Burst on a 2x Sample Grid",
  description:
    "Register 6-12 frames of a static scene at 120 or 240 fps. Returns subpixel shifts, measured coverage, and a luma proof with gaps and conflicts marked. Uses the native center crop (up to 256 px per side). Requires owned or authorized accessibility footage.",
  family: "optics",
  hot: false,
  cli: true,
  cliPositional: "path",
  idempotent: true,
  readOnly: true,
  returnsTargetContent: true,
  inputShape: {
    path: optionalTargetPath,
    intended_context: z.enum(["accessibility_or_own_media", "unauthorized_context"]),
    output_dir: z.string().optional(),
    detail: detailOption,
  },
  schemaFactory: (s) => z.object(s),
  examples: [
    {
      title: "Align a synthetic chart filmed at four subpixel phases",
      input: { path: "./examples/shifted_burst_120fps.mp4", intended_context: "accessibility_or_own_media" },
    },
  ],
});

export const MEASURE_RPPG_PULSE_CONTRACT = defineToolContract({
  name: "measure_rppg_pulse",
  title: "Non-Contact Camera Heart-Rate Radar (POS rPPG Optical Pulse)",
  description:
    "Measure cardiac heart rate (45-180 BPM) contactlessly from smartphone camera video of skin/fingertip using Wang et al. Plane-Orthogonal-to-Skin (POS) hemoglobin absorption projection + zero-padded Radix-2 FFT with SNR quality check.",
  family: "optics",
  hot: false,
  cli: true,
  cliPositional: "path",
  idempotent: true,
  readOnly: true,
  returnsTargetContent: true,
  inputShape: {
    path: optionalTargetPath,
    roi: z.enum(["center", "full"]).default("center"),
    output_dir: z.string().optional(),
    detail: detailOption,
  },
  schemaFactory: (s) => z.object(s),
  examples: [
    {
      title: "Extract 72 BPM contactless optical pulse from camera clip",
      input: { path: "./examples/rppg_72bpm_pulse.mp4" },
    },
  ],
});

export const SOLVE_ROOM_SOLAR_BLINDS_CONTRACT = defineToolContract({
  name: "solve_room_solar_blinds",
  title: "Room LiDAR / Geometry Solar Raycaster (Exact Blinds Drop Height)",
  description:
    "Compute exact NOAA astronomical solar elevation & azimuth and perform 3D window-to-desk projective raycasting to determine exactly how many centimeters to lower window blinds to eliminate desk glare while maximizing outside view—plus full daytime schedule.",
  family: "optics",
  hot: false,
  cli: true,
  idempotent: true,
  readOnly: true,
  returnsTargetContent: false,
  inputShape: {
    latitude: z.number().min(-90).max(90).default(37.7749),
    longitude: z.number().min(-180).max(180).default(-122.4194),
    month: z.number().int().min(1).max(12).default(6),
    day: z.number().int().min(1).max(31).default(21),
    hour_local: z.number().min(0).max(24).default(14.5),
    window_height_cm: z.number().positive().default(180),
    window_sill_cm: z.number().nonnegative().default(85),
    desk_distance_cm: z.number().positive().default(140),
    desk_height_cm: z.number().nonnegative().default(75),
    window_azimuth_deg: z.number().min(0).max(360).default(180),
    output_dir: z.string().optional(),
    detail: detailOption,
  },
  schemaFactory: (s) => z.object(s),
  examples: [
    {
      title: "Calculate exact blind drop height for south-facing San Francisco room",
      input: { latitude: 37.7749, longitude: -122.4194, hour_local: 14.5, window_azimuth_deg: 180 },
    },
  ],
});

export const REVERSE_GUITAR_TAB_CONTRACT = defineToolContract({
  name: "reverse_guitar_tab",
  title: "Guitar Performance Video/Audio to 6-String ASCII Tablature",
  description:
    "Reverse engineer guitar playing from smartphone audio or video: runs windowed 48kHz normalized autocorrelation pitch detection + minimum-shift ergonomic fretboard optimization to generate playable 6-string ASCII guitar tablature and a Cyan Fretboard HUD PNG.",
  family: "acoustics",
  hot: false,
  cli: true,
  cliPositional: "path",
  idempotent: true,
  readOnly: true,
  returnsTargetContent: true,
  inputShape: {
    path: optionalTargetPath,
    hop_ms: z.number().int().min(60).max(400).default(150),
    output_dir: z.string().optional(),
    detail: detailOption,
  },
  schemaFactory: (s) => z.object(s),
  examples: [
    {
      title: "Transcribe guitar riff audio into 6-string ASCII tablature",
      input: { path: "./examples/guitar_riff_a_minor.wav", hop_ms: 120 },
    },
  ],
});

export const ANALYZE_VIBRO_ACOUSTICS_CONTRACT = defineToolContract({
  name: "analyze_vibro_acoustics",
  title: "Acoustic Tap Tomography, Watch Timegrapher & RPM Tricorder",
  description:
    "Everyday acoustic reverse-engineering: analyzes 48kHz audio impulses and harmonic FFT spectra for (1) tap tomography (watermelon ripeness 115-195Hz vs hollow wall tile), (2) mechanical watch escapement BPH & daily drift (s/day), (3) motor/fan RPM tachometer, or (4) single-note guitar pitch candidates.",
  family: "acoustics",
  hot: false,
  cli: true,
  cliPositional: "path",
  idempotent: true,
  readOnly: true,
  returnsTargetContent: true,
  inputShape: {
    path: optionalTargetPath,
    mode: z
      .enum(["tap_tomography", "watch_timegrapher", "rpm_tachometer", "guitar_pitch_tab"])
      .default("tap_tomography"),
    output_dir: z.string().optional(),
    detail: detailOption,
  },
  schemaFactory: (s) => z.object(s),
  examples: [
    {
      title: "Check watermelon ripeness or tile hollowness from tap audio",
      input: { path: "./examples/watermelon_tap_156hz.wav", mode: "tap_tomography" },
    },
  ],
});

export const AUDIT_PRIVACY_EXPOSURE_CONTRACT = defineToolContract({
  name: "audit_privacy_exposure",
  title: "Pre-Publish Media Privacy & Redaction Self-Auditor",
  description:
    "Scan your own video or screenshot before publishing for glossy specular reflections, hand-motion exposure, audible click transients, and low-strength pixelation—exporting an opaque black-masked copy. Strictly for self-owned media review; fails closed on unauthorized scope.",
  family: "privacy",
  hot: false,
  cli: true,
  cliPositional: "path",
  idempotent: true,
  readOnly: true,
  returnsTargetContent: false,
  inputShape: {
    path: optionalTargetPath,
    export_safe_masked: z.boolean().default(true),
    intended_action: z
      .enum(["self_audit", "third_party_restricted"])
      .default("self_audit"),
    output_dir: z.string().optional(),
    detail: detailOption,
  },
  schemaFactory: (s) => z.object(s),
  examples: [
    {
      title: "Audit a screenshot before publishing and export an opaque masked copy",
      input: { path: "./examples/low_blur_redaction_post.png", export_safe_masked: true },
    },
  ],
});

export const ANALYZE_LIP_KINEMATICS_CONTRACT = defineToolContract({
  name: "analyze_lip_kinematics",
  title: "Silent Video Lip & Jaw Viseme Kinematics (Accessibility & Dub-Sync Decoder)",
  description:
    "Extract frame-accurate mouth aperture, lip stretch, and sub-pixel jaw-drop curves from silent broadcasts, archival footage, or your own videos. Segments speech syllables & bilabial closures (P/B/M) and renders an 8-frame magnified viseme contact sheet + aperture oscilloscope HUD for multimodal speech alignment. Fails closed on unauthorized contexts.",
  family: "kinematics",
  hot: false,
  cli: true,
  cliPositional: "path",
  idempotent: true,
  readOnly: true,
  returnsTargetContent: true,
  inputShape: {
    path: optionalTargetPath,
    mouth_roi_norm: z
      .tuple([z.number(), z.number(), z.number(), z.number()])
      .optional()
      .describe("Normalized [x0, y0, x1, y1] ROI around mouth/jaw (default [0.28, 0.45, 0.72, 0.85])."),
    intended_context: z
      .enum(["accessibility_or_own_media", "public_broadcast", "unauthorized_context"])
      .default("accessibility_or_own_media")
      .describe("Fails closed if set to 'unauthorized_context'."),
    output_dir: z.string().optional(),
    detail: detailOption,
  },
  schemaFactory: (s) => z.object(s),
  examples: [
    {
      title: "Extract viseme contact sheet & syllable peaks from silent speech clip",
      input: { path: "./examples/silent_lip_visemes.mp4" },
    },
  ],
});

export const FORMAT_ID_PHOTO_CONTRACT = defineToolContract({
  name: "format_id_photo",
  title: "Studio ID & Passport Photo Reconstructor (Relight + Background Matte + ICAO)",
  description:
    "Turn a casual smartphone selfie into a compliant passport/visa/1-inch/2-inch ID photo: extracts a soft foreground portrait matte, equalizes uneven left/right window side-lighting into studio symmetry, aligns head crown & eye-line to ICAO biometric ratios, and swaps background cleanly (white/blue/red/gray).",
  family: "optics",
  hot: false,
  cli: true,
  cliPositional: "path",
  idempotent: true,
  readOnly: true,
  returnsTargetContent: true,
  inputShape: {
    path: optionalTargetPath,
    standard: z
      .enum(["cn_1inch", "cn_2inch", "us_visa", "eu_passport"])
      .default("cn_1inch"),
    background_color: z
      .enum(["white", "blue", "red", "light_gray"])
      .default("blue"),
    relight_face: z.boolean().default(true),
    output_dir: z.string().optional(),
    detail: detailOption,
  },
  schemaFactory: (s) => z.object(s),
  examples: [
    {
      title: "Format casual selfie into blue-background 1-inch ID photo",
      input: { path: "./examples/casual_selfie_portrait.png", standard: "cn_1inch", background_color: "blue" },
    },
  ],
});

export const RESTORE_BW_PHOTO_CONTRACT = defineToolContract({
  name: "restore_bw_photo",
  title: "Archival B&W Photo Scratch Repair, Silver-Halide Recovery & Colorization",
  description:
    "Restore vintage black-and-white or faded archival photos: detects 1-2px emulsion scratches & dust specks against radius-2 ring medians, inpaints physical damage without blurring faces, recovers silver-halide S-curve tonal dynamic range, and applies spectral luminance-zone colorization priors—rendering a 3-panel Before/Scratch/Restored HUD.",
  family: "reconstruction",
  hot: false,
  cli: true,
  cliPositional: "path",
  idempotent: true,
  readOnly: true,
  returnsTargetContent: true,
  inputShape: {
    path: optionalTargetPath,
    colorize: z.boolean().default(true),
    inpaint_scratches: z.boolean().default(true),
    output_dir: z.string().optional(),
    detail: detailOption,
  },
  schemaFactory: (s) => z.object(s),
  examples: [
    {
      title: "Repair scratches and colorize a vintage B&W photo",
      input: { path: "./examples/vintage_bw_scratched.png", colorize: true, inpaint_scratches: true },
    },
  ],
});

export const ALL_TOOL_CONTRACTS: readonly ToolContract[] = Object.freeze([
  CAPTURE_SESSION_CONTRACT,
  OPEN_CAPTURE_CONTRACT,
  PAIR_PHONE_CAMERA_CONTRACT,
  CLOSE_CAPTURE_CONTRACT,
  GET_EVIDENCE_BUNDLE_CONTRACT,
  INSPECT_PHYSICAL_VIEW_CONTRACT,
  ANALYZE_CARD_RIFFLE_CONTRACT,
  ANALYZE_LIP_KINEMATICS_CONTRACT,
  TRACE_PEN_KINEMATICS_CONTRACT,
  SOLVE_RIGID_BODY_ACOUSTICS_CONTRACT,
  RECONSTRUCT_SHREDDED_DOCUMENT_CONTRACT,
  UNWARP_DOCUMENT_CONTRACT,
  RESTORE_BW_PHOTO_CONTRACT,
  DECODE_ROLLING_SHUTTER_CONTRACT,
  ENHANCE_OPTICAL_FORENSICS_CONTRACT,
  FORMAT_ID_PHOTO_CONTRACT,
  ALIGN_BURST_SUPERRES_CONTRACT,
  MEASURE_RPPG_PULSE_CONTRACT,
  SOLVE_ROOM_SOLAR_BLINDS_CONTRACT,
  REVERSE_GUITAR_TAB_CONTRACT,
  ANALYZE_VIBRO_ACOUSTICS_CONTRACT,
  AUDIT_PRIVACY_EXPOSURE_CONTRACT,
]);

export const TOOL_CONTRACTS_BY_NAME: ReadonlyMap<string, ToolContract> = new Map(
  ALL_TOOL_CONTRACTS.map((c) => [c.name, c]),
);
