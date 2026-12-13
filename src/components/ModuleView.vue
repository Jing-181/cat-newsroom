<script setup>
// 通用模块视图引擎：按 CONFIG 类型渲染头部、搜索、记录列表、统计侧栏与分页（与主站逻辑一致）
// 待办/打卡/阅读/记账/日记/收藏 六个业务模块各自包装此引擎并传入自己的 module-key
import { ref, onMounted, onBeforeUnmount } from "vue";
import { modOf } from "../lib/config.js";
import { icon } from "../lib/icons.js";
import { today } from "../lib/utils.js";
import { getData, persist, subscribe } from "../lib/store.js";
import RecordList from "../lib/record-list.js";
import RecordMedia from "../lib/record-media.js";
import { recHTML, sideStats, headHero, recordPagerHTML } from "../lib/record-view.js";
import { openEditor, confirmDelete } from "../lib/editor.js";

const props = defineProps({ moduleKey: { type: String, required: true } });
const root = ref(null);

const RECORD_PAGE_SIZE = 20;
let searchQ = "";
let recordPage = 1;
let composing = false;

function mod() { return modOf(props.moduleKey); }

// 记录列表主体：待办类型默认把已完成收进折叠区（事项不多，聚焦未完成）；其余类型照常分页
function recordListBody(m, it, q) {
  if (m.type === "todo" && !q) {
    const pending = it.filter(x => !x.done);
    const done = it.filter(x => x.done);
    const rows = pending.map(x => recHTML(m, x)).join("");
    const doneBlock = done.length
      ? `<details class="done-fold"><summary><span>已完成 ${done.length} 项</span></summary><div class="done-list">${done.map(x => recHTML(m, x)).join("")}</div></details>`
      : "";
    const body = rows + doneBlock;
    return body || `<div class="empty"><span class="e">${icon(m.icon, 28)}</span><div>还没有待办，记一件不用马上做的事吧</div></div>`;
  }
  const page = RecordList.paginate(it, recordPage, RECORD_PAGE_SIZE);
  recordPage = page.page;
  return page.items.length ? page.items.map(x => recHTML(m, x)).join("")
    : `<div class="empty"><span class="e">${icon(m.icon, 28)}</span><div>${q ? "没有匹配的记录" : "还没有记录，点右上角的加号添加第一条吧"}</div></div>`;
}

// 仅刷新受搜索影响的记录列表与计数，不重建搜索框（避免打断中文输入法）
function renderResults() {
  const m = mod();
  const all = RecordList.sortNewest(getData()[props.moduleKey] || []);
  const q = searchQ.trim().toLowerCase();
  const it = q ? all.filter(x => (x.title || "").toLowerCase().includes(q) || (x.note || x.content || "").toLowerCase().includes(q)) : all;
  const grid = root.value.querySelector(".rec-grid"); if (grid) grid.innerHTML = recordListBody(m, it, q);
  const cnt = root.value.querySelector("#rec-count"); if (cnt) cnt.textContent = `${it.length} 条`;
  const pager = root.value.querySelector("#record-pager");
  if (pager) pager.outerHTML = m.type === "todo" && !q ? "" : recordPagerHTML(RecordList.paginate(it, recordPage, RECORD_PAGE_SIZE));
  wireModule();
}

function wireModule() {
  const m = mod();
  const scope = root.value;
  scope.querySelectorAll(".js-chk").forEach(el => el.onclick = e => {
    e.stopPropagation();
    const x = (getData()[props.moduleKey]).find(i => i.id == el.dataset.id);
    if (m.type === "todo") x.done = !x.done;
    else if (m.type === "checkin") {
      const date = el.dataset.date || today();
      if (date > today()) return;
      x.log ||= {};
      if (x.log[date]) delete x.log[date];
      else x.log[date] = true;
    }
    persist(props.moduleKey, x);
  });
  scope.querySelectorAll("[data-edit]").forEach(el => el.onclick = () => openEditor(props.moduleKey, (getData()[props.moduleKey]).find(i => i.id == el.dataset.edit)));
  // 点击卡片图片弹出完整原图，不触发展开编辑
  // 点击卡片图片弹出完整原图，不触发展开编辑；随记多图时打开整组，可左右滑动。
  scope.querySelectorAll(".rec .thumb").forEach(img => img.onclick = e => {
    e.stopPropagation();
    const holder = img.closest(".note-images");
    const record = holder ? (getData()[props.moduleKey] || []).find(item => item.id == holder.dataset.recordId) : null;
    if (record) {
      RecordMedia.openImageViewer(RecordMedia.noteImages(record), { index: Number(img.dataset.photoIndex) || 0 });
      return;
    }
    RecordMedia.openImageViewer(img.dataset.full || img.getAttribute("src") || img.src);
  });
  scope.querySelectorAll(".js-del").forEach(el => el.onclick = e => { e.stopPropagation(); confirmDelete(props.moduleKey, el.dataset.id); });
  scope.querySelectorAll(".js-pin").forEach(el => el.onclick = e => {
    e.stopPropagation();
    const x = (getData()[props.moduleKey]).find(i => i.id == el.dataset.id);
    x.pinned = !x.pinned; persist(props.moduleKey, x);
  });
  RecordList.wireDrag(scope.querySelector(".rec-grid") || scope, (movingId, targetId, after) => {
    const data = getData();
    data[props.moduleKey] = RecordList.reorder(data[props.moduleKey] || [], movingId, targetId, after);
    window.store.save();
    data[props.moduleKey].forEach(record => window.syncRecord?.({ moduleKey: props.moduleKey, record }));
    render();
  });
  scope.querySelectorAll("#record-pager [data-record-page]").forEach(button => button.addEventListener("click", () => {
    if (button.disabled) return;
    recordPage = Number(button.dataset.recordPage) || 1;
    renderResults();
  }));
}

function render() {
  const m = mod();
  const all = RecordList.sortNewest(getData()[props.moduleKey] || []);
  let it = all;
  const t = today();
  const q = searchQ.trim().toLowerCase();
  if (q) it = all.filter(x => (x.title || "").toLowerCase().includes(q) || (x.note || x.content || "").toLowerCase().includes(q));

  let head = "";
  if (m.type === "finance") {
    const month = all.filter(item => item.date?.slice(0, 7) === t.slice(0, 7));
    const total = type => month.filter(item => item.type === type).reduce((sum, item) => sum + Math.round(Number(item.amount || 0) * 100), 0);
    const inc = total('income'), exp = total('expense');
    const currency = cents => `¥${(cents / 100).toLocaleString('zh-CN', { maximumFractionDigits: 2 })}`;
    head = headHero(m, currency(exp), `${Number(t.slice(5, 7))} 月支出`, `收入 ${currency(inc)}　结余 ${currency(inc - exp)}`);
  } else if (m.type === "todo") {
    const done = all.filter(x => x.done).length;
    head = headHero(m, `${done}/${all.length}`, "已完成");
  } else if (m.type === "checkin") {
    const done = all.filter(x => x.log && x.log[t]).length;
    head = headHero(m, `${done} / ${all.length} 项`, "今天已完成", "打卡后，花园会多开几朵花。");
  } else if (m.type === "progress") {
    const p = avgProgressOf(all);
    head = headHero(m, `${p.value}%`, `平均进度 · ${all.length} 项`);
  } else if (m.type === "note") {
    const todayN = all.filter(x => x.date === t).length;
    head = headHero(m, `${all.length}`, `条记录 · 今日 ${todayN} 条`, null);
  }

  const body = recordListBody(m, it, q);

  root.value.innerHTML = `<div class="toolbar page-toolbar">
      <div class="search-box">${icon("search", 15, 2.2)}<input id="search" type="search" aria-label="搜索记录" placeholder="搜索…" value="${attr(searchQ)}"/></div></div>
    ${head}
    <div class="mod-layout">
      <div class="mod-main">
        <div class="sec-title">全部记录 <span id="rec-count" style="margin-left:auto;font-weight:500;color:var(--text-secondary);font-size:12px">${it.length} 条</span></div>
        <div class="rec-grid">${body}</div>${m.type === "todo" && !q ? "" : recordPagerHTML(RecordList.paginate(it, recordPage, RECORD_PAGE_SIZE))}
      </div>
      <aside class="mod-side">${sideStats(m, all)}</aside>
    </div>`;
  const s = root.value.querySelector("#search");
  const refresh = () => { searchQ = s.value; renderResults(); };
  s.addEventListener("compositionstart", () => { composing = true; });
  s.addEventListener("compositionend", () => { composing = false; refresh(); });
  s.addEventListener("input", () => { if (!composing) refresh(); });
  wireModule();
}

function avgProgressOf(list) {
  if (!list || !list.length) return { value: 0, sub: "0" };
  const progress = list.filter(x => x.target != null);
  const v = progress.length ? Math.round(progress.reduce((s, x) => s + Math.min(100, (x.current / x.target) * 100 || 0), 0) / progress.length) : 0;
  return { value: v, sub: `${progress.length} 项` };
}

function attr(s) {
  return String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

let unsub = null;
onMounted(() => {
  render();
  unsub = subscribe(render);
});
onBeforeUnmount(() => { if (unsub) unsub(); });
</script>

<template>
  <div ref="root" class="module-view page-shell"></div>
</template>
