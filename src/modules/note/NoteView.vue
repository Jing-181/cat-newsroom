<script setup>
import { ref, computed, onMounted, onBeforeUnmount } from "vue";
import { getData, subscribe } from "../../lib/store.js";
import { openEditor, confirmDelete } from "../../lib/editor.js";
import RecordMedia from "../../lib/record-media.js";
import { miniArt } from '../../lib/isle-art.js';
function illustration(item) {
  const seed = Array.from(String(item.id)).reduce((sum, char) => sum + char.charCodeAt(0), 0);
  return miniArt(['morning', 'blue', 'dusk'][seed % 3], item.id);
}
const revision = ref(0);
const query = ref("");
const limit = ref(30);
const notes = computed(() => {
  revision.value;
  const q = query.value.trim().toLocaleLowerCase();
  return [...(getData().note || [])].filter(x => !q || `${x.title || ''} ${x.content || ''}`.toLocaleLowerCase().includes(q)).sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
});
let unsubscribe;
onMounted(() => { unsubscribe = subscribe(() => revision.value++); });
onBeforeUnmount(() => unsubscribe?.());
</script>
<template>
  <section class="notes-view page-shell">
    <header class="page-header"><div><p class="page-eyebrow">Daily notes</p><h2>随记</h2><p>几张照片，或几句话。</p></div></header>
    <div class="note-tools page-toolbar">
      <input v-model="query" class="shared-field note-search" type="search" placeholder="搜索随记…" aria-label="搜索随记" @input="limit = 30">
    </div>
    <div class="notes-list">
      <article v-for="item in notes.slice(0, limit)" :key="item.id" class="note-entry">
        <div v-if="RecordMedia.noteImages(item).length" class="note-images">
          <button v-for="(photo, index) in RecordMedia.noteImageList(item)" :key="index" class="note-image" :aria-label="`查看第 ${index + 1} 张原图`" @click="RecordMedia.openImageViewer(RecordMedia.noteImages(item), { index })"><img :src="photo.thumb" alt="随记照片" loading="lazy" decoding="async"></button>
        </div>
        <button v-else class="note-landscape" aria-label="打开随记" @click="openEditor('note', item)" v-html="illustration(item)"></button>
        <header><time>{{ item.date }}</time><details class="note-menu"><summary aria-label="更多操作">···</summary><div><button @click="openEditor('note', item)">编辑</button><button class="danger" @click="confirmDelete('note', item.id)">删除</button></div></details></header>
        <button class="note-text" aria-label="编辑随记" @click="openEditor('note', item)"><strong v-if="item.title && item.title !== '未命名'">{{ item.title }}</strong><span v-if="item.content">{{ item.content }}</span><small v-if="item.mood">{{ item.mood }}</small><span v-if="!item.title && !item.content">添加几句话…</span></button>
      </article>
    </div>
    <p v-if="!notes.length" class="sub">{{ query ? '没有匹配的随记。' : '想留下什么时，随手记在这里。' }}</p>
    <button v-if="notes.length > limit" class="btn ghost" @click="limit += 30">查看更多</button>
  </section>
</template>
<style scoped>
.notes-view { min-width: 0; }
.note-search { width: 100%; min-width: 0; }
.notes-list { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 222px), 1fr)); align-items: start; gap: 16px; }
.note-entry { min-width: 0; padding: 14px; background: var(--surface-card); border: 1px solid var(--border); border-radius: var(--radius-card); }
.note-landscape { display: block; margin: -14px -14px 4px; width: calc(100% + 28px); aspect-ratio: 2.25; padding: 0; overflow: hidden; cursor: pointer; border: 0; border-radius: var(--radius-card) var(--radius-card) 0 0; }
.note-landscape :deep(svg) { width: 100%; height: 100%; }
.note-entry > header { display: flex; justify-content: space-between; align-items: center; color: var(--text-secondary); font: 12px var(--font-sans); }
.note-text { display: flex; flex-direction: column; gap: 6px; width: 100%; max-width: 70ch; padding: 0; background: none; border: 0; text-align: left; color: var(--text); font: 14px/1.7 var(--font-sans); white-space: pre-wrap; overflow-wrap: anywhere; cursor: pointer; }
.note-text span { display: -webkit-box; -webkit-line-clamp: 7; -webkit-box-orient: vertical; overflow: hidden; }
.note-text strong { font-weight: 700; }
.note-text small { color: var(--text-secondary); }
.note-menu { position: relative; }
.note-menu summary { padding: 8px; cursor: pointer; list-style: none; min-width: 36px; text-align: center; }
.note-menu summary::-webkit-details-marker { display: none; }
.note-menu > div { position: absolute; right: 0; z-index: 5; width: 100px; padding: 8px; border: 1px solid var(--border); background: var(--surface-card); border-radius: var(--radius-control); box-shadow: var(--shadow-overlay); }
.note-menu button { border: 0; background: none; color: var(--text); width: 100%; padding: 12px; cursor: pointer; }
.note-menu button:hover { background: var(--surface-nested); }
.note-menu .danger { color: var(--danger); }
@media (max-width: 820px) {
  .note-search { min-height: 44px; font-size: 16px; }
}
</style>
