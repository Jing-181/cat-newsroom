import { CONFIG } from './config.js';

// 计时期间仍记录当前页面，结束时恢复最近一次导航的标题。
let pageTitle = '';
let timerTitle = '';

function updateTitle() {
  if (typeof document === 'undefined') return;
  const prefix = timerTitle || pageTitle;
  document.title = prefix ? `${prefix} · ${CONFIG.owner}` : CONFIG.siteTitle;
}

export function setPageTitle(title) {
  pageTitle = title;
  updateTitle();
}

export function setTimerTitle(title) {
  if (timerTitle === title) return;
  timerTitle = title;
  updateTitle();
}
