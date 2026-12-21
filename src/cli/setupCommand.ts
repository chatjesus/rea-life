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
  readonly format: "json" | "toml";
}

const resolveTargets = (home = homedir()): readonly ClientTarget[] => [
  {
    client: "claude",
    configPath: join(home, ".claude.json"),
    format: "json",
  },
  {
    client: "cursor",
    configPath: join(home, ".cursor", "mcp.json"),
    format: "json",
  },
  {
    client: "codex",
    configPath: join(home, ".codex", "config.toml"),
    format: "toml",
  },
];

export interface SetupPlanAction {
  readonly client: SupportedAgentClient;
  readonly configPath: string;
  readonly format: "json" | "toml";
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
      format: t.format,
      exists,
      backupPath: exists ? `${t.configPath}.real-backup` : null,
      command: process.execPath,
      args: [LAUNCHER_SCRIPT, "mcp"],
    };
  });
};

const tomlEscape = (value: string): string =>
  `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

const upsertCodexTomlMcpSection = (
  rawToml: string,
  command: string,
  args: readonly string[],
): string => {
  const block = [
    "[mcp_servers.rea-life]",
    `command = ${tomlEscape(command)}`,
    `args = [${args.map(tomlEscape).join(", ")}]`,
  ].join("\n");
  const sectionRe = /^\[mcp_servers\.(?:"rea-life"|rea-life)\][\s\S]*?(?=^\[|\Z)/m;
  if (sectionRe.test(rawToml)) {
    return rawToml.replace(sectionRe, `${block}\n`).trimEnd() + "\n";
  }
  const trimmed = rawToml.trimEnd();
  return trimmed.length > 0 ? `${trimmed}\n\n${block}\n` : `${block}\n`;
};

export const applySetupPlan = (
  plan: readonly SetupPlanAction[],
): readonly { client: SupportedAgentClient; configPath: string; updated: boolean }[] =>
  plan.map((item) => {
    mkdirSync(dirname(item.configPath), { recursive: true });
    if (item.exists && item.backupPath) {
      copyFileSync(item.configPath, item.backupPath);
    }

    if (item.format === "toml") {
      const rawToml = item.exists ? readFileSync(item.configPath, "utf8") : "";
      const nextToml = upsertCodexTomlMcpSection(rawToml, item.command, item.args);
      writeFileSync(item.configPath, nextToml, "utf8");
      return {
        client: item.client,
        configPath: item.configPath,
        updated: true,
      };
    }

    let existing: Record<string, unknown> = {};
    if (item.exists) {
      const rawJson = readFileSync(item.configPath, "utf8");
      if (rawJson.trim().length > 0) {
        let parsed: unknown;
        try {
          parsed = JSON.parse(rawJson);
        } catch (err) {
          throw new Error(
            `Refusing to overwrite invalid JSON config at ${item.configPath}: ${
              err instanceof Error ? err.message : String(err)
            }`,
          );
        }
        if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
          throw new Error(
            `Refusing to overwrite non-object JSON config at ${item.configPath}.`,
          );
        }
        existing = parsed as Record<string, unknown>;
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
