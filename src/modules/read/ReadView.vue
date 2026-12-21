<script setup>
// 阅读进度：书籍/目标进度条（通用引擎的 progress 类型）
import { computed } from 'vue';
import { BookOpen, Files } from 'lucide-vue-next';
import { useRoute, useRouter } from 'vue-router';
import ModuleView from '../../components/ModuleView.vue';
import WeeklyReportsPanel from '../../components/WeeklyReportsPanel.vue';

const route = useRoute(), router = useRouter();
const weekly = computed(() => route.query.tab === 'weekly');
const select = show => router.push({ name: 'read', query: show ? { tab: 'weekly' } : {} });
</script>

<template>
  <div class="reading-modes life-switch" role="group" aria-label="阅读屋">
    <button type="button" class="shared-btn" :aria-pressed="!weekly" @click="select(false)"><BookOpen :size="17" aria-hidden="true" />书架</button>
    <button type="button" class="shared-btn" :aria-pressed="weekly" @click="select(true)"><Files :size="17" aria-hidden="true" />周报</button>
  </div>
  <WeeklyReportsPanel v-if="weekly" />
  <ModuleView v-else module-key="read" />
</template>

<style scoped>
.reading-modes { margin-bottom: 16px; }
.reading-modes button { min-height: 44px; gap: 8px; }
@media (max-width: 380px) { .reading-modes button { flex: 1; justify-content: center; padding-inline: 6px; } }
</style>
