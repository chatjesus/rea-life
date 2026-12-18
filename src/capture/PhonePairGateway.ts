import {
  createServer as createHttpServer,
  type IncomingMessage,
  type Server as HttpServer,
  type ServerResponse,
} from "node:http";
import {
  createServer as createHttpsServer,
  type Server as HttpsServer,
} from "node:https";
import { randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { networkInterfaces } from "node:os";
import { basename, dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer, type WebSocket } from "ws";
import { ALL_TOOL_CONTRACTS, TOOL_CONTRACTS_BY_NAME } from "../contracts/toolContracts.js";
import type { RealBundleManifest } from "../domain/captureBundle.js";
import { ensureLocalLanTlsCert } from "./LocalTlsCert.js";
import { renderCyanQrSvg, renderTerminalQr } from "./QrRenderer.js";
import { REAL_VERSION } from "../version.js";

const sniffImageExt = (buf: Buffer, hint?: string): string => {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return "jpg";
  }
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    return "png";
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "webp";
  }
  const clean = (hint ?? "").toLowerCase().replace(/[^a-z]/g, "");
  if (clean === "jpg" || clean === "jpeg") return "jpg";
  if (clean === "webp") return "webp";
  return "png";
};

class PayloadTooLargeError extends Error {
  constructor(limitBytes: number) {
    super(`Payload exceeds ${String(limitBytes)} bytes`);
    this.name = "PayloadTooLargeError";
  }
}

export const isLoopbackAddress = (addr: string | undefined): boolean => {
  if (!addr) return false;
  const a = addr.toLowerCase();
  return (
    a === "::1" ||
    a.startsWith("127.") ||
    a.startsWith("::ffff:127.")
  );
};

const PACKAGE_ROOT = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const WEB_PAIR_HTML_PATH = resolve(
  PACKAGE_ROOT,
  "apps/web-camera-pair/index.html",
);
const STUDIO_DIR = resolve(PACKAGE_ROOT, "apps/studio");
const EXAMPLES_DIR = resolve(PACKAGE_ROOT, "examples");

export interface PairedCaptureRecord {
  readonly bundleId: string;
  readonly bundlePath: string;
  readonly createdAt: string;
  readonly deviceModel: string;
  readonly hasVideo: boolean;
  readonly hasAudio: boolean;
  readonly hasImage: boolean;
  readonly imuSamples: number;
}

export interface GatewayStatus {
  readonly running: boolean;
  readonly protocol: "http" | "https";
  readonly port: number | null;
  readonly lanIp: string;
  readonly pairUrl: string | null;
  readonly studioUrl: string | null;
  readonly localStudioUrl: string | null;
  readonly connectedClients: number;
  readonly receivedCaptures: readonly PairedCaptureRecord[];
  readonly latestCapturePath: string | null;
}

export type ToolExecutorFn = (
  toolName: string,
  args: Record<string, unknown>,
) => Promise<{ ok: boolean; value?: Record<string, unknown>; error?: unknown }>;

const detectLanIp = (): string => {
  const nets = networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] ?? []) {
      if (net.family === "IPv4" && !net.internal) {
        return net.address;
      }
    }
  }
  return "127.0.0.1";
};

const detectAllLocalAddresses = (): string[] => {
  const out: string[] = [];
  const nets = networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] ?? []) {
      out.push(net.address.toLowerCase());
    }
  }
  return out;
};

const hostnameOf = (raw: string | undefined, withScheme: boolean): URL | null => {
  if (!raw) return null;
  try {
    return new URL(withScheme ? raw : `http://${raw}`);
  } catch {
    return null;
  }
};

const cleanHostname = (u: URL): string => u.hostname.replace(/^\[|\]$/g, "").toLowerCase();

/** Tools the Studio UI may invoke via /api/analyze (no session lifecycle or file-export tools). */
const STUDIO_INVOCABLE_TOOLS: ReadonlySet<string> = new Set(
  ALL_TOOL_CONTRACTS.filter(
    (c) => !c.hot || c.name === "open_capture" || c.name === "get_evidence_bundle" || c.name === "inspect_physical_view",
  ).map((c) => c.name),
);

const mimeForExt = (ext: string): string => {
  switch (ext.toLowerCase()) {
    case ".html":
      return "text/html; charset=utf-8";
    case ".js":
    case ".mjs":
      return "application/javascript; charset=utf-8";
    case ".css":
      return "text/css; charset=utf-8";
    case ".json":
    case ".webmanifest":
      return "application/json; charset=utf-8";
    case ".png":
      return "image/png";
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".svg":
      return "image/svg+xml";
    case ".wav":
      return "audio/wav";
    case ".mp4":
    case ".mov":
      return "video/mp4";
    case ".webm":
      return "video/webm";
    default:
      return "application/octet-stream";
  }
};

export class PhonePairGateway {
  private server: HttpServer | HttpsServer | null = null;
  private wss: WebSocketServer | null = null;
  private protocol: "http" | "https" = "http";
  private port: number | null = null;
  private token: string = randomBytes(12).toString("hex");
  private readonly clients = new Set<WebSocket>();
  private readonly captures: PairedCaptureRecord[] = [];
  private readonly captureRoot: string;
  private readonly artifactRoot: string;
  private onBundleReceived?: (bundlePath: string) => void;
  private toolExecutor?: ToolExecutorFn;
  private evidenceLister?: () => readonly Record<string, unknown>[];

  constructor(
    captureRoot = resolve(process.cwd(), ".real-captures"),
    onBundleReceived?: (bundlePath: string) => void,
  ) {
    this.captureRoot = captureRoot;
    this.artifactRoot = resolve(process.cwd(), ".real-sessions", "artifacts");
    this.onBundleReceived = onBundleReceived;
  }

  setCaptureCallback(cb: (bundlePath: string) => void): void {
    this.onBundleReceived = cb;
  }

  setStudioHandlers(handlers: {
    readonly executeTool: ToolExecutorFn;
    readonly listEvidence: () => readonly Record<string, unknown>[];
  }): void {
    this.toolExecutor = handlers.executeTool;
    this.evidenceLister = handlers.listEvidence;
  }

  status(): GatewayStatus {
    const lanIp = detectLanIp();
    const running = this.server !== null && this.port !== null;
    const base = running ? `${this.protocol}://${lanIp}:${String(this.port)}` : null;
    const localBase = running
      ? `${this.protocol}://127.0.0.1:${String(this.port)}`
      : null;
    return {
      running,
      protocol: this.protocol,
      port: this.port,
      lanIp,
      pairUrl: base ? `${base}/?token=${this.token}` : null,
      studioUrl: base ? `${base}/studio?token=${this.token}` : null,
      localStudioUrl: localBase ? `${localBase}/studio?token=${this.token}` : null,
      connectedClients: this.clients.size,
      receivedCaptures: [...this.captures],
      latestCapturePath:
        this.captures.length > 0
          ? this.captures[this.captures.length - 1]!.bundlePath
          : null,
    };
  }

  async renderPairQrTerminal(): Promise<string | null> {
    const st = this.status();
    if (!st.pairUrl) return null;
    return renderTerminalQr(st.pairUrl);
  }

  async start(
    requestedPort = 8788,
    options: { readonly tls?: boolean } = {},
  ): Promise<GatewayStatus> {
    if (this.server !== null) {
      return this.status();
    }
    this.token = randomBytes(12).toString("hex");
    mkdirSync(this.captureRoot, { recursive: true });
    mkdirSync(this.artifactRoot, { recursive: true });

    const lanIp = detectLanIp();
    const wantTls = options.tls === true;
    const tlsMaterial = wantTls ? ensureLocalLanTlsCert(lanIp) : null;

    const handler = (req: IncomingMessage, res: ServerResponse) => {
      void this.handleHttp(req, res);
    };

    const server: HttpServer | HttpsServer =
      tlsMaterial !== null
        ? createHttpsServer(
            { key: tlsMaterial.key, cert: tlsMaterial.cert },
            handler,
          )
        : createHttpServer(handler);
    this.protocol = tlsMaterial !== null ? "https" : "http";

    const wss = new WebSocketServer({ server, path: "/ws" });
    wss.on("connection", (ws, req) => {
      const url = new URL(req.url ?? "/", "http://localhost");
      if (!this.isAllowedHostAndOrigin(req)) {
        ws.close(1008, "Forbidden Host/Origin");
        return;
      }
      if (url.searchParams.get("token") !== this.token) {
        ws.close(1008, "Invalid pairing token");
        return;
      }
      this.clients.add(ws);
      ws.send(
        JSON.stringify({
          type: "paired",
          server: `rea-life/${REAL_VERSION}`,
          protocol: this.protocol,
          timestamp: new Date().toISOString(),
        }),
      );
      ws.on("close", () => {
        this.clients.delete(ws);
      });
    });

    await new Promise<void>((resolveListen, rejectListen) => {
      server.once("error", rejectListen);
      server.listen(requestedPort, "0.0.0.0", () => {
        server.removeListener("error", rejectListen);
        resolveListen();
      });
    });

    const address = server.address();
    this.port =
      typeof address === "object" && address !== null
        ? address.port
        : requestedPort;
    this.server = server;
    this.wss = wss;
    return this.status();
  }

  broadcast(type: string, payload: Record<string, unknown>): void {
    const frame = JSON.stringify({ type, payload });
    for (const ws of this.clients) {
      if (ws.readyState === ws.OPEN) {
        ws.send(frame);
      }
    }
  }

  broadcastHudOverlay(payload: Record<string, unknown>): void {
    this.broadcast("hud_overlay", payload);
  }

  async stop(): Promise<void> {
    for (const ws of this.clients) {
      ws.close();
    }
    this.clients.clear();
    if (this.wss) {
      await new Promise<void>((res) => this.wss!.close(() => res()));
      this.wss = null;
    }
    if (this.server) {
      await new Promise<void>((res) => this.server!.close(() => res()));
      this.server = null;
    }
    this.port = null;
  }

  private async readJsonBody(
    req: IncomingMessage,
    maxBytes = 128 * 1024 * 1024,
  ): Promise<Record<string, unknown>> {
    const chunks: Buffer[] = [];
    let bytes = 0;
    for await (const chunk of req) {
      const buf = Buffer.isBuffer(chunk)
        ? chunk
        : Buffer.from(chunk as Uint8Array);
      bytes += buf.byteLength;
      if (bytes > maxBytes) {
        throw new PayloadTooLargeError(maxBytes);
      }
      chunks.push(buf);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<
      string,
      unknown
    >;
  }

  private isAuthorized(url: URL, req: IncomingMessage): boolean {
    // The pairing token is required for every protected route — including loopback peers —
    // so that local web pages (CSRF / DNS rebinding) can never drive the gateway.
    if (url.searchParams.get("token") === this.token) return true;
    return req.headers["x-real-token"] === this.token;
  }

  /**
   * DNS-rebinding & cross-site protection: Host must name this machine (loopback, a local
   * interface address, or REAL_STUDIO_ALLOWED_HOSTS), and Origin — when a browser sends one —
   * must be same-origin (allowed hostname AND this gateway's port).
   */
  private isAllowedHostAndOrigin(req: IncomingMessage): boolean {
    const allowed = new Set<string>([
      "localhost",
      "127.0.0.1",
      "::1",
      ...detectAllLocalAddresses(),
      ...(process.env.REAL_STUDIO_ALLOWED_HOSTS ?? "")
        .split(",")
        .map((h) => h.trim().toLowerCase())
        .filter((h) => h.length > 0),
    ]);
    const hostUrl = hostnameOf(req.headers.host, false);
    if (hostUrl === null || !allowed.has(cleanHostname(hostUrl))) return false;
    const origin = req.headers.origin;
    if (origin === undefined) return true;
    const originUrl = hostnameOf(origin, true);
    if (originUrl === null) return false;
    if (originUrl.protocol !== `${this.protocol}:`) return false;
    if (cleanHostname(originUrl) !== cleanHostname(hostUrl)) return false;
    const defaultPort = originUrl.protocol === "https:" ? "443" : "80";
    return (originUrl.port || defaultPort) === String(this.port);
  }

  private isInsideSandbox(candidate: string): boolean {
    let real: string;
    try {
      real = realpathSync(resolve(candidate));
    } catch {
      return false;
    }
    return [this.artifactRoot, this.captureRoot, EXAMPLES_DIR]
      .filter((root) => existsSync(root))
      .map((root) => realpathSync(root))
      .some((root) => real === root || real.startsWith(`${root}/`));
  }

  private async handleHttp(
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> {
    const url = new URL(req.url ?? "/", "http://localhost");
    const pathname = url.pathname;

    if (pathname.startsWith("/api/")) {
      res.setHeader("Cache-Control", "no-store");
    }

    if (!this.isAllowedHostAndOrigin(req)) {
      res.writeHead(403, { "Content-Type": "application/json; charset=utf-8" });
      res.end(
        JSON.stringify({
          ok: false,
          error:
            "Forbidden Host/Origin (DNS-rebinding & cross-site protection). Set REAL_STUDIO_ALLOWED_HOSTS to allow extra hostnames.",
        }),
      );
      return;
    }

    if (req.method === "POST") {
      const ctype = String(req.headers["content-type"] ?? "").toLowerCase();
      if (!ctype.startsWith("application/json")) {
        res.writeHead(415, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: false, error: "Content-Type must be application/json" }));
        return;
      }
    }

    if (req.method === "GET" && (pathname === "/health" || pathname === "/api/health")) {
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(
        JSON.stringify({
          ok: true,
          version: REAL_VERSION,
          protocol: this.protocol,
          clients: this.clients.size,
          captures: this.captures.length,
        }),
      );
      return;
    }

    if (req.method === "GET" && pathname === "/manifest.webmanifest") {
      const manifestPath = join(STUDIO_DIR, "manifest.webmanifest");
      if (existsSync(manifestPath)) {
        res.writeHead(200, { "Content-Type": "application/manifest+json" });
        res.end(readFileSync(manifestPath, "utf8"));
        return;
      }
    }

    if (!this.isAuthorized(url, req)) {
      res.writeHead(403, { "Content-Type": "application/json; charset=utf-8" });
      res.end(
        JSON.stringify({
          ok: false,
          error: "Forbidden: Invalid or missing REAL_PAIR_TOKEN.",
        }),
      );
      return;
    }

    if (req.method === "GET" && (pathname === "/studio" || pathname === "/studio/")) {
      const studioHtml = join(STUDIO_DIR, "index.html");
      const html = existsSync(studioHtml)
        ? readFileSync(studioHtml, "utf8")
        : "<h1>REAL Studio UI missing</h1>";
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(html);
      return;
    }

    if (req.method === "GET" && pathname.startsWith("/studio/assets/")) {
      const rel = basename(pathname);
      const full = join(STUDIO_DIR, rel);
      if (existsSync(full) && statSync(full).isFile()) {
        res.writeHead(200, { "Content-Type": mimeForExt(extname(full)) });
        res.end(readFileSync(full));
        return;
      }
    }

    if (req.method === "GET" && pathname === "/") {
      const html = existsSync(WEB_PAIR_HTML_PATH)
        ? readFileSync(WEB_PAIR_HTML_PATH, "utf8")
        : "<h1>REAL Camera Probe UI missing</h1>";
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(html);
      return;
    }

    if (req.method === "GET" && pathname === "/api/qr") {
      const st = this.status();
      const qrSvg = st.pairUrl ? await renderCyanQrSvg(st.pairUrl) : null;
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(
        JSON.stringify({
          ok: true,
          status: st,
          qr_svg: qrSvg,
          token: this.token,
        }),
      );
      return;
    }

    if (req.method === "GET" && pathname === "/api/tools") {
      const tools = ALL_TOOL_CONTRACTS.map((c) => ({
        name: c.name,
        title: c.title,
        description: c.description,
        family: c.family,
        hot: c.hot,
        cli_command: `real ${c.name.replaceAll("_", "-")}`,
        parameters: Object.keys(c.inputShape),
        examples: c.examples,
      }));
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ ok: true, count: tools.length, tools }));
      return;
    }

    if (req.method === "GET" && pathname === "/api/examples") {
      const files = existsSync(EXAMPLES_DIR)
        ? readdirSync(EXAMPLES_DIR)
            .filter((f) => !f.startsWith("."))
            .sort()
            .map((name) => {
              const full = join(EXAMPLES_DIR, name);
              const st = statSync(full);
              return {
                name,
                path: full,
                kind: st.isDirectory() ? "bundle" : "file",
                size_bytes: st.isDirectory() ? 0 : st.size,
              };
            })
        : [];
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(
        JSON.stringify({
          ok: true,
          examples: files,
          captures: this.captures,
        }),
      );
      return;
    }

    if (req.method === "GET" && pathname === "/api/session") {
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(
        JSON.stringify({
          ok: true,
          version: REAL_VERSION,
          gateway: this.status(),
          evidence_count: this.evidenceLister ? this.evidenceLister().length : 0,
        }),
      );
      return;
    }

    if (req.method === "GET" && pathname === "/api/evidence") {
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(
        JSON.stringify({
          ok: true,
          items: this.evidenceLister ? this.evidenceLister() : [],
        }),
      );
      return;
    }

    if (req.method === "GET" && pathname === "/api/artifact") {
      const reqPath = url.searchParams.get("path") ?? "";
      const notFound = () => {
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: false, error: "Artifact not found or outside sandbox" }));
      };
      let realTarget: string;
      try {
        // Resolve symlinks BEFORE the containment check to block symlink escapes.
        realTarget = realpathSync(resolve(reqPath));
      } catch {
        notFound();
        return;
      }
      const allowedRoots = [this.artifactRoot, this.captureRoot, EXAMPLES_DIR]
        .filter((root) => existsSync(root))
        .map((root) => realpathSync(root));
      const allowed = allowedRoots.some(
        (root) => realTarget === root || realTarget.startsWith(`${root}/`),
      );
      const targetStat = allowed ? statSync(realTarget) : null;
      // Reject non-regular files (FIFOs, devices) and hard links that could alias files outside the sandbox.
      if (!targetStat || !targetStat.isFile() || targetStat.nlink > 1) {
        notFound();
        return;
      }
      res.writeHead(200, { "Content-Type": mimeForExt(extname(realTarget)) });
      res.end(readFileSync(realTarget));
      return;
    }

    if (req.method === "POST" && pathname === "/api/analyze") {
      if (!this.toolExecutor) {
        res.writeHead(503, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: false, error: "Tool executor not attached" }));
        return;
      }
      try {
        const body = await this.readJsonBody(req);
        const toolName = String(body.tool ?? "");
        const contract = TOOL_CONTRACTS_BY_NAME.get(toolName);
        if (!contract || !STUDIO_INVOCABLE_TOOLS.has(toolName)) {
          res.writeHead(403, { "Content-Type": "application/json; charset=utf-8" });
          res.end(
            JSON.stringify({ ok: false, error: `Tool '${toolName}' is not invocable from REAL Studio.` }),
          );
          return;
        }
        const args: Record<string, unknown> =
          typeof body.arguments === "object" && body.arguments !== null
            ? { ...(body.arguments as Record<string, unknown>) }
            : {};
        delete args.output_dir;

        if (typeof body.file_base64 === "string" && body.file_base64.length > 0) {
          const origName = basename(String(body.file_name ?? "upload.bin")).replace(
            /[^a-zA-Z0-9._-]/g,
            "_",
          );
          const upDir = join(this.captureRoot, "studio_uploads");
          mkdirSync(upDir, { recursive: true });
          const savedPath = join(upDir, `${String(Date.now())}_${origName}`);
          writeFileSync(savedPath, Buffer.from(body.file_base64, "base64"));
          args.path = savedPath;
        }

        // Only files inside the Studio sandbox (captures, artifacts, bundled examples) may be analyzed.
        // Identical response for missing vs. existing outside paths avoids a filesystem oracle.
        if (typeof args.path === "string" && !this.isInsideSandbox(args.path)) {
          res.writeHead(403, { "Content-Type": "application/json; charset=utf-8" });
          res.end(
            JSON.stringify({
              ok: false,
              error: "Path is outside the REAL Studio sandbox. Upload the file or beam it from your phone instead.",
            }),
          );
          return;
        }

        if ("output_dir" in contract.inputShape) {
          args.output_dir = this.artifactRoot;
        }
        const parsed = contract.inputSchema.safeParse(args);
        if (!parsed.success) {
          res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
          res.end(
            JSON.stringify({
              ok: false,
              error: {
                code: "invalid_input",
                issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), code: i.code, message: i.message })),
              },
            }),
          );
          return;
        }
        const result = await this.toolExecutor(toolName, parsed.data as Record<string, unknown>);
        if (!result.ok) {
          res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: false, error: result.error }));
          return;
        }
        this.broadcast("analysis_complete", {
          tool: toolName,
          result: result.value ?? {},
        });
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true, result: result.value }));
      } catch (cause) {
        const statusCode = cause instanceof PayloadTooLargeError ? 413 : 400;
        res.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
        res.end(
          JSON.stringify({
            ok: false,
            error: cause instanceof Error ? cause.message : String(cause),
          }),
        );
      }
      return;
    }

    if (req.method === "POST" && pathname === "/api/upload-bundle") {
      try {
        const body = (await this.readJsonBody(req)) as {
          readonly device_model?: string;
          readonly user_agent?: string;
          readonly video_base64?: string;
          readonly video_ext?: string;
          readonly audio_wav_base64?: string;
          readonly image_png_base64?: string;
          readonly image_base64?: string;
          readonly image_ext?: string;
          readonly imu_samples?: readonly Record<string, unknown>[];
          readonly shutter_exposure_ms?: number | null;
          readonly rolling_shutter_readout_ms?: number;
          readonly notes?: string;
        };

        const ts = new Date().toISOString().replace(/[:.]/g, "-");
        const bundleId = `bundle_${ts}_${randomBytes(3).toString("hex")}`;
        const bundleDir = join(this.captureRoot, `${bundleId}.real`);
        mkdirSync(bundleDir, { recursive: true });

        let videoFile: string | null = null;
        if (body.video_base64) {
          const cleanV = (body.video_ext ?? "webm").toLowerCase();
          const ext = cleanV === "mp4" || cleanV === "mov" ? cleanV : "webm";
          videoFile = `video.${ext}`;
          writeFileSync(
            join(bundleDir, videoFile),
            Buffer.from(body.video_base64, "base64"),
          );
        }

        let audioFile: string | null = null;
        if (body.audio_wav_base64) {
          audioFile = "audio.wav";
          writeFileSync(
            join(bundleDir, audioFile),
            Buffer.from(body.audio_wav_base64, "base64"),
          );
        }

        let imageFile: string | null = null;
        const imgB64 = body.image_base64 ?? body.image_png_base64;
        if (imgB64) {
          const imgBuf = Buffer.from(imgB64, "base64");
          const imgExt = sniffImageExt(imgBuf, body.image_ext);
          imageFile = `frame.${imgExt}`;
          writeFileSync(join(bundleDir, imageFile), imgBuf);
        }

        let imuFile: string | null = null;
        const imuSamples = body.imu_samples ?? [];
        if (imuSamples.length > 0) {
          imuFile = "imu.ndjson";
          writeFileSync(
            join(bundleDir, imuFile),
            imuSamples.map((s) => JSON.stringify(s)).join("\n") + "\n",
            "utf8",
          );
        }

        const manifest: RealBundleManifest = {
          format: "rea-life.bundle/v1",
          bundle_id: bundleId,
          created_at: new Date().toISOString(),
          device: {
            model: body.device_model ?? "Smartphone Web Probe",
            platform: "web-camera-pair",
            ...(body.user_agent ? { user_agent: body.user_agent } : {}),
          },
          streams: {
            video_file: videoFile,
            audio_file: audioFile,
            image_file: imageFile,
            imu_ndjson_file: imuFile,
            depth_dir: null,
          },
          camera: {
            fx: 1450,
            fy: 1450,
            cx: 960,
            cy: 540,
            rolling_shutter_readout_ms: body.rolling_shutter_readout_ms ?? 14.8,
            shutter_exposure_ms: body.shutter_exposure_ms ?? null,
          },
          ...(body.notes ? { notes: body.notes } : {}),
        };

        writeFileSync(
          join(bundleDir, "manifest.json"),
          JSON.stringify(manifest, null, 2),
          "utf8",
        );

        const rec: PairedCaptureRecord = {
          bundleId,
          bundlePath: bundleDir,
          createdAt: manifest.created_at,
          deviceModel: manifest.device.model,
          hasVideo: videoFile !== null,
          hasAudio: audioFile !== null,
          hasImage: imageFile !== null,
          imuSamples: imuSamples.length,
        };
        this.captures.push(rec);
        this.onBundleReceived?.(bundleDir);
        this.broadcast("bundle_received", rec as unknown as Record<string, unknown>);

        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            ok: true,
            bundle_id: bundleId,
            bundle_path: bundleDir,
          }),
        );
      } catch (cause) {
        const statusCode = cause instanceof PayloadTooLargeError ? 413 : 400;
        res.writeHead(statusCode, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            ok: false,
            error: cause instanceof Error ? cause.message : String(cause),
          }),
        );
      }
      return;
    }

    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("Not Found");
  }
}
