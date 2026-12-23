# 极光手势圣诞树 · Aurora Gesture Christmas Tree

一个用摄像头手势驱动的 3D 极光圣诞树网页。纯前端、零构建、模型与依赖全部离线内置。

**在线试玩**：https://aurora-christmas-tree-53972.app.workbuddy.host/?sharecode=EJ2ION6WNZ
（建议 Chrome / Edge，允许摄像头；没有摄像头也能用鼠标完整操作）

## 效果

- 极光帘幕、星空、松林剪影、雪地、飘雪、流星
- 23000 粒子圣诞树（树形 ↔ 4 臂螺旋星云逐粒子插值）、6 条螺旋光带、顶星、烟花、金色光雨
- 电影层：握拳触发「流星 → 粒子双手托举 → 爱心描线 → 爱心爆散」；张掌触发「轨道光环 → 雪地点阵 MERRY CHRISTMAS」
- 14 张金框照片排成绕竖轴的浅环，随场景同步自转
- 空闲约 0.7 秒后自动慢速旋转

## 手势

| 动作 | 效果 |
| --- | --- |
| 握拳 | 星尘聚合成极光圣诞树（含开场电影层） |
| 张开手掌 | 散成螺旋星云，浮现照片、光环与点阵字 |
| 移动手掌 | 旋转整个场景（树与照片一起转） |
| 张掌前推 / 后拉 | 放大 / 缩小 |
| 捏合手指 | 抓取并放大最近的照片，松手归位 |
| 手离开 | 自动慢速自转 |

鼠标同样可用：拖拽旋转、滚轮缩放、点击照片放大。顶部有 Replay / Snow / 下载源码；左侧可「开启手势」「放入我的照片」（本地读取，不上传）。

## 本地运行

1. 安装 Python 3（仅用标准库）。
2. 在本目录双击 `启动圣诞树.bat`（首次由 `scripts/deploy_tree.py` 生成），或：

```bash
python assets/app/start_server.py
```

3. 浏览器打开终端输出的地址（默认 `http://127.0.0.1:5288/`）。

> 不要直接双击 `index.html`：`file://` 下浏览器禁止加载 ES 模块与调用摄像头，必须走本地 HTTP 服务。

## 作为 WorkBuddy 技能安装

把本仓库整个文件夹放进 `~/.workbuddy/skills/aurora-gesture-christmas/`，重启 WorkBuddy 后说「生成圣诞树」即可自动部署。

## 二次定制

- 部署脚本：`scripts/deploy_tree.py`，支持 `--dest` `--port` `--page-title` `--headline` `--subtitle` `--eyebrow` `--no-launch` `--no-open`
- 调参表与排障：`references/customization.md`
- 页面主逻辑：`assets/app/js/aurora-app.js`；手势 Worker：`assets/app/js/hand-worker.js`

## 技术栈

- Three.js r187（离线，EffectComposer + UnrealBloomPass + OutputPass）
- MediaPipe Hand Landmarker（本地 wasm + `hand_landmarker.task`，运行于 Web Worker）
- 字体：Great Vibes / Cormorant Garamond（本地 woff2）

## 目录

```
├─ SKILL.md                 技能说明（WorkBuddy Agent 读取）
├─ README.md
├─ scripts/deploy_tree.py   一键部署脚本
├─ references/customization.md  调参 / 排障
└─ assets/app/              可直接运行的静态站点模板
   ├─ index.html
   ├─ css/style.css
   ├─ js/aurora-app.js      场景 + 手势 + 照片 + 电影层
   ├─ js/hand-worker.js     手势识别 Worker
   ├─ fonts/                本地字体
   └─ vendor/               离线 three.js、MediaPipe、手部模型
```

## 说明

- 摄像头视频只在本机浏览器内处理，不上传。
- `vendor/three/lib` 是 three.js 模块目录（部署会跳过名为 `build` 的目录，故不使用 `vendor/three/build`）。
