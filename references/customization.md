# QS 极光圣诞树 · 调参与排障参考

所有路径相对 `assets/app/`（部署后即目标目录）。行号会随改动漂移，按符号名搜索。

## 1. 场景与相机（`js/aurora-app.js` 顶部常量）

| 常量 | 默认 | 作用 |
| :--- | :--- | :--- |
| `TREE_H` / `TREE_R` | `9.7` / `3.5` | 树高 / 树底半径；锥形半径 `coneR(y)` 用 `pow(1 - y/TREE_H, 0.84)` |
| `TREE_X` | `3.15` | 树整体右移量（左侧留给 hero 文案），旋转绕 `(TREE_X, 5, 0)` |
| `PHOTO_COUNT` | `14` | 照片数量（网格 4 列 × 4 行取样） |
| `CAM_BASE` | `{x:0, y:5.35, z:20.8}` | 相机基准位 |
| `CAM_TARGET` | `(0.55, 4.95, 0)` | 相机注视点 |
| bloom | `UnrealBloomPass(0.34, 0.52, 0.82)` | 强度在 `animate()` 里动态算：`0.34 + 0.22*hit*solid + 0.075*disp`（粒子树高光叠加，避免星云过曝） |

## 2. 照片墙

在 `createPhotos()` 中：

- 列/行基准：`colsX = [-3.3, -1.1, 1.1, 3.3]`、`rowsY = [2.15, 4.4, 6.6, 8.55]`，加随机抖动。
- 环形排布（为了自转时自然错落）：`ringR = 4.2 + rng()*2.2`，角度 `ringAng = asin(clamp(sxBase / 4.6, -0.95, 0.95))`，`sx = ringR * sin(ringAng)`，`sz = -1.35 + ringR * cos(ringAng) + jitter`；`scale = 0.72 + rng()*0.22`。
- 自转：`photoRoot.rotation.y = rot.y`（与 `world` 同步，照片始终 billboard 正对镜头）；抓取目标用 `photoRoot.worldToLocal(_grabTarget)` 换算。
- 捏合/点击抓取：`grabPhoto()`；命中检测在 `updatePhotos()`。

## 3. 空闲自转与缩放

| 位置 | 默认 | 说明 |
| :--- | :--- | :--- |
| `AUTO_SPIN_SPEED` | `0.11` rad/s | 约 57 秒一圈；调大更快。用真实帧间隔 `rawDt`（上限 0.1）累加到 `rotTarget.y`，低帧率不变速 |
| `rest` 条件 | `now - lastUserAt > 700` | 0.7 秒无操作后 `autoSpin` 阻尼到 1；拖拽 / 张掌 / 捏合 / 识别到手 / 按钮都会刷新 `lastUserAt` |
| `applyZoom()` | `camDistTarget = clamp(CAM_BASE.z / (userZoom * gestureZoom), 14.8, 29.5)` | 滚轮 `userZoom`（指数 0.0012，限 0.66–1.45）与手势 `gestureZoom`（限 0.55–1.60）相乘叠加 |
| 推拉灵敏度 | `zf = clamp(1 + (ratio - 1) * 3.5, 0.62, 1.50)` | `ratio = palmSize / palmRef`，手掌大小约 ±8–10% 变化就到极值；3.5 越大越灵敏 |
| `palmSize` 平滑 | `0.55` | EMA 系数，越大越跟手 |
| 丢手容忍 | `900ms`（`gs.palmSeenAt`） | 短暂丢失不重置基线；重开后保持当前缩放不跳回 |
| `zoomHand` | 非捏合 + （张掌 或 非拳非捏） | 手指略弯也参与缩放；握拳、捏合不缩放 |

## 4. 手势判定（`analyzeHand` / `processHands`）

- 手指伸展：`SEGS = [[5,6,8],[9,10,12],[13,14,16],[17,18,20]]`，`bent > 2.3 && reach > 1.04`，`count` 为伸展手指数。
- 握拳：`count === 0` 或（`count === 1 && !ext[0]`，拇指外只剩食指也算拳）。
- 张掌：`count === 4`。
- 捏合：`pinchD = D(4,8) / palm`，`pinch < 0.42` 且其余至少一指伸展；`pinchHold < 0.56` 做滞回防抖。
- 手掌尺寸：`palmSize = max(D(0,9), D(5,17) * 1.62)`，侧掌压缩时用掌宽兜底。
- 关键点平滑：`smoothHands()` EMA 约 0.62；`processHands` 防抖 40ms；无手容忍 `300ms`（`gs.lastHandAt`）。
- 单指/双指联动：`updateGesture(now)` 负责摄像头/Worker 结果调度。

## 5. 电影层（`animate()` 的 `Film-cut layers` 段）

聚合时钟 `aggT`（握拳 / Replay / 开场触发）：

| 元素 | 时间窗 | 备注 |
| :--- | :--- | :--- |
| 流星 `cometPts` | 0–0.8s | CatmullRom 曲线 + 着色器拖尾，alpha 见 `cAlpha` |
| 粒子双手 `handLeft/handRight` | 0–1.45s | `HAND_S = 0.95`；0.55s 起向中心收拢（`stream`） |
| 爱心描线 `heartMat.uDraw` | 0.55–1.35s | `heartGroup` + 着色器 |
| 爱心爆散 `uBurst` | 1.42–2.22s | 爆成星尘融入粒子树 |

散开时钟 `dispT`（张掌 / 捏合抓取进入散开态后累加）：

| 元素 | 时间窗 | 备注 |
| :--- | :--- | :--- |
| 轨道光环 `handRings` | 0.35–0.9s 浮现 | 3 条椭圆 `rngRing(5.75,1.15)` / `(6.4,0.95)` / `(4.95,0.78)`，透明度 `[0.42,0.3,0.24] * ringOp` |
| 点阵 `MERRY CHRISTMAS` | 0.55s 起逐点拼出（1.3s 完成） | `DOT_S = 0.79`、`DOT_X = 1.85`、`DOT_Y = 0.5`、`DOT_Z = 3.0`；Canvas 自动缩字号到 92% 宽，步长 `step = 6`，点径 `0.036–0.054`，alpha `0.92`；`jit` 限制抖动避免字糊 |

其他节奏：烟花 `loopP = 12.5`（`FW_EVENTS` 控制每组颜色/位置）、金雨每条线速度由 `animate()` 计算、`treeUniforms.uBuild` 树木旋入。

## 6. 树与星云着色器要点

- 粒子树 23000 点，锥形分层 `tier = ((y/TREE_H) * 17) % 1` + 绒边；`aScatter/aSeed` 给每颗粒子一个星云目标位（4 臂螺旋 `makeCloudPoint`：`Math.pow(rng(),0.62)`，`arm = i%4`，`sa = arm*(TAU/4) + rad*0.62 + jitter`）。
- 顶点着色器按 `uDisperse` 在树位与星云位之间按 `aSeed` 错峰插值，星云更亮：点径 `*(1.0 + sw*0.8 + dsp*0.5)`、alpha `*(1.0 + dsp*0.52)`。
- 光带：6 条 `TubeGeometry`，`Math.pow(u,0.72)` 增长，`turns = 3.8/2.8/3.4/2.4/2.6/3.2`。

## 7. 加载守护与缓存

- `index.html` 底部内联脚本：监听 `error` / `unhandledrejection`，加载超过 15 秒仍未出画面时，把原因写进 `#loading` 并显示「点此强制刷新重试」（`./?r=时间戳`）。改动时不要删除。
- `boot()` 里字体等待用 `Promise.race` 限 1.5 秒，避免字体卡住首帧。
- CSS/JS 引用带 `?v=...` 版本号，改完升级这个值可绕开浏览器缓存。
- 浏览器缓存没有 `Cache-Control` 时按 `Last-Modified` 启发式缓存；线上更新后外部浏览器卡旧版 → 加 `&v=时间戳` 打开或 Ctrl+F5。

## 8. 摄像头与手势引擎

- `ensureHandEngine()`：优先 Worker（`js/hand-worker.js`，模块 Worker，GPU 优先、CPU 回退），失败回退主线程 `vision_bundle.mjs`；初始化超时 60s；帧以 `createImageBitmap` 传到 Worker。
- 摄像头错误按 `err.name` 提示：`NotFoundError`（没有摄像头）/ `NotAllowedError`（权限被拒）/ `NotReadableError`（被占用或物理开关关闭）。
- 笔记本摄像头打不开：先查系统隐私权限，再看机身 e-shutter 物理拨杆或 `Fn + 相机键`；设备管理器里没有相机设备说明硬件层未启用。
- 无摄像头时全部功能可用鼠标/按钮操作（拖动旋转、滚轮缩放、点击照片放大、`#btn-gesture` 重试）。

## 9. 发布为在线链接

- 用发布能力上传整个部署目录（静态站，入口 `index.html`）。
- **部署会跳过 `build` 目录**：three 模块必须在 `vendor/three/lib/`，`index.html` 的 importmap 指向 `./vendor/three/lib/three.module.js`；不要在模板里改回 `vendor/three/build`。
- 发布成功后用无头浏览器打开链接，确认 `#loading` 消失、`window.__tree.state.mode` 有值、控制台无 404/报错，再交付链接。
- 线上已发布过的目录再次发布需用户确认；同一目录只会有一个分享链接，换缓存可加 `&v=时间戳`。

## 10. 调试钩子（`window.__tree`）

- `snap(v, pa)` 直接切到聚合(0)/散开(1)并设照片显隐；`setMode('disperse'|'aggregate')`
- `cineSeek(aggT, dispT)` 冻结两套时钟到指定秒数（用于关键帧截图）
- `feedHands(raw)` 喂合成关键点（21 点 `{x,y,z}` 0..1）测试手势；`grab(i)` / `release()`
- `setRot(y)`；`state`、`cine`、`hand` 只读快照
