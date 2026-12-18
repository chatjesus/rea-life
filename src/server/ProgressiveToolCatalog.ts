import type { RegisteredTool } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import {
  DISCOVERY_REFRESH_GUIDANCE,
  type DiscoverToolsInput,
  HOT_TOOL_NAMES,
} from "../contracts/catalogDiscovery.js";
import type { ToolContract } from "../contracts/toolContractTypes.js";

interface CatalogEntry {
  readonly contract: ToolContract;
  readonly registered: RegisteredTool;
  readonly shortDescription: string;
}

export class ProgressiveToolCatalog {
  private readonly entries = new Map<string, CatalogEntry>();

  constructor(
    registrations: ReadonlyMap<string, { contract: ToolContract; registered: RegisteredTool }>,
    private readonly profile: "hot-cold" | "full",
    private readonly notifyToolListChanged: () => void,
  ) {
    for (const [name, item] of registrations) {
      this.entries.set(name, {
        contract: item.contract,
        registered: item.registered,
        shortDescription: item.contract.description.slice(0, 240),
      });
    }
    if (this.profile === "hot-cold") {
      for (const [name, entry] of this.entries) {
        if (!HOT_TOOL_NAMES.has(name) && entry.registered.enabled) {
          entry.registered.disable();
        }
      }
    }
  }

  discover(input: DiscoverToolsInput): CallToolResult {
    if (input.names && input.names.length > 0) {
      const unknown = input.names.filter((n) => !this.entries.has(n));
      if (unknown.length > 0) {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  code: "unknown_tool_names",
                  unknown,
                  remediation_action:
                    "Search with `query` first or omit `query` to browse all physical reverse-engineering tools.",
                },
                null,
                2,
              ),
            },
          ],
        };
      }
    }

    const matchedNames = input.names
      ? [...new Set(input.names)]
      : this.rankByQuery(input.query);

    const page = input.names
      ? matchedNames
      : matchedNames.slice(input.offset, input.offset + input.limit);

    let changed = false;
    if (input.load) {
      for (const name of page) {
        const entry = this.entries.get(name);
        if (entry && !entry.registered.enabled) {
          entry.registered.enable();
          changed = true;
        }
      }
    }
    if (changed) {
      try {
        this.notifyToolListChanged();
      } catch {
        // Ignore when transport is not yet attached.
      }
    }

    let loadedCount = 0;
    for (const entry of this.entries.values()) {
      if (entry.registered.enabled) loadedCount++;
    }

    const payload = {
      profile: this.profile,
      inventory_count: this.entries.size,
      loaded_count: loadedCount,
      total_matches: matchedNames.length,
      next_offset:
        input.names === undefined && input.offset + page.length < matchedNames.length
          ? input.offset + page.length
          : null,
      tools: page.map((name) => {
        const entry = this.entries.get(name)!;
        return {
          name,
          family: entry.contract.family,
          enabled: entry.registered.enabled,
          description:
            input.names !== undefined
              ? entry.contract.description
              : entry.shortDescription,
          ...(input.load
            ? {
                parameters: Object.keys(entry.contract.inputShape),
                examples: entry.contract.examples,
              }
            : {}),
        };
      }),
      next_step:
        page.length === 0
          ? "No matching tools. Try broader keywords like 'card', 'shred', 'rolling', 'pen', 'privacy', 'acoustics'."
          : input.load
            ? `Tools enabled. Call them directly by name. ${DISCOVERY_REFRESH_GUIDANCE}`
            : "Call discover_tools with load=true and exact `names` to enable selected tools.",
    };

    return {
      content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
      structuredContent: payload,
    };
  }

  private rankByQuery(query: string | undefined): string[] {
    const q = (query ?? "").trim().toLowerCase();
    if (!q) {
      return [...this.entries.keys()].sort();
    }
    const words = [...new Set(q.split(/\s+/u).filter(Boolean))];
    const scored: { name: string; score: number }[] = [];
    for (const [name, entry] of this.entries) {
      const hay =
        `${name} ${entry.contract.family} ${entry.contract.title} ${entry.contract.description}`.toLowerCase();
      let score = 0;
      for (const w of words) {
        if (name.toLowerCase().includes(w)) score += 3;
        else if (entry.contract.family.toLowerCase().includes(w)) score += 2;
        else if (hay.includes(w)) score += 1;
      }
      if (score > 0) {
        scored.push({ name, score });
      }
    }
    scored.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
    return scored.map((s) => s.name);
  }
}
