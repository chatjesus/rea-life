import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const PACKAGE_ROOT = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const LAUNCHER_SCRIPT = resolve(PACKAGE_ROOT, "scripts/real.mjs");

export type SupportedAgentClient = "claude" | "codex" | "cursor";

interface ClientTarget {
  readonly client: SupportedAgentClient;
  readonly configPath: string;
  readonly serverKey: "mcpServers";
}

const resolveTargets = (home = homedir()): readonly ClientTarget[] => [
  {
    client: "claude",
    configPath: join(home, ".claude.json"),
    serverKey: "mcpServers",
  },
  {
    client: "cursor",
    configPath: join(home, ".cursor", "mcp.json"),
    serverKey: "mcpServers",
  },
  {
    client: "codex",
    configPath: join(home, ".codex", "mcp.json"),
    serverKey: "mcpServers",
  },
];

export interface SetupPlanAction {
  readonly client: SupportedAgentClient;
  readonly configPath: string;
  readonly exists: boolean;
  readonly backupPath: string | null;
  readonly command: string;
  readonly args: readonly string[];
}

export const buildSetupPlan = (
  selectedClients?: readonly SupportedAgentClient[],
  home = homedir(),
): readonly SetupPlanAction[] => {
  const targets = resolveTargets(home).filter(
    (t) =>
      !selectedClients ||
      selectedClients.length === 0 ||
      selectedClients.includes(t.client),
  );
  return targets.map((t) => {
    const exists = existsSync(t.configPath);
    return {
      client: t.client,
      configPath: t.configPath,
      exists,
      backupPath: exists ? `${t.configPath}.real-backup` : null,
      command: process.execPath,
      args: [LAUNCHER_SCRIPT, "mcp"],
    };
  });
};

export const applySetupPlan = (
  plan: readonly SetupPlanAction[],
): readonly { client: SupportedAgentClient; configPath: string; updated: boolean }[] =>
  plan.map((item) => {
    mkdirSync(dirname(item.configPath), { recursive: true });
    let existing: Record<string, unknown> = {};
    if (item.exists && item.backupPath) {
      copyFileSync(item.configPath, item.backupPath);
      try {
        existing = JSON.parse(readFileSync(item.configPath, "utf8")) as Record<
          string,
          unknown
        >;
      } catch {
        existing = {};
      }
    }
    const mcpServers =
      typeof existing.mcpServers === "object" && existing.mcpServers !== null
        ? { ...(existing.mcpServers as Record<string, unknown>) }
        : {};
    mcpServers["rea-life"] = {
      command: item.command,
      args: [...item.args],
    };
    const next = { ...existing, mcpServers };
    writeFileSync(item.configPath, JSON.stringify(next, null, 2) + "\n", "utf8");
    return {
      client: item.client,
      configPath: item.configPath,
      updated: true,
    };
  });
