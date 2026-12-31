/**
 * 站点契约：脚本对微信读书网页版的全部假设都集中在这里。
 *
 * 微信读书改版后，通常只需要对照这个文件排查；其他模块不应出现站点的类名、
 * 组件名、action 名或接口地址（样式表 src/styles/site.css 除外）。
 */

export const ROUTE = {
  reader: /^\/web\/(?:mp\/|app\/)?reader(?:\/|$)/,
};

/** body 带有该类名表示微信读书处于日间模式 */
export const DAY_CLASS = 'wr_whiteTheme';

export const SEL = {
  /** 右侧悬浮按钮栏 */
  controls: '.readerControls',
  /** 双栏翻页模式的根节点类名 */
  horizontalClass: 'wr_horizontalReader',
  /** 出现、消失时需要重新检查挂载状态的外壳节点 */
  shell: '.readerControls, .readerContent, .app_content, .wr_horizontalReader, .renderTargetContainer',
  /** 从 DOM 反查阅读器 Vue 实例的起点 */
  vmRoots: '.readerContent, .app_content, .wr_horizontalReader, .renderTargetContainer',
  /** 正文画布的祖先 */
  bookCanvas: '.wr_canvasContainer, .renderTargetContainer, .readerChapterContent',
  /** 只用于测量排版、不会显示出来的正文 */
  offstage: '.preRenderContainer, .preRenderContent',
  /** 双栏模式里放正文的那块纸 */
  spread: '.readerChapterContent',
  /** 正文里自带点击行为、不能被划线层挡住的元素 */
  nativeInteractive: '.reader_footer_note, a[href], button',
  /** 正文插图 */
  image: 'img',
  /** 书籍自带的色块 */
  decoration: '.wr_decoration.wr_readerBackground_opacity',
  /** 顶栏里的书名 */
  bookTitle: '.readerTopBar_title_link',
  /** 原生浮层的宿主 */
  floatHost: '.wr_float_panel_container',
};

/** 滚动阅读器组件的 name */
export const READER_COMPONENT = 'reader';

export const STORE = {
  module: 'bookReviewNew',
  syncUnderlines: 'ACTION_SYNC_BOOK_UNDERLINE',
  syncReviews: 'ACTION_SYNC_BOOK_UNDERLINE_REVIEWS',
  syncUserThoughts: 'ACTION_SYNC_USER_THOUGHTS',
};

export const API = {
  underlines: '/web/book/underlines',
  reviews: '/web/book/readReviews',
  /** 书城搜索，书名与正文都会命中 */
  searchStore: '/web/search/global',
  /** 在一本书里搜索一句话。没有阅读权限的章节只报数量，不给位置 */
  searchInBook: '/web/book/search',
  /** 整本书的热门划线，带原文、章节与位置，不受阅读权限限制 */
  hotMarks: '/web/book/bestbookmarks',
  /** 目录 */
  toc: '/web/book/chapterInfos',
};

/** 在 Webpack 模块源码中定位所需模块的特征 */
export const FINGERPRINT = {
  reviewModule: [API.underlines, API.reviews],
  /** 热门想法面板的作用域哈希 */
  panelScope: '8ba546d8',
  panelComponent: 'ReaderFloatReviewWithRange',
};

/** 微信读书自己的强调蓝（日间 / 夜间） */
export const NATIVE_BLUES = ['#1b88ee', '#0097ff'];
