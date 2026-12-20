# Changelog

本项目的所有重要版本变更均记录于此。

## [1.0.4] - 2026-12-17

### Fixed & Improved
- 修复 `WeakSet.size` 判断错误，恢复 Vue/Webpack 探测的短路逻辑。
- 修复 Canvas 文本绘制样式泄漏，保留描边文字的颜色与透明度，并在绘制后恢复上下文状态。
- 增加 SPA 换书与离开阅读页时的 controller、watcher、请求、面板和划线层清理。
- 为想法请求增加取消、超时、响应校验和章节竞态保护。
- 合并 Canvas 重绘任务，缓存想法排版结果和几何矩形，过滤无关 DOM 变更。
- 修复阅读路由边界判断和小视口设置面板定位。

## [1.0.3] - 2026-12-17

### Fixed
- 修复 1.0.2 生成主题配色时引用未定义变量 `fgRgb` 的问题。恢复直接打开阅读页和从书架进入时的主题、宽度与设置按钮。
- 在 `document-start` 早于 `<html>` 创建时，等根节点出现后再注入样式，避免脚本提前中断。

## [1.0.2] - 2026-12-17

### Fixed & Improved (P0 / P1 / P2)
- **支持站内 SPA 路由切换与样式零泄漏 (P0)**：`@match` 扩展至 `https://weread.qq.com/web/*` 并监听 `history.pushState / replaceState / popstate`，支持从书架/分类页同标签点书直入生效，返回书架时自动卸载根节点主题变量与 DOM 监听，杜绝样式残留。
- **保留 Canvas 半透明文字层次 (P0)**：`mapCanvasFillStyle` 解析并保留 `rgba()` / `#rrggbbaa` 的 Alpha 透明度，防止注释、引文等淡色文字被强制转为不透明正文色。
- **跨平台快捷键兼容与输入框防误触 (P0)**：通过 `e.code === 'KeyW'` 兼容 macOS `Option + W`，并在输入法组字中（`isComposing`）或焦点位于输入框/富文本编辑器（`.ck-content`）时自动避让。
- **本地配置 Schema 校验与防抖持久化 (P0/P1)**：新增 `sanitizeSettings` 逐字段校验防脏数据注入，`localStorage` 写入改为防抖 + `pagehide` 兜底刷盘。
- **滚动与面板交互性能优化 (P1)**：移除顶栏无视觉收益却逐帧消耗 GPU 的 `backdrop-filter: blur`；移除 CSS 右端 `*` 通配符选择器；新增根节点 22 个 CSS 变量差量比对（`appliedCssVars`）；为想法划线图层添加 `contain: layout style`；取色器与浓度滑块改为 `requestAnimationFrame` 按帧合并更新；全量复用 `HTMLCollection` `O(1)` 判定阅读模式。
- **健壮性、无障碍与多标签同步 (P2)**：新增 Webpack 5 `webpackChunk*` 前向兼容探测、多标签页 `storage` 实时同步、`@inject-into page` Violentmonkey 兼容声明、`localStorage.wrp_debug = '1'` 可选调试日志与 `status.perf` 耗时指标，以及设置面板 `role="dialog"` / `aria-pressed` / `prefers-reduced-motion` 无障碍支持。

## [1.0.1] - 2026-12-17

### Performance
- **修复 Webpack 运行时重复扫描导致的首屏阻塞（核心提速）**：`inspectWebpackRuntime` 对同一 runtime 严格单次执行，移除启动路径上的全量 `Function.prototype.toString()` 扫描；`bookReviewNew` 与原生想法浮层组件改为在正文首屏渲染完成（`DONE`）后的浏览器空闲切片（`requestIdleCallback`）中按需增量解析。
- **消除滚动条出现引发的首屏二次重排**：为滚动阅读模式预设 `overflow-y: scroll` 稳定视口宽度，移除误判滚动条宽度差（`8px`～`17px`）的 `checkInitialCanvasWidth` 二次 `resizeToReCollect` 调用，避免首章重复排版绘制。
- **Canvas 正文绘制 O(1) 颜色缓存**：缓存 `fillStyle` 映射结果并复用小写 `#hex` 状态，仅在颜色实际变化时写入 `ctx.fillStyle`，将每章约 30,000 次浏览器底层颜色解析压缩至个位数。
- **精简 DOM 监听与属性写入**：将根节点全树 `class` 属性监听拆分为 `document.body` 单节点属性监听与按帧（`requestAnimationFrame`）节流的 `childList` 监听，避免 `#preRenderContents` 测算期间触发全局样式失效。
- **书友想法空闲同步与事件委托**：想法接口请求延后至正文首屏渲染完成后空闲执行；整章想法虚线由逐节点绑定事件改为父容器事件委托，大幅降低闭包与内存开销。

## [1.0.0] - 2026-12-17

### Added
- **背景与文本无断层配色渲染**：支持 Canvas 正文实时变色，内置 8 套护眼/暗夜预设与自由 `#HEX` 取色；自动派生顶栏、右侧悬浮功能按钮、底栏按钮及侧边抽屉的同色系表面色与图标明暗适配。
- **滚动模式阅读宽度调节**：内置 6 个常用宽度档位（`800px`～`1440px`、`85%`），支持 `px` / `%` 自定义宽度与无损进度重排。
- **滚动模式书友想法加载**：在上下滚动阅读模式下接入微信读书原生想法数据模块与 `ReaderFloatReviewWithRange` 热门想法面板，支持划线虚线标注、查看想法、点赞、评论与发表想法。
- **可视化设置面板**：在右侧悬浮控制栏集成调色盘按钮与想法计数角标，支持 `Alt + W` 快捷唤起。
