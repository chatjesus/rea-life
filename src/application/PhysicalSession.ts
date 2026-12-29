import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { PhonePairGateway } from "../capture/PhonePairGateway.js";
import {
  type AnalysisError,
  inputContractError,
  privacyGuardrailRefusal,
  targetFailureError,
} from "../domain/analysisError.js";
import {
  type AdmittedCaptureTarget,
  admitCaptureTarget,
} from "../domain/captureBundle.js";
import { digestCanonicalValue } from "../domain/canonicalDigest.js";
import {
  createPhysicalEvidence,
  type EpistemicConfidence,
  type EvidenceAuthority,
  type PhysicalEvidence,
  type PhysicalMeasurement,
} from "../domain/evidence.js";
import { err, ok, type Result } from "../domain/result.js";
import { PythonBridgeProvider } from "../providers/PythonBridgeProvider.js";

export class PhysicalSession {
  private activeTarget: AdmittedCaptureTarget | null = null;
  private readonly retainedEvidence = new Map<string, PhysicalEvidence>();
  readonly bridge: PythonBridgeProvider;
  readonly pairGateway: PhonePairGateway;

  constructor(
    bridge = new PythonBridgeProvider(),
    pairGateway = new PhonePairGateway(),
  ) {
    this.bridge = bridge;
    this.pairGateway = pairGateway;
    this.pairGateway.setCaptureCallback((bundlePath) => {
      void admitCaptureTarget("auto_pair_ingest", bundlePath)
        .then((res) => {
          if (res.ok) {
            this.activeTarget = res.value;
          }
        })
        .catch(() => undefined);
    });
    this.pairGateway.setStudioHandlers({
      executeTool: async (toolName, args) => {
        const res = await this.executeTool(toolName, args);
        return res.ok
          ? { ok: true, value: res.value }
          : { ok: false, error: res.error.project() };
      },
      listEvidence: () =>
        this.listEvidence().map((e) => ({
          evidence_id: e.evidence_id,
          operation: e.operation,
          subject_name: e.subject.name,
          confidence: e.confidence,
          measurement_count: e.measurements.length,
        })),
    });
  }

  lookupEvidence(evidenceId: string): PhysicalEvidence | undefined {
    return this.retainedEvidence.get(evidenceId);
  }

  listEvidence(): readonly PhysicalEvidence[] {
    return [...this.retainedEvidence.values()];
  }

  private record(evidence: PhysicalEvidence): PhysicalEvidence {
    this.retainedEvidence.set(evidence.evidence_id, evidence);
    return evidence;
  }

  private async resolveTarget(
    operation: string,
    explicitPath?: string,
  ): Promise<Result<AdmittedCaptureTarget, AnalysisError>> {
    if (explicitPath !== undefined && explicitPath.trim().length > 0) {
      return admitCaptureTarget(operation, explicitPath);
    }
    if (this.activeTarget !== null) {
      return ok(this.activeTarget);
    }
    const latestFromPhone = this.pairGateway.status().latestCapturePath;
    if (latestFromPhone !== null) {
      const admitted = await admitCaptureTarget(operation, latestFromPhone);
      if (admitted.ok) {
        this.activeTarget = admitted.value;
      }
      return admitted;
    }
    return err(
      targetFailureError(
        operation,
        "not_found",
        "(active-session)",
        "No active capture is open in this session and no explicit path was supplied.",
        "Call `open_capture` with a file/.real path first, pass `path` explicitly, or call `pair_phone_camera` to beam a live capture from your smartphone.",
      ),
    );
  }

  async executeTool(
    name: string,
    rawArgs: Record<string, unknown>,
  ): Promise<Result<Record<string, unknown>, AnalysisError>> {
    switch (name) {
      case "capture_session": {
        const readiness = await this.bridge.checkReadiness();
        const gateway = this.pairGateway.status();
        return ok({
          active_target: this.activeTarget
            ? {
                name: this.activeTarget.name,
                kind: this.activeTarget.kind,
                modality: this.activeTarget.modality,
                format: this.activeTarget.format,
                sha256: this.activeTarget.sha256,
                path: this.activeTarget.resolvedPath,
                size_bytes: this.activeTarget.sizeBytes,
                has_imu: this.activeTarget.imuPath !== null,
                has_depth: this.activeTarget.depthDirPath !== null,
              }
            : null,
          phone_camera_gateway: gateway,
          retained_evidence_count: this.retainedEvidence.size,
          retained_evidence_ids: [...this.retainedEvidence.keys()],
          providers: readiness,
        });
      }

      case "pair_phone_camera": {
        const action = (rawArgs.action as string | undefined) ?? "start";
        const port = (rawArgs.port as number | undefined) ?? 8788;
        const tls = rawArgs.tls === true;
        if (action === "stop") {
          await this.pairGateway.stop();
          return ok({ status: this.pairGateway.status() });
        }
        if (action === "status" || action === "latest_capture") {
          return ok({ status: this.pairGateway.status() });
        }
        const status = await this.pairGateway.start(port, { tls });
        return ok({
          status,
          instructions: [
            `1. Connect your smartphone to the same Wi-Fi LAN (${status.lanIp}).`,
            `2. Open ${status.pairUrl ?? ""} (Mobile Sensor Probe) or ${status.studioUrl ?? ""} (REAL Studio PWA).`,
            "3. Record high-FPS camera + 48kHz uncompressed WAV + 200Hz IMU and tap 'Beam .real to Agent'.",
          ],
        });
      }

      case "close_capture": {
        const snapshotPath = rawArgs.snapshot_path as string | undefined;
        let exportedTo: string | null = null;
        if (snapshotPath) {
          const full = resolve(snapshotPath);
          mkdirSync(dirname(full), { recursive: true });
          writeFileSync(
            full,
            JSON.stringify(
              {
                exported_at: new Date().toISOString(),
                active_target: this.activeTarget?.name ?? null,
                evidence: this.listEvidence(),
              },
              null,
              2,
            ),
            "utf8",
          );
          exportedTo = full;
        }
        const closedName = this.activeTarget?.name ?? null;
        this.activeTarget = null;
        return ok({
          closed_target: closedName,
          retained_evidence_count: this.retainedEvidence.size,
          snapshot_exported_to: exportedTo,
        });
      }

      case "get_evidence_bundle": {
        const evidenceId = rawArgs.evidence_id as string | undefined;
        const detail = (rawArgs.detail as string | undefined) ?? "summary";
        if (evidenceId !== undefined) {
          const found = this.lookupEvidence(evidenceId);
          if (!found) {
            return err(
              inputContractError(
                name,
                `Evidence ${evidenceId} is not retained in this session.`,
                "Call get_evidence_bundle without evidence_id to list retained IDs.",
              ),
            );
          }
          return ok({
            evidence:
              detail === "summary" ? this.projectSummaryEvidence(found) : found,
          });
        }
        return ok({
          retained_count: this.retainedEvidence.size,
          items: this.listEvidence().map((e) => ({
            evidence_id: e.evidence_id,
            operation: e.operation,
            subject_name: e.subject.name,
            confidence: e.confidence,
            authority: e.authority,
            measurement_count: e.measurements.length,
            resource_uri: `real://evidence/${e.evidence_id}`,
          })),
        });
      }

      case "inspect_physical_view": {
        const evidenceId = String(rawArgs.evidence_id ?? "");
        const offset = Number(rawArgs.offset ?? 0);
        const limit = Number(rawArgs.limit ?? 50);
        const found = this.lookupEvidence(evidenceId);
        if (!found) {
          return err(
            inputContractError(
              name,
              `Evidence ${evidenceId} is not retained in this session.`,
              "Call get_evidence_bundle to list available retained Evidence IDs.",
            ),
          );
        }
        const series = Array.isArray(found.raw_series)
          ? found.raw_series
          : found.raw_series !== null && typeof found.raw_series === "object"
            ? Object.entries(found.raw_series as Record<string, unknown>).map(
                ([k, v]) => ({ key: k, value: v }),
              )
            : [];
        const slice = series.slice(offset, offset + limit);
        const nextOffset =
          offset + slice.length < series.length ? offset + slice.length : null;
        return ok({
          evidence_id: evidenceId,
          operation: found.operation,
          coverage: {
            offset,
            returned: slice.length,
            total_items: series.length,
            next_offset: nextOffset,
          },
          page: slice,
        });
      }

      case "open_capture": {
        const targetRes = await admitCaptureTarget(
          name,
          String(rawArgs.path ?? ""),
        );
        if (!targetRes.ok) return targetRes;
        this.activeTarget = targetRes.value;
        return this.runBridgeBackedOperation(
          name,
          targetRes.value,
          rawArgs,
          "observed",
        );
      }

      case "audit_privacy_exposure": {
        const intended =
          (rawArgs.intended_action as string | undefined) ?? "self_audit";
        if (intended !== "self_audit") {
          return err(
            privacyGuardrailRefusal(
              name,
              `Requested scope '${intended}' is outside the authorized self-audit boundary.`,
            ),
          );
        }
        const targetRes = await this.resolveTarget(
          name,
          rawArgs.path as string | undefined,
        );
        if (!targetRes.ok) return targetRes;
        return this.runBridgeBackedOperation(
          name,
          targetRes.value,
          rawArgs,
          "derived",
          "defensive-self-audit",
        );
      }

      case "solve_room_solar_blinds": {
        const { output_dir: _o, detail: _d, ...semanticSolarArgs } = rawArgs;
        const syntheticTarget: AdmittedCaptureTarget = {
          kind: "bundle",
          sha256: digestCanonicalValue({ op: name, params: semanticSolarArgs }),
          format: "rea-life.spatial-geometry/v1",
          modality: "sensor-bundle",
          name: "room_solar_geometry",
          resolvedPath: "(spatial-geometry)",
          callerPath: "(spatial-geometry)",
          sizeBytes: 0,
          primaryVideoPath: null,
          primaryAudioPath: null,
          primaryImagePath: null,
          imuPath: null,
          depthDirPath: null,
          manifest: null,
        };
        return this.runBridgeBackedOperation(
          name,
          syntheticTarget,
          rawArgs,
          "derived",
          "physics-simulation",
        );
      }

      case "align_burst_superres":
      case "analyze_lip_kinematics": {
        const ctx =
          (rawArgs.intended_context as string | undefined) ??
          "accessibility_or_own_media";
        if (
          ctx === "unauthorized_context" ||
          (name === "align_burst_superres" && rawArgs.intended_context !== "accessibility_or_own_media")
        ) {
          return err(
            privacyGuardrailRefusal(
              name,
              "Unauthorized analysis context is not permitted by REAL Authorized-Use Policy.",
            ),
          );
        }
        const targetRes = await this.resolveTarget(
          name,
          rawArgs.path as string | undefined,
        );
        if (!targetRes.ok) return targetRes;
        return this.runBridgeBackedOperation(
          name,
          targetRes.value,
          rawArgs,
          "derived",
        );
      }

      case "analyze_card_riffle":
      case "trace_pen_kinematics":
      case "solve_rigid_body_acoustics":
      case "reconstruct_shredded_document":
      case "unwarp_document":
      case "restore_bw_photo":
      case "format_id_photo":
      case "decode_rolling_shutter":
      case "enhance_optical_forensics":
      case "measure_rppg_pulse":
      case "reverse_guitar_tab":
      case "analyze_vibro_acoustics": {
        const targetRes = await this.resolveTarget(
          name,
          rawArgs.path as string | undefined,
        );
        if (!targetRes.ok) return targetRes;
        const derivedOps = new Set([
          "decode_rolling_shutter",
          "analyze_vibro_acoustics",
          "unwarp_document",
          "restore_bw_photo",
          "format_id_photo",
          "enhance_optical_forensics",
          "measure_rppg_pulse",
          "reverse_guitar_tab",
        ]);
        const defaultConfidence: EpistemicConfidence = derivedOps.has(name)
          ? "derived"
          : "inferred";
        return this.runBridgeBackedOperation(
          name,
          targetRes.value,
          rawArgs,
          defaultConfidence,
        );
      }

      default:
        return err(
          inputContractError(
            name,
            `Unknown physical operation '${name}'.`,
            "Use discover_tools to inspect supported tool names.",
          ),
        );
    }
  }

  private projectSummaryEvidence(
    evidence: PhysicalEvidence,
  ): Record<string, unknown> {
    const rawCount = Array.isArray(evidence.raw_series)
      ? evidence.raw_series.length
      : evidence.raw_series !== null
        ? 1
        : 0;
    return {
      evidence_id: evidence.evidence_id,
      evidence_format: evidence.evidence_format,
      subject: evidence.subject,
      provider: evidence.provider,
      operation: evidence.operation,
      confidence: evidence.confidence,
      authority: evidence.authority,
      measurements: evidence.measurements,
      normalized_result: evidence.normalized_result,
      limitations: evidence.limitations,
      unknowns: evidence.unknowns,
      evidence_links: evidence.evidence_links,
      retained_resource_uri: `real://evidence/${evidence.evidence_id}`,
      raw_series_summary: {
        retained_items: rawCount,
        continuation:
          rawCount > 0
            ? {
                tool: "inspect_physical_view",
                arguments: {
                  evidence_id: evidence.evidence_id,
                  offset: 0,
                  limit: 50,
                },
              }
            : null,
      },
    };
  }

  private async runBridgeBackedOperation(
    operation: string,
    target: AdmittedCaptureTarget,
    rawArgs: Record<string, unknown>,
    confidence: EpistemicConfidence,
    authorityOverride?: EvidenceAuthority,
  ): Promise<Result<Record<string, unknown>, AnalysisError>> {
    const detail = (rawArgs.detail as string | undefined) ?? "summary";
    const outputDir = resolve(
      (rawArgs.output_dir as string | undefined) ??
        resolve(process.cwd(), ".real-sessions", "artifacts"),
    );
    mkdirSync(outputDir, { recursive: true });

    const { path: _p, detail: _d, output_dir: _o, ...semanticParams } = rawArgs;

    const bridgeRes = await this.bridge.execute(operation, {
      target: {
        kind: target.kind,
        modality: target.modality,
        format: target.format,
        name: target.name,
        resolved_path: target.resolvedPath,
        video_path: target.primaryVideoPath,
        audio_path: target.primaryAudioPath,
        image_path: target.primaryImagePath,
        imu_path: target.imuPath,
        depth_dir: target.depthDirPath,
        manifest: target.manifest,
      },
      parameters: semanticParams,
      artifact_output_dir: outputDir,
    });

    if (!bridgeRes.ok) return bridgeRes;

    const env = bridgeRes.value;
    const measurements: PhysicalMeasurement[] = (env.measurements ?? []).map(
      (m, idx) => ({
        id: String(m.id ?? `m_${String(idx + 1)}`),
        epistemic_tier:
          (m.epistemic_tier as EpistemicConfidence | undefined) ?? "derived",
        quantity: String(m.quantity ?? "unknown_quantity"),
        value: m.value ?? null,
        unit: String(m.unit ?? "unitless"),
        uncertainty: {
          plus_minus:
            typeof (m.uncertainty as Record<string, unknown> | undefined)
              ?.plus_minus === "number"
              ? ((m.uncertainty as Record<string, unknown>).plus_minus as number)
              : null,
          confidence_level:
            typeof (m.uncertainty as Record<string, unknown> | undefined)
              ?.confidence_level === "number"
              ? ((m.uncertainty as Record<string, unknown>)
                  .confidence_level as number)
              : null,
          basis: String(
            (m.uncertainty as Record<string, unknown> | undefined)?.basis ??
              "Deterministic physical extraction",
          ),
        },
        temporal_anchor:
          m.temporal_anchor && typeof m.temporal_anchor === "object"
            ? {
                start_pts_sec: Number(
                  (m.temporal_anchor as Record<string, unknown>)
                    .start_pts_sec ?? 0,
                ),
                end_pts_sec: Number(
                  (m.temporal_anchor as Record<string, unknown>).end_pts_sec ??
                    0,
                ),
                frame_range: Array.isArray(
                  (m.temporal_anchor as Record<string, unknown>).frame_range,
                )
                  ? ([
                      Number(
                        (
                          (m.temporal_anchor as Record<string, unknown>)
                            .frame_range as unknown[]
                        )[0] ?? 0,
                      ),
                      Number(
                        (
                          (m.temporal_anchor as Record<string, unknown>)
                            .frame_range as unknown[]
                        )[1] ?? 0,
                      ),
                    ] as [number, number])
                  : null,
              }
            : null,
        visual_proof_path:
          typeof m.visual_proof_path === "string" ? m.visual_proof_path : null,
        visual_proof_uri: null,
      }),
    );

    const authority: EvidenceAuthority =
      authorityOverride ??
      (target.kind === "bundle" ? "sensor-bundle" : "degraded-media-file");

    const evidence = this.record(
      createPhysicalEvidence({
        subject: {
          kind: target.kind,
          sha256: target.sha256,
          format: target.format,
          modality: target.modality,
          name: target.name,
        },
        provider: env.provider ?? {
          id: "real-python-physics",
          name: "REAL Deterministic Physics & Optics Bridge",
          version: "1.0.0",
        },
        operation,
        parameters: semanticParams,
        caller_input_path: target.callerPath,
        provider_selection: {
          selection_source:
            target.kind === "bundle" ? "auto-best-sensor" : "degraded-fallback",
          candidates: [
            {
              provider: {
                id: "real-python-physics",
                name: "REAL Deterministic Physics & Optics Bridge",
                version: "1.0.0",
              },
              selected: true,
              availability: "available",
              rejection_codes: [],
            },
          ],
        },
        confidence,
        authority,
        measurements,
        normalized_result: env.result ?? {},
        raw_series: env.raw_series ?? null,
        limitations: [...(env.limitations ?? [])],
        unknowns: [...(env.unknowns ?? [])],
        evidence_links: [],
      }),
    );

    if (evidence.normalized_result.hud_overlay) {
      this.pairGateway.broadcastHudOverlay(
        evidence.normalized_result.hud_overlay as Record<string, unknown>,
      );
    }

    return ok({
      evidence:
        detail === "complete" ? evidence : this.projectSummaryEvidence(evidence),
    });
  }
}
