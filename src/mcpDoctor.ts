import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import {
  computeCatalogIdentity,
  HOT_TOOL_NAMES,
} from "./contracts/catalogDiscovery.js";
import { ALL_TOOL_CONTRACTS } from "./contracts/toolContracts.js";
import { PythonBridgeProvider } from "./providers/PythonBridgeProvider.js";
import { REAL_VERSION } from "./version.js";

const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const REAL_SCRIPT = resolve(PACKAGE_ROOT, "scripts/real.mjs");

export interface DoctorReport {
  readonly healthy: boolean;
  readonly adapter: "production-stdio";
  readonly catalog_identity: ReturnType<typeof computeCatalogIdentity>;
  readonly providers: Awaited<ReturnType<PythonBridgeProvider["checkReadiness"]>>;
  readonly checks: readonly {
    readonly name: string;
    readonly ok: boolean;
    readonly detail: string;
  }[];
}

export const runProductionMcpDoctor = async (): Promise<DoctorReport> => {
  const bridge = new PythonBridgeProvider();
  const providers = await bridge.checkReadiness();
  const catalogIdentity = computeCatalogIdentity(ALL_TOOL_CONTRACTS, "hot-cold");
  const checks: { name: string; ok: boolean; detail: string }[] = [
    {
      name: "python_bridge",
      ok: providers.pythonOk && providers.enginePresent,
      detail: providers.pythonOk
        ? `${providers.pythonVersion ?? "python3"} (bridge/engine.py=${String(providers.enginePresent)})`
        : "python3 missing or bridge/engine.py absent",
    },
    {
      name: "ffmpeg_probe",
      ok: providers.ffmpegOk,
      detail: providers.ffmpegVersion ?? "ffmpeg not found on PATH",
    },
  ];

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [REAL_SCRIPT, "mcp"],
    cwd: PACKAGE_ROOT,
  });
  const client = new Client(
    { name: "real-mcp-doctor", version: REAL_VERSION },
    { capabilities: {} },
  );

  try {
    await client.connect(transport);
    checks.push({
      name: "mcp_stdio_handshake",
      ok: true,
      detail: `Connected to ${client.getServerVersion()?.name ?? "server"}@${client.getServerVersion()?.version ?? "?"}`,
    });

    const initialList = await client.listTools();
    const names = new Set(initialList.tools.map((t) => t.name));
    const expectedHot = [...HOT_TOOL_NAMES, "discover_tools"];
    const missingHot = expectedHot.filter((n) => !names.has(n));
    checks.push({
      name: "progressive_hot_catalog",
      ok: missingHot.length === 0 && initialList.tools.length === expectedHot.length,
      detail: `Observed ${String(initialList.tools.length)} initial hot tools (expected ${String(expectedHot.length)})`,
    });

    const discoverRes = await client.callTool({
      name: "discover_tools",
      arguments: { query: "card riffle", load: true },
    });
    const afterList = await client.listTools();
    const loadedCard = afterList.tools.some(
      (t) => t.name === "analyze_card_riffle",
    );
    checks.push({
      name: "dynamic_tool_discovery",
      ok: !discoverRes.isError && loadedCard,
      detail: loadedCard
        ? "discover_tools dynamically enabled analyze_card_riffle"
        : "analyze_card_riffle was not enabled after discover_tools",
    });

    const sessionRes = await client.callTool({
      name: "capture_session",
      arguments: {},
    });
    checks.push({
      name: "session_roundtrip",
      ok: !sessionRes.isError,
      detail: !sessionRes.isError
        ? "capture_session round-trip succeeded"
        : "capture_session returned error",
    });
  } catch (cause) {
    checks.push({
      name: "mcp_stdio_runtime",
      ok: false,
      detail: cause instanceof Error ? cause.message : String(cause),
    });
  } finally {
    try {
      await transport.close();
      checks.push({
        name: "transport_cleanup",
        ok: true,
        detail: "Owned stdio child closed cleanly",
      });
    } catch (cause) {
      checks.push({
        name: "transport_cleanup",
        ok: false,
        detail: cause instanceof Error ? cause.message : String(cause),
      });
    }
  }

  return {
    healthy: checks.every((c) => c.ok),
    adapter: "production-stdio",
    catalog_identity: catalogIdentity,
    providers,
    checks,
  };
};
