export type RetryClassification = "never" | "same_call" | "after_remediation";

export type ErrorCategory =
  | "input_contract"
  | "target_failure"
  | "sensor_degraded"
  | "resource_constraint"
  | "privacy_guardrail"
  | "execution_failure";

export interface AnalysisErrorProjection {
  readonly tag: string;
  readonly code: string;
  readonly category: ErrorCategory;
  readonly operation: string;
  readonly message: string;
  readonly retry: RetryClassification;
  readonly remediation_action: string;
  readonly details?: Readonly<Record<string, unknown>>;
}

export class AnalysisError extends Error {
  readonly tag: string;
  readonly code: string;
  readonly category: ErrorCategory;
  readonly operation: string;
  readonly retry: RetryClassification;
  readonly remediationAction: string;
  readonly details?: Readonly<Record<string, unknown>>;

  constructor(options: {
    readonly tag: string;
    readonly code: string;
    readonly category: ErrorCategory;
    readonly operation: string;
    readonly message: string;
    readonly retry: RetryClassification;
    readonly remediationAction: string;
    readonly details?: Readonly<Record<string, unknown>>;
  }) {
    super(options.message);
    this.name = options.tag;
    this.tag = options.tag;
    this.code = options.code;
    this.category = options.category;
    this.operation = options.operation;
    this.retry = options.retry;
    this.remediationAction = options.remediationAction;
    this.details = options.details;
  }

  project(): AnalysisErrorProjection {
    return {
      tag: this.tag,
      code: this.code,
      category: this.category,
      operation: this.operation,
      message: this.message,
      retry: this.retry,
      remediation_action: this.remediationAction,
      ...(this.details === undefined ? {} : { details: this.details }),
    };
  }
}

export const inputContractError = (
  operation: string,
  message: string,
  remediationAction: string,
  details?: Readonly<Record<string, unknown>>,
): AnalysisError =>
  new AnalysisError({
    tag: "AnalysisInputError",
    code: "invalid_input",
    category: "input_contract",
    operation,
    message,
    retry: "never",
    remediationAction,
    details,
  });

export const targetFailureError = (
  operation: string,
  kind: "unrecognized" | "malformed" | "unsupported" | "not_found",
  path: string,
  detail: string,
  remediationAction: string,
  observedFacts?: Readonly<Record<string, unknown>>,
): AnalysisError =>
  new AnalysisError({
    tag: "AnalysisTargetFailureError",
    code: `target_${kind}`,
    category: "target_failure",
    operation,
    message: `${kind.toUpperCase()} physical target for ${operation} at ${path}: ${detail}`,
    retry: "never",
    remediationAction,
    details: { path, kind, ...observedFacts },
  });

export const privacyGuardrailRefusal = (
  operation: string,
  reason: string,
): AnalysisError =>
  new AnalysisError({
    tag: "PrivacyGuardrailRefusalError",
    code: "privacy_guardrail_refused",
    category: "privacy_guardrail",
    operation,
    message: `Refused by REAL Responsible-Use Guardrail during ${operation}: ${reason}`,
    retry: "never",
    remediationAction:
      "rea-life only performs authorized self-auditing and opaque masking on media you own or have explicit permission to process.",
  });

export const resourceConstraintError = (
  operation: string,
  resource: "file-size" | "transport" | "timeout" | "capacity",
  reason: string,
  remediationAction: string,
  details?: Readonly<Record<string, unknown>>,
): AnalysisError =>
  new AnalysisError({
    tag: "AnalysisResourceConstraintError",
    code: `resource_${resource}`,
    category: "resource_constraint",
    operation,
    message: `Resource constraint (${resource}) during ${operation}: ${reason}`,
    retry: resource === "capacity" ? "same_call" : "after_remediation",
    remediationAction,
    details,
  });

export const bridgeExecutionError = (
  operation: string,
  detail: string,
  remediationAction = "Run `real doctor` to verify python3 and ffmpeg availability.",
  details?: Readonly<Record<string, unknown>>,
): AnalysisError =>
  new AnalysisError({
    tag: "BridgeExecutionError",
    code: "bridge_execution_failed",
    category: "execution_failure",
    operation,
    message: `Physical compute bridge failed in ${operation}: ${detail}`,
    retry: "after_remediation",
    remediationAction,
    details,
  });
