<div align="center">

# REAL (`rea-life`)

**让 AI 拥有一间随身物理实验室。**

*我让电脑听了三声球落地，它预测出了第四声。*

听几声球落地就能估算反弹高度并预测下一次触地时刻，拍一张照片就能分析屏幕灯光频闪，零脑补拼接碎纸条，弹一段吉他自动生成六线谱，外加本地离线证件照与老照片划痕修复——**100% 本地离线运行，零外部 API Key，普通笔记本 CPU 平均耗时 ~224 ms。**

[![在线浏览器实验室](https://img.shields.io/badge/%E2%96%B6%20%E5%9C%A8%E7%BA%BF%E5%AE%9E%E9%AA%8C%E5%AE%A4-%E7%94%A8%E9%BA%A6%E5%85%8B%E9%A3%8E%E7%9B%B4%E6%8E%A5%E8%AF%95%E7%8E%A9%20(%E9%9B%B6%E5%AE%89%E8%A3%85)-00f0ff?style=for-the-badge)](https://chatjesus.github.io/rea-life/)
[![CI](https://img.shields.io/github/actions/workflow/status/chatjesus/rea-life/ci.yml?branch=main&style=for-the-badge&label=CI)](https://github.com/chatjesus/rea-life/actions/workflows/ci.yml)
[![MIT License](https://img.shields.io/badge/License-MIT-18f29c?style=for-the-badge)](../../LICENSE)

[![论文 PDF](https://img.shields.io/badge/%E8%AE%BA%E6%96%87%20PDF-REAL--Bench--15%20(16%2F16)-00f0ff?style=flat-square)](../../paper/real_arxiv_preprint.pdf)
[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-chatjesus-rea-life-84de24de/badge.svg)](https://www.tensorblock.co/mcp/servers/github-chatjesus-rea-life-84de24de)

<sub>[English](../../README.md) · **简体中文** · [浏览器零安装试玩](https://chatjesus.github.io/rea-life/) · [Hugging Face 镜像空间](https://huggingface.co/spaces/chatjesus/rea-life) · [学术论文 PDF](../../paper/real_arxiv_preprint.pdf) · [15 大场景图谱](../viral-scenarios-atlas.md)</sub>

<br />

<img src="../assets/real_showcase_reel.gif" alt="REAL 听三声球落地预测第四声落地时刻演示" width="820" />

<sub>**听三声 → 预测第四声落地时刻**：仅凭前三声撞击时刻（`0.150s`、`0.750s`、`1.200s`），REAL 自动算出首次反弹高度 $h = g\Delta t^2/8$（`44.1 cm`）、恢复系数 $e = 0.7509$，并在第四声落地前给出预测值 `1.5375s`（实测 `1.5360s`，**误差仅 1.5 ms**）。[下载 48kHz 原始 WAV](../../examples/bouncing_ball_e075.wav) · [观看 15 秒带声音 MP4](../assets/real_bounce_prediction_demo.mp4) · [打开浏览器用麦克风实测 →](https://chatjesus.github.io/rea-life/)</sub>

</div>

---

## 为什么做 REAL？

多模态大模型直接看 24–30 帧压缩视频时，亚毫秒级的声学碰撞、高频屏幕频闪和精确几何关系都会在帧采样中丢失，模型只能靠“猜”。

架构灵感来自 [morluto/rea](https://github.com/morluto/rea) 的微内核设计，**REAL** 把普通智能手机的传感器（CMOS 卷帘行扫描、48kHz 无损麦克风、200Hz 陀螺仪）与 **16 个纯 Python 3 标准库 + FFmpeg 确定性物理求解器**统一封装成 **CLI、中英双语本地工作台与渐进式 MCP 服务**，直接接入 Claude Code、Codex 与 Cursor：

- **零重型依赖**：无需 PyTorch、CUDA 或 OpenCV，普通 CPU 平均耗时 **~224 ms**，全部数据 100% 留在本机。
- **诚实拒答机制**：送入纯静音、单次敲击、纯色空白图或低信噪比视频时，明确返回 `insufficient_signal` 与 `null`，绝不编造兜底数字。
- **跨目录不变的内容寻址证据（`ev_<sha256>`）**：严格区分 `observed`（观测）、`derived`（推导）与 `inferred`（先验推断）层级，附带 SI 单位与 `±` 误差区间。
- **MCP 初始上下文体积减少 75.8%**：默认 `hot-cold` 按需加载仅暴露 7 个核心工具（`6,088 B`，对比全量 22 工具 `25,172 B`），调用 `discover_tools` 后再动态加载专业算子。

---

## 30 秒本地复现与接入 AI Agent

依赖：Node.js `>= 20.12`、Python `3.10+`、`ffmpeg`（局域网 HTTPS 手机扫码配对额外需要 `openssl`）。

```bash
git clone https://github.com/chatjesus/rea-life.git
cd rea-life
npm install && npm run build

# 1. 本地一键复现「听三声预测第四声落地」
node scripts/real.mjs solve-rigid-body-acoustics examples/bouncing_ball_e075.wav --json

# 2. 启动中英双语 REAL Studio + 5 秒终端二维码连手机探头（自动本地 HTTPS）
npm run studio:tls

# 3. 一键写入 Claude Code (~/.claude.json) / Cursor (~/.cursor/mcp.json) / Codex (~/.codex/config.toml)
node scripts/real.mjs setup --yes

# 4. 运行 16 项物理基准测试 + 真实 stdio MCP 字节对比
npm run benchmark
```

---

## 三大能力支柱（16 个本地离线求解器）

1. **高频传感物理测量（大模型看不清的毫秒级世界）**：
   - `solve_rigid_body_acoustics`：48kHz 弹跳反弹高度、恢复系数 $e$ 与第 4 次落地时刻预测
   - `decode_rolling_shutter`：单张照片 CMOS 卷帘频闪条纹解调与 IEEE 1789 护眼评估
   - `analyze_vibro_acoustics`：机械手表走时日差听诊（BPH / s/d）、敲击声共振空鼓检测、转速测定
   - `measure_room_rt60` 用单次拍手后的衰减曲线分别估算 RT60 和早期衰减时间 EDT。输入 48 kHz、16 位的单声道或双声道 PCM WAV，或带此音轨的 `.real` 录制包。保留安静的尾音，总时长不超过 12 秒。拟合条件不足的结果返回 `null`。± 表示拟合对计时分辨率和斜率变化的敏感程度，建议在多个位置复测。运行 `node scripts/real.mjs measure-room-rt60 examples/room_decay_450ms.wav --target-rt60-s 0.45 --json` 可复现样例。
   - `measure_rppg_pulse`：非接触面部微血管光学脉搏演示（低信噪比自动拒答）
   - `analyze_card_riffle`：音画同步三联高速洗牌运动学分析
2. **零幻觉文档与影像复原（不脑补假像素）**：
   - `reconstruct_shredded_document`：多起点 2-Opt 碎纸条边界连续性拼接
   - `unwarp_document`：8 自由度单应性透视展平与阴影消除
   - `enhance_optical_forensics`：斜射光浅表压痕增强与 Richardson-Lucy 运动模糊反卷积
   - `restore_bw_photo`：老照片物理划痕/噪点环形四分位距修复与复古上色
3. **100% 本地隐私优先的日常实用工具（不上传云端）**：
   - `format_id_photo`：本地离线一寸/二寸/签证合规证件照匀光换底
   - `reverse_guitar_tab`：48kHz 吉他音频音高识别与六线谱自动转写
   - `trace_pen_kinematics`：无硬件智能笔（笔杆杠杆追踪 + 摩擦声导出笔迹 SVG）
   - `solve_room_solar_blinds`：NOAA 3D 房间太阳轨迹与百叶窗防眩光精确高度计算
   - `analyze_lip_kinematics`：无声片段口型节律分镜（无障碍与配音对轨）
   - `audit_privacy_exposure`：发布前个人图片隐私暴露自检并导出不可逆纯黑遮罩

---

## 评测与边界说明

- 完整技术论文与 16 项合成真值基准详情见 [paper/PAPER_FULL.md](../../paper/PAPER_FULL.md)；真实物理拍摄会受房间混响、软质地面、弯曲纸条和未标定 CMOS 读出时间影响，结果中的 `limitations` 与 `unknowns` 会明确给出误差假设。
- 欢迎在 [Issues #1–#4](https://github.com/chatjesus/rea-life/issues) 和 [Discussions](https://github.com/chatjesus/rea-life/discussions) 一起贡献新的零依赖物理求解器（如镜头锐度 MTF50、多帧超分辨率 等）。MIT 开源协议。
