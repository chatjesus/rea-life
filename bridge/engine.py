#!/usr/bin/env python3
"""
Authenticated deterministic physical-world compute bridge for rea-life (REAL).
Mirrors morluto/rea's isolated PrivateRuntimeRoot + HMAC token contract.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import platform
import sys
import traceback
from typing import Any, Callable, Dict

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from solvers_burst import run_align_burst_superres  # noqa: E402
from solvers_kinematics import (  # noqa: E402
    run_analyze_card_riffle,
    run_open_capture,
    run_solve_rigid_body_acoustics,
    run_trace_pen_kinematics,
)
from solvers_optics_privacy import (  # noqa: E402
    run_analyze_vibro_acoustics,
    run_audit_privacy_exposure,
    run_decode_rolling_shutter,
    run_reconstruct_shredded_document,
)
from solvers_superpowers import (  # noqa: E402
    run_enhance_optical_forensics,
    run_measure_rppg_pulse,
    run_reverse_guitar_tab,
    run_solve_room_solar_blinds,
    run_unwarp_document,
)
from solvers_media_vision import (  # noqa: E402
    run_analyze_lip_kinematics,
    run_format_id_photo,
    run_restore_bw_photo,
)

DISPATCH_TABLE: Dict[
    str, Callable[[Dict[str, Any], Dict[str, Any], str], Dict[str, Any]]
] = {
    "open_capture": run_open_capture,
    "align_burst_superres": run_align_burst_superres,
    "analyze_card_riffle": run_analyze_card_riffle,
    "trace_pen_kinematics": run_trace_pen_kinematics,
    "solve_rigid_body_acoustics": run_solve_rigid_body_acoustics,
    "reconstruct_shredded_document": run_reconstruct_shredded_document,
    "unwarp_document": run_unwarp_document,
    "decode_rolling_shutter": run_decode_rolling_shutter,
    "enhance_optical_forensics": run_enhance_optical_forensics,
    "measure_rppg_pulse": run_measure_rppg_pulse,
    "solve_room_solar_blinds": run_solve_room_solar_blinds,
    "reverse_guitar_tab": run_reverse_guitar_tab,
    "analyze_vibro_acoustics": run_analyze_vibro_acoustics,
    "audit_privacy_exposure": run_audit_privacy_exposure,
    "analyze_lip_kinematics": run_analyze_lip_kinematics,
    "format_id_photo": run_format_id_photo,
    "restore_bw_photo": run_restore_bw_photo,
}


def main() -> int:
    token = os.environ.get("REAL_BRIDGE_TOKEN", "")
    raw_in = sys.stdin.read()
    if not raw_in.strip():
        sys.stdout.write(json.dumps({"ok": False, "error": "Empty bridge request"}) + "\n")
        return 1

    try:
        req = json.loads(raw_in)
        if not isinstance(req, dict):
            raise ValueError("Bridge request must be a JSON object")
    except Exception as exc:
        sys.stdout.write(
            json.dumps({"ok": False, "error": f"Invalid bridge JSON request: {exc}"}) + "\n"
        )
        return 1

    operation = str(req.get("operation", ""))
    auth_mac = (
        hmac.new(token.encode("utf-8"), operation.encode("utf-8"), hashlib.sha256).hexdigest()
        if token
        else ""
    )

    handler = DISPATCH_TABLE.get(operation)
    if handler is None:
        sys.stdout.write(
            json.dumps(
                {
                    "ok": False,
                    "auth_mac": auth_mac,
                    "error": f"Unsupported bridge operation: {operation}",
                }
            )
            + "\n"
        )
        return 1

    try:
        payload = req.get("payload") or {}
        target = payload.get("target") or {}
        params = payload.get("parameters") or {}
        out_dir = str(payload.get("artifact_output_dir") or req.get("work_dir") or ".")
        os.makedirs(out_dir, exist_ok=True)
        out = handler(target, params, out_dir)
        envelope = {
            "ok": True,
            "auth_mac": auth_mac,
            "provider": {
                "id": "real-python-physics",
                "name": "REAL Deterministic Physics, Optics & Acoustics Bridge",
                "version": f"1.0.0-py{platform.python_version()}",
            },
            **out,
        }
        sys.stdout.write(json.dumps(envelope) + "\n")
        return 0
    except Exception as exc:
        sys.stderr.write(traceback.format_exc())
        sys.stdout.write(
            json.dumps(
                {
                    "ok": False,
                    "auth_mac": auth_mac,
                    "error": f"{type(exc).__name__}: {exc}",
                }
            )
            + "\n"
        )
        return 0


if __name__ == "__main__":
    raise SystemExit(main())
