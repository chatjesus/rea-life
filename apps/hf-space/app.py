#!/usr/bin/env python3
"""
Hugging Face Spaces Zero-Install Online Demo for REAL (rea-life).
Deploy by copying `apps/hf-space/*`, `bridge/`, and `examples/` into a Gradio HF Space
(and adding `ffmpeg` to `packages.txt`).
"""

from __future__ import annotations

import json
import os
import sys
import tempfile
from typing import Any, Dict, Optional, Tuple

HERE = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(HERE, "../.."))
BRIDGE_DIR = (
    os.path.join(HERE, "bridge")
    if os.path.isdir(os.path.join(HERE, "bridge"))
    else os.path.join(REPO_ROOT, "bridge")
)
EXAMPLES_DIR = (
    os.path.join(HERE, "examples")
    if os.path.isdir(os.path.join(HERE, "examples"))
    else os.path.join(REPO_ROOT, "examples")
)
sys.path.insert(0, BRIDGE_DIR)

from engine import DISPATCH_TABLE  # noqa: E402
import gradio as gr  # noqa: E402

PRESETS: Dict[str, Tuple[str, Dict[str, Any]]] = {
    "reconstruct_shredded_document": ("shredded_receipt_5strips.png", {"background": "auto"}),
    "format_id_photo": ("casual_selfie_portrait.png", {"standard": "cn_1inch", "background_color": "blue", "relight_face": True}),
    "restore_bw_photo": ("vintage_bw_scratched.png", {"colorize": True, "inpaint_scratches": True}),
    "unwarp_document": ("tilted_doc_quad.png", {"enhance_contrast": True}),
    "decode_rolling_shutter": ("pwm_480hz_screen.png", {"sensor_readout_ms": 14.8}),
    "enhance_optical_forensics": ("faded_receipt_relief.png", {"mode": "raking_relief"}),
    "analyze_lip_kinematics": ("silent_lip_visemes.mp4", {"intended_context": "accessibility_or_own_media"}),
    "measure_rppg_pulse": ("rppg_72bpm_pulse.mp4", {"roi": "center"}),
    "solve_rigid_body_acoustics": ("bouncing_ball_e075.wav", {"scenario": "sports_ball_var"}),
    "analyze_vibro_acoustics": ("watermelon_tap_156hz.wav", {"mode": "tap_tomography"}),
    "reverse_guitar_tab": ("guitar_riff_a_minor.wav", {"hop_ms": 150}),
    "audit_privacy_exposure": ("low_blur_redaction_post.png", {"export_safe_masked": True, "intended_action": "self_audit"}),
}


def run_solver(tool_name: str, uploaded_path: Optional[str], params_text: str) -> Tuple[Optional[str], str]:
    preset_file, default_params = PRESETS.get(tool_name, ("", {}))
    media_path = uploaded_path or (os.path.join(EXAMPLES_DIR, preset_file) if preset_file else "")
    params = json.loads(params_text.strip() or "{}") if params_text.strip() else dict(default_params)

    out_dir = tempfile.mkdtemp(prefix="real-hf-")
    ext = os.path.splitext(media_path)[1].lower()
    target = {
        "kind": "file",
        "modality": "video-media" if ext in (".mp4", ".mov", ".webm") else ("audio-media" if ext in (".wav", ".mp3") else "still-image"),
        "format": ext.lstrip(".") or "synthetic",
        "name": os.path.basename(media_path) or "geometry",
        "resolved_path": media_path,
        "video_path": media_path if ext in (".mp4", ".mov", ".webm") else None,
        "audio_path": media_path if ext in (".wav", ".mp3", ".mp4", ".mov") else None,
        "image_path": media_path if ext in (".png", ".jpg", ".jpeg", ".webp") else None,
    }
    res = DISPATCH_TABLE[tool_name](target, params, out_dir)
    norm = res.get("result", {})
    hud = (
        norm.get("annotated_hud_png")
        or norm.get("reconstructed_png")
        or norm.get("compliant_id_photo_png")
        or norm.get("restored_png")
        or norm.get("annotated_risk_hud_png")
        or norm.get("unwarped_png")
        or norm.get("enhanced_png")
    )
    return hud, json.dumps(res, indent=2)


with gr.Blocks(title="REAL (rea-life) Online Physical Studio") as demo:
    gr.Markdown(
        "# REAL (`rea-life`) — Physical-World Evidence Engine for AI Agents\n"
        "Select any deterministic physical/visual solver below (uses built-in `REAL-Bench-15` ground-truth sample if no file is uploaded). "
        "Star on GitHub: **[chatjesus/rea-life](https://github.com/chatjesus/rea-life)**"
    )
    with gr.Row():
        tool_dd = gr.Dropdown(choices=list(PRESETS.keys()), value="reconstruct_shredded_document", label="Physical / Visual Solver")
        file_in = gr.File(type="filepath", label="Optional Custom Image / Video / WAV")
    params_box = gr.Textbox(value=json.dumps(PRESETS["reconstruct_shredded_document"][1]), label="Parameters JSON")
    tool_dd.change(lambda k: json.dumps(PRESETS[k][1]), inputs=tool_dd, outputs=params_box)
    run_btn = gr.Button("Run Deterministic Solver", variant="primary")
    with gr.Row():
        img_out = gr.Image(type="filepath", label="Cyan HUD Visual Proof")
        json_out = gr.Code(language="json", label="Structured PhysicalEvidence Output")
    run_btn.click(run_solver, inputs=[tool_dd, file_in, params_box], outputs=[img_out, json_out])

if __name__ == "__main__":
    demo.launch()
