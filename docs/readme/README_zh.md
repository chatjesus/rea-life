<div align="center">

# REAL (`rea-life`): 现实物理逆向与智能手机传感 HUD

**把手机镜头对准现实世界，全部本地离线解算，精确到毫秒与毫米级输出可复现的物理证据（`ev_<sha256>`）。**

架构参考 [morluto/rea](https://github.com/morluto/rea) 的微内核设计，集成 **桌面 + 手机双端 PWA 可视化工作台（`real studio --tls`）**、**5 秒终端真二维码自动 HTTPS 手机探头（`real pair --tls`）**、**22 个统一 MCP/CLI 工具（15 大确定性物理/视觉算子）** 以及 **`stdio` / Streamable HTTP MCP + Agent Skills**。

[![CI](https://github.com/chatjesus/rea-life/actions/workflows/ci.yml/badge.svg)](https://github.com/chatjesus/rea-life/actions/workflows/ci.yml)
[![Paper & REAL-Bench-15](https://img.shields.io/badge/Paper-REAL--Bench--15%20(16%2F16)-00f0ff?style=flat-square)](../../paper/PAPER_FULL.md)
[![MIT license](https://img.shields.io/badge/license-MIT-00f0ff?style=flat-square)](../../LICENSE)

<sub>[English](../../README.md) · **简体中文** · [技术论文与 `REAL-Bench-15` 评测](../../paper/PAPER_FULL.md) · [15 大物理逆向场景](../viral-scenarios-atlas.md) · [安全策略](../../SECURITY.md)</sub>

<br />

<img src="../assets/real_showcase_reel.gif" alt="REAL 7幕确定性物理与视觉逆向动态演示" width="800" />

</div>

---

## 10 秒本地上手（100% 离线运行，无需任何外部 API Key）

```bash
git clone https://github.com/chatjesus/rea-life.git
cd rea-life
npm install && npm run build

# 1. 启动 REAL Studio 桌面+手机 PWA 工作台（终端直接输出可扫码真二维码 + 自动本地 HTTPS 证书，解锁 iPhone Safari 实时相机与 200Hz 陀螺仪）
npm run studio:tls

# 2. 运行端到端生产级 MCP 握手、22 工具热加载目录与物理算子自检
npm run mcp:doctor

# 3. 一键注册进本机 Claude Code / Codex / Cursor（先 --dry-run 预览）
node scripts/real.mjs setup --dry-run
node scripts/real.mjs setup --yes

# 4. 或启动有状态 Streamable HTTP MCP 服务（内置防 DNS 重绑定与空闲会话回收）
npm run mcp:http

# 5. 一键复现论文中的 REAL-Bench-15（16 项物理真值精度与延迟定量评测）
npm run benchmark
```

---

## 15 大确定性物理与视觉逆向模块一览

1. **三联桌面洗牌声光取证 (`analyze_card_riffle`)**：凸出插牌定位 + 4 倍牌边放大计数 + 48kHz 弹牌突发声波锁定（面向近景魔术研究与桌面运动学教学）。
2. **静音视频口型与下颌微动音素拆解 (`analyze_lip_kinematics`)**：逐帧追踪嘴部开合比、嘴角拉伸与下颌位移，切分音节与 `P/B/M` 闭唇，输出 8 帧放大唇形接触表与波形 HUD（面向无障碍助听、默片修复与配音对齐，代码层强制校验授权场景）。
3. **随手拍合规证件照工作台 (`format_id_photo`)**：自动提取肖像软蒙版、均衡左右脸颊窗户侧光、按 ICAO 1寸/2寸/美签/护照生物几何规范对齐并纯净替换蓝/白/红/浅灰底。
4. **黑白老照片物理划痕修复与光谱上色 (`restore_bw_photo`)**：半径-2 环四分位距精准检出并修补乳剂划痕灰尘、银盐 S 曲线动态范围恢复与分区光谱上色，输出三联档案修复对比图。
5. **碎纸机残片零脑补拼图 (`reconstruct_shredded_document`)**：墨迹感知 + 外页边距约束 2-Opt 图优化，无幻觉精准拼接误碎单据。
6. **8 自由度单应性文档展平 (`unwarp_document`)**：自动检出倾斜四边形纸角，DLT 投影反变换一键展平并去除手机阴影。
7. **30kHz 卷帘快门光学示波器 (`decode_rolling_shutter`)**：利用普通手机 CMOS 逐行扫描单帧测屏幕/灯具 PWM 频闪 Hz 与 IEEE Std 1789-2015 护眼等级。
8. **物理去模糊与侧光压痕显影 (`enhance_optical_forensics`)**：Richardson-Lucy 方向反卷积锐化运动糊片，放大褪色热敏小票与空白便签压痕。
9. **非接触光学心率信号演示 (`measure_rppg_pulse`)**：王氏 POS 皮肤色度投影 + 补零 FFT 演示 45–180 BPM 光学脉搏信号与信噪比（仅供信号处理教学，非医疗设备）。
10. **房间日照与百叶窗光线追踪 (`solve_room_solar_blinds`)**：NOAA 天文太阳高度/方位角 + 三维窗户-桌面射线追踪，精确算出百叶窗遮阳下降高度（cm）。
11. **吉他演奏音频/视频扒六线谱 (`reverse_guitar_tab`)**：48kHz 归一化自相关基频提取 + 指板最小换把优化，输出标准 6 弦 ASCII 六线谱与指板 HUD。
12. **无硬件纸笔轨迹还原 (`trace_pen_kinematics`)**：追踪笔杆上半截杠杆运动 + 刮纸摩擦声，导出手写矢量 SVG 轨迹。
13. **业余球局 3D 弹道鹰眼与刚体声学 (`solve_rigid_body_acoustics`)**：48kHz 碰撞时间差反算弹跳高度（$\frac{1}{8}g\Delta t^2$）、恢复系数 $e$ 与离线刚体力学概率分布。
14. **日常无损声学诊断听诊器 (`analyze_vibro_acoustics`)**：敲击频谱共振检测（蔬果/墙砖空鼓）、机械手表走时日差测表仪（BPH / 日差）、风扇/电机 RPM 测速。
15. **发布前自有素材隐私自检助手 (`audit_privacy_exposure`)**：在发布自有素材前自检反光热区、手部微动作暴露与低强度像素化遮挡，一键导出不可逆纯黑遮罩（代码层严格限定仅限个人自检范围）。

---

## 使用规范与免责声明

本项目完全本地运行，不包含也不收集任何用户数据或云端密钥。所有模块均遵循**合法授权、个人自检、学术研究与本地优先**原则；完整使用边界与安全策略请参阅 [DISCLAIMER.md](../../DISCLAIMER.md) 与 [SECURITY.md](../../SECURITY.md)。
