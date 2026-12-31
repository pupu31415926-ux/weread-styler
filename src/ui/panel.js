import { colorsOf } from '../appearance.js';
import { AA, fitToBackgrounds } from '../color/contrast.js';
import { CUSTOM_ID, NATIVE_ID, PAPERS } from '../color/presets.js';
import { contrast, hexToRgb, rgbToHex } from '../color/space.js';
import { clampWidth, DEFAULTS, normalizeHex, OPACITY_LIMITS, widthCss, WIDTH_PRESETS } from '../settings/schema.js';
import { activeSlot, patchFollow, patchSlot } from '../settings/slots.js';
import { createBackdrop, h, icon, ICONS } from './dom.js';
import { trapFocus } from './focus.js';
import { createOriginPicker } from './origin.js';
import { SHORTCUT_LABELS } from './shortcuts.js';
import { availableWidth, createWidthRuler, toPixels } from './width-ruler.js';

/** @typedef {import('../settings/schema.js').Settings} Settings */
/** @typedef {import('../settings/schema.js').Slot} Slot */
/** @typedef {import('../thoughts/controller.js').ThoughtStatus} ThoughtStatus */

const CONFIRM_MS = 4000;
const FEEDBACK_MS = 1800;
const MARGIN = 14;
const MAX_IMPORT_LENGTH = 4096;

const COLOR_KEYS = ['themeId', 'customBg', 'customText', 'followDayNight', 'day', 'night', 'buttonBlendMode', 'keepBookColors'];
const WIDTH_KEYS = ['widthMode', 'customWidthVal', 'customWidthUnit'];
const THOUGHT_KEYS = ['scrollThoughtsEnabled', 'thoughtLineOpacity'];

/** @param {Set<string> | undefined} changed @param {string[]} keys */
const touches = (changed, keys) => !changed || keys.some((k) => changed.has(k));

/** @param {string} label @param {Node} control @param {string} [note] */
const row = (label, control, note) =>
  h(
    'label',
    { className: 'row' },
    h('span', {}, h('span', {}, label), note && h('p', { className: 'note' }, note)),
    control
  );

/** @param {(checked: boolean) => void} onchange */
const toggle = (onchange) => {
  const input = h('input', {
    type: 'checkbox',
    role: 'switch',
    className: 'switch',
    onchange: () => onchange(input.checked),
  });
  return input;
};

/**
 * 一组单选项。使用原生 radio，方向键切换与读屏朗读都由浏览器提供。
 * @param {{ name: string, label: string, className: string, options: { value: string, content: (Node | string)[], attrs?: Record<string, string> }[], onpick(value: string): void }} config
 */
function radios({ name, label, className, options, onpick }) {
  const inputs = options.map(({ value }) =>
    h('input', { type: 'radio', className: 'visually-hidden', name, value, onchange: () => onpick(value) })
  );
  const element = h(
    'fieldset',
    { className },
    h('legend', { className: 'visually-hidden' }, label),
    ...options.map(({ content, attrs }, i) => h('label', attrs, inputs[i], ...content))
  );
  return {
    element,
    labels: /** @type {HTMLLabelElement[]} */ ([...element.querySelectorAll('label')]),
    /** @param {string | null} value */
    set(value) {
      for (const input of inputs) input.checked = input.value === value;
    },
  };
}

/**
 * 设置面板。只负责呈现设置与发出修改，不直接改动页面。
 * @param {{
 *   host: import('./host.js').UiHost,
 *   store: import('../settings/store.js').SettingsStore,
 *   anchor: HTMLElement,
 *   isNativeDay(): boolean,
 *   isHorizontal(): boolean,
 *   getThoughts(): ThoughtStatus,
 *   isImported(): boolean,
 *   library: import('./origin.js').BookLibrary,
 *   onStep(direction: 1 | -1): void,
 *   onRetry(): void,
 *   getDiagnostics(): string,
 *   onToggle(open: boolean): void,
 * }} deps
 */
export function createPanel(deps) {
  const { host, store, anchor } = deps;
  const settings = () => store.get();
  const slot = () => activeSlot(settings(), deps.isNativeDay());
  /** @param {Partial<Slot>} change @param {{ lazy?: boolean, transition?: boolean }} [options] */
  const patchColors = (change, options) =>
    store.patch(patchSlot(settings(), deps.isNativeDay(), change), options);

  // ---------- 配色 ----------

  const papers = radios({
    name: 'paper',
    label: '纸张配色',
    className: 'papers',
    options: [
      { value: NATIVE_ID, content: [h('span', {}, '原生默认')], attrs: { 'data-paper': NATIVE_ID, title: '不改动微信读书的颜色' } },
      ...PAPERS.map((p) => ({
        value: p.id,
        content: [p.name],
        attrs: { 'data-paper': p.id, title: p.desc, style: `--swatch:${p.bg};--swatch-ink:${p.text}` },
      })),
      { value: CUSTOM_ID, content: ['自定义'], attrs: { 'data-paper': CUSTOM_ID, title: '使用下方自选的纸色与字色' } },
    ],
    onpick: (themeId) => patchColors({ themeId }, { transition: true }),
  });

  /**
   * 颜色输入。以当前显示的配色为起点：在预设上只改其中一色时，另一色沿用该预设。
   * @param {'bg' | 'text'} part @param {string} label
   */
  function inkInput(part, label) {
    /** @param {string} hex @param {boolean} lazy */
    const pick = (hex, lazy) => {
      const base = colorsOf(slot()) ?? { bg: slot().customBg, text: slot().customText };
      const next = { ...base, [part]: hex };
      patchColors({ themeId: CUSTOM_ID, customBg: next.bg, customText: next.text }, { lazy });
    };
    const swatch = h('input', {
      type: 'color',
      'aria-label': `选择${label}`,
      oninput: () => pick(swatch.value, true),
      onchange: () => store.flush(),
    });
    const text = h('input', {
      type: 'text',
      maxLength: 7,
      spellcheck: false,
      'aria-label': `${label}色值`,
      onchange: () => {
        const hex = normalizeHex(text.value, null);
        if (hex) pick(hex, false);
        else sync();
      },
    });
    return {
      element: h('div', { className: 'ink' }, swatch, text, h('span', { 'aria-hidden': 'true' }, label)),
      /** @param {string} hex */
      set(hex) {
        swatch.value = hex.toLowerCase();
        text.value = hex;
      },
    };
  }
  const paperInput = inkInput('bg', '纸色');
  const inkInputField = inkInput('text', '字色');

  const contrastValue = h('span', { className: 'value', role: 'status' });
  const contrastFix = h(
    'button',
    {
      type: 'button',
      className: 'link',
      onclick: () => {
        const { bg, text } = /** @type {{ bg: string, text: string }} */ (colorsOf(slot()));
        // 目标略高于标准线，避免取整后恰好差一点
        const fixed = rgbToHex(fitToBackgrounds(hexToRgb(text), [hexToRgb(bg)], AA + 0.2));
        patchColors({ themeId: CUSTOM_ID, customBg: bg, customText: fixed });
      },
    },
    '调到清晰'
  );
  const contrastRow = h('div', { className: 'row contrast' }, contrastValue, contrastFix);

  const follow = toggle((on) => store.patch(patchFollow(settings(), deps.isNativeDay(), on)));
  const followNote = h('p', { className: 'note' });

  const blend = radios({
    name: 'blend',
    label: '按钮样式',
    className: 'segments',
    options: [
      { value: 'tinted', content: ['微浮雕'] },
      { value: 'flat', content: ['融入纸面'] },
    ],
    onpick: (value) =>
      store.patch({ buttonBlendMode: /** @type {'tinted' | 'flat'} */ (value) }, { transition: true }),
  });
  const blendRow = h('div', { className: 'row' }, h('span', {}, '按钮样式'), blend.element);

  const bookColors = toggle((on) => store.patch({ keepBookColors: on }, { transition: true }));
  const bookColorsRow = row('保留原书彩色', bookColors, '标题等彩色文字不统一成字色');

  // ---------- 宽度 ----------

  const widthValue = h('span', { className: 'value' });
  const ruler = createWidthRuler({
    mountGuides: (node) => host.mount(node),
    onPreview: (text) => {
      widthValue.textContent = text;
    },
    onCommit: (value, unit) =>
      store.patch({ widthMode: CUSTOM_ID, customWidthVal: value, customWidthUnit: unit }),
  });
  const widths = radios({
    name: 'width',
    label: '常用宽度',
    className: 'segments widths',
    options: WIDTH_PRESETS.map((p) => ({ value: p.id, content: [p.label], attrs: { title: p.desc } })),
    onpick: (id) =>
      store.patch({ widthMode: id, customWidthVal: parseInt(id, 10), customWidthUnit: id.endsWith('%') ? '%' : 'px' }),
  });
  const number = h('input', {
    type: 'number',
    className: 'number',
    'aria-label': '自定义宽度',
    onchange: () => {
      const { customWidthUnit, customWidthVal } = settings();
      const value = clampWidth(number.value, customWidthUnit, customWidthVal);
      number.value = String(value); // 超出范围或清空时立即显示实际采用的值
      store.patch({ widthMode: CUSTOM_ID, customWidthVal: value });
    },
  });
  const unit = radios({
    name: 'unit',
    label: '宽度单位',
    className: 'segments',
    options: [
      { value: 'px', content: ['px'] },
      { value: '%', content: ['%'] },
    ],
    onpick: (next) => {
      // 换单位时按当前窗口折算，页面实际宽度基本不变
      const { customWidthVal, customWidthUnit } = settings();
      const pixels = Math.min(toPixels(customWidthVal, customWidthUnit), availableWidth());
      const to = /** @type {'px' | '%'} */ (next);
      const value = to === '%' ? (pixels / window.innerWidth) * 100 : Math.round(pixels / 10) * 10;
      store.patch({ widthMode: CUSTOM_ID, customWidthUnit: to, customWidthVal: clampWidth(value, to) });
    },
  });
  const widthBody = h(
    'div',
    {},
    ruler.element,
    widths.element,
    h('div', { className: 'row', style: 'margin-top:10px' }, h('span', {}, '自定义'), h('div', { className: 'width-input' }, number, unit.element))
  );
  const widthNote = h('p', { className: 'note' }, '双栏模式的宽度由微信读书控制，切到上下滚动后可调整。');

  // ---------- 书友想法 ----------

  const thoughts = toggle((on) => store.patch({ scrollThoughtsEnabled: on }));
  const thoughtStatus = h('span', { className: 'value', role: 'status' });
  const retry = h('button', { type: 'button', className: 'link', onclick: deps.onRetry }, '重新加载');
  const steps = [
    h('button', { type: 'button', className: 'button', onclick: () => deps.onStep(-1) }, '上一处'),
    h('button', { type: 'button', className: 'button', onclick: () => deps.onStep(1) }, '下一处'),
  ];
  const opacity = h('input', {
    type: 'range',
    className: 'range',
    min: String(OPACITY_LIMITS.min * 100),
    max: String(OPACITY_LIMITS.max * 100),
    step: '1',
    'aria-label': '虚线浓度',
    oninput: () => store.patch({ thoughtLineOpacity: Number(opacity.value) / 100 }, { lazy: true }),
    onchange: () => store.flush(),
  });
  const opacityValue = h('span', { className: 'value' });
  const origin = createOriginPicker({ library: deps.library, onResize: () => isOpen && place() });
  const thoughtBody = h(
    'div',
    {},
    origin.element,
    h('div', { className: 'row' }, h('span', {}, '虚线浓度'), opacity, opacityValue),
    h('div', { className: 'row' }, ...steps)
  );

  // ---------- 其他 ----------

  /** @type {WeakMap<HTMLButtonElement, ReturnType<typeof setTimeout>>} */
  const feedbackTimers = new WeakMap();

  /** 点击后短暂显示结果，再恢复原来的文字；连点时重置计时避免提前跳回 @param {HTMLButtonElement} button @param {string} text */
  function feedback(button, text) {
    const original = button.dataset.label ?? (button.dataset.label = button.textContent ?? '');
    clearTimeout(feedbackTimers.get(button));
    button.textContent = text;
    feedbackTimers.set(
      button,
      setTimeout(() => {
        feedbackTimers.delete(button);
        button.textContent = original;
      }, FEEDBACK_MS)
    );
  }

  /** @param {HTMLButtonElement} button @param {string} text */
  async function copy(button, text) {
    try {
      await navigator.clipboard.writeText(text);
      feedback(button, '已复制');
    } catch {
      feedback(button, '复制失败，请检查剪贴板权限');
    }
  }

  const importText = h('textarea', {
    placeholder: '粘贴导出的设置',
    'aria-label': '粘贴导出的设置',
    maxLength: MAX_IMPORT_LENGTH,
  });
  const importError = h('p', { className: 'note', role: 'alert' });
  const importApply = h(
    'button',
    {
      type: 'button',
      className: 'button',
      onclick: () => {
        try {
          const raw = importText.value.trim();
          if (!raw || raw.length > MAX_IMPORT_LENGTH) throw new Error();
          const data = JSON.parse(raw);
          if (!data || typeof data !== 'object' || Array.isArray(data) || !('schemaVersion' in data)) {
            throw new Error();
          }
          store.replace(data);
          importText.value = '';
          importError.textContent = '';
          importBox.hidden = true;
        } catch {
          importError.textContent = '这不是导出的设置，请重新复制完整内容。';
        }
      },
    },
    '导入'
  );
  const importBox = h('div', { className: 'import', hidden: true }, importText, importApply, importError);

  const exportButton = h(
    'button',
    { type: 'button', className: 'link', onclick: () => copy(exportButton, JSON.stringify(settings())) },
    '导出设置'
  );
  const importButton = h(
    'button',
    {
      type: 'button',
      className: 'link',
      onclick: () => {
        importBox.hidden = !importBox.hidden;
        importError.textContent = '';
        if (!importBox.hidden) importText.focus();
      },
    },
    '导入设置'
  );
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let confirmTimer;
  function clearResetConfirm() {
    clearTimeout(confirmTimer);
    confirmTimer = undefined;
    resetButton.removeAttribute('data-strong');
    resetButton.textContent = '恢复默认';
  }
  const resetButton = h(
    'button',
    {
      type: 'button',
      className: 'link',
      onclick: () => {
        const confirming = resetButton.hasAttribute('data-strong');
        clearTimeout(confirmTimer);
        if (confirming) {
          clearResetConfirm();
          store.replace(DEFAULTS);
        } else {
          resetButton.setAttribute('data-strong', '');
          resetButton.textContent = '再点一次，恢复默认';
          confirmTimer = setTimeout(clearResetConfirm, CONFIRM_MS);
        }
      },
    },
    '恢复默认'
  );
  const diagnosticsButton = h(
    'button',
    { type: 'button', className: 'link', onclick: () => copy(diagnosticsButton, deps.getDiagnostics()) },
    '复制诊断信息'
  );

  // ---------- 组装 ----------

  const element = h(
    'div',
    {
      className: 'panel',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-label': '阅读样式',
      tabIndex: -1,
      onkeydown: (/** @type {KeyboardEvent} */ event) => trapFocus(element, event, host.activeElement),
    },
    h(
      'div',
      { className: 'head' },
      h('h2', {}, '阅读样式'),
      h('button', { type: 'button', className: 'close', title: '关闭（Esc）', 'aria-label': '关闭', onclick: () => close() }, '×')
    ),
    papers.element,
    h(
      'section',
      {},
      h('div', { className: 'inks' }, paperInput.element, inkInputField.element),
      contrastRow,
      h('label', { className: 'row' }, h('span', {}, h('span', {}, '日夜分开配色'), followNote), follow),
      blendRow,
      bookColorsRow
    ),
    h('section', {}, h('div', { className: 'row' }, h('span', { className: 'label' }, '页面宽度'), widthValue), widthBody, widthNote),
    h(
      'section',
      {},
      h('div', { className: 'row' }, h('label', { className: 'label', htmlFor: 'wrp-thoughts' }, '书友想法'), h('span', { className: 'value', style: 'flex:1' }, thoughtStatus, ' ', retry), Object.assign(thoughts, { id: 'wrp-thoughts' })),
      thoughtBody
    ),
    h(
      'details',
      { ontoggle: () => place() },
      h('summary', {}, '快捷键与备份'),
      h('dl', { className: 'keys' }, ...SHORTCUT_LABELS.flatMap(([keys, text]) => [h('dt', {}, h('kbd', {}, keys)), h('dd', {}, text)])),
      h('div', { className: 'links' }, exportButton, importButton, resetButton, diagnosticsButton),
      importBox
    )
  );
  const backdrop = createBackdrop(() => close());
  let isOpen = false;
  let lastIconSignature = '';

  function syncColors() {
    const s = settings();
    const isDay = deps.isNativeDay();
    const current = slot();
    const colors = colorsOf(current);
    const isNative = current.themeId === NATIVE_ID;

    papers.set(current.themeId);
    const iconSig = s.followDayNight ? `${s.day.themeId}|${s.night.themeId}` : 'off';
    if (iconSig !== lastIconSignature) {
      lastIconSignature = iconSig;
      for (const label of papers.labels) {
        // 日夜分开时，在两张纸上分别标出太阳和月亮；未变化时跳过 SVG 销毁重建
        label.querySelectorAll('svg').forEach((svg) => svg.remove());
        if (!s.followDayNight) continue;
        const id = label.dataset.paper;
        if (id === s.day.themeId) label.append(icon(ICONS.sun, '0 0 16 16'));
        if (id === s.night.themeId) label.append(icon(ICONS.moon, '0 0 16 16'));
      }
    }

    paperInput.set(colors?.bg ?? current.customBg);
    inkInputField.set(colors?.text ?? current.customText);
    contrastRow.hidden = !colors;
    if (colors) {
      const ratio = contrast(hexToRgb(colors.bg), hexToRgb(colors.text));
      const verdict = ratio >= AA ? '清晰' : ratio >= 3 ? '偏淡' : '很难看清';
      contrastValue.replaceChildren('对比度 ', h('b', {}, ratio.toFixed(1)), `，${verdict}`);
      contrastFix.hidden = ratio >= AA;
    }

    follow.checked = s.followDayNight;
    followNote.textContent = s.followDayNight
      ? `跟随微信读书的日夜按钮，现在是${isDay ? '日间' : '夜间'}`
      : '日间和夜间用同一套';

    blend.set(s.buttonBlendMode);
    blendRow.hidden = isNative;
    bookColors.checked = s.keepBookColors;
    bookColorsRow.hidden = isNative; // 「原生默认」本来就是原书颜色
  }

  function syncWidth() {
    const s = settings();
    const horizontal = deps.isHorizontal();
    widthBody.hidden = horizontal;
    widthNote.hidden = !horizontal;
    widthValue.hidden = horizontal;

    const css = widthCss(s);
    const value = parseInt(css, 10);
    const activeUnit = css.endsWith('%') ? '%' : 'px';
    const clipped = toPixels(value, activeUnit) > availableWidth();
    widthValue.textContent = clipped ? `窗口最多容纳 ${availableWidth()}px` : css;
    ruler.set(value, activeUnit);
    widths.set(s.widthMode);
    WIDTH_PRESETS.forEach((p, i) => {
      widths.labels[i].toggleAttribute('data-clipped', !p.id.endsWith('%') && parseInt(p.id, 10) > availableWidth());
    });
    number.value = String(value);
    unit.set(activeUnit);
  }

  function syncThoughts() {
    const s = settings();
    const status = deps.getThoughts();
    const { phase, count } = status;
    // 双栏模式下的普通书由微信读书自己显示想法，脚本只管导入的书
    const paged = deps.isHorizontal();
    const native = paged && !deps.isImported();
    const scope = paged ? '本页' : '本章';
    const texts = {
      off: '',
      waiting: '',
      loading: '正在加载',
      // 没有匹配上时，原因写在「对应书目」下面
      ready: count ? `${scope} ${count} 处` : status.origin?.kind === 'none' ? '' : `${scope}还没有想法`,
      failed: '加载失败',
    };
    thoughts.checked = s.scrollThoughtsEnabled;
    thoughts.hidden = native;
    thoughtStatus.textContent = native ? '双栏模式由微信读书提供' : texts[phase];
    retry.hidden = native || phase !== 'failed';
    thoughtBody.hidden = native || !s.scrollThoughtsEnabled;
    origin.sync(status);
    for (const button of steps) button.disabled = !(phase === 'ready' && count);
    opacity.value = String(Math.round(s.thoughtLineOpacity * 100));
    opacityValue.textContent = `${Math.round(s.thoughtLineOpacity * 100)}%`;
  }

  /** @param {Set<string>} [changed] */
  function sync(changed) {
    if (!isOpen) return;
    host.setNativeMode(deps.isNativeDay());
    if (touches(changed, COLOR_KEYS)) syncColors();
    if (touches(changed, WIDTH_KEYS)) syncWidth();
    if (touches(changed, THOUGHT_KEYS)) syncThoughts();
  }

  /** 面板右下角对准入口按钮，并始终完整留在窗口内 */
  function place() {
    const button = anchor.getBoundingClientRect();
    const right = window.innerWidth - button.left + MARGIN;
    const bottom = window.innerHeight - button.bottom;
    const clamp = (/** @type {number} */ v, /** @type {number} */ size, /** @type {number} */ total) =>
      Math.max(MARGIN, Math.min(v, total - size - MARGIN));
    element.style.right = `${clamp(right, element.offsetWidth, window.innerWidth)}px`;
    element.style.bottom = `${clamp(bottom, element.offsetHeight, window.innerHeight)}px`;
  }

  function open() {
    if (isOpen) return;
    isOpen = true;
    host.mount(backdrop);
    host.mount(element);
    sync();
    place();
    element.setAttribute('data-open', '');
    element.focus({ preventScroll: true });
    deps.onToggle(true);
  }

  function close() {
    if (!isOpen) return false;
    const hadFocus = element.contains(host.activeElement);
    isOpen = false;
    clearResetConfirm();
    origin.reset();
    importBox.hidden = true;
    importText.value = '';
    importError.textContent = '';
    ruler.hideGuides();
    element.remove();
    backdrop.remove();
    deps.onToggle(false);
    if (hadFocus) anchor.focus({ preventScroll: true });
    return true;
  }

  return {
    open,
    close,
    toggle: () => (isOpen ? close() : open()),
    sync,
    syncThoughts: () => isOpen && syncThoughts(),
    /** 窗口尺寸变化后调用 */
    resized() {
      if (!isOpen) return;
      syncWidth();
      place();
    },
    get isOpen() { return isOpen; },
  };
}
