# 贡献指南

## 准备

需要 Node.js 22 或更高版本。

```bash
npm ci
npx playwright install chromium   # 端到端测试使用
```

## 日常流程

1. 修改 `src/` 下的源码。根目录的 `weread-style-thoughts.user.js` 和 `.meta.js` 由构建生成，不要直接改。
2. `npm run build`，再用 `npm run demo` 在 <http://localhost:4173> 预览。
3. `npm run verify` 运行全部检查。
4. 把源码和重新生成的脚本一起提交。产物与源码不一致时 CI 会失败。

| 命令 | 作用 |
| :--- | :--- |
| `npm run build` | 生成脚本与更新检查用的 `.meta.js` |
| `npm run demo` | 本地仿真阅读器；`IMPORTED=1 npm run demo` 预览自己导入的书 |
| `npm run lint`、`npm run typecheck` | 代码规范与类型检查（JSDoc） |
| `npm run test:unit` | 颜色、设置、几何等纯逻辑 |
| `npm run test:e2e` | 在真实 Chromium 里运行完整脚本 |
| `npm run screenshots` | 重新生成 README 截图 |
| `node scripts/bench.js 旧版.user.js` | 与另一个版本对比性能 |

## 微信读书改版了怎么办

1. 从 Issue 里的诊断信息看 `site` 一栏，哪一项是 `false` 或 `missing`，就是哪一项依赖失效。
2. 大多数情况只需要改 `src/site.js`，站点的类名、组件名、接口地址都集中在那里；配色相关的类名在 `src/styles/site.css`。
3. 在 `tests/fixture/` 里同步站点的新结构，补一个会因此失败的用例，再修复。

## 约定

- 站点的名称只出现在 `src/site.js` 和 `src/styles/site.css`。
- 改动设置只通过 `store.patch()`，页面与面板会根据变化的字段自行更新。
- 对站点原生方法的包装必须原样转发参数和返回值，脚本自身出错时不能影响站点。
- 站点返回的内容一律作为文本写入页面，不使用 `innerHTML`。
- 注释说明「为什么」，不复述代码在做什么。

## 发布

1. 更新 `package.json` 的 `version`，在 `CHANGELOG.md` 顶部添加对应版本。
2. `npm run build`，提交到 `main`。已安装的用户会自动更新。
3. 需要 GitHub Release 时，推送 `v` 加版本号的标签（如 `v2.0.0`），工作流会附上脚本并摘取更新日志。
