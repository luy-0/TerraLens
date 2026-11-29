# ADR 2026-11-16：玩家图片预览浮层与地图页面内全屏

- **状态：已接受并实现（自动化单测、typecheck、build 实际通过；已部署到本机正式站点；未做真实手机与浏览器验收）。**
- **日期：2026-11-16。**
- **范围：`apps/web/src/components/room/image-lightbox.tsx`（新增）、`apps/web/src/components/room/player-question-view.tsx`、`apps/web/src/components/map/use-map-fullscreen.ts`（新增）、`apps/web/src/components/map/location-picker.tsx`、`apps/web/src/index.css`。**
- **不改动**：`packages/contracts`、`apps/server`、`docs/api.md`、`tests/e2e`、mapcn 组件文件（`components/ui/map.tsx` 保持安装版本，不重复安装、不覆盖）。

## 背景

两个玩家端问题：

1. **图片看不清**：答题界面的题目图片只有固定高度（手机 `34vh`、桌面 `54vh`），玩家无法放大查看细节，而地理线索经常在细节里。
2. **手机地图无法全屏**：`LocationPicker` 之前把全屏交给 mapcn `MapControls` 的 `showFullscreen`，实现是 `container.requestFullscreen()`。移动端浏览器对普通元素的原生全屏支持情况各不相同（iOS Safari 上长期不可用或行为受限，部分内置浏览器直接拒绝），而原实现既没有特性探测，也没有处理 `Promise` 拒绝，所以手机点全屏按钮没有反应。即使原生全屏可用，全屏元素在弹窗（Radix Dialog 用 `translate` 居中 + `overflow-y-auto`）里也会受包含块与裁切影响。

PM 已决定：

- 图片预览**只在揭题后可进入**，提供可访问的关闭、缩放、重置、拖动平移，手机支持双指缩放；切题不能残留上一题图片；Escape 可关闭；浮层不泄露未揭题图片，不改变计时与提交规则。
- 地图全屏要可靠覆盖手机可用视口，支持进入/退出、Escape、滚动锁定、安全区域与 resize，并**保持同一地图实例和选点 / 缩放状态**；可以优先用页面内全屏替代原生 Fullscreen API；注意编辑弹窗中地图等复用场景的层级与裁切；地图控件不能把点击穿透成选点。

## 决策

### 1. 图片浮层：复用 Radix Dialog，不新增依赖

`ImageLightbox` 用项目已有的 `components/ui/dialog.tsx`（Radix）渲染全屏浮层，获得 portal、焦点圈定、`aria-modal`、Escape 关闭与滚动锁定，避免自研无障碍逻辑。浮层内容改为铺满视口（`100dvh` / `100vw`、无圆角、无边框、黑色背景），并提供可见的标题（题号）与操作提示。

基础 `DialogContent` 自带 `p-5 sm:p-6`，因此内边距必须在桌面断点也显式归零（`p-0 sm:p-0`）；工具栏与缩放舞台各自叠加 `env(safe-area-inset-*)`，小屏（≤320px）工具栏 `flex-wrap` 折成两行，保证按钮不横向溢出、图片不被 Home 指示条遮挡。

### 2. 只在揭题后可达，且不引入新的接口

- 玩家视图只在 `!preparing` 分支渲染“查看大图”触发按钮，`ImageLightbox` 的 `open` 同时受 `previewOpen` 与 `!preparing` 约束，准备期不存在任何入口。
- 浮层只渲染调用方已经拿到的 `question.imageUrl`（准备期完整视图本来就下发同一 URL 用于预加载），即**复用已授权的图片 URL，不新增接口、不新增图片请求路径**，因此不会绕过 `question_not_started` 的服务端拒绝，也不会读取未来题图片。
- 计时、提交、选点规则完全不变：浮层是纯展示层，不写任何业务状态、不发请求。

范围决定：本轮只给**玩家答题界面**接入预览。主持人结果页、玩家结果页与历史详情仍用静态图片（结果页已在图片置顶 ADR 中定型），避免改动共享 `ResultPanel` 与主持人视图。

### 3. 缩放手势用原生 Pointer Events，不引入手势库

- 单指拖动平移；双指捏合缩放（`PointerEvent` + `setPointerCapture`），并把双指中点位移同时作为平移。
- 按钮：缩小（`ZoomOut`）、放大（`ZoomIn`）、重置（`RotateCcw`）、关闭（`X`），全部带中文 `aria-label` 与 `title`；缩放比例用 `aria-live="polite"` 播报。
- 键盘：`+` / `=` 放大、`-` / `_` 缩小、`0` 重置、方向键平移（`Shift` 加速），Escape 由 Radix 关闭浮层。
- 缩放范围 1–4 倍；缩放以指针位置为锚点（按钮与双击同样按锚点计算）；1 倍时强制回中。
- 平移边界按图片在 `object-contain` 下的**实际渲染尺寸**与容器尺寸计算，避免把图片拖出可视区域或在信箱边距里空移。
- `touch-none` + `onDragStart` 阻止默认，避免拖动时页面滚动与原生图片拖拽。

### 4. 切题不残留

三层保证：

1. 玩家视图在 `question.id` 变化与 `preparing` 变真时都会 `setPreviewOpen(false)`；
2. `ImageLightbox` 在 `open` 或 `src` 变化时重置缩放与平移并清空指针状态；
3. 浮层关闭时 Radix 卸载内容，DOM 中不留上一题图片节点。

### 5. 地图全屏改为页面内全屏（不调用 Fullscreen API）

新增 `useMapFullscreen`：把 `LocationPicker` 的根容器在激活时加上 `.map-fullscreen`，即 `position: fixed; inset: 0; width: 100vw; height: 100vh/100dvh; z-index: 90` 并按 `env(safe-area-inset-*)` 做内边距。

- **同一地图实例**：只切根容器定位，`<Map>` 不卸载、不重建，MapLibre 实例、标记、选点、缩放与平移状态天然保留。
- **可靠性**：`100dvh`（带 `100vh` 兜底）跟随移动端地址栏变化；安全区域用 padding 让画布与 MapLibre 控件都不被刘海 / Home 指示条遮挡。容器内的绝对定位叠层（全屏按钮、提示、坐标）**自带** `env(safe-area-inset-*)` 偏移——绝对定位的包含块是 padding box，父容器 padding 不会平移它们，只靠父 padding 会压到刘海与 Home 指示条下面。
- **层级**：`z-index: 90` 高于玩家页固定底栏（`z-30`）与 Radix 遮罩 / 内容（`z-50`），低于 toast（`z-100`）。
- **进入 / 退出**：点击右上角按钮切换（`aria-pressed` 与中文 `aria-label` 随状态变化），Escape 退出。
- **滚动锁定**：`html` / `body` 设 `overflow: hidden`，并按 iOS 可靠做法把 `body` 设为 `position: fixed; top: -scrollY`，`body` 加 `map-fullscreen-active`；退出时逐条还原被改动的内联样式并恢复滚动位置。
- **resize**：进入时立即、并在 0/120/320ms 后各通知一次 `map.resize()`，退出后（样式已还原）再通知一次；`window.resize`、`orientationchange`、`visualViewport.resize` 都触发（50ms 合并），适配旋转与地址栏收放。

### 6. 弹窗内复用场景：解除祖先包含块与裁切

祖先会让 `fixed` 元素失去视口定位或裁切全屏层的属性分两类：

- 创建包含块的：`transform`，以及 `translate` / `rotate` / `scale` 三个独立变换属性（CSS Transforms Level 2），再加 `filter`、`perspective`、`contain`、可能提前创建的 `will-change`；
- 裁切的：`overflow` 非 `visible`。

Tailwind 4 的 `-translate-x-1/2 -translate-y-1/2` 等工具类写的是独立 `translate` 属性而不是 `transform`，只归一化 `transform` 会漏掉 Radix 弹窗内容。因此进入全屏前沿祖先链（到 `body` 为止）把上述属性的计算值（非中性值时）临时置为中性值（`none` / `auto` / `visible`），退出时按保存的内联值与优先级逐条还原。这样题目编辑弹窗（`translate` 居中 + `overflow-y-auto`）里的地图也能真正铺满视口，且退出后弹窗布局完全恢复。

### 7. Escape 只退出全屏，不关闭外层弹窗

Radix Dialog 在 `document` 冒泡阶段监听 Escape。`useMapFullscreen` 在 `window` **捕获阶段**处理 Escape，并 `preventDefault` + `stopPropagation` + `stopImmediatePropagation`，因此“退出全屏”不会同时把编辑弹窗关掉。

### 8. 控件不穿透成选点

全屏按钮放在地图容器内、`Map` 之外（地图未加载也可用），对 `click` 与 `pointerdown` 都 `stopPropagation`。MapLibre 的点击选点监听挂在 canvas 容器上，控件本身不参与；两层保证点击控件不会落点。同时移除 mapcn 的原生 `showFullscreen` 用法，避免同一区域出现两个全屏按钮。

### 9. 不新增依赖、不覆盖 mapcn

手势与全屏全部用原生 API 实现，`package.json` 无改动。`components/ui/map.tsx` 保持原样（不重新安装、不覆盖），mapcn 的 `MapControls` 仍提供缩放 / 指北 / 定位。

## 后果

- 玩家揭题后可点击图片进入独立浮层，用按钮、键盘或双指缩放看清细节；准备期没有任何图片入口，服务端授权规则不变。
- 手机地图全屏不再依赖原生 Fullscreen API，进出全屏保留同一地图实例与选点 / 视野；安全区域、滚动锁定、旋转与地址栏变化都已处理。
- 编辑弹窗中的地图也能全屏，退出后弹窗原样恢复。
- 已知边界：页面内全屏不进入系统级全屏（不隐藏浏览器地址栏）；`fixed` 祖先样式在激活期间被临时改写，若同屏还有其他依赖 `transform` / `translate` 的动画祖先，动画期间可能被拉平（当前页面无此场景）；安全区域与手势仍缺实体设备核验。

## 验证

实际命令、退出码与测试项见 `docs/acceptance.md` 第 17、18 节，部署证据见 `docs/deployment-2026-11-16-image-preview-fullscreen.md`。摘要：

- `apps/web/src/components/room/image-lightbox.test.tsx`（jsdom，7 项）：初始 100% 与图片地址；放大 / 缩小 / 重置与 1 倍禁用；键盘 `+`/`-`/`0`/方向键与 Escape 关闭；关闭按钮卸载图片节点；换图重置（不残留上一题放大）；双指捏合到 200%、单指拖动平移并在边界 clamp；浮层铺满视口且 `p-0` / `sm:p-0` 真正取代基础 `p-5` / `sm:p-6`、工具栏 `flex-wrap` 与工具栏 / 舞台的 `env(safe-area-inset-*)`。
- `apps/web/src/components/map/use-map-fullscreen.test.tsx`（jsdom，5 项）：进入时全屏类、滚动锁定、祖先 `transform` / `translate` / `rotate` / `scale` / `overflow` 均被解除、resize 通知；Escape 退出并逐项还原样式与滚动；Escape 被捕获阶段吞掉（不会关闭外层弹窗）；`window.resize` 触发 resize；同一 DOM 节点（不卸载地图）。删掉 `translate` 处理会让该项真实失败（变异验证）。
- 全量：`pnpm test:web` 12 files / 66 tests、`pnpm typecheck`、`pnpm build` 通过；产物已部署到本机正式站点（`/assets/index-h_PndJtz.js`、`/assets/index-CL1f8mwq.css`，线上与构建字节一致）。
- **未覆盖**：真实 iPhone / Android 手机上的双指缩放、刘海安全区域、地址栏收放；真实浏览器中的地图全屏视觉与弹窗内全屏；Playwright E2E（已冻结，本轮未改未跑）；业务写入验收。
