import {
  closeSync,
  constants as fsConstants,
  existsSync,
  fstatSync,
  lstatSync,
  openSync,
  readFileSync,
  statSync,
} from "node:fs";
import { basename, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { z } from "zod";
import { digestCanonicalValue, hashFileSha256 } from "./canonicalDigest.js";
import {
  type AnalysisError,
  resourceConstraintError,
  targetFailureError,
} from "./analysisError.js";
import { err, ok, type Result } from "./result.js";

export const MAX_ADMITTED_MEDIA_BYTES = 512 * 1024 * 1024; // 512 MiB admission ceiling
export const MAX_MANIFEST_BYTES = 1024 * 1024; // 1 MiB manifest ceiling

export const cameraIntrinsicsSchema = z.strictObject({
  fx: z.number().positive(),
  fy: z.number().positive(),
  cx: z.number().nonnegative(),
  cy: z.number().nonnegative(),
  rolling_shutter_readout_ms: z.number().positive().default(14.8),
  shutter_exposure_ms: z.number().positive().nullable().default(null),
});

export const realBundleManifestSchema = z.strictObject({
  format: z.literal("rea-life.bundle/v1"),
  bundle_id: z.string().min(1),
  created_at: z.string().min(1),
  device: z.strictObject({
    model: z.string().min(1),
    platform: z.enum(["ios", "android", "web-camera-pair", "desktop", "unknown"]),
    user_agent: z.string().optional(),
  }),
  streams: z.strictObject({
    video_file: z.string().nullable().default(null),
    audio_file: z.string().nullable().default(null),
    image_file: z.string().nullable().default(null),
    imu_ndjson_file: z.string().nullable().default(null),
    depth_dir: z.string().nullable().default(null),
  }),
  camera: cameraIntrinsicsSchema.nullable().default(null),
  notes: z.string().optional(),
});

export type RealBundleManifest = z.infer<typeof realBundleManifestSchema>;

export type CaptureModality =
  | "sensor-bundle"
  | "video-media"
  | "audio-media"
  | "still-image";

export interface AdmittedCaptureTarget {
  readonly kind: "bundle" | "file";
  readonly sha256: string;
  readonly format: string;
  readonly modality: CaptureModality;
  readonly name: string;
  readonly resolvedPath: string;
  readonly callerPath: string;
  readonly sizeBytes: number;
  readonly primaryVideoPath: string | null;
  readonly primaryAudioPath: string | null;
  readonly primaryImagePath: string | null;
  readonly imuPath: string | null;
  readonly depthDirPath: string | null;
  readonly manifest: RealBundleManifest | null;
}

const VIDEO_EXTS = new Set([".mov", ".mp4", ".m4v", ".webm", ".mkv", ".avi"]);
const AUDIO_EXTS = new Set([".wav", ".flac", ".mp3", ".m4a", ".aac", ".ogg"]);
const IMAGE_EXTS = new Set([".png", ".jpg", ".jpeg", ".webp", ".bmp", ".tiff"]);

export const admitCaptureTarget = async (
  operation: string,
  callerPath: string,
): Promise<Result<AdmittedCaptureTarget, AnalysisError>> => {
  const resolvedPath = resolve(callerPath);
  if (!existsSync(resolvedPath)) {
    return err(
      targetFailureError(
        operation,
        "not_found",
        callerPath,
        "Target file or .real bundle directory does not exist.",
        "Pass an existing .real capture bundle path, video (.mov/.mp4), audio (.wav), or image (.png/.jpg), or run `real pair` to capture directly from your smartphone camera.",
      ),
    );
  }

  const stats = statSync(resolvedPath);
  if (stats.isDirectory()) {
    const manifestPath = join(resolvedPath, "manifest.json");
    let manifestStat: ReturnType<typeof lstatSync> | null = null;
    try {
      manifestStat = lstatSync(manifestPath);
    } catch {
      manifestStat = null;
    }
    if (manifestStat === null) {
      return err(
        targetFailureError(
          operation,
          "unrecognized",
          callerPath,
          "Directory does not contain a rea-life manifest.json.",
          "Capture a .real sensor directory via `real pair`, or pass a direct media file inside the directory.",
          { is_directory: true },
        ),
      );
    }
    // Open manifest.json atomically with O_NOFOLLOW | O_NONBLOCK and fstat the fd to
    // eliminate TOCTOU races (swapping a symlink/FIFO between lstat and read).
    const openFlags =
      fsConstants.O_RDONLY |
      (fsConstants.O_NOFOLLOW ?? 0) |
      (fsConstants.O_NONBLOCK ?? 0);
    let fd: number | null = null;
    let rawManifestText: string;
    try {
      fd = openSync(manifestPath, openFlags);
      const fst = fstatSync(fd);
      if (!fst.isFile() || fst.nlink > 1 || fst.size > MAX_MANIFEST_BYTES) {
        return err(
          targetFailureError(
            operation,
            "malformed",
            callerPath,
            "manifest.json must be a regular, non-linked file under 1 MiB inside the .real bundle.",
            "Re-capture the bundle via `real studio`.",
          ),
        );
      }
      rawManifestText = readFileSync(fd, "utf8");
    } catch {
      return err(
        targetFailureError(
          operation,
          "malformed",
          callerPath,
          "manifest.json must be a regular, non-linked file under 1 MiB inside the .real bundle.",
          "Re-capture the bundle via `real studio`.",
        ),
      );
    } finally {
      if (fd !== null) {
        try {
          closeSync(fd);
        } catch {
          // ignore close errors
        }
      }
    }
    let parsedManifest: RealBundleManifest;
    let rawManifest: unknown;
    try {
      rawManifest = JSON.parse(rawManifestText) as unknown;
    } catch {
      // Never echo parser messages: they quote raw file bytes.
      return err(
        targetFailureError(
          operation,
          "malformed",
          callerPath,
          "manifest.json is not valid JSON.",
          "Re-export or re-capture the .real bundle.",
        ),
      );
    }
    const manifestCheck = realBundleManifestSchema.safeParse(rawManifest);
    if (!manifestCheck.success) {
      // Report field paths and issue codes only (no unrecognized key names or values).
      const fields = manifestCheck.error.issues
        .slice(0, 12)
        .map((i) => `${i.path.length > 0 ? i.path.join(".") : "(root)"}:${i.code}`);
      return err(
        targetFailureError(
          operation,
          "malformed",
          callerPath,
          `manifest.json does not match rea-life.bundle/v1 (${fields.join(", ")}).`,
          "Re-export or re-capture the .real bundle.",
        ),
      );
    }
    parsedManifest = manifestCheck.data;

    const problems: string[] = [];
    const resolveStream = (
      rel: string | null,
      kind: "file" | "dir" = "file",
    ): string | null => {
      if (!rel) return null;
      // 1. Lexical containment BEFORE touching the filesystem (no existence oracle outside the bundle).
      if (isAbsolute(rel)) {
        problems.push(`${rel} (absolute path)`);
        return null;
      }
      const full = resolve(resolvedPath, rel);
      if (!full.startsWith(`${resolvedPath}${sep}`)) {
        problems.push(`${rel} (escapes bundle directory)`);
        return null;
      }
      // 2. Walk every component with lstat: symlinks anywhere in the chain are refused outright,
      //    so neither existing nor dangling outside targets are ever resolved (no oracle).
      let cur = resolvedPath;
      let st: ReturnType<typeof lstatSync> | null = null;
      for (const part of relative(resolvedPath, full).split(sep)) {
        cur = join(cur, part);
        try {
          st = lstatSync(cur);
        } catch {
          // Optional stream simply absent inside the bundle.
          return null;
        }
        if (st.isSymbolicLink()) {
          problems.push(`${rel} (symbolic links are not permitted)`);
          return null;
        }
      }
      if (st === null) return null;
      // 3. Type + hard-link checks (blocks FIFOs/devices that hang readers, and hard-link aliasing).
      if (kind === "dir") {
        if (!st.isDirectory()) {
          problems.push(`${rel} (expected a directory)`);
          return null;
        }
      } else {
        if (!st.isFile()) {
          problems.push(`${rel} (not a regular file)`);
          return null;
        }
        if (st.nlink > 1) {
          problems.push(`${rel} (hard-linked file)`);
          return null;
        }
      }
      return full;
    };

    const primaryVideoPath = resolveStream(parsedManifest.streams.video_file);
    const primaryAudioPath = resolveStream(parsedManifest.streams.audio_file);
    const primaryImagePath = resolveStream(parsedManifest.streams.image_file);
    const imuPath = resolveStream(parsedManifest.streams.imu_ndjson_file);
    const depthDirPath = resolveStream(parsedManifest.streams.depth_dir, "dir");

    if (problems.length > 0) {
      return err(
        targetFailureError(
          operation,
          "malformed",
          callerPath,
          `manifest.json contains unsafe stream path(s): ${problems.join(", ")}`,
          "Every stream in a .real manifest must be a relative path to a regular file (or depth directory) inside the bundle. Re-capture the bundle via `real studio`.",
          { unsafe_streams: problems },
        ),
      );
    }

    const componentDigests: Record<string, string> = {
      manifest: digestCanonicalValue(parsedManifest),
    };
    let totalBytes = statSync(manifestPath).size;
    try {
      for (const [label, p] of [
        ["video", primaryVideoPath],
        ["audio", primaryAudioPath],
        ["image", primaryImagePath],
        ["imu", imuPath],
      ] as const) {
        if (p) {
          const st = statSync(p);
          totalBytes += st.size;
          componentDigests[label] = await hashFileSha256(p);
        }
      }
    } catch (cause) {
      return err(
        targetFailureError(
          operation,
          "not_found",
          callerPath,
          `Bundle stream disappeared during admission: ${cause instanceof Error ? cause.message : String(cause)}`,
          "Ensure the .real bundle directory is intact before analysis.",
        ),
      );
    }

    return ok({
      kind: "bundle",
      sha256: digestCanonicalValue(componentDigests),
      format: "rea-life.bundle/v1",
      modality: "sensor-bundle",
      name: basename(resolvedPath),
      resolvedPath,
      callerPath,
      sizeBytes: totalBytes,
      primaryVideoPath,
      primaryAudioPath,
      primaryImagePath,
      imuPath,
      depthDirPath,
      manifest: parsedManifest,
    });
  }

  if (!stats.isFile()) {
    return err(
      targetFailureError(
        operation,
        "unsupported",
        callerPath,
        "Target is not a regular file or .real bundle directory (FIFOs, sockets and devices are refused).",
        "Pass a regular media file or a .real bundle directory.",
      ),
    );
  }

  if (stats.size > MAX_ADMITTED_MEDIA_BYTES) {
    return err(
      resourceConstraintError(
        operation,
        "file-size",
        `File size ${stats.size} bytes exceeds admission limit ${MAX_ADMITTED_MEDIA_BYTES} bytes (512 MiB).`,
        "Trim the video clip to the physical event window (e.g. 5-30 seconds) with ffmpeg before analysis.",
        { observed_bytes: stats.size, limit_bytes: MAX_ADMITTED_MEDIA_BYTES },
      ),
    );
  }

  const ext = extname(resolvedPath).toLowerCase();
  const sha256 = await hashFileSha256(resolvedPath);

  if (VIDEO_EXTS.has(ext)) {
    return ok({
      kind: "file",
      sha256,
      format: `video/${ext.slice(1)}`,
      modality: "video-media",
      name: basename(resolvedPath),
      resolvedPath,
      callerPath,
      sizeBytes: stats.size,
      primaryVideoPath: resolvedPath,
      primaryAudioPath: resolvedPath,
      primaryImagePath: null,
      imuPath: null,
      depthDirPath: null,
      manifest: null,
    });
  }

  if (AUDIO_EXTS.has(ext)) {
    return ok({
      kind: "file",
      sha256,
      format: `audio/${ext.slice(1)}`,
      modality: "audio-media",
      name: basename(resolvedPath),
      resolvedPath,
      callerPath,
      sizeBytes: stats.size,
      primaryVideoPath: null,
      primaryAudioPath: resolvedPath,
      primaryImagePath: null,
      imuPath: null,
      depthDirPath: null,
      manifest: null,
    });
  }

  if (IMAGE_EXTS.has(ext)) {
    return ok({
      kind: "file",
      sha256,
      format: `image/${ext.slice(1)}`,
      modality: "still-image",
      name: basename(resolvedPath),
      resolvedPath,
      callerPath,
      sizeBytes: stats.size,
      primaryVideoPath: null,
      primaryAudioPath: null,
      primaryImagePath: resolvedPath,
      imuPath: null,
      depthDirPath: null,
      manifest: null,
    });
  }

  return err(
    targetFailureError(
      operation,
      "unsupported",
      callerPath,
      `Extension '${ext || "(none)"}' is not a recognized video, audio, image, or .real sensor bundle.`,
      "Supply a .real bundle directory, video (.mov/.mp4/.webm), audio (.wav/.m4a), or image (.png/.jpg).",
      { size_bytes: stats.size, sha256 },
    ),
  );
};
