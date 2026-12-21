<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { Activity, Newspaper } from 'lucide-vue-next';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { openAuthModal } from '../lib/auth-modal.js';

const kinds = [
  { key: 'monday-brief', label: '周一全览', icon: Newspaper },
  { key: 'fitness-review', label: '周运动复盘', icon: Activity },
];
const kind = ref(kinds[0].key), week = ref(''), refresh = ref(0);
const reports = ref([]), state = ref('loading'), errorMessage = ref('');
const current = computed(() => reports.value.find(report => report.week_start === week.value));

// Only document markup survives. In particular, reports cannot load remote media or execute HTML.
const html = computed(() => DOMPurify.sanitize(marked.parse(current.value?.markdown || '', { gfm: true }), {
  ALLOWED_TAGS: ['a', 'blockquote', 'br', 'code', 'del', 'details', 'em', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'hr', 'li', 'ol', 'p', 'pre', 'strong', 'summary', 'table', 'thead', 'tbody', 'tr', 'td', 'th', 'ul'],
  ALLOWED_ATTR: ['href', 'open', 'start', 'align'], ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false,
}));

watch([kind, refresh], async ([selected], _previous, cleanup) => {
  const controller = new AbortController();
  cleanup(() => controller.abort());
  reports.value = [];
  week.value = '';
  state.value = 'loading';
  errorMessage.value = '';
  try {
    const rows = await window.fetchPrivateWeeklyReports(selected, controller.signal);
    if (controller.signal.aborted) return;
    reports.value = rows || [];
    week.value = reports.value[0]?.week_start || '';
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

const onAuthChanged = () => { refresh.value += 1; };
window.addEventListener('cat-newsroom:auth-changed', onAuthChanged);
onBeforeUnmount(() => window.removeEventListener('cat-newsroom:auth-changed', onAuthChanged));
</script>

<template>
  <section class="weekly-archive" aria-label="私人周报" :aria-busy="state === 'loading'">
    <div class="archive-controls">
      <div class="archive-kinds" role="group" aria-label="报告类别">
        <button v-for="item in kinds" :key="item.key" type="button" class="shared-btn"
          :aria-pressed="kind === item.key" @click="kind = item.key">
          <component :is="item.icon" :size="18" aria-hidden="true" />{{ item.label }}
        </button>
      </div>
      <label v-if="reports.length > 1" class="archive-period">
        <span>期次</span>
        <select v-model="week">
          <option v-for="report in reports" :key="report.week_start" :value="report.week_start">
            {{ report.week_start }} ～ {{ report.week_end }}
          </option>
        </select>
      </label>
    </div>
    <article v-if="current" :key="kind + week" class="archive-article" v-html="html"></article>
    <div v-else class="archive-status" role="status">
      <p v-if="state === 'loading'">正在读取周报…</p>
      <template v-else-if="state === 'login'"><p>周报仅本人可见。</p><button type="button" class="shared-btn" @click="openAuthModal('login')">登录查看</button></template>
      <template v-else-if="state === 'error'"><p>{{ errorMessage }}</p><button type="button" class="shared-btn" @click="refresh++">重新读取</button></template>
      <p v-else>还没有这类周报。</p>
    </div>
  </section>
</template>

<style scoped>
.weekly-archive { min-width: 0; }
.archive-controls { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; justify-content: space-between; padding-block: 12px 16px; border-top: 1px solid var(--border); }
.archive-kinds { display: flex; flex-wrap: wrap; gap: 6px; }
.archive-kinds button { min-height: 44px; gap: 6px; }
.archive-kinds button[aria-pressed='true'] { background: var(--accent-muted); color: var(--accent); border-color: var(--accent); }
.archive-period { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; color: var(--text-secondary); }
.archive-period select { max-width: 100%; min-height: 44px; padding-inline: 8px; border: 1px solid var(--border); border-radius: var(--radius-control); background: var(--surface-card); color: var(--text); font-size: 16px; }
.archive-status { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; min-height: 72px; color: var(--text-secondary); }
.archive-article { max-width: 74ch; overflow-wrap: anywhere; font: 15px/1.85 var(--font-sans); }
.archive-article :deep(h1) { font-size: 23px; letter-spacing: 0; margin-bottom: 16px; line-height: 1.4; }
.archive-article :deep(h2) { font-size: 18px; margin-top: 28px; line-height: 1.45; }
.archive-article :deep(h3) { font-size: 16px; margin-top: 18px; }
.archive-article :deep(:is(p, ul, ol, pre, blockquote, table, details, hr)) { margin-block: 10px 14px; }
.archive-article :deep(:is(ul, ol)) { padding-inline-start: 1.35em; }
.archive-article :deep(li + li) { margin-top: 4px; }
.archive-article :deep(a) { color: var(--accent); text-underline-offset: 3px; }
.archive-article :deep(pre) { overflow-x: auto; }
.archive-article :deep(table) { display: block; overflow-x: auto; max-width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; font-size: 13px; }
.archive-article :deep(:is(th, td)) { padding: 6px 9px; border-bottom: 1px solid var(--border); min-width: 4em; }
.archive-article :deep(th) { background: var(--surface-nested); }
.archive-article :deep(details) { border-block-start: 1px solid var(--border); }
.archive-article :deep(summary) { padding-block: 8px; min-height: 44px; cursor: pointer; color: var(--accent); }
.archive-article :deep(summary:active) { background: var(--accent-muted); }
.archive-article :deep(summary:focus-visible) { outline: 2px solid var(--accent); outline-offset: 3px; border-radius: var(--radius-control); }
.archive-article :deep(hr) { border: 0; border-top: 1px solid var(--border); }
@media (max-width: 820px) {
  .archive-article :deep(h1) { font-size: 20px; }
}
</style>
