---
name: aurora-gesture-christmas
description: 部署并二次定制「极光手势圣诞树」本地互动网页（极光/星空/松林/雪地 + 23000 粒子圣诞树、6 条螺旋光带、顶星、烟花、金雨、流星、爱心描线爆散、粒子双手、轨道光环、点阵 MERRY CHRISTMAS、14 张环绕金框照片墙；MediaPipe 手势：握拳聚树、张掌散星云、移掌旋转、前推放大/后拉缩小、捏合抓照片；空闲自转、鼠标拖拽/滚轮）。当用户要求部署或生成极光/抖音同款手势圣诞树网页、定制标题与祝福文案、调整手势灵敏度或动效参数、排查打不开/卡加载/摄像头问题时使用。必须基于本技能自带模板 assets/app 部署，不要从零重写页面。
agent_created: true
---

# 极光手势圣诞树 · 部署与定制技能

把自研的「极光手势圣诞树」完整工程部署到本地并启动 HTTP 服务，按参数替换首页文案；也可作为二次开发基线，按 `references/customization.md` 调参。

## 核心原则

1. **先部署模板，别从零重写**：页面、依赖、模型都在 `assets/app/`，直接复制后改参数或局部打磨。
2. **必须走本地 HTTP 服务**：`file://` 下浏览器禁止加载 ES 模块与调用摄像头；用 `scripts/deploy_tree.py` 或 `assets/app/start_server.py` 启动。
3. **零第三方依赖**：部署脚本只用 Python 3 标准库；three.js r187、MediaPipe wasm、`hand_landmarker.task`、字体全部离线内置在 `assets/app/vendor` 与 `assets/app/fonts`。
4. **不改原 `shiguang-christmas-tree` 技能**：本技能是独立的新包，不要覆盖别人的技能目录。

## 快速部署

从需求里取参数（无特殊说明就用默认值），运行：

```bash
python "<skill_dir>/scripts/deploy_tree.py" [参数]
```

| 参数 | 说明 | 默认 / 示例 |
| :--- | :--- | :--- |
| `--dest` | 部署目标文件夹 | 默认桌面 `极光手势圣诞树` |
| `--port` | 本地起始端口（被占会自动顺延） | 默认 `5288` |
| `--page-title` | 浏览器标签页标题 | `Merry Christmas · 极光手势圣诞树` |
| `--headline` | 左侧手写体大标题 | `Merry Christmas` |
| `--subtitle` | 左侧说明文案，`\n` 换行 | `握拳，星尘聚成一树极光；\n张开手掌，让回忆散作漫天星云。` |
| `--eyebrow` | 标题上方英文小标签 | `CHRISTMAS, IN YOUR HANDS` |
| `--no-launch` | 只复制文件，不启动服务 | 开关 |
| `--no-open` | 启动服务但不自动弹浏览器 | 开关 |

脚本会：复制 `assets/app/` 到目标目录 → 替换 `index.html` 文案 → 生成 `启动圣诞树.bat` → 启动 `start_server.py` 并输出 `READY http://127.0.0.1:<端口>/`。
部署完成后把该地址交给用户，提醒保持服务窗口开启、通过 `http://` 打开（不要双击 index.html）。

## 模板包含什么

| 路径 | 作用 |
| :--- | :--- |
| `assets/app/index.html` | 首页：16:9 舞台、左侧 hero 文案与手势图例、顶部 Replay / Snow / 下载源码、加载遮罩与加载守护 |
| `assets/app/css/style.css` | 布局与视觉样式 |
| `assets/app/js/aurora-app.js` | 场景 + 手势 + 照片 + 电影层 + 鼠标交互（唯一主逻辑） |
| `assets/app/js/hand-worker.js` | MediaPipe 手势识别 Worker（GPU 优先、CPU 回退） |
| `assets/app/vendor/three/lib` | three.js r187 模块（**放 lib 不放 build**，见下） |
| `assets/app/vendor/three/examples/jsm` | 后处理（EffectComposer / UnrealBloom / OutputPass 等） |
| `assets/app/vendor/mediapipe`、`vendor/models` | 离线 wasm 与手部模型 `hand_landmarker.task` |
| `assets/app/fonts` | Great Vibes / Cormorant Garamond |
| `assets/app/start_server.py` | 本地静态服务（no-store、正确 MIME、自动找端口） |

**视觉与交互清单**

- 极光帘幕、星空、远/近松林剪影、雾带、雪地、飘雪、流星
- 23000 粒子圣诞树（树形 ↔ 4 臂螺旋星云按粒子错峰插值）、6 条管状螺旋光带、五角星顶星、烟花循环、金色光雨
- 电影层：握拳触发流星 → 粒子双手托举收拢 → 爱心描线 → 爱心爆散；张掌触发轨道光环 → 雪地点阵 `MERRY CHRISTMAS`
- 14 张金框照片排成绕竖轴浅环，随场景一起自转、始终正对镜头
- 手势：握拳聚树 / 张掌散星云 / 移掌旋转 / 前推放大·后拉缩小 / 捏合抓照片；鼠标拖动、滚轮缩放、点击照片放大、上传本地照片
- 空闲约 0.7 秒后场景 + 照片一起慢慢自转（`AUTO_SPIN_SPEED = 0.11 rad/s`）

## 二次定制与排障

- 调参表（树的尺寸/位置、星云亮度、点阵字、爱心、双手、自转速度、推拉灵敏度、烟花等）与手势参数 → 读 `references/customization.md`。
- 用户反馈打不开或卡在「正在点亮极光圣诞树…」、摄像头打不开、改了不生效 → 同样先看 `references/customization.md` 的「排障」章节。
- 要发布成在线分享链接：用发布能力上传部署目录为静态站；**部署会跳过名为 `build` 的目录**，所以 three 模块保留在 `vendor/three/lib/`，`index.html` importmap 指向 `./vendor/three/lib/three.module.js`，不要改回 `build`。线上更新后若外部浏览器仍卡加载，先判断是不是旧 `index.html` 被缓存（加 `&v=时间戳` 或 Ctrl+F5）。
