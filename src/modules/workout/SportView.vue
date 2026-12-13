<script setup>
// 运动健身：复用共享训练控制器 WorkoutUI（workout_session 模型不变）
import { ref, inject, watch, onMounted, onBeforeUnmount } from "vue";
import { useRoute, useRouter } from 'vue-router';
import { CONFIG } from "../../lib/config.js";
import { getData, persist, remove } from "../../lib/store.js";
import WorkoutUI from "../../lib/workout-ui.js";
import Trace from "../../lib/trace.js";

const emit = defineEmits(["navigate"]);
const MODULE_KEY = "sport"; // 与主站 CONFIG.modules 的 sport 键一致
const rootRef = ref(null);
const expanded = inject('isle-expanded', ref(false));
const route = useRoute(), router = useRouter();
let controller = null;

function showSearchResult() {
  if (!controller || !route.query.record) return;
  controller.showRecord(route.query.record);
  void router.replace({ name: 'sport' });
}
watch(() => route.query.record, showSearchResult);

// 挂载共享训练控制器（复用现有 WorkoutUI，不改运动模型）
// 记录数组直接用仓库里的那一份：WorkoutUI 就地增删改，落盘与同步统一走 store.js
function mountUI() {
  if (!rootRef.value) return;
  // 重新挂载前先停掉上一次的秒表与图解定时器
  controller?.destroy();
  controller = null;
  const mount = document.createElement('div');
  rootRef.value.replaceChildren(mount);
  const data = getData();
  if (!Array.isArray(data.sport)) data.sport = [];
  // 进页记一次：进页 → 开练的流失就在这里分叉（不记内容，只看有没有草稿）
  Trace.track("workout_page_open", { has_draft: !!WorkoutUI.hasDraft() });
  controller = WorkoutUI.mount(mount, {
    records: data.sport,
    // 图鉴入口跟随训练页头，不再单独占据一行。
    onOpenAtlas: exerciseId => router.push({ name: 'exerciseAtlas', params: { exerciseId } }),
    onExpand: () => { expanded.value = !expanded.value; },
    onHome: () => emit('navigate', 'home'),
    onChangeMode: () => mount.closest('.isle-sheet')?.scrollTo(0, 0),
    onSave: record => persist(MODULE_KEY, record),
    onDelete: record => remove(MODULE_KEY, record.id),
  });
}

function onStorage(event) {
  if (event.key === CONFIG.storageKey && event.newValue) mountUI();
}

onMounted(() => {
  mountUI();
  showSearchResult();
  window.addEventListener("storage", onStorage);
});
onBeforeUnmount(() => {
  controller?.destroy();
  controller = null;
  window.removeEventListener("storage", onStorage);
});
</script>

<template>
  <div ref="rootRef" class="workout-mount"></div>
</template>
