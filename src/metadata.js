const REPO = 'https://github.com/pupu31415926-ux/weread-styler';
const RAW = 'https://raw.githubusercontent.com/pupu31415926-ux/weread-styler/main';
const FILE = 'weread-style-thoughts';

/** 脚本头。[键, 值] 按顺序输出，版本号来自 package.json @param {string} version @returns {[string, string][]} */
export const metadata = (version) => [
  ['name', '微信读书网页版样式与书友想法增强'],
  ['name:en', 'WeRead Styler'],
  ['namespace', REPO],
  ['version', version],
  ['description', '给微信读书网页版换一张纸：正文与界面整体配色、日夜两套主题、滚动模式自定义页面宽度，并显示书友想法，自己导入的书也可以'],
  ['description:en', 'Paper-like themes, adjustable page width and inline reader thoughts for WeRead (weread.qq.com)'],
  ['author', 'pupu31415926-ux'],
  ['license', 'MIT'],
  ['homepageURL', REPO],
  ['supportURL', `${REPO}/issues`],
  ['downloadURL', `${RAW}/${FILE}.user.js`],
  ['updateURL', `${RAW}/${FILE}.meta.js`],
  ['match', 'https://weread.qq.com/web/*'],
  ['icon', 'https://weread.qq.com/favicon.ico'],
  ['run-at', 'document-start'],
  ['grant', 'none'],
  ['sandbox', 'raw'],
  ['inject-into', 'page'],
  ['noframes', ''],
];
