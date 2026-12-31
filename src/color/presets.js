/**
 * @typedef {{ id: string, name: string, desc: string, bg: string, text: string }} Paper
 */

/** 「原生默认」：不改写任何颜色 */
export const NATIVE_ID = 'default';
export const CUSTOM_ID = 'custom';

/** @type {Paper[]} */
export const PAPERS = [
  { id: 'parchment', name: '羊皮暖黄', desc: '经典纸书，温润护眼', bg: '#F5EFE0', text: '#2C241B' },
  { id: 'sage', name: '豆沙青绿', desc: '低饱和草木绿', bg: '#DCEAD6', text: '#1E2D22' },
  { id: 'almond', name: '杏仁米白', desc: '轻盈暖白', bg: '#FAF6EC', text: '#262421' },
  { id: 'mist', name: '水墨雅灰', desc: '冷静的低对比灰', bg: '#E7EAEE', text: '#1F252E' },
  { id: 'lotus', name: '藕荷浅粉', desc: '柔和暖调', bg: '#F4EAE8', text: '#2F2323' },
  { id: 'pine_dark', name: '松烟暗夜', desc: '墨绿深色', bg: '#19221E', text: '#C8D5CE' },
  { id: 'slate_dark', name: '深空夜读', desc: '蓝灰深色', bg: '#171B22', text: '#C9D1DF' },
];

const byId = new Map(PAPERS.map((p) => [p.id, p]));

export const PAPER_IDS = [NATIVE_ID, ...byId.keys(), CUSTOM_ID];

/** @param {string} id */
export const findPaper = (id) => byId.get(id) ?? null;
