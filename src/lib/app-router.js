import { createRouter, createWebHashHistory } from 'vue-router';
import { spaceByKey } from './isle.js';
import { setPageTitle } from './page-title.js';
import { exercises } from './workout-catalog.js';

// 路由和面板共用空间名，保留原有的 [名称, 路径, 标题, 组件] 结构。
export const moduleRoutes = [
  ['home', '/home', () => import('../modules/home/HomeView.vue')],
  ['timeline', '/timeline', () => import('../modules/timeline/TimelineView.vue')],
  ['insight', '/insight', () => import('../modules/insight/InsightView.vue')],
  ['todo', '/todo', () => import('../modules/todo/TodoView.vue')],
  ['checkin', '/checkin', () => import('../modules/checkin/CheckinView.vue')],
  ['read', '/read', () => import('../modules/read/ReadView.vue')],
  ['weekly', '/weekly', () => import('../components/WeeklyReportsPanel.vue')],
  ['sport', '/sport', () => import('../modules/workout/SportView.vue')],
  ['money', '/money', () => import('../modules/money/MoneyView.vue')],
  ['note', '/note', () => import('../modules/note/NoteView.vue')],
  ['hot', '/hot', () => import('../modules/hot/HotView.vue')],
  ['settings', '/settings', () => import('../modules/settings/SettingsView.vue')],
  ['games', '/games', () => import('../modules/games/GamesView.vue')],
  ['plane', '/games/plane', () => import('../modules/games/PlaneShooterView.vue')],
  ['tank', '/games/tank', () => import('../modules/games/TankShooterView.vue')],
  ['exerciseAtlas', '/exercises/:exerciseId?', () => import('../modules/workout/ExerciseAtlasView.vue')],
].map(([name, path, component]) => [name, path, spaceByKey[name].title, component]);
export function routerBase(base, location) {
  // Vite currently emits './'; resolve against the document rather than creating /./# links.
  return new URL(base || './', location.href).pathname;
}
export function createAppRouter({ history, componentFor } = {}) {
  const router = createRouter({
    history: history || createWebHashHistory(routerBase(import.meta.env.BASE_URL, window.location)),
    routes: [
      { path:'/', redirect:{name:'home'} },
      ...moduleRoutes.map(([name,path,title,component])=>({name,path,component:componentFor?.(name)||component,meta:{module:name,title}})),
      { path:'/exercise-atlas', redirect:{name:'exerciseAtlas'} },
      { path:'/:pathMatch(.*)*', name:'notFound', component:componentFor?.('notFound')||(()=>import('../modules/navigation/NotFoundView.vue')),meta:{title:'页面不存在',module:'notFound'} },
    ],
    scrollBehavior(to,from,saved) { return saved || (to.name===from.name ? false : {left:0,top:0}); },
  });
  router.beforeEach(to => {
    // 兼容阅读屋的旧周报书签。
    if (to.name === 'read' && to.query.tab === 'weekly') return { name: 'weekly' };
    if (to.name !== 'exerciseAtlas' || !to.params.exerciseId) return;
    const exercise = exercises.find(item => item.id === to.params.exerciseId);
    to.meta.title = exercise ? `${exercise.name} · ${to.meta.title}` : '动作不存在';
  });
  router.afterEach((to, from, failure) => {
    if (!failure) setPageTitle(to.name === 'home' ? '' : to.meta.title);
  });
  return router;
}
