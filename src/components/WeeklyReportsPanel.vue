<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { Activity, ChevronDown, ChevronLeft, ChevronRight, List, Newspaper, LockKeyhole } from 'lucide-vue-next';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { openAuthModal } from '../lib/auth-modal.js';
import { periodLabel, reportBody, selectWeek } from '../lib/weekly-archive.js';

const kinds = [
  { key: 'monday-brief', label: '周一全览', icon: Newspaper },
  { key: 'fitness-review', label: '周运动复盘', icon: Activity },
];
const kind = ref(kinds[0].key), week = ref(''), refresh = ref(0);
const reports = ref([]), state = ref('loading'), errorMessage = ref('');
const index = computed(() => reports.value.findIndex(report => report.week_start === week.value));
const current = computed(() => reports.value[index.value]);
const article = ref(null), archive = ref(null), contentsOpen = ref(false), contentsToggle = ref(null);
let readerId = window.getCurrentUser?.()?.id;

// 只从清洗后的文档提取目录和速览，禁止远端媒体与任意属性。
const edition = computed(() => {
  const body = DOMPurify.sanitize(marked.parse(reportBody(current.value?.markdown || ''), { gfm: true }), {
    ALLOWED_TAGS: ['a', 'blockquote', 'br', 'code', 'del', 'details', 'em', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
      'hr', 'li', 'ol', 'p', 'pre', 'strong', 'summary', 'table', 'thead', 'tbody', 'tr', 'td', 'th', 'ul'],
    ALLOWED_ATTR: ['href', 'open', 'start', 'align'], ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false, RETURN_DOM: true,
  });
  const first = body.firstElementChild;
  const table = first?.nextElementSibling;
  const metrics = [];
  if (first?.matches('h2') && ['周一速览', '本周数字'].includes(first.textContent.trim()) &&
      table?.matches('table') && table.rows.length === 2 && !table.querySelector('a, br')) {
    const [labels, values] = table.rows;
    if (labels.cells.length === values.cells.length && [3, 4].includes(labels.cells.length)) {
      for (const label of labels.cells) {
        metrics.push({ label: label.textContent, value: values.cells[label.cellIndex].textContent });
      }
      table.remove();
    }
  }
  const headings = Array.from(body.querySelectorAll(':scope > h2'), heading => heading.textContent);
  if (metrics.length) first.remove();
  for (const detail of body.querySelectorAll('table')) {
    const scroller = document.createElement('div');
    scroller.className = 'archive-table';
    detail.replaceWith(scroller);
    scroller.append(detail);
  }
  return { headings, metrics, html: body.innerHTML };
});

function jump(position) {
  contentsOpen.value = false;
  const heading = article.value?.querySelectorAll(':scope > h2, .archive-body > h2')[position];
  if (!heading) return;
  heading.tabIndex = -1;
  heading.focus({ preventScroll: true });
  heading.scrollIntoView({ block: 'start' });
}

// 目录先处理 Escape，避免同时退出放大的阅读面板。
function closeContents(event) {
  if (!contentsOpen.value) return;
  event.stopPropagation();
  contentsOpen.value = false;
  contentsToggle.value?.focus({ preventScroll: true });
}

function switchKind(selected) {
  if (kind.value === selected) return;
  const sheet = archive.value.closest('.isle-sheet');
  if (sheet?.scrollTop || archive.value.getBoundingClientRect().top < 0) archive.value.scrollIntoView();
  kind.value = selected;
}

watch(week, () => { contentsOpen.value = false; });

watch([kind, refresh], async ([selected], _previous, cleanup) => {
  const controller = new AbortController();
  cleanup(() => controller.abort());
  reports.value = [];
  contentsOpen.value = false;
  state.value = 'loading';
  errorMessage.value = '';
  try {
    const rows = await window.fetchPrivateWeeklyReports(selected, controller.signal);
    if (controller.signal.aborted) return;
    readerId = window.getCurrentUser?.()?.id;
    reports.value = rows || [];
    week.value = selectWeek(reports.value, week.value);
    state.value = !rows ? 'login' : rows.length ? 'ready' : 'empty';
  } catch (error) {
    if (!controller.signal.aborted) {
      state.value = 'error';
      errorMessage.value = /401|JWT|token|auth/i.test(String(error?.message || error))
        ? '登录状态已失效，请重新登录后再读周报。'
        : '周报暂时读不到，请稍后重试。';
    }
  }
}, { immediate: true });

// 同一账号续期时保留阅读位置，切换账号后重新读取。
function onAuthChanged() {
  const owner = window.getCurrentUser?.()?.id;
  if (owner && owner === readerId && state.value === 'ready') return;
  if (owner !== readerId) week.value = '';
  readerId = owner;
  refresh.value += 1;
}
window.addEventListener('cat-newsroom:auth-changed', onAuthChanged);
onBeforeUnmount(() => window.removeEventListener('cat-newsroom:auth-changed', onAuthChanged));
</script>

<template>
  <section ref="archive" class="weekly-archive" aria-label="私人周报" :aria-busy="state === 'loading'" @keydown.esc="closeContents">
    <div class="archive-controls">
      <div class="archive-kinds" role="group" aria-label="报告类别">
        <button v-for="item in kinds" :key="item.key" type="button" class="shared-btn"
          :aria-pressed="kind === item.key" @click="switchKind(item.key)">
          <component :is="item.icon" :size="18" aria-hidden="true" />{{ item.label }}
        </button>
      </div>
      <button v-if="edition.headings.length > 1" ref="contentsToggle" class="shared-btn contents-toggle" :aria-expanded="contentsOpen" @click="contentsOpen = !contentsOpen">
        <List :size="17" aria-hidden="true" />目录
      </button>
      <nav v-if="contentsOpen" aria-label="本期目录" class="archive-contents">
        <button v-for="(heading, position) in edition.headings" :key="position" @click="jump(position)">
          <span>{{ String(position + 1).padStart(2, '0') }}</span>{{ heading }}
        </button>
      </nav>
    </div>
    <div v-if="current" class="archive-period">
      <button v-if="reports.length > 1" class="shared-btn" aria-label="上一期" :disabled="index === reports.length - 1" @click="week = reports[index + 1].week_start"><ChevronLeft :size="18" /></button>
      <div v-if="reports.length > 1" class="period-picker">
        <select v-model="week" aria-label="选择周报期次">
          <option v-for="(report, position) in reports" :key="report.week_start" :value="report.week_start">
            {{ position === 0 ? '最新 · ' : '' }}{{ periodLabel(report) }}
          </option>
        </select>
        <ChevronDown :size="16" aria-hidden="true" />
      </div>
      <span v-else>{{ periodLabel(current) }}</span>
      <button v-if="reports.length > 1" class="shared-btn" aria-label="下一期" :disabled="index === 0" @click="week = reports[index - 1].week_start"><ChevronRight :size="18" /></button>
    </div>
    <article v-if="current" :key="kind + week" ref="article" class="archive-article" @click="contentsOpen = false">
      <template v-if="edition.metrics.length">
        <h2>{{ edition.headings[0] }}</h2>
        <dl class="archive-metrics" :class="{ four: edition.metrics.length === 4 }">
          <div v-for="(metric, position) in edition.metrics" :key="position"><dt>{{ metric.label }}</dt><dd>{{ metric.value }}</dd></div>
        </dl>
      </template>
      <div class="archive-body" v-html="edition.html"></div>
      <button v-if="edition.headings.length > 1" class="shared-btn archive-top" @click="archive.scrollIntoView()">回到刊首</button>
    </article>
    <div v-else class="archive-status" role="status">
      <p v-if="state === 'loading'">正在读取周报…</p>
      <template v-else-if="state === 'login'"><LockKeyhole :size="24" /><p>周报仅本人可见。</p><button type="button" class="shared-btn primary" @click="openAuthModal('login')">登录查看</button></template>
      <template v-else-if="state === 'error'"><p>{{ errorMessage }}</p><button type="button" class="shared-btn" @click="refresh++">重新读取</button></template>
      <template v-else-if="state === 'ready'"><p>{{ week }} 这一周还没有这个栏目的周报。</p><button class="shared-btn" @click="week = reports[0].week_start">查看最新一期</button></template>
      <p v-else>还没有这类周报。</p>
    </div>
  </section>
</template>

<style scoped>
.weekly-archive { min-width: 0; container-type: inline-size; }
.archive-controls {
  position: sticky; top: 0; z-index: 1; background: var(--pane);
  display: flex; align-items: center; gap: 8px; margin-top: -12px; padding-block: 8px;
}
.archive-kinds { display: flex; flex: 1; padding: 4px; background: var(--fill); border-radius: var(--radius-pill); }
.archive-kinds button, .contents-toggle { min-height: 40px; gap: 6px; padding-inline: 12px; white-space: nowrap; }
.archive-kinds button { flex: 1; border: 0; background: transparent; color: var(--muted); }
.archive-kinds button:hover { background: var(--faint); }
.archive-kinds button[aria-pressed='true'] { color: var(--teal); background: var(--white); box-shadow: var(--shadow-card); }
.contents-toggle[aria-expanded='true'] { border-color: var(--teal); color: var(--teal); }
.archive-contents {
  position: absolute; inset: 100% 0 auto auto; width: min(100%, 360px); max-height: 52dvh; overflow-y: auto;
  display: grid; padding: 8px; border: 1px solid var(--line); border-radius: var(--radius-card);
  background: var(--white); box-shadow: var(--shadow-overlay);
}
.archive-contents button { display: flex; align-items: baseline; gap: 12px; text-align: left; cursor: pointer; min-height: 44px; padding: 10px 12px; border: 0; border-radius: var(--radius-control); color: var(--ink); background: transparent; font: inherit; }
.archive-contents button:hover { background: var(--fill); }
.archive-contents span { color: var(--teal); font-size: 13px; font-weight: 700; }
.archive-period { display: flex; align-items: center; justify-content: center; gap: 8px; margin: 4px 0 16px; font-variant-numeric: tabular-nums; }
.archive-period button { min-width: 40px; padding: 0; border-color: var(--line); }
.period-picker { position: relative; min-width: 0; }
.period-picker svg { position: absolute; top: 50%; transform: translateY(-50%); right: 4px; pointer-events: none; color: var(--teal); }
.archive-period select, .archive-period span { width: auto; min-height: 44px; padding: 8px; border: 0; background: transparent; color: var(--ink); font: 600 15px/1.6 var(--font-sans); }
.period-picker select { cursor: pointer; padding-inline-end: 24px; text-align: center; }
/* 沿用共享选项浮层，期次框仅显示随昼夜变色的图标。 */
.weekly-archive .archive-period .period-picker select { background-image: none; }
.period-picker select[aria-expanded='true'] + svg { transform: translateY(-50%) rotate(180deg); }
.period-picker select:hover { background-color: var(--fill); }
.archive-status { display: grid; justify-items: center; align-content: center; gap: 16px; min-height: 220px; text-align: center; color: var(--muted); }
.archive-status p { margin: 0; }
.archive-article { overflow-wrap: anywhere; font: 16px/1.9 var(--font-sans); padding-bottom: 16px; }
.archive-article :deep(h1) { font-size: 23px; margin: 0 0 16px; line-height: 1.4; }
.archive-article :deep(h2) { scroll-margin-top: 104px; font-size: 20px; line-height: 1.45; margin: 32px 0 16px; padding-top: 24px; border-top: 1px solid var(--line); }
.archive-article > h2, .archive-body:first-child :deep(h2:first-child) { padding: 0; border: 0; margin-top: 0; }
.archive-article :deep(h3) { font-size: 17px; margin: 20px 0 8px; color: var(--teal); }
.archive-metrics { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); margin: 0 0 20px; padding: 16px 0; text-align: center; background: var(--faint); border-radius: var(--radius-card); }
.archive-metrics div + div { border-inline-start: 1px solid color-mix(in srgb, var(--teal) 18%, transparent); }
.archive-metrics dt { color: var(--muted); font-size: 13px; }
.archive-metrics dd { margin: 4px 0 0; color: var(--teal); font-size: clamp(19px, 4.5cqi, 26px); line-height: 1.35; font-weight: 700; font-variant-numeric: tabular-nums; }
.archive-metrics.four dd { font-size: clamp(17px, 3.5cqi, 23px); }
.archive-body :deep(:is(p, ul, ol, pre, blockquote, .archive-table, details, hr)) { margin: 12px 0 16px; }
.archive-body :deep(:is(ul, ol)) { padding-inline-start: 1.35em; }
.archive-body :deep(li + li) { margin-top: 10px; }
.archive-body :deep(li::marker) { color: var(--teal); }
.archive-body :deep(a) { color: var(--teal); text-underline-offset: 4px; }
.archive-body :deep(blockquote) { border-left: 3px solid var(--aqua); padding-inline: 16px; color: var(--muted); }
.archive-body :deep(pre) { overflow-x: auto; }
.archive-body :deep(code) { background: var(--fill); padding: 2px 4px; font-size: .9em; }
/* 明细表在自己的区域横滑，长列保留可读宽度。 */
.archive-body :deep(.archive-table) { overflow-x: auto; max-width: 100%; }
.archive-body :deep(table) { width: 100%; border-spacing: 0; font-variant-numeric: tabular-nums; font-size: 14px; line-height: 1.6; }
.archive-body :deep(:is(th, td)) { padding: 10px 12px; border-bottom: 1px solid var(--line); min-width: 6em; overflow-wrap: normal; }
.archive-body :deep(th) { background: var(--fill); white-space: nowrap; }
.archive-body :deep(th:not([align])) { text-align: left; }
.archive-body :deep(details) { border: 1px solid var(--line); border-radius: var(--radius-control); padding-inline: 14px; }
.archive-body :deep(summary) { padding-block: 10px; cursor: pointer; color: var(--teal); font-size: 14px; font-weight: 600; }
.archive-body :deep(summary:hover) { background: var(--faint); }
.archive-body :deep(summary:focus-visible) { outline: 2px solid var(--teal); outline-offset: 3px; border-radius: var(--radius-control); }
.archive-body :deep(hr) { border: 0; border-top: 1px solid var(--line); }
.archive-top { display: flex; margin: 32px auto 0; }
@container (max-width: 500px) {
  .archive-metrics.four { grid-auto-flow: row; grid-template-columns: repeat(2, minmax(0, 1fr)); row-gap: 16px; }
  .archive-metrics.four div:nth-child(3) { border: 0; }
  .archive-metrics.four dd { font-size: 20px; }
  .archive-kinds button, .contents-toggle { padding-inline: 8px; gap: 4px; }
}
@container (max-width: 340px) {
  .archive-kinds svg { display: none; }
  .archive-period { gap: 2px; }
  .archive-period select { padding-inline-start: 0; font-size: 13px; }
}
</style>
