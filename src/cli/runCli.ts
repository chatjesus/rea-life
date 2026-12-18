import { PhysicalSession } from "../application/PhysicalSession.js";
import { computeCatalogIdentity } from "../contracts/catalogDiscovery.js";
import {
  ALL_TOOL_CONTRACTS,
  TOOL_CONTRACTS_BY_NAME,
} from "../contracts/toolContracts.js";
import type { ToolContract } from "../contracts/toolContractTypes.js";
import { runProductionMcpDoctor } from "../mcpDoctor.js";
import { REAL_VERSION } from "../version.js";
import {
  applySetupPlan,
  buildSetupPlan,
  type SupportedAgentClient,
} from "./setupCommand.js";

interface ParsedArgv {
  readonly positionals: readonly string[];
  readonly flags: Readonly<Record<string, string | boolean>>;
  readonly badTokens: readonly string[];
}

const parseArgv = (argv: readonly string[]): ParsedArgv => {
  const positionals: string[] = [];
  // Null-prototype object so keys like `__proto__` are stored as ordinary (and then rejected) flags.
  const flags = Object.create(null) as Record<string, string | boolean>;
  const seenNormalized = new Set<string>();
  const badTokens: string[] = [];
  const duplicateFlags: string[] = [];
  const recordFlag = (key: string, val: string | boolean): void => {
    const norm = key.replaceAll("-", "_");
    if (seenNormalized.has(norm)) duplicateFlags.push(`--${key}`);
    seenNormalized.add(norm);
    flags[key] = val;
  };
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i]!;
    if (token.startsWith("--")) {
      const eq = token.indexOf("=");
      if (eq !== -1) {
        const key = token.slice(2, eq);
        recordFlag(key, token.slice(eq + 1));
      } else {
        const key = token.slice(2);
        const next = argv[i + 1];
        if (next !== undefined && (!next.startsWith("-") || /^-(\d|\.\d)/.test(next))) {
          recordFlag(key, next);
          i++;
        } else {
          recordFlag(key, true);
        }
      }
    } else if (token === "-h") {
      flags.help = true;
    } else if (token === "-v" || token === "--version") {
      flags.version = true;
    } else if (token === "-y") {
      flags.yes = true;
    } else if (token.startsWith("-") && token.length > 1 && !/^-(\d|\.\d)/.test(token)) {
      badTokens.push(token);
    } else {
      positionals.push(token);
    }
  }
  for (const d of duplicateFlags) badTokens.push(`${d} (repeated)`);
  return { positionals, flags, badTokens };
};

const renderBannerHelp = (): string => {
  const lines = [
    `REAL (rea-life) v${REAL_VERSION} — Reverse Engineer Anything in Life`,
    "Smartphone Camera + 48kHz Audio + 200Hz IMU + LiDAR Forensics for AI Agents",
    "",
    "Usage:",
    "  real studio [--port 8788] [--tls]           Launch Desktop + Mobile PWA Studio App with QR Code",
    "  real pair [--port 8788] [--tls]             Start Smartphone Camera & Sensor Probe Gateway with QR Code",
    "  real setup [--dry-run] [--yes] [--client]   Register REAL MCP in Claude Code / Codex / Cursor",
    "  real doctor [--json]                        Run production stdio MCP & physics bridge health check",
    "  real catalog [--json]                       Inspect 22-tool catalog identity hash & families",
    "  real mcp [--http --port 8790]               Run MCP server (stdio default, or Streamable HTTP)",
    "  real <physical-command> [path] [--options]  Run any physical solver directly from CLI",
    "  real --version                              Print version",
    "",
    "Physical Reverse-Engineering Commands (1:1 parity with MCP tools):",
  ];
  for (const c of ALL_TOOL_CONTRACTS) {
    if (!c.cli) continue;
    const cliName = c.name.replaceAll("_", "-");
    const pos = c.cliPositional ? ` <${c.cliPositional}>` : "";
    lines.push(`  real ${(cliName + pos).padEnd(36)} [${c.family}] ${c.title}`);
  }
  lines.push("");
  lines.push("Run `real <command> --help` for exact parameters and examples.");
  return lines.join("\n");
};

const coerceFlagValue = (raw: string | boolean): unknown => {
  if (typeof raw === "boolean") return raw;
  if (raw === "true") return true;
  if (raw === "false") return false;
  if (/^-?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(raw)) return Number(raw);
  if (
    (raw.startsWith("[") && raw.endsWith("]")) ||
    (raw.startsWith("{") && raw.endsWith("}"))
  ) {
    try {
      return JSON.parse(raw) as unknown;
    } catch {
      return raw;
    }
  }
  return raw;
};

export const runOneShotCli = async (argv: readonly string[]): Promise<number> => {
  const { positionals, flags, badTokens } = parseArgv(argv);
  let cmd = positionals[0];

  if ((flags.version === true && !cmd) || cmd === "version") {
    process.stdout.write(`rea-life v${REAL_VERSION}\n`);
    return 0;
  }

  if (cmd === "help" && positionals[1] !== undefined) {
    cmd = positionals[1];
    (flags as Record<string, string | boolean>).help = true;
  }

  if (!cmd || cmd === "help" || (flags.help === true && !cmd)) {
    process.stdout.write(`${renderBannerHelp()}\n`);
    return 0;
  }

  if (cmd === "catalog") {
    const profile =
      flags.profile === "full" ? ("full" as const) : ("hot-cold" as const);
    const identity = computeCatalogIdentity(ALL_TOOL_CONTRACTS, profile);
    const summary = {
      version: REAL_VERSION,
      ...identity,
      cold_tools: ALL_TOOL_CONTRACTS.filter((c) => !c.hot)
        .map((c) => c.name)
        .sort(),
      tools: ALL_TOOL_CONTRACTS.map((c) => ({
        name: c.name,
        cli: `real ${c.name.replaceAll("_", "-")}`,
        family: c.family,
        hot: c.hot,
        title: c.title,
      })),
    };
    if (flags.json === true) {
      process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
    } else {
      process.stdout.write(
        `REAL Catalog v${REAL_VERSION} (${identity.profile}): ${String(identity.total_tools)} tools | sha256=${identity.catalog_sha256}\n`,
      );
      for (const t of summary.tools) {
        process.stdout.write(
          `  ${t.hot ? "[HOT] " : "[COLD]"} ${t.cli.padEnd(36)} [${t.family}] ${t.title}\n`,
        );
      }
    }
    return 0;
  }

  if (cmd === "doctor" || (cmd === "mcp" && positionals[1] === "doctor")) {
    const report = await runProductionMcpDoctor();
    if (flags.json === true) {
      process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    } else {
      process.stdout.write(
        `REAL Doctor: ${report.healthy ? "HEALTHY" : "ISSUES DETECTED"}\n`,
      );
      process.stdout.write(
        `Catalog (${report.catalog_identity.profile}): ${String(report.catalog_identity.total_tools)} tools | sha256=${report.catalog_identity.catalog_sha256.slice(0, 16)}...\n`,
      );
      for (const chk of report.checks) {
        process.stdout.write(
          `  [${chk.ok ? "OK" : "FAIL"}] ${chk.name.padEnd(26)} ${chk.detail}\n`,
        );
      }
    }
    return report.healthy ? 0 : 1;
  }

  if (cmd === "setup") {
    const clientArg =
      typeof flags.client === "string"
        ? ([flags.client] as SupportedAgentClient[])
        : undefined;
    const plan = buildSetupPlan(clientArg);
    if (flags["dry-run"] === true || flags.yes !== true) {
      const payload = {
        mode: flags["dry-run"] === true ? "dry-run" : "preview-awaiting-approval",
        planned_registrations: plan,
        next_command:
          "Run `real setup --yes` (or `real setup --client codex --yes`) to write these additive MCP registrations with automatic backups.",
      };
      process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
      return 0;
    }
    const applied = applySetupPlan(plan);
    process.stdout.write(
      `${JSON.stringify({ ok: true, applied, note: "Restart your AI coding agent to load rea-life." }, null, 2)}\n`,
    );
    return 0;
  }

  if (cmd === "pair" || cmd === "studio") {
    const session = new PhysicalSession();
    const port = typeof flags.port === "string" ? Number(flags.port) : 8788;
    const useTls = flags.tls === true;
    const status = await session.pairGateway.start(port, { tls: useTls });
    const qrText = await session.pairGateway.renderPairQrTerminal();

    process.stdout.write(
      [
        "====================================================================",
        `  REAL // ${cmd === "studio" ? "STUDIO DESKTOP & MOBILE PWA APP" : "SMARTPHONE SENSOR PROBE GATEWAY"} (${status.protocol.toUpperCase()})`,
        "====================================================================",
        `  Desktop Studio : ${status.localStudioUrl ?? ""}`,
        `  LAN Studio     : ${status.studioUrl ?? ""}`,
        `  Phone Probe    : ${status.pairUrl ?? ""}`,
        "--------------------------------------------------------------------",
        "  Scan QR code with your iPhone / Android camera (same Wi-Fi):",
        "",
        qrText ?? "",
        useTls
          ? "  [TLS] Local self-signed HTTPS active (unlocks iOS Safari live camera + 200Hz IMU)."
          : "  [TIP] Pass `--tls` for local HTTPS to unlock inline Safari getUserMedia & IMU on iOS.",
        "  Press Ctrl+C to stop.",
      ].join("\n") + "\n",
    );

    session.pairGateway.setCaptureCallback((bundlePath) => {
      process.stdout.write(
        `\n[+] Received Smartphone .real Sensor Bundle -> ${bundlePath}\n` +
          `    Analyze it now: real open-capture "${bundlePath}" --json\n`,
      );
    });

    if (flags["once-status"] === true) {
      await session.pairGateway.stop();
      return 0;
    }

    await new Promise<void>((res) => {
      process.once("SIGINT", () => res());
      process.once("SIGTERM", () => res());
    });
    await session.pairGateway.stop();
    return 0;
  }

  const toolName = cmd.replaceAll("-", "_");
  const contract: ToolContract | undefined = TOOL_CONTRACTS_BY_NAME.get(toolName);
  if (!contract) {
    process.stderr.write(
      `Unknown command '${cmd}'. Run \`real --help\` to view available commands.\n`,
    );
    return 1;
  }

  if (flags.help === true) {
    process.stdout.write(
      [
        `${cmd} — ${contract.title}`,
        contract.description,
        "",
        `Parameters: ${Object.keys(contract.inputShape).join(", ") || "(none)"}`,
        `Examples: ${JSON.stringify(contract.examples, null, 2)}`,
      ].join("\n") + "\n",
    );
    return 0;
  }

  const inputObj: Record<string, unknown> = {};
  const maxPositionals = contract.cliPositional ? 2 : 1;
  const extraPositionals = positionals.slice(maxPositionals);
  if (contract.cliPositional && positionals[1] !== undefined) {
    inputObj[contract.cliPositional] = positionals[1];
  }
  const allowedKeys = new Set(Object.keys(contract.inputShape));
  const unknownFlags: string[] = [...badTokens];
  const conflicts: string[] = [];
  for (const [k, v] of Object.entries(flags)) {
    if (k === "json" || k === "help") continue;
    const key = k.replaceAll("-", "_");
    if (!allowedKeys.has(key)) {
      unknownFlags.push(`--${k}`);
      continue;
    }
    if (key === contract.cliPositional && inputObj[key] !== undefined) {
      conflicts.push(`--${k} conflicts with positional <${contract.cliPositional}>`);
      continue;
    }
    inputObj[key] = coerceFlagValue(v);
  }
  if (unknownFlags.length > 0 || extraPositionals.length > 0 || conflicts.length > 0) {
    process.stderr.write(
      `${JSON.stringify(
        {
          code: "invalid_cli_arguments",
          command: cmd,
          ...(unknownFlags.length > 0 ? { unknown_flags: unknownFlags } : {}),
          ...(extraPositionals.length > 0 ? { unexpected_positionals: extraPositionals } : {}),
          ...(conflicts.length > 0 ? { conflicts } : {}),
          allowed_flags: [...allowedKeys].map((k) => `--${k.replaceAll("_", "-")}`),
        },
        null,
        2,
      )}\n`,
    );
    return 1;
  }

  const parsed = contract.inputSchema.safeParse(inputObj);
  if (!parsed.success) {
    process.stderr.write(
      `${JSON.stringify({ code: "invalid_cli_arguments", command: cmd, issues: parsed.error.issues }, null, 2)}\n`,
    );
    return 1;
  }

  const session = new PhysicalSession();
  try {
    const res = await session.executeTool(
      contract.name,
      parsed.data as Record<string, unknown>,
    );
    if (!res.ok) {
      process.stderr.write(`${JSON.stringify(res.error.project(), null, 2)}\n`);
      return 1;
    }
    process.stdout.write(`${JSON.stringify(res.value, null, 2)}\n`);
    return 0;
  } finally {
    await session.pairGateway.stop();
  }
};
