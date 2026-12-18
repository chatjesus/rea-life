import { spawn } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  type AnalysisError,
  bridgeExecutionError,
  resourceConstraintError,
} from "../domain/analysisError.js";
import { err, ok, type Result } from "../domain/result.js";
import { PrivateRuntimeRoot } from "./PrivateRuntimeRoot.js";

const PACKAGE_ROOT = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const ENGINE_SCRIPT_PATH = resolve(PACKAGE_ROOT, "bridge/engine.py");

export interface BridgeRunOptions {
  readonly timeoutMs?: number;
  readonly maxOutputBytes?: number;
  readonly signal?: AbortSignal;
}

export interface BridgeEnvelope {
  readonly ok: boolean;
  readonly auth_mac?: string;
  readonly provider?: {
    readonly id: string;
    readonly name: string;
    readonly version: string | null;
  };
  readonly result?: Record<string, unknown>;
  readonly measurements?: readonly Record<string, unknown>[];
  readonly raw_series?: unknown;
  readonly limitations?: readonly string[];
  readonly unknowns?: readonly string[];
  readonly error?: string;
}

export class PythonBridgeProvider {
  private activeCount = 0;
  private readonly maxConcurrent = 4;

  constructor(
    private readonly pythonBin = process.env.REAL_PYTHON_COMMAND ?? "python3",
  ) {}

  async checkReadiness(): Promise<{
    readonly pythonOk: boolean;
    readonly pythonVersion: string | null;
    readonly ffmpegOk: boolean;
    readonly ffmpegVersion: string | null;
    readonly enginePresent: boolean;
  }> {
    const probe = (cmd: string, args: string[]): Promise<string | null> =>
      new Promise((res) => {
        const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
        let out = "";
        child.stdout.on("data", (d) => (out += String(d)));
        child.stderr.on("data", (d) => (out += String(d)));
        child.on("error", () => res(null));
        child.on("close", (code) =>
          res(code === 0 ? out.trim().split("\n")[0] ?? "" : null),
        );
      });

    const [pythonVersion, ffmpegVersion] = await Promise.all([
      probe(this.pythonBin, ["--version"]),
      probe(process.env.REAL_FFMPEG_COMMAND ?? "ffmpeg", ["-version"]),
    ]);

    return {
      pythonOk: pythonVersion !== null,
      pythonVersion,
      ffmpegOk: ffmpegVersion !== null,
      ffmpegVersion,
      enginePresent: existsSync(ENGINE_SCRIPT_PATH),
    };
  }

  async execute(
    operation: string,
    payload: Record<string, unknown>,
    options: BridgeRunOptions = {},
  ): Promise<Result<BridgeEnvelope, AnalysisError>> {
    if (!existsSync(ENGINE_SCRIPT_PATH)) {
      return err(
        bridgeExecutionError(
          operation,
          `Missing Python compute bridge at ${ENGINE_SCRIPT_PATH}.`,
        ),
      );
    }

    if (this.activeCount >= this.maxConcurrent) {
      return err(
        resourceConstraintError(
          operation,
          "capacity",
          `Maximum concurrent physical bridge executions (${this.maxConcurrent}) reached.`,
          "Wait for active physical analyses to finish and retry the same call.",
          { max_concurrent: this.maxConcurrent },
        ),
      );
    }

    this.activeCount++;
    const runtimeRoot = await PrivateRuntimeRoot.create(`real-${operation}-`);
    const token = randomBytes(24).toString("hex");
    const timeoutMs = options.timeoutMs ?? 60_000;
    const maxOutputBytes = options.maxOutputBytes ?? 16 * 1024 * 1024;

    try {
      const requestBody = JSON.stringify({
        operation,
        work_dir: runtimeRoot.path,
        payload,
      });

      const rawResponse = await new Promise<
        Result<{ stdout: string; stderr: string }, AnalysisError>
      >((resolvePromise) => {
        const cleanEnv: NodeJS.ProcessEnv = {
          PATH: process.env.PATH,
          HOME: process.env.HOME,
          TMPDIR: runtimeRoot.path,
          REAL_BRIDGE_TOKEN: token,
          PYTHONUNBUFFERED: "1",
          PYTHONDONTWRITEBYTECODE: "1",
        };

        const child = spawn(this.pythonBin, ["-I", "-B", ENGINE_SCRIPT_PATH], {
          cwd: runtimeRoot.path,
          env: cleanEnv,
          stdio: ["pipe", "pipe", "pipe"],
        });

        let stdout = "";
        let stderr = "";
        let stdoutBytes = 0;
        let overflowed = false;
        let timedOut = false;

        const timer = setTimeout(() => {
          timedOut = true;
          child.kill("SIGKILL");
        }, timeoutMs);

        const onAbort = () => child.kill("SIGKILL");
        options.signal?.addEventListener("abort", onAbort, { once: true });

        child.stdout.on("data", (chunk: Buffer) => {
          stdoutBytes += chunk.byteLength;
          if (stdoutBytes > maxOutputBytes) {
            overflowed = true;
            child.kill("SIGKILL");
            return;
          }
          stdout += chunk.toString("utf8");
        });

        child.stderr.on("data", (chunk: Buffer) => {
          if (stderr.length < 16_384) {
            stderr += chunk.toString("utf8");
          }
        });

        child.on("error", (cause) => {
          clearTimeout(timer);
          options.signal?.removeEventListener("abort", onAbort);
          resolvePromise(
            err(
              bridgeExecutionError(
                operation,
                `Failed to spawn ${this.pythonBin}: ${cause.message}`,
              ),
            ),
          );
        });

        child.on("close", (code) => {
          clearTimeout(timer);
          options.signal?.removeEventListener("abort", onAbort);
          if (timedOut) {
            resolvePromise(
              err(
                resourceConstraintError(
                  operation,
                  "timeout",
                  `Bridge exceeded ${timeoutMs}ms execution deadline.`,
                  "Use a shorter video window or narrower timestamp parameters.",
                  { timeout_ms: timeoutMs },
                ),
              ),
            );
            return;
          }
          if (overflowed) {
            resolvePromise(
              err(
                resourceConstraintError(
                  operation,
                  "transport",
                  `Bridge stdout exceeded ${maxOutputBytes} bytes.`,
                  "Request summary detail or narrow time window.",
                ),
              ),
            );
            return;
          }
          if (code !== 0 && stdout.trim().length === 0) {
            resolvePromise(
              err(
                bridgeExecutionError(
                  operation,
                  `Bridge exited with code ${String(code)}: ${stderr.trim() || "no output"}`,
                ),
              ),
            );
            return;
          }
          resolvePromise(ok({ stdout, stderr }));
        });

        child.stdin.write(requestBody);
        child.stdin.end();
      });

      if (!rawResponse.ok) return rawResponse;

      let parsed: BridgeEnvelope;
      try {
        parsed = JSON.parse(rawResponse.value.stdout.trim()) as BridgeEnvelope;
      } catch (cause) {
        return err(
          bridgeExecutionError(
            operation,
            `Malformed JSON from bridge: ${cause instanceof Error ? cause.message : String(cause)} (stderr: ${rawResponse.value.stderr.slice(0, 400)})`,
          ),
        );
      }

      const expectedMac = createHmac("sha256", token)
        .update(operation)
        .digest("hex");
      if (parsed.auth_mac !== expectedMac) {
        return err(
          bridgeExecutionError(
            operation,
            "Bridge response HMAC authentication failed.",
          ),
        );
      }

      if (!parsed.ok) {
        return err(
          bridgeExecutionError(
            operation,
            parsed.error ?? "Unknown physical solver failure",
          ),
        );
      }

      return ok(parsed);
    } finally {
      this.activeCount--;
      await runtimeRoot.close();
    }
  }
}
