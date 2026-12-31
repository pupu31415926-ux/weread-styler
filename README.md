# weread-styler

[![版本](https://img.shields.io/github/package-json/v/pupu31415926-ux/weread-styler?label=%E7%89%88%E6%9C%AC&color=1b88ee)](./CHANGELOG.md)
[![检查](https://github.com/pupu31415926-ux/weread-styler/actions/workflows/ci.yml/badge.svg)](https://github.com/pupu31415926-ux/weread-styler/actions/workflows/ci.yml)
[![许可](https://img.shields.io/badge/license-GPLv3-blue.svg)](./LICENSE)

给[微信读书网页版](https://weread.qq.com)换一张纸：正文和界面整体配色，滚动模式下自由调整页面宽度，并显示书友想法。

![设置面板](docs/images/panel.png)

## 安装

1. 安装脚本管理器 [Tampermonkey](https://www.tampermonkey.net/) 或 [Violentmonkey](https://violentmonkey.github.io/)。
2. **[点此安装脚本](https://raw.githubusercontent.com/pupu31415926-ux/weread-styler/main/weread-style-thoughts.user.js)**，在弹出的页面确认。
3. 打开或刷新任意一本书。

> 装好后没有反应？Chrome 和 Edge 需要在扩展管理页开启「开发者模式」，或在 Tampermonkey 的详情页打开「允许运行用户脚本」。

之后会随脚本管理器自动更新，从 1.x 升级时原有设置全部保留。

## 功能

### 换一张纸

七种预设，或自选任意纸色与字色。微信读书的正文画在 Canvas 上，普通样式改不了字色；脚本在绘制的瞬间换色，再推导出顶栏、按钮、目录、笔记和想法面板的颜色，整个页面是同一张纸。

![七种预设与自定义配色](docs/images/papers.png)

- **日夜两套配色**：跟随微信读书自己的日夜按钮切换，也可以全天用同一套。切换后会核对正文颜色，没有换过来的自动补画。
- **始终看得清**：预设的文字、次要文字和强调色在每一种表面上都达到 WCAG AA（4.5:1）。自选颜色对比不足时会提示，并能一键调到清晰。
- **保留原书彩色**：彩色标题、强调文字可以不统一成字色，与纸色对比不足时只调明暗、不换色相。

### 调整页面宽度

拖动标尺上的纸边，真实页面上会同步画出边线，松手后重新排版并回到原来的阅读位置。也可以选常用宽度，或输入 560～2400px、40～96% 之间的数值。只作用于上下滚动模式。

![拖动标尺调整宽度](docs/images/width.png)

### 滚动模式下看书友想法

微信读书只在双栏模式显示书友想法，脚本把它带到了上下滚动模式：有想法的句子下方会出现虚线，点击打开微信读书原生的热门想法面板，可以点赞、回复和发表。

![书友想法](docs/images/thoughts.png)

- 虚线不会挡住正文里的脚注、插图和选字。
- 加载失败会自动重试；持续失败时，设置面板里可以手动重新加载。

### 自己导入的书也能看

读自己上传的 epub、txt 时，只要书城里有同一本书，就能看到书友在那里留下的想法。脚本在书城里找到它，再按原文把划线放到对应的位置。标点、排版、分章方式、繁简体和个别错字不同，或者文件名很乱，都没关系；在书城里没有购买、没有会员的章节也能显示。

![自己导入的书](docs/images/imported.png)

- 上下滚动与双栏模式都可以。双栏模式下点开想法时，使用脚本自带的浮层，只能查看。
- 找的是哪一本，写在设置面板的「对应书目」里。不对的话点「更换」自己选，也可以不显示这本书的想法。
- 第一次打开一章时，热门的划线先出现，其余的随后补上。结果存在本机，再次打开立刻显示。
- 从版权页、推荐序开始读时，那几页可能找不到对应的书，翻到正文后会自动接上。
- 书城里没有的书、PDF、不同译者的译本，以及没有人留下想法的章节，不会有内容可显示。

## 操作

| 操作 | Windows / Linux | macOS |
| :--- | :--- | :--- |
| 打开或关闭设置面板 | `Alt` `W`，或右侧的调色盘按钮 | `⌥` `W` |
| 跳到下一处、上一处想法 | `Alt` `J`、`Alt` `K` | `⌥` `J`、`⌥` `K` |
| 打开选中的想法 | `Alt` `Enter` | `⌥` `Enter` |
| 关闭面板 | `Esc` | `Esc` |

调色盘按钮上的数字是本章的想法处数。

## 兼容性

在 Chromium 内核上测试，需要 Chrome / Edge 111 或更高版本。按所用的浏览器特性推算，Firefox 121+ 与 Safari 16.4+ 也应可用，但尚未实测，欢迎反馈。

## 隐私

脚本不收集数据，也不访问微信读书以外的任何地址；设置只保存在本机浏览器里。获取想法时，使用的是你已登录的微信读书账号和它自己的接口。

读自己导入的书时，为了找到书城里的同一本，脚本会把书名和正文里的几句话（每句不超过 12 个字，西文不超过 36 个字母）发给微信读书的搜索接口。取到的划线原文与匹配结果存在浏览器的 IndexedDB 里，只在本机使用，60 天没有用到会自动清理。不想这样做，可以关掉「书友想法」，或在「对应书目」里选择不显示这本书的想法。

## 反馈问题

微信读书改版后，部分功能可能失效。请在设置面板底部的「快捷键与备份」里点「复制诊断信息」，粘贴到 [Issue](https://github.com/pupu31415926-ux/weread-styler/issues/new/choose)。诊断信息包含浏览器版本、脚本设置和各项功能的就绪状态，不含书名与账号。

## 参与开发

```bash
npm ci
npm run demo      # 在本地仿真阅读器里预览，不需要登录
npm run build     # 由 src/ 生成根目录下的脚本
npm run verify    # 提交前的全部检查
```

详见 [贡献指南](./CONTRIBUTING.md) 与 [架构说明](./docs/ARCHITECTURE.md)。

截图来自 `npm run demo` 的仿真页面，正文为鲁迅《秋夜》，其中的书友想法是示例。

## 许可

[GPLV3](./LICENSE)。繁简字表取自 [OpenCC](https://github.com/BYVoid/OpenCC)，按 Apache License 2.0 使用。
