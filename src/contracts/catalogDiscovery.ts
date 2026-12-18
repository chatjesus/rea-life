import { z } from "zod";
import { sha256Hex } from "../domain/canonicalDigest.js";
import type { ToolContract } from "./toolContractTypes.js";

export const HOT_TOOL_NAMES: ReadonlySet<string> = new Set([
  "capture_session",
  "open_capture",
  "pair_phone_camera",
  "close_capture",
  "get_evidence_bundle",
  "inspect_physical_view",
]);

export const DISCOVERY_REFRESH_GUIDANCE =
  "If your MCP client caches tools/list, refresh tools/list after discovery or start with REAL_MCP_TOOL_CATALOG_PROFILE=full.";

export const discoverToolsInputShape = {
  query: z
    .string()
    .trim()
    .optional()
    .describe(
      "Keywords matched against physical reverse-engineering tool names, families, and descriptions (e.g. 'card', 'lip', 'id photo', 'bw', 'shred', 'unwarp', 'rolling shutter', 'rppg', 'solar', 'deblur', 'pen', 'privacy', 'ballistic', 'guitar', 'tap'). Omit to browse all tools.",
    ),
  names: z
    .array(z.string().min(1))
    .min(1)
    .max(20)
    .optional()
    .describe("Exact tool names to load on demand instead of keyword search."),
  load: z
    .boolean()
    .default(true)
    .describe("Enable matching tools for this MCP connection and return their input schemas inline."),
  offset: z.number().int().min(0).default(0),
  limit: z.number().int().min(1).max(20).default(5),
};

export const discoverToolsInputSchema = z.object(discoverToolsInputShape);

export type DiscoverToolsInput = z.infer<typeof discoverToolsInputSchema>;

export interface CatalogDigestIdentity {
  readonly profile: "hot-cold" | "full";
  readonly total_tools: number;
  readonly hot_tools: readonly string[];
  readonly catalog_sha256: string;
}

export const computeCatalogIdentity = (
  contracts: readonly ToolContract[],
  profile: "hot-cold" | "full",
): CatalogDigestIdentity => {
  const manifest = contracts.map((c) => ({
    name: c.name,
    family: c.family,
    hot: c.hot,
    keys: Object.keys(c.inputShape).sort(),
  }));
  return {
    profile,
    total_tools: contracts.length + (profile === "hot-cold" ? 1 : 0),
    hot_tools: [...HOT_TOOL_NAMES].sort(),
    catalog_sha256: sha256Hex(JSON.stringify({ profile, manifest })),
  };
};
