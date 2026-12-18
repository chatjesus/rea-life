import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { ToolContract } from "../contracts/toolContractTypes.js";
import type { AnalysisError } from "../domain/analysisError.js";
import type { Result } from "../domain/result.js";

export const DEFAULT_AGENT_RESULT_BUDGET_BYTES = 32 * 1024; // 32 KiB (mirrors morluto/rea)

export type OverflowRecovery =
  | { readonly kind: "stateless"; readonly cli_command: string }
  | {
      readonly kind: "retained";
      readonly evidence_id: string;
      readonly resource_uri: string;
      readonly next_tool: "inspect_physical_view";
    }
  | { readonly kind: "committed"; readonly guidance: string };

export class ToolResultDelivery {
  constructor(
    readonly budgetBytes: number = DEFAULT_AGENT_RESULT_BUDGET_BYTES,
  ) {}

  deliver(
    result: Result<Record<string, unknown>, AnalysisError>,
    contract: ToolContract,
  ): CallToolResult {
    if (!result.ok) {
      const projected = result.error.project();
      return {
        isError: true,
        content: [
          {
            type: "text",
            text: JSON.stringify(projected, null, 2),
          },
        ],
      };
    }

    const fullText = JSON.stringify(result.value, null, 2);
    const byteLength = Buffer.byteLength(fullText, "utf8");

    if (byteLength <= this.budgetBytes) {
      return {
        content: [{ type: "text", text: fullText }],
        structuredContent: result.value,
      };
    }

    const evidenceObj = result.value.evidence as
      | Record<string, unknown>
      | undefined;
    const evidenceId =
      typeof evidenceObj?.evidence_id === "string"
        ? evidenceObj.evidence_id
        : undefined;

    const overflow: OverflowRecovery =
      evidenceId !== undefined
        ? {
            kind: "retained",
            evidence_id: evidenceId,
            resource_uri: `real://evidence/${evidenceId}`,
            next_tool: "inspect_physical_view",
          }
        : contract.idempotent
          ? {
              kind: "stateless",
              cli_command: `real ${contract.name.replaceAll("_", "-")} --detail complete --json`,
            }
          : {
              kind: "committed",
              guidance:
                "Operation succeeded and state was committed; do not repeat the call.",
            };

    const boundedEnvelope: Record<string, unknown> = {
      budget_notice: `Complete response (${String(byteLength)} bytes) exceeded inline agent delivery budget (${String(this.budgetBytes)} bytes). Complete Evidence is retained without truncation.`,
      overflow_recovery: overflow,
      summary:
        evidenceObj !== undefined
          ? {
              evidence_id: evidenceObj.evidence_id,
              operation: evidenceObj.operation,
              confidence: evidenceObj.confidence,
              authority: evidenceObj.authority,
              measurements: evidenceObj.measurements,
              normalized_result: evidenceObj.normalized_result,
              limitations: evidenceObj.limitations,
              unknowns: evidenceObj.unknowns,
            }
          : { keys: Object.keys(result.value) },
    };

    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(boundedEnvelope, null, 2),
        },
      ],
      structuredContent: boundedEnvelope,
    };
  }
}
