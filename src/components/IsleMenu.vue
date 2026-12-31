<script setup>
import { ref, computed, nextTick } from 'vue';
import { X, ChartSpline, BicepsFlexed, Settings, Search, ChevronRight } from 'lucide-vue-next';
import { spaces, spaceByKey, quickKeys, secondaryKeys, searchOnlyKeys, arcadeKeys } from '../lib/isle.js';
import { sticker } from '../lib/isle-art.js';
import { getData } from '../lib/store.js';
import { openEditor } from '../lib/editor.js';
import { exercises } from '../lib/workout-catalog.js';
import { useRouter } from 'vue-router';

const props = defineProps({ revision: Number });
const emit = defineEmits(['navigate']);
const router = useRouter();
const dialog = ref(null), mode = ref('menu'), query = ref(''), input = ref(null);
const titles = { menu: '所有空间', add: '快速记录', find: '搜索小岛' };
const icons = { insight: ChartSpline, exerciseAtlas: BicepsFlexed, settings: Settings };
// 游戏独立保存在本机，搜索只匹配入口，不读取生活记录。
const searchableKeys = [...quickKeys, ...secondaryKeys.filter(key => key !== 'games')];
const primarySpaces = spaces.filter(space => !secondaryKeys.includes(space.key) && !searchOnlyKeys.includes(space.key));
const gameShortcuts = arcadeKeys.map(key => spaceByKey[key]);
const aliases = { games: '猫窝 2048 合成', plane: '游戏 战机', tank: '游戏 守岛 猫屋 防守' };
const matches = computed(() => {
  props.revision;
  const text = query.value.trim().toLocaleLowerCase();
  if (!text || mode.value !== 'find') return [];
  const data = getData();
  const results = [];
  for (const key of searchableKeys) {
    for (const item of data[key] || []) {
      if (item.deleted_at) continue;
      const label = [item.title, item.content, item.note, item.group, item.category, item.date, item.exercises?.map(entry => entry.name).join(' ')].filter(Boolean).join(' · ');
      if (label.toLocaleLowerCase().includes(text)) results.push({ key, label, item });
    }
  }
  for (const item of exercises) {
    const label = [item.name, item.bodyPart, item.equipment].join(' · ');
    if ([label, ...(item.searchTerms || [])].some(term => term.toLocaleLowerCase().includes(text))) results.push({ key: 'exerciseAtlas', item, label });
  }
  return results;
});
const available = computed(() => {
  if (mode.value === 'add') return quickKeys.map(key => spaceByKey[key]);
  const text = query.value.trim();
  if (!text || mode.value === 'menu') return primarySpaces;
  return spaces.filter(space => [space.title, space.label, aliases[space.key]].some(label => label?.includes(text)));
});
async function open(value) {
  query.value = '';
  mode.value = value;
  await nextTick();
  dialog.value.showModal();
  dialog.value.scrollTop = 0;
  input.value?.focus();
}
function choose(key, item) {
  dialog.value.close();
  if (item && key === 'exerciseAtlas') return router.push({ name: key, params: { exerciseId: item.id } });
  if (item && key === 'sport') return router.push({ name: key, query: { record: item.id } });
  if (key !== 'sport' && (mode.value === 'add' || item)) return openEditor(key, item);
  emit('navigate', key);
}
defineExpose({ open, close: () => dialog.value?.close() });
</script>

<template>
  <dialog ref="dialog" aria-labelledby="isle-menu-title" @click.self="dialog.close()">
    <div class="isle-inside">
      <div class="titlebar"><h2 id="isle-menu-title">{{ titles[mode] }}</h2><button class="mini" aria-label="关闭" @click="dialog.close()"><X :size="20" /></button></div>
      <label v-if="mode === 'find'" class="search"><Search :size="18" /><input ref="input" type="search" v-model="query" placeholder="搜索空间、记录或游戏" aria-label="搜索空间、记录、动作或游戏" /></label>
      <div v-if="mode === 'find' && !query.trim()" class="launcher game-shortcuts" aria-label="游戏快捷入口">
        <button v-for="game in gameShortcuts" :key="game.key" @click="choose(game.key)"><span v-html="sticker(game.key, 'shortcut')"></span>{{ game.key === 'games' ? '猫窝 2048' : game.title }}</button>
      </div>
      <div class="launcher" v-if="available.length">
        <button v-for="space in available" :key="space.key" @click="choose(space.key)">
          <component v-if="icons[space.key]" :is="icons[space.key]" :size="33" />
          <span v-else v-html="sticker(space.key, 'menu')"></span>{{ mode === 'add' ? space.label : space.title }}
        </button>
      </div>
      <details v-if="mode === 'menu'" class="secondary-spaces">
        <summary>其他空间 · 习惯、阅读、账本、收藏、游戏</summary>
        <div class="launcher">
          <button v-for="key in secondaryKeys" :key="key" @click="choose(key)">
            <span v-html="sticker(key, 'menu')"></span>{{ spaceByKey[key].title }}
          </button>
        </div>
      </details>
      <div v-if="matches.length" class="records results">
        <button class="line" v-for="result in matches.slice(0, 50)" :key="result.key + result.item.id" @click="choose(result.key, result.item)">
          <span><small>{{ spaceByKey[result.key].label }}</small>{{ result.label }}</span><ChevronRight :size="17" />
        </button>
        <p v-if="matches.length > 50" class="empty">显示前 50 条，试试更具体的关键词</p>
      </div>
      <p v-if="!matches.length && !available.length" class="empty">没有找到相关记录</p>
    </div>
  </dialog>
</template>
