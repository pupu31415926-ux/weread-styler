# weread-styler · 微信读书网页版样式与书友想法增强

[![Version](https://img.shields.io/badge/version-1.1.0-1b88ee.svg)](https://github.com/pupu31415926-ux/weread-styler/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](./LICENSE)
[![Tampermonkey](https://img.shields.io/badge/Tampermonkey-UserScript-00485B.svg)](https://www.tampermonkey.net/)

针对 **微信读书网页端**（`https://weread.qq.com/web/reader/*`）开发的 Tampermonkey / Violentmonkey 用户脚本，一站式提供 **无断层护眼配色渲染**、**滚动模式多档位/自定义宽度调节** 以及 **滚动模式下加载并查看书友想法** 三大能力。

---

## 一键安装

1. 确保浏览器已安装 [Tampermonkey（篡改猴）](https://www.tampermonkey.net/) 或 [Violentmonkey（暴力猴）](https://violentmonkey.github.io/) 扩展。
   > **Chrome / Edge (Manifest V3) 提示**：首次使用 Tampermonkey 时，请在浏览器 `chrome://extensions/` 扩展管理页开启右上角 **「开发者模式」**（或在 Tampermonkey 详情中开启 **「允许运行用户脚本」**）。若追求最佳首屏零闪烁体验，可在 Tampermonkey「设置 → 实验性 → 注入模式」中设为 **「即时 (Instant)」**。
2. 点击下方链接即可自动弹出脚本安装界面：

   👉 **[点击一键安装 `weread-style-thoughts.user.js`](https://raw.githubusercontent.com/pupu31415926-ux/weread-styler/main/weread-style-thoughts.user.js)**

3. 安装完成后，从微信读书书架站内点击进入书籍或直接打开阅读页面（`https://weread.qq.com/web/reader/...`）即可生效。

---

## 核心特性

### 1. 背景与正文色彩渲染 + 原生功能按钮无断层融合
- **Canvas 画布级正文重绘**：微信读书网页版正文采用 `<canvas>` 渲染，常规 CSS `color` 无法修改字色。本脚本在 `document-start` 阶段接管 `CanvasRenderingContext2D.prototype.fillText / strokeText`，实时重绘正文字色，同时保留搜索/选中高亮蓝与图注次级文字层次。
- **全界面控件同色系派生**：根据当前背景色与文字色的色相及相对亮度（WCAG Luminance），自动推导页外底色、顶栏、右侧悬浮功能按钮组（目录/笔记/AI/字号/翻译/日夜切换）、底栏「下一章」按钮、目录/笔记抽屉及想法弹窗的同色系表面色与边框色，彻底告别纯白/纯黑按钮与主页面割裂断层。
- **两种融合层次可选**：支持 **「同色微浮雕」**（保留柔和立体层次）与 **「一体无边界」**（极简沉浸）。
- **单色图标明暗自动适配**：在原生浅色模式下选用深色主题（或反之）时，自动翻转原生单色 PNG 图标明暗，防止图标隐形。
- **8 套预设 + 自由取色**：内置 *原生默认、羊皮暖黄、豆沙青绿、杏仁米白、水墨雅灰、藕荷浅粉、松烟暗夜、深空夜读*，并支持取色器与 `#HEX` 自定义任意背景色和文本色。自定义配色单独保存，切换预设不会覆盖；在某个预设上直接取色，则以该预设为起点微调。
- **保留原书彩色（可选）**：默认将正文统一为主题文字色；在设置面板打开「保留原书彩色」后，彩色标题、强调文字等会保留原书颜色。与当前背景对比度不足 4.5:1 时，保持色相并自动调整明暗，避免看不清。

### 2. 滚动模式多档位与自定义阅读宽度
- **常用宽度一键切换**：内置 `800px`（紧凑）、`1000px`（官方默认）、`1120px`（适中）、`1280px`（宽屏推荐）、`1440px`（大屏舒展）、`85%`（自适应宽屏）六个档位。
- **自由数值与单位**：支持滑块拖拽与精确数值输入，支持 `px`（560～2400）与 `%`（40～96）单位自由切换。
- **无损重排与边缘对齐**：调整宽度后自动触发阅读器底层重排 Canvas 画布，并**自动恢复当前阅读字数偏移位置**；右侧悬浮工具栏及目录/笔记抽屉自动贴合新宽度边缘（窄屏自动防溢出）；仅作用于上下滚动模式，不干扰双栏翻页布局。

### 3. 滚动模式下加载并交互「书友想法」
- **原生模块无损接入**：微信读书网页版默认仅在双栏翻页模式下加载书友想法。本脚本在运行时接入微信读书内部 `bookReviewNew` 数据模块与原生 `ReaderFloatReviewWithRange` 热门想法浮层组件。
- **完整原生交互体验**：在上下滚动阅读正文下方精准对齐渲染低干扰虚线标注（支持开关与虚线浓度调节，拖拽划词自动避让不误触）。网络波动导致加载失败时会自动重试。单击虚线即可呼出**微信读书原生热门想法面板**，支持浏览书友想法、滚动加载更多、点赞/取消赞、查看评论详情与回复、发表想法、复制与划线。

---

## 使用说明

| 操作 | 方式 |
| :--- | :--- |
| **打开/关闭设置面板** | 点击右下角悬浮按钮栏末尾的 **调色盘按钮**，或按快捷键 **`Alt + W`**（macOS 为 **`Option + W`**），再按一次或按 `Esc` 关闭 |
| **查看本章书友想法数量** | 右下角调色盘按钮右上角的蓝色角标，以及设置面板中的状态标签实时显示本章想法划线数 |
| **查看/互动书友想法** | 在上下滚动模式下，单击正文下方带有虚线的句子即可打开原生想法面板 |
| **运行状态诊断** | 在浏览器控制台（F12）输入 `window.__wrStyleThoughtsEnhancer.status` 查看挂载状态 |

---

## 问题反馈与贡献

如遇微信读书前端改版导致样式或想法加载异常，欢迎提交 [Issue](https://github.com/pupu31415926-ux/weread-styler/issues)，并附上浏览器控制台执行 `window.__wrStyleThoughtsEnhancer.status` 的输出结果。

## 开源许可

本项目基于 [MIT License](./LICENSE) 开源。
