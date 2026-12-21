import { z } from "zod";
import { digestCanonicalValue } from "./canonicalDigest.js";

export const EVIDENCE_FORMAT_VERSION = "rea-life.evidence/v1" as const;

export const epistemicConfidenceSchema = z.enum([
  "observed",
  "derived",
  "inferred",
]);
export type EpistemicConfidence = z.infer<typeof epistemicConfidenceSchema>;

export const evidenceAuthoritySchema = z.enum([
  "sensor-bundle",
  "degraded-media-file",
  "live-phone-stream",
  "physics-simulation",
  "defensive-self-audit",
]);
export type EvidenceAuthority = z.infer<typeof evidenceAuthoritySchema>;

export const providerIdentitySchema = z.strictObject({
  id: z.string().min(1),
  name: z.string().min(1),
  version: z.string().nullable(),
});

export const providerSelectionSchema = z.strictObject({
  selection_source: z.enum(["request", "auto-best-sensor", "degraded-fallback"]),
  candidates: z.array(
    z.strictObject({
      provider: providerIdentitySchema,
      selected: z.boolean(),
      availability: z.enum(["available", "unavailable"]),
      rejection_codes: z.array(z.string()),
    }),
  ),
});

export const temporalAnchorSchema = z.strictObject({
  start_pts_sec: z.number().nonnegative(),
  end_pts_sec: z.number().nonnegative(),
  frame_range: z.tuple([z.number().int().nonnegative(), z.number().int().nonnegative()]).nullable(),
});

export const uncertaintySchema = z.strictObject({
  plus_minus: z.number().nonnegative().nullable(),
  confidence_level: z.number().min(0).max(1).nullable(),
  basis: z.string().min(1),
});

export const physicalMeasurementSchema = z.strictObject({
  id: z.string().min(1),
  epistemic_tier: epistemicConfidenceSchema,
  quantity: z.string().min(1),
  value: z.unknown(),
  unit: z.string().min(1),
  uncertainty: uncertaintySchema,
  temporal_anchor: temporalAnchorSchema.nullable(),
  visual_proof_path: z.string().nullable(),
  visual_proof_uri: z.string().nullable(),
});

export type PhysicalMeasurement = z.infer<typeof physicalMeasurementSchema>;

export const evidenceSubjectSchema = z.strictObject({
  kind: z.enum(["bundle", "file"]),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  format: z.string().min(1),
  modality: z.enum(["sensor-bundle", "video-media", "audio-media", "still-image"]),
  name: z.string().min(1),
});

export const physicalEvidenceSchema = z.strictObject({
  evidence_id: z.string().regex(/^ev_[0-9a-f]{64}$/),
  evidence_format: z.literal(EVIDENCE_FORMAT_VERSION),
  subject: evidenceSubjectSchema,
  provider: providerIdentitySchema,
  operation: z.string().min(1),
  parameters: z.record(z.string(), z.unknown()),
  caller_input_path: z.string().optional(),
  provider_selection: providerSelectionSchema.optional(),
  confidence: epistemicConfidenceSchema,
  authority: evidenceAuthoritySchema,
  measurements: z.array(physicalMeasurementSchema),
  normalized_result: z.record(z.string(), z.unknown()),
  raw_series: z.unknown().nullable(),
  limitations: z.array(z.string()),
  unknowns: z.array(z.string()),
  evidence_links: z.array(z.string().regex(/^ev_[0-9a-f]{64}$/)),
});

export type PhysicalEvidence = z.infer<typeof physicalEvidenceSchema>;

const ARTIFACT_PATH_KEY_RE =
  /(?:^|_)(?:png|jpg|jpeg|svg|wav|mp4|mov|gif|path|file|dir|uri)$/i;

const sanitizeSemanticResult = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    return value.map(sanitizeSemanticResult);
  }
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (ARTIFACT_PATH_KEY_RE.test(k) && (typeof v === "string" || v === null)) {
        continue;
      }
      out[k] = sanitizeSemanticResult(v);
    }
    return out;
  }
  return value;
};

/**
 * Computes content-addressed `ev_<sha256>` semantic identity.
 * Mirrors morluto/rea/src/domain/evidence.ts: excludes caller_input_path,
 * provider_selection, local visual_proof_path, and local artifact output paths
 * inside normalized_result so analyzing the same physical capture into any
 * output directory yields the exact same Evidence ID.
 */
export const computePhysicalEvidenceId = (
  body: Omit<
    PhysicalEvidence,
    "evidence_id" | "caller_input_path" | "provider_selection"
  >,
): string => {
  const sanitizedMeasurements = body.measurements.map((m) => ({
    id: m.id,
    epistemic_tier: m.epistemic_tier,
    quantity: m.quantity,
    value: m.value,
    unit: m.unit,
    uncertainty: m.uncertainty,
    temporal_anchor: m.temporal_anchor,
  }));
  const semanticCore = {
    evidence_format: body.evidence_format,
    subject: {
      kind: body.subject.kind,
      sha256: body.subject.sha256,
      format: body.subject.format,
      modality: body.subject.modality,
    },
    provider: body.provider,
    operation: body.operation,
    parameters: body.parameters,
    confidence: body.confidence,
    authority: body.authority,
    measurements: sanitizedMeasurements,
    normalized_result: sanitizeSemanticResult(body.normalized_result),
    limitations: body.limitations,
    unknowns: body.unknowns,
    evidence_links: body.evidence_links,
  };
  return `ev_${digestCanonicalValue(semanticCore)}`;
};

export const createPhysicalEvidence = (
  input: Omit<PhysicalEvidence, "evidence_id" | "evidence_format">,
): PhysicalEvidence => {
  const base = {
    evidence_format: EVIDENCE_FORMAT_VERSION,
    ...input,
  };
  const evidence_id = computePhysicalEvidenceId(base);
  const withUris = base.measurements.map((m) => ({
    ...m,
    visual_proof_uri:
      m.visual_proof_path !== null
        ? (m.visual_proof_uri ?? `real://evidence/${evidence_id}/proof/${m.id}`)
        : null,
  }));
  return physicalEvidenceSchema.parse({
    evidence_id,
    ...base,
    measurements: withUris,
  });
};

export const verifyEvidenceIntegrity = (evidence: PhysicalEvidence): boolean => {
  const {
    evidence_id,
    caller_input_path: _callerPath,
    provider_selection: _sel,
    ...rest
  } = evidence;
  return computePhysicalEvidenceId(rest) === evidence_id;
};
