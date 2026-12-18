import { randomUUID } from "node:crypto";
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import { computeCatalogIdentity } from "../contracts/catalogDiscovery.js";
import { ALL_TOOL_CONTRACTS } from "../contracts/toolContracts.js";
import { REAL_VERSION } from "../version.js";
import { createRealMcpServer, type CreatedRealMcpServer } from "./createMcpServer.js";

export interface RunningHttpMcpServer {
  readonly port: number;
  readonly host: string;
  readonly mcpUrl: string;
  readonly healthUrl: string;
  readonly catalogSha256: string;
  readonly close: () => Promise<void>;
}

const MAX_MCP_BODY_BYTES = 16 * 1024 * 1024;

const readJsonBody = async (req: IncomingMessage): Promise<unknown> => {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
    bytes += buf.byteLength;
    if (bytes > MAX_MCP_BODY_BYTES) {
      throw new Error(`Request body exceeded ${String(MAX_MCP_BODY_BYTES)} bytes`);
    }
    chunks.push(buf);
  }
  const text = Buffer.concat(chunks).toString("utf8").trim();
  return text.length > 0 ? (JSON.parse(text) as unknown) : undefined;
};

const setCorsHeaders = (res: ServerResponse): void => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, Accept, mcp-session-id, Last-Event-ID",
  );
  res.setHeader("Access-Control-Expose-Headers", "mcp-session-id");
};

export const startStreamableHttpMcpServer = async (options: {
  readonly port?: number;
  readonly host?: string;
  readonly catalogProfile?: "hot-cold" | "full";
  /** Extra Host/Origin hostnames accepted besides loopback (DNS-rebinding protection). */
  readonly allowedHosts?: readonly string[];
  /** Sessions idle longer than this are closed (default 15 min). */
  readonly idleTimeoutMs?: number;
  /** Sweep interval for idle sessions (default 60 s). */
  readonly sweepIntervalMs?: number;
  /** Hard cap on concurrent sessions (default 64). */
  readonly maxSessions?: number;
} = {}): Promise<RunningHttpMcpServer> => {
  const host = options.host ?? "127.0.0.1";
  const requestedPort = options.port ?? 8790;
  const idleTimeoutMs = options.idleTimeoutMs ?? 15 * 60 * 1000;
  const sweepIntervalMs = options.sweepIntervalMs ?? 60 * 1000;
  const maxSessions = options.maxSessions ?? 64;
  const envHosts = (process.env.REAL_MCP_ALLOWED_HOSTS ?? "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter((h) => h.length > 0);
  const allowedHostnames = new Set<string>([
    "127.0.0.1",
    "localhost",
    "::1",
    ...envHosts,
    ...(options.allowedHosts ?? []).map((h) => h.toLowerCase()),
    ...(host !== "0.0.0.0" && host !== "::" ? [host.toLowerCase()] : []),
  ]);
  const hostnameOf = (raw: string | undefined, withScheme: boolean): string | null => {
    if (!raw) return null;
    try {
      const u = new URL(withScheme ? raw : `http://${raw}`);
      return u.hostname.replace(/^\[|\]$/g, "").toLowerCase();
    } catch {
      return null;
    }
  };
  const allowedOrigins = new Set<string>(
    (process.env.REAL_MCP_ALLOWED_ORIGINS ?? "")
      .split(",")
      .map((o) => o.trim().toLowerCase().replace(/\/+$/, ""))
      .filter((o) => o.length > 0),
  );
  let boundPort = requestedPort;
  const isAllowedHostAndOrigin = (req: IncomingMessage): boolean => {
    const h = hostnameOf(req.headers.host, false);
    if (h === null || !allowedHostnames.has(h)) return false;
    const origin = req.headers.origin;
    if (origin === undefined) return true;
    // Explicit full-origin allow-list (e.g. a browser-based MCP inspector on another port).
    if (allowedOrigins.has(origin.trim().toLowerCase().replace(/\/+$/, ""))) return true;
    let o: URL;
    try {
      o = new URL(origin);
    } catch {
      return false;
    }
    const oh = o.hostname.replace(/^\[|\]$/g, "").toLowerCase();
    if (!allowedHostnames.has(oh)) return false;
    // Same-origin only: another local web app on a different port must not drive this server.
    const defaultPort = o.protocol === "https:" ? "443" : "80";
    return (o.port || defaultPort) === String(boundPort);
  };
  const catalogProfile: "hot-cold" | "full" =
    options.catalogProfile ??
    (process.env.REAL_MCP_TOOL_CATALOG_PROFILE === "full" ? "full" : "hot-cold");
  const catalogIdentity = computeCatalogIdentity(ALL_TOOL_CONTRACTS, catalogProfile);

  const sessions = new Map<
    string,
    {
      readonly transport: StreamableHTTPServerTransport;
      readonly created: CreatedRealMcpServer;
      lastSeen: number;
      inFlight: number;
    }
  >();

  const closeSession = async (sid: string): Promise<void> => {
    const entry = sessions.get(sid);
    if (!entry) return;
    sessions.delete(sid);
    await entry.transport.close().catch(() => undefined);
    await entry.created.close().catch(() => undefined);
  };

  const sweepIdle = async (): Promise<void> => {
    const now = Date.now();
    for (const [sid, entry] of [...sessions.entries()]) {
      // Never reap a session that still has requests (tool calls or SSE streams) in progress.
      if (entry.inFlight === 0 && now - entry.lastSeen > idleTimeoutMs) {
        await closeSession(sid);
      }
    }
  };
  const trackInFlight = (
    entry: { lastSeen: number; inFlight: number },
    res: ServerResponse,
  ): void => {
    entry.inFlight++;
    entry.lastSeen = Date.now();
    res.once("close", () => {
      entry.inFlight = Math.max(0, entry.inFlight - 1);
      entry.lastSeen = Date.now();
    });
  };
  const sweepTimer = setInterval(() => void sweepIdle(), sweepIntervalMs);
  sweepTimer.unref();

  const handleMcpRequest = async (
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> => {
    setCorsHeaders(res);

    if (!isAllowedHostAndOrigin(req)) {
      res.writeHead(403, { "Content-Type": "application/json; charset=utf-8" });
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          error: {
            code: -32000,
            message:
              "Forbidden Host/Origin (DNS-rebinding protection). Set REAL_MCP_ALLOWED_HOSTS to allow additional hostnames.",
          },
          id: null,
        }),
      );
      return;
    }

    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    const sessionIdHeader = req.headers["mcp-session-id"];
    const sessionId =
      typeof sessionIdHeader === "string" ? sessionIdHeader.trim() : undefined;

    if (req.method === "POST") {
      let body: unknown;
      try {
        body = await readJsonBody(req);
      } catch (cause) {
        res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
        res.end(
          JSON.stringify({
            jsonrpc: "2.0",
            error: {
              code: -32700,
              message: cause instanceof Error ? cause.message : "Invalid JSON",
            },
            id: null,
          }),
        );
        return;
      }

      if (sessionId && sessions.has(sessionId)) {
        const entry = sessions.get(sessionId)!;
        trackInFlight(entry, res);
        await entry.transport.handleRequest(req, res, body);
        return;
      }

      if (!sessionId && isInitializeRequest(body)) {
        if (sessions.size >= maxSessions) {
          await sweepIdle();
        }
        if (sessions.size >= maxSessions) {
          res.writeHead(503, { "Content-Type": "application/json; charset=utf-8" });
          res.end(
            JSON.stringify({
              jsonrpc: "2.0",
              error: {
                code: -32000,
                message: `Too many concurrent MCP sessions (max ${String(maxSessions)}). Close idle clients and retry.`,
              },
              id: null,
            }),
          );
          return;
        }
        const created = createRealMcpServer({ catalogProfile });
        let assignedId: string | undefined;
        const transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: () => randomUUID(),
          onsessioninitialized: (sid) => {
            assignedId = sid;
            sessions.set(sid, { transport, created, lastSeen: Date.now(), inFlight: 0 });
          },
        });
        transport.onclose = () => {
          if (assignedId) {
            sessions.delete(assignedId);
          }
          void created.session.pairGateway.stop();
        };
        await created.mcpServer.connect(transport);
        await transport.handleRequest(req, res, body);
        return;
      }

      res.writeHead(sessionId ? 404 : 400, {
        "Content-Type": "application/json; charset=utf-8",
      });
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          error: {
            code: -32000,
            message: sessionId
              ? "Unknown or expired MCP session ID."
              : "Missing mcp-session-id header for non-initialization request.",
          },
          id: null,
        }),
      );
      return;
    }

    if (req.method === "GET" || req.method === "DELETE") {
      if (!sessionId || !sessions.has(sessionId)) {
        res.writeHead(sessionId ? 404 : 400, {
          "Content-Type": "application/json; charset=utf-8",
        });
        res.end(
          JSON.stringify({
            ok: false,
            error: "Valid mcp-session-id header required.",
          }),
        );
        return;
      }
      const entry = sessions.get(sessionId)!;
      trackInFlight(entry, res);
      await entry.transport.handleRequest(req, res);
      if (req.method === "DELETE") {
        sessions.delete(sessionId);
        await entry.created.close();
      }
      return;
    }

    res.writeHead(405, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: false, error: "Method Not Allowed" }));
  };

  const httpServer: Server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", `http://${host}`);
    if (url.pathname === "/health") {
      setCorsHeaders(res);
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(
        JSON.stringify({
          ok: true,
          version: REAL_VERSION,
          transport: "streamable-http",
          catalog_profile: catalogProfile,
          catalog_sha256: catalogIdentity.catalog_sha256,
          total_tools: catalogIdentity.total_tools,
          active_sessions: sessions.size,
          max_sessions: maxSessions,
          idle_timeout_ms: idleTimeoutMs,
        }),
      );
      return;
    }
    if (url.pathname === "/mcp") {
      void handleMcpRequest(req, res).catch((cause) => {
        if (!res.headersSent) {
          res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
          res.end(
            JSON.stringify({
              ok: false,
              error: cause instanceof Error ? cause.message : String(cause),
            }),
          );
        }
      });
      return;
    }
    res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: false, error: "Not Found" }));
  });

  await new Promise<void>((resolveListen, rejectListen) => {
    httpServer.once("error", rejectListen);
    httpServer.listen(requestedPort, host, () => {
      httpServer.removeListener("error", rejectListen);
      resolveListen();
    });
  });

  const addr = httpServer.address();
  const port = typeof addr === "object" && addr !== null ? addr.port : requestedPort;
  boundPort = port;

  return {
    port,
    host,
    mcpUrl: `http://${host}:${String(port)}/mcp`,
    healthUrl: `http://${host}:${String(port)}/health`,
    catalogSha256: catalogIdentity.catalog_sha256,
    close: async () => {
      clearInterval(sweepTimer);
      for (const sid of [...sessions.keys()]) {
        await closeSession(sid);
      }
      await new Promise<void>((res) => httpServer.close(() => res()));
    },
  };
};
