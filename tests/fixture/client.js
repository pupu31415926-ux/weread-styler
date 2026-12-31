/**
 * 仿真阅读器的浏览器端代码，按 Webpack 4 的 chunk 格式组织。
 * 只复刻脚本会接触到的部分：组件名、方法名、Vuex action、DOM 类名与绘制方式。
 */

/** Webpack 4 运行时 */
export function runtime() {
  const modules = {};
  const cache = {};
  const loadedChunks = new Set();
  const deferred = [];
  let parent = null;

  function require(id) {
    if (cache[id]) return cache[id].exports;
    const module = (cache[id] = { i: id, l: false, exports: {} });
    modules[id].call(module.exports, module, module.exports, require);
    module.l = true;
    return module.exports;
  }
  require.m = modules;
  require.c = cache;

  function onChunk(data) {
    const [ids, more, entries] = data;
    ids.forEach((id) => loadedChunks.add(id));
    Object.assign(modules, more);
    parent?.(data);
    deferred.push(...(entries ?? []));
    for (let i = 0; i < deferred.length; i++) {
      const [entry, ...needs] = deferred[i];
      if (needs.every((id) => loadedChunks.has(id))) {
        deferred.splice(i--, 1);
        require(entry);
      }
    }
  }

  let queue = (window.webpackJsonp = window.webpackJsonp || []);
  parent = queue.push.bind(queue);
  queue.push = onChunk;
  queue = queue.slice();
  queue.forEach(onChunk);
}

/**
 * 正文的重绘方式。站点内部怎么做并不公开，这里列出几种可能：
 * nightSwitch 是切换日夜时改类名与重绘的先后，drawing 是一次重绘怎样执行。
 */
export function painting() {
  const f = window.__fixture;
  f.dark = f.night;
  f.resizes = 0;
  let lastAt = -Infinity;
  let lastKey = '';
  let busy = false;
  addEventListener('resize', () => {
    f.resizes++;
    if (f.drawing === 'cached') f.reader?.draw();
  });

  /** @param {() => void} redraw 站点自己安排的重绘 */
  f.switchNight = (redraw) => {
    const flip = () => document.body.classList.toggle('wr_whiteTheme', !f.dark);
    f.dark = !f.dark;
    if (f.nightSwitch === 'draw-first') {
      redraw();
      flip();
    } else if (f.nightSwitch === 'late-class') {
      redraw();
      setTimeout(flip, 250);
    } else if (f.nightSwitch === 'late-draw') {
      flip();
      setTimeout(redraw, 250);
    } else {
      flip();
      redraw();
    }
  };

  /** @param {string} key 要画的内容 @param {() => void} erase @param {(() => void)[]} batches */
  f.paintIn = (key, erase, batches) => {
    // 短时间内只画第一次
    if (f.drawing === 'throttled' && performance.now() - lastAt < 300) return;
    // 要画的内容没变就不画，改变窗口大小除外
    if (f.drawing === 'cached' && `${key}|${f.dark}|${f.resizes}` === lastKey) return;
    lastAt = performance.now();
    lastKey = `${key}|${f.dark}|${f.resizes}`;
    // 分几批画完，期间不接受新的重绘
    if (f.drawing === 'chunked') {
      if (busy) return;
      busy = true;
      erase();
      let i = 0;
      const next = () => {
        batches[i++]?.();
        if (i < batches.length) setTimeout(next, 30);
        else busy = false;
      };
      next();
      return;
    }
    erase();
    for (const paint of batches) paint();
  };
}

/* 以下每个函数都是一个 Webpack 模块，函数源码会被脚本按特征扫描 */

/** 想法的 Vuex 模块 */
export function reviewModule(module, exports) {
  const json = (response) => {
    if (!response.ok) throw new Error('HTTP ' + response.status);
    return response.json();
  };
  exports.default = () => ({
    state: { bookUnderline: { listByChapter: {} }, userThoughts: { list: [] } },
    mutations: {
      SET_UNDERLINES(state, { chapterUid, list }) {
        state.bookUnderline = { listByChapter: { ...state.bookUnderline.listByChapter, [chapterUid]: list } };
      },
      SET_MINE(state, list) {
        state.userThoughts = { list };
      },
    },
    actions: {
      ACTION_SYNC_BOOK_UNDERLINE: ({ commit }, { bookId, chapterUid }) =>
        fetch(`/web/book/underlines?bookId=${bookId}&chapterUid=${chapterUid}`)
          .then(json)
          .then((r) => commit('SET_UNDERLINES', { chapterUid, list: r.data.underlines })),
      ACTION_SYNC_USER_THOUGHTS: ({ commit }, { bookId }) =>
        fetch(`/web/review/mine?bookId=${bookId}`).then(json).then((r) => commit('SET_MINE', r.list)),
      ACTION_SYNC_BOOK_UNDERLINE_REVIEWS: (_, body) =>
        fetch('/web/book/readReviews', { method: 'POST', body: JSON.stringify(body) })
          .then(json)
          .then((r) => r.data.reviews[0]),
    },
  });
}

/** 面板的样式模块，同样带有作用域哈希，编号排在组件之后 */
export function panelStyle(module) {
  module.exports = '.reviews_panel[data-v-8ba546d8]{position:fixed}';
}

/** 热门想法面板 */
export function reviewPanel(module, exports) {
  exports.default = {
    name: 'ReaderFloatReviewWithRange',
    _scopeId: 'data-v-8ba546d8',
    props: ['isSingleSectionMode', 'underlines'],
    data: () => ({ visible: false, list: [], total: 0 }),
    render(h) {
      const item = (entry) =>
        h('div', { class: 'reader_float_reviews_panel_item' }, [
          h('div', { class: 'reader_float_reviews_panel_item_top_container' }, [
            h('div', { class: 'reader_float_reviews_panel_item_header_name' }, entry.review.author.name),
            h('div', { class: 'reader_float_reviews_panel_item_content' }, entry.review.content),
          ]),
        ]);
      return h('div', { class: 'reviews_panel', style: { display: this.visible ? 'block' : 'none' } }, [
        h('div', { class: 'reader_float_panel_container' }, [
          h('div', { class: 'reader_float_panel_header_title' }, `热门想法 (${this.total})`),
          ...this.list.map(item),
        ]),
      ]);
    },
    methods: {
      show(data) {
        window.__fixture.shown.push(data);
        Object.assign(this, { list: data.reviewList, total: data.totalCount, visible: true });
      },
      hide() {
        this.visible = false;
        this.$emit('hide');
      },
    },
  };
}

/** 滚动阅读器 */
export function scrollReader(module, exports) {
  const LINE = 40;
  const SIZE = 20;
  let contentObjs = []; // 与真实站点一样保存在闭包里

  exports.default = {
    name: 'reader',
    data: () => ({
      bookId: window.__fixture.bookId,
      currentChapter: { chapterUid: window.__fixture.chapterUid },
      chapterContentState: 'LOADING',
      renderContentsVersion: 0,
      notesListInCurrentChapter: [],
      hasLogin: true,
      isPDFBookType: false,
      isPrivateUploadBook: window.__fixture.imported,
      footnotes: [],
      bar: null,
      toolbar: false,
      tiles: 1,
    }),
    render(h) {
      const icon = (name) => h('span', { class: ['icon', name] });
      const control = (name, label, on) =>
        h('button', { class: ['readerControls_item', name], attrs: { 'aria-label': label }, on: { click: on || (() => {}) } }, [icon(name)]);
      return h('div', { class: 'readerContent' }, [
        h('div', { class: 'app_content' }, [
          h('div', { class: 'readerTopBar' }, [
            h('div', { class: 'readerTopBar_title' }, [h('span', { class: 'readerTopBar_title_link' }, window.__fixture.title)]),
            h('div', { class: 'readerTopBar_right' }, [
              h('span', { class: 'readerTopBar_link' }, '首页'),
              h('span', { class: 'readerTopBar_link_sep' }),
              h('span', { class: 'readerTopBar_link' }, '我的书架'),
            ]),
          ]),
          h('div', { class: 'readerChapterContent' }, [
            h('div', { class: 'renderTargetContainer', ref: 'renderTargetContainer' }, [
              this.bar && h('div', { key: 'bar', class: 'wr_decoration wr_readerBackground_opacity title_bar', style: this.bar }),
              h('div', { key: 'block', class: 'wr_decoration wr_readerBackground_opacity page_block' }),
              h('div', { key: 'rule', class: 'wr_decoration wr_readerBackground_opacity thin_rule' }),
              h('div', { key: 'canvas', class: 'wr_canvasContainer' }, Array.from({ length: this.tiles }, (_, i) => h('canvas', { key: i, ref: `canvas${i}` }))),
              ...this.footnotes.map((style, i) =>
                h('span', {
                  key: `note${i}`,
                  class: 'reader_footer_note js_readerFooterNote wr_absolute',
                  style,
                  on: { click: () => window.__fixture.footnoteClicks++ },
                })
              ),
              this.toolbar && h('div', { key: 'toolbar', class: 'reader_toolbar_container', on: { click: () => window.__fixture.toolbarClicks++ } }, '复制'),
            ]),
            h('div', { ref: 'renderTargetContainerSibling' }),
          ]),
          h('div', { class: 'readerFooter' }, [
            h('button', { class: 'readerFooter_button', on: { click: () => this.goChapter(this.currentChapter.chapterUid === 1 ? 2 : 1) } }, '下一章'),
          ]),
        ]),
        h('div', { class: 'readerControls' }, [
          control('catalog', '目录'),
          control('note', '笔记'),
          control('font', '字号'),
          control('night', '深色', () => this.toggleNight()),
        ]),
      ]);
    },
    mounted() {
      window.__fixture.reader = this;
      this.load();
    },
    methods: {
      load() {
        this.chapterContentState = 'LOADING';
        setTimeout(() => this.collect(this.$refs.renderTargetContainerSibling.offsetWidth), window.__fixture.loadMs);
      },
      collect(width) {
        this.layoutWidth = width;
        const context = this.$refs.canvas0.getContext('2d');
        const { title, paragraphs } = window.__fixture.chapters[this.currentChapter.chapterUid];
        const objs = [];
        const families = '"PingFang SC", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif';
        const place = (text, size, top, indent, kind) => {
          const font = `${size}px ${families}`;
          context.font = font;
          let x = indent;
          let y = top;
          for (const char of text) {
            const w = context.measureText(char).width;
            if (x + w > width && !'，。；、？'.includes(char)) {
              x = 0;
              y += LINE;
            }
            objs.push({ offset: objs.length, text: char, x, y, w, h: size * 1.4, font, kind });
            x += w;
          }
          return y + LINE;
        };
        let y = place(title, 32, 0, 18, 'title') + 24;
        for (let i = 0; i < window.__fixture.repeat; i++) for (const p of paragraphs) y = place(p, SIZE, y, SIZE * 2, 'body') + 14;
        contentObjs = objs;

        this.bar = { left: 0, top: '2px', width: '6px', height: '42px' };
        this.footnotes = window.__fixture.footnotes.map((offset) => ({ left: `${objs[offset].x}px`, top: `${objs[offset].y + 4}px` }));
        const ratio = window.devicePixelRatio;
        // windowed：长章节分成多块画布，只画屏幕附近的
        const height = window.__fixture.drawing === 'windowed' ? 700 : Math.min(y, 8000);
        this.$refs.renderTargetContainer.style.height = `${y}px`;
        this.tileHeight = height;
        this.tiles = window.__fixture.drawing === 'windowed' ? Math.ceil(y / height) : 1;
        this.drawn = new Set();
        const paint = () => {
          for (const canvas of this.canvases()) {
            Object.assign(canvas, { width: width * ratio, height: height * ratio });
            Object.assign(canvas.style, { width: `${width}px`, height: `${height}px` });
          }
          this.clearDrawTexts();
          this.drawSomeTexts();
          this.renderContentsVersion++;
          this.chapterContentState = 'DONE';
        };
        if (this.tiles === 1) return paint();
        this.$nextTick(paint);
        if (!this.onScroll) addEventListener('scroll', (this.onScroll = () => this.drawSomeTexts()));
      },
      canvases() {
        return Array.from({ length: this.tiles }, (_, i) => this.$refs[`canvas${i}`]).filter(Boolean);
      },
      isNear(canvas) {
        const { top, bottom } = canvas.getBoundingClientRect();
        return this.tiles === 1 || (bottom > 0 && top < innerHeight);
      },
      drawSomeTexts(everything = false) {
        window.__fixture.draws++;
        const colors = window.__fixture.dark ? { title: '#f9dbe5', body: '#d2d3d5' } : { title: '#5f0022', body: '#0d141e' };
        const batches = [];
        const targets = this.canvases().filter((c) => this.tiles === 1 || (!this.drawn.has(c) && (everything === true || this.isNear(c))));
        for (const canvas of targets) {
          const context = canvas.getContext('2d');
          const from = this.canvases().indexOf(canvas) * this.tileHeight;
          const objs = contentObjs.filter((o) => this.tiles === 1 || (o.y + o.h > from && o.y < from + this.tileHeight));
          const size = window.__fixture.drawing === 'chunked' ? 80 : Infinity;
          for (let i = 0; i < objs.length; i += size) {
            batches.push(() => {
              context.setTransform(window.devicePixelRatio, 0, 0, window.devicePixelRatio, 0, 0);
              context.textBaseline = 'top';
              for (const o of objs.slice(i, i + size)) {
                context.font = o.font;
                context.fillStyle = colors[o.kind];
                context.fillText(o.text, o.x, o.y - from + o.h * 0.14);
              }
            });
          }
          this.drawn.add(canvas);
        }
        window.__fixture.paintIn('scroll', () => this.eraseNow?.(), batches);
      },
      clearDrawTexts(everything = false) {
        const targets = this.canvases().filter((c) => everything === true || this.isNear(c));
        for (const canvas of targets) this.drawn.delete(canvas);
        const erase = () => {
          for (const canvas of targets) {
            const context = canvas.getContext('2d');
            context.setTransform(1, 0, 0, 1, 0, 0);
            context.clearRect(0, 0, canvas.width, canvas.height);
          }
        };
        // 合并或分批重绘时，等到真正开始画才擦除
        const later = ['throttled', 'chunked'].includes(window.__fixture.drawing);
        this.eraseNow = later ? erase : null;
        if (!later) erase();
      },
      /** 此刻看得见的画布 */
      shownCanvases() {
        return this.canvases().filter((c) => this.isNear(c));
      },
      binaryFindObjIndex: (objs, offset) => objs.findIndex((o) => o.offset >= offset),
      findNearestObjByOffset(offset) {
        return contentObjs[this.binaryFindObjIndex(contentObjs, offset)];
      },
      findObjsInOffsetRange(objs, start, end) {
        window.__fixture.rangeLookups++;
        return objs.slice(start, end);
      },
      getRectsByContentObjs(objs) {
        const lines = new Map();
        for (const o of objs) {
          const line = lines.get(o.y) ?? { x: o.x, y: o.y, w: 0, h: o.h };
          line.w = o.x + o.w - line.x;
          lines.set(o.y, line);
        }
        return [...lines.values()];
      },
      resizeToReCollect(width) {
        this.chapterContentState = 'LOADING';
        setTimeout(() => this.collect(width), window.__fixture.relayoutMs);
      },
      computeProgressData: () => ({ offset: 321 }),
      scrollTo: ({ chapterOffset }) => window.__fixture.restored.push(chapterOffset),
      highLightObjs: (objs) => (window.__fixture.highlighted = objs.length),
      clearHighLight: () => (window.__fixture.highlighted = 0),
      clearHighLightDom() {},
      hasSelection: () => window.__fixture.selecting,
      clearSelection() {},
      syncMyNote() {},
      toggleNight() {
        window.__fixture.switchNight(() => {
          this.clearDrawTexts(true);
          this.drawSomeTexts(true);
        });
      },
      goChapter(chapterUid, bookId = this.bookId) {
        history.pushState({}, '', `/web/reader/${bookId}k${chapterUid}`);
        this.bookId = bookId;
        this.currentChapter = { chapterUid };
        this.load();
      },
    },
  };
}

/**
 * 双栏阅读器。结构与行为对照真实站点：翻页时网址不变，标题随左页所在章节变化；
 * 一屏可以左页是上一章的结尾、右页是下一章的开头；正文上面还盖着一层接收选字的透明层。
 * 站点内部怎么画并不公开，paint 用来覆盖几种可能的画法。
 */
export function horizontalReader(module, exports) {
  const SIZE = 18;
  const LINE = 35;
  const WIDTH = 520;
  const LEFTS = [70, 690];
  const TOP = 80;

  exports.default = {
    name: 'horizontalReader',
    data() {
      const { bookId, imported, opaque, chapterUid } = window.__fixture;
      // opaque 模拟组件上没有任何书籍信息
      return { ...(!opaque && { bookId, isPrivateUploadBook: imported }), currentChapter: opaque ? null : { chapterUid }, at: 0, generation: 0, pages: null };
    },
    render(h) {
      const { paint } = window.__fixture;
      const canvas = (i) => h('canvas', { key: paint.erase === 'replace' ? `${i}-${this.generation}` : i, ref: `canvas${i}`, style: { position: 'absolute', top: 0, left: `${paint.canvases === 2 ? i * 640 : 0}px` } });
      const topBar = h('div', { class: 'readerTopBar' }, [
        h('div', { class: 'readerTopBar_title' }, [h('span', { class: 'readerTopBar_title_link' }, window.__fixture.title)]),
        h('div', { class: 'readerTopBar_right' }, [h('span', { class: 'readerTopBar_link' }, '我的书架')]),
      ]);
      // 预先画好每一屏，翻页时只移动或显隐
      const spreads = !paint.prerender ? [] : Array.from({ length: Math.ceil((this.pages?.length ?? 0) / 2) }, (_, i) => {
        const current = i * 2 === this.at;
        const style = { position: 'absolute', top: 0, left: 0, pointerEvents: paint.prerender === 'stack' && !this.solid ? 'none' : 'auto' };
        if (paint.prerender === 'hide') style.visibility = current ? 'visible' : 'hidden';
        if (paint.prerender === 'slide') style.transform = `translateX(${(i - this.at / 2) * 1280}px)`;
        if (paint.prerender === 'slide') style.transition = 'transform 0.2s';
        if (paint.prerender === 'stack') style.zIndex = current ? 2 : 1;
        return h('div', { key: `s${i}`, style }, [h('canvas', { ref: `spread${i}` })]);
      });
      return h('div', { class: 'wr_horizontalReader isHorizontalReader' }, [
        !window.__fixture.topBarInside && topBar,
        h('div', { class: 'wr_horizontalReader_app_content' }, [
          window.__fixture.topBarInside && topBar,
          h('div', { class: 'readerChapterContent_container' }, [
            h('div', { class: 'readerChapterContent' }, [
              h('div', { class: 'wr_canvasContainer', ref: 'canvases' }, paint.prerender ? spreads : paint.canvases === 2 ? [canvas(0), canvas(1)] : [canvas(0)]),
              window.__fixture.toolbarAt && h('div', { class: 'reader_toolbar_container', style: { zIndex: 10, ...window.__fixture.toolbarAt }, on: { click: () => window.__fixture.toolbarClicks++ } }, '复制'),
              h('div', { class: 'wr_selection_layer', on: { click: () => window.__fixture.layerClicks++ } }),
              h('button', { class: 'renderTarget_pager_button pager_prev', on: { click: () => this.turn(-2) } }, '上一页'),
              h('button', { class: 'renderTarget_pager_button pager_next', on: { click: () => this.turn(2) } }, '下一页'),
            ]),
          ]),
        ]),
        h('div', { class: 'readerControls' }, [h('button', { class: 'readerControls_item' }, [h('span', { class: 'icon catalog' })])]),
      ]);
    },
    mounted() {
      window.__fixture.reader = this;
      setTimeout(() => {
        this.compose();
        this.at = this.pages.findIndex((p) => p.uid === window.__fixture.chapterUid);
        this.$nextTick(() => {
          this.draw();
          this.prerendered = true;
        });
      }, window.__fixture.loadMs);
    },
    methods: {
      handleClickRange() {},
      /** 把各章排成一页一页，每章另起一页 */
      compose() {
        const { chapters, linesPerPage } = window.__fixture;
        const context = document.createElement('canvas').getContext('2d');
        const pages = [];
        // 每页 0 行：只有插图的页面
        if (!linesPerPage) pages.push({ uid: 1, count: 0, objs: [] });
        for (const [uid, { title, paragraphs }] of linesPerPage ? Object.entries(chapters) : []) {
          let page = null;
          const lineAt = () => {
            if (!page || page.count >= linesPerPage) pages.push((page = { uid: Number(uid), count: 0, objs: [] }));
            return page.count++;
          };
          const place = (text, size, kind) => {
            const font = `${size}px "Noto Sans CJK SC", sans-serif`;
            context.font = font;
            let line = lineAt();
            let x = 0;
            for (const char of text) {
              const w = context.measureText(char).width;
              if (x + w > WIDTH && !'，。；、？”'.includes(char)) {
                x = 0;
                line = lineAt();
              }
              page.objs.push({ text: char, x, y: TOP + line * LINE + 25, w, font, kind });
              x += w;
            }
          };
          place(title, 26, 'title');
          for (const p of paragraphs) place(p, SIZE, 'body');
        }
        this.pages = pages;
      },
      draw(everything = false) {
        window.__fixture.draws++;
        if (!this.pages) return;
        const { paint, drawing, paintIn } = window.__fixture;
        if (paint.prerender) {
          // current-only：平时只重画眼前这一屏
          const onlyCurrent = drawing === 'current-only' && this.prerendered && everything !== true;
          for (let i = 0; this.$refs[`spread${i}`]; i++) {
            if (onlyCurrent && i * 2 !== this.at) continue;
            const { erase, batches, finish } = this.planSpread([this.$refs[`spread${i}`]], i * 2);
            [erase, ...batches, finish].forEach((step) => step());
          }
        } else {
          const { erase, batches, finish } = this.planSpread(this.shownCanvases(), this.at);
          paintIn(this.at, erase, [...batches, finish]);
        }
        this.announce();
      },
      /** 此刻看得见的画布 */
      shownCanvases() {
        const { paint } = window.__fixture;
        if (paint.prerender) return [this.$refs[`spread${this.at / 2}`]];
        return paint.canvases === 2 ? [this.$refs.canvas0, this.$refs.canvas1] : [this.$refs.canvas0];
      },
      announce() {
        const { uid } = this.pages[this.at];
        if (!window.__fixture.opaque) this.currentChapter = { chapterUid: uid };
        document.title = `${window.__fixture.title} - ${window.__fixture.chapters[uid].title} - 鲁迅 - 微信读书`;
      },
      planSpread(shown, at) {
        const { paint } = window.__fixture;
        const spread = [this.pages[at], this.pages[at + 1]].filter(Boolean);
        const { dark, drawing } = window.__fixture;
        const colors = dark ? { title: '#f9dbe5', body: '#d2d3d5' } : { title: '#5f0022', body: '#0d141e' };
        const ratio = window.devicePixelRatio;
        // blit：先画在页面之外的画布上，再整张贴过来
        const canvases = paint.blit ? shown.map(() => document.createElement('canvas')) : shown;
        const erase = () => canvases.forEach((canvas) => {
          const [w, h] = [paint.canvases === 2 ? 640 : 1280, 700];
          const context = canvas.getContext('2d');
          if (paint.erase === 'resize' || canvas.width !== w * ratio) {
            Object.assign(canvas, { width: w * ratio, height: h * ratio });
            Object.assign(canvas.style, { width: `${w}px`, height: `${h}px` });
          }
          context.setTransform(ratio, 0, 0, ratio, 0, 0);
          if (paint.erase === 'clear') context.clearRect(0, 0, w, h);
          if (paint.erase === 'fill') {
            context.fillStyle = dark ? '#1c1c1d' : '#ffffff';
            context.fillRect(0, 0, w, h);
          }
        });
        const batches = [];
        spread.forEach((page, i) => {
          const context = canvases[canvases.length === 2 ? i : 0].getContext('2d');
          const left = LEFTS[i] - (canvases.length === 2 ? i * 640 : 0);
          const put = (text, x, y, { font, kind }) => {
            context.font = font;
            context.fillStyle = colors[kind];
            context.textBaseline = paint.baseline;
            context.fillText(text, left + x, paint.baseline === 'top' ? y - parseInt(font, 10) * 0.88 : y);
          };
          if (paint.unit === 'char') {
            const size = drawing === 'chunked' ? 60 : Infinity;
            for (let n = 0; n < page.objs.length; n += size) batches.push(() => page.objs.slice(n, n + size).forEach((o) => put(o.text, o.x, o.y, o)));
          } else {
            const lines = new Map();
            for (const o of page.objs) lines.set(o.y, [...(lines.get(o.y) ?? []), o]);
            batches.push(() => lines.forEach((objs, y) => put(objs.map((o) => o.text).join(''), objs[0].x, y, objs[0])));
          }
        });
        const finish = () => {
          if (!paint.blit) return;
          canvases.forEach((from, i) => {
            Object.assign(shown[i], { width: from.width, height: from.height });
            Object.assign(shown[i].style, { width: from.style.width, height: from.style.height });
            shown[i].getContext('2d').drawImage(from, 0, 0);
          });
        };
        return { erase, batches, finish };
      },
      turn(step) {
        const next = this.at + step;
        if (!this.pages[Math.max(0, next)]) return;
        this.at = Math.max(0, next);
        this.generation++;
        // 预先画好的页不会重绘
        this.$nextTick(() => (window.__fixture.paint.prerender ? this.announce() : this.draw()));
      },
      /** 当前这一屏里某段文字的位置，供测试点击 */
      locate(text) {
        for (const i of [0, 1]) {
          const objs = this.pages[this.at + i]?.objs ?? [];
          const at = objs.map((o) => o.text).join('').indexOf(text);
          if (at === -1) continue;
          const box = this.$refs.canvases.getBoundingClientRect();
          const [first, last] = [objs[at], objs[at + [...text].length - 1]];
          return { x: box.left + LEFTS[i] + first.x, right: box.left + LEFTS[i] + last.x + last.w, y: box.top + first.y, last: box.top + last.y };
        }
        return null;
      },
      toggleNight() {
        window.__fixture.switchNight(() => this.draw(true));
      },
    },
  };
}

/** 入口 */
export function entry(module, exports, require) {
  const Vue = require(101);
  const Vuex = require(102);
  Vue.config.productionTip = false;
  Vue.use(Vuex);
  Vue.prototype.$toast = (text) => window.__fixture.toasts.push((window.__fixture.toast = text));
  Vue.prototype.$hideToast = () => (window.__fixture.toast = null);

  const app = new Vue({
    store: new Vuex.Store({ state: {} }),
    data: { reading: location.pathname.startsWith('/web/reader') },
    render(h) {
      if (!this.reading) return h('div', { attrs: { id: 'app' } }, [h('main', { class: 'shelf' }, '我的书架')]);
      return h('div', { attrs: { id: 'app' } }, [h(require(window.__fixture.horizontal ? 107 : 106).default)]);
    },
  }).$mount('#app');
  window.__fixture.app = app;
}
