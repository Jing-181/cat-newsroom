<script setup>
import { ref, computed, watch, onMounted, onUnmounted } from 'vue';
import { useRoute, useRouter, RouterView } from 'vue-router';
import { CONFIG } from './lib/config.js';
import { getData, save, bump, subscribe, renderAfterWorkoutDialog } from './lib/store.js';
import { ensurePomodoroController } from './lib/pomodoro.js';
import { openAuthModal } from './lib/auth-modal.js';
import { updateAuthUI } from './lib/auth-ui.js';
import Toast from './lib/toast.js';
import AppDialog from './lib/app-dialog.js';
import DataBackup from './lib/data-backup.js';
import DeviceMode from './lib/device-mode.js';
import Trace from './lib/trace.js';
import { initMobileViewport } from './lib/mobile-viewport.js';
import { moduleRoutes } from './lib/app-router.js';
import AssistantCrew from './components/AssistantCrew.vue';
import IsleShell from './components/IsleShell.vue';

const route = useRoute(), router = useRouter();
const view = computed(() => route.meta.module || 'home');
async function onNavigate(key) {
  if (!moduleRoutes.some(([name]) => name === key)) return;
  try { await router.push({ name: key }); }
  catch { Toast.show('页面暂时无法加载，请检查网络后刷新重试'); }
}
watch(() => route.fullPath, () => {
  try { DeviceMode.saveView(view.value); } catch {}
}, { flush: 'post' });
const avatarInputRef = ref(null);
const backupExportRef = ref(null);
const backupImportRef = ref(null);
const backupInputRef = ref(null);
const avatarSrc = ref(getData().__avatar || '');
function applyAvatar(src) { avatarSrc.value = src; }
function loginRequired(event) {
  Toast.show(event.detail?.message || '登录状态已失效，请重新登录', { duration: 6000 });
  openAuthModal('login');
}
let unsubscribe;

async function syncNow() {
  await window.runFullSync?.({ reason: "manual" });
  renderAfterWorkoutDialog();
}

// 同步指示器的文字与颜色由同步层写（它是那两个 <span> 的宿主），这里只接点击
async function onSyncIndicatorClick() {
  const s = window.getSyncStatus?.();
  if (s === "online") {
    const user = window.getCurrentUser?.();
    if (user && user.is_anonymous) openAuthModal("login");
    else if (user && user.email) {
      if (await AppDialog.confirm("确定登出？", { title: "退出当前账号", danger: true, okText: "退出登录" })) window.signOut?.().then(() => updateAuthUI());
    }
  } else if (s === "offline" || s === "error") {
    window.initSupabase?.().then(ok => { if (ok) syncNow(); });
  }
}

let cleanupMobileViewport;
onMounted(() => {
  cleanupMobileViewport = initMobileViewport();
  ensurePomodoroController();
  unsubscribe = subscribe(() => applyAvatar(getData().__avatar || ""));

  // 开应用记一次：冷启动与切回用 sessionStorage 区分（只记形状，不记内容）
  const launchedKey = "cat-newsroom-trace-launched";
  let warm = false;
  try {
    warm = sessionStorage.getItem(launchedKey) === "1";
    sessionStorage.setItem(launchedKey, "1");
  } catch (_) { /* 隐私模式下拿不到 sessionStorage 就当冷启动 */ }
  Trace.track("app_open", {
    launch: warm ? "warm" : "cold",
    platform: matchMedia("(max-width: 820px)").matches ? "mobile" : "desktop",
    hour: new Date().getHours(),
    dow: (new Date().getDay() + 6) % 7,
  });

  // 备份导入导出（三个按钮都是模板里的 ref，不再按 id 去 DOM 里找）
  DataBackup.mount({
    exportButton: backupExportRef.value,
    importButton: backupImportRef.value,
    input: backupInputRef.value,
    getData: () => getData(),
    setData: next => { window.data = next; save(); bump(); updateAuthUI(); },
    storageKey: CONFIG.storageKey,
    moduleKeys: CONFIG.modules.map(module => module.key),
    confirm: message => AppDialog.confirm(message, { title: "导入本地备份", danger: true, okText: "覆盖本地数据" }),
  });
  updateAuthUI();
  // 同步层检测到正式账号会话失效时，提示并自动弹出登录框（数据已保留在本机）；
  // 提示文案由同步层事件带过来，Toast 由 App 层用 ESM 模块调，不再走全局垫片。
  window.addEventListener('cat-newsroom:login-required', loginRequired);
});

onUnmounted(() => {
  window.removeEventListener('cat-newsroom:login-required', loginRequired);
  cleanupMobileViewport?.();
  unsubscribe?.();
});

function onAvatarClick() { avatarInputRef.value?.click(); }

function readAsDataURL(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("读取图片失败"));
    reader.onload = () => resolve(String(reader.result));
    reader.readAsDataURL(blob);
  });
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onerror = () => reject(new Error("这个图片格式浏览器打不开"));
    img.onload = () => resolve(img);
    img.src = src;
  });
}

// 头像统一先压到最长边 320px 的 JPEG：手机原图动辄几 MB，本地存会顶满配额，上传也慢。
// 压不动（老浏览器没有 canvas.toBlob）就返回 null，由调用方退回原图。
async function compressAvatar(file) {
  try {
    const img = await loadImage(await readAsDataURL(file));
    const scale = Math.min(1, 320 / Math.max(img.width || 1, img.height || 1));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round((img.width || 1) * scale));
    canvas.height = Math.max(1, Math.round((img.height || 1) * scale));
    const ctx = canvas.getContext("2d");
    // JPEG 没有透明通道，先铺白底，否则 PNG 的透明区会变成黑块
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise(resolve => canvas.toBlob(blob => resolve(blob), "image/jpeg", 0.85));
  } catch (_) {
    return null;
  }
}

// 头像存什么：登录状态下传进 card-images 存储，拿到一个带 uid 的新 URL（每次上传路径都不同，天然不会命中缓存）；
// 未登录、离线或上传失败时退回压缩后的 dataURL 内联在本地，不依赖网络也能换头像。
async function avatarSource(file) {
  const blob = (await compressAvatar(file)) || file;
  const user = window.getCurrentUser?.();
  if (user && !user.is_anonymous && typeof window.uploadCardImage === "function") {
    try {
      const named = blob instanceof File ? blob : new File([blob], "avatar.jpg", { type: blob.type || "image/jpeg" });
      const uploaded = await window.uploadCardImage(named, { moduleKey: "avatar", recordId: "avatar" });
      if (uploaded?.url) return { src: `${uploaded.url}?v=${Date.now()}`, warning: "" };
    } catch (error) {
      // 上传失败不挡住换头像：这次先存在本地，并把原因说清楚
      return { src: await readAsDataURL(blob), warning: `云端上传失败，头像已先存在本机：${error?.message || "网络异常"}` };
    }
  }
  return { src: await readAsDataURL(blob), warning: "" };
}

async function onAvatarChange(e) {
  const file = e.target.files && e.target.files[0];
  e.target.value = "";
  if (!file) return;
  if (file.type && !/^image\//.test(file.type)) { Toast.show("请选一张图片"); return; }
  const previous = avatarSrc.value;
  try {
    const { src, warning } = await avatarSource(file);
    applyAvatar(src);
    const data = getData();
    data.__avatar = src;
    save();
    if (window.getSyncStatus?.() === "online") window.saveMetaCloud?.("__avatar", src);
    Toast.show(warning || "头像已更新", warning ? { duration: 6000 } : undefined);
  } catch (error) {
    applyAvatar(previous);
    Toast.show(error?.message || "头像更新失败，换一张试试");
  }
}
</script>

<template>
  <IsleShell :page="view" :avatar="avatarSrc" @navigate="onNavigate" @avatar="onAvatarClick">
    <input type="file" accept="image/*" hidden ref="avatarInputRef" @change="onAvatarChange"/>
    <section v-show="view === 'settings'" class="settings-account setting-card" aria-labelledby="account-settings-title">
      <h2 id="account-settings-title">账号、同步与备份</h2>
      <div class="settings-account-status" id="syncArea">
        <button class="sync-indicator sync-off" id="sync-indicator" type="button" @click="onSyncIndicatorClick">本地模式</button>
        <button class="settings-account-login" type="button" @click="openAuthModal('login')"><span id="syncEmail"></span><span>账号登录</span></button>
      </div>
      <div class="set-actions"><button class="btn" id="sync-now" type="button" @click="syncNow">立即同步</button><button class="btn ghost" id="backup-export" ref="backupExportRef" type="button">导出备份</button><button class="btn ghost" id="backup-import" ref="backupImportRef" type="button">导入备份</button></div>
      <input id="backup-input" ref="backupInputRef" type="file" accept="application/json,.json" hidden>
    </section>
    <AssistantCrew v-if="view === 'settings'" :module="view" @navigate="onNavigate" />
    <div class="view-swap" :key="view">
      <RouterView v-slot="{ Component }"><component :is="Component" :key="view" @navigate="onNavigate" /></RouterView>
    </div>
  </IsleShell>
</template>

<style scoped>
.settings-account { margin-bottom: var(--page-section-gap); padding: 24px; }
.settings-account h2 { margin: 0 0 16px; font-size: 20px; }
.settings-account-status { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin-bottom: 16px; }
.settings-account .sync-indicator { background: var(--surface-nested); color: var(--text); border: 1px solid var(--border); padding: 10px 12px; min-height: 44px; cursor: pointer; }
.settings-account-login { display: flex; gap: 12px; flex-wrap: wrap; border: 0; background: transparent; color: var(--accent); min-height: 44px; align-items: center; cursor: pointer; }
.settings-account .set-actions { flex-wrap: wrap; }
@media (max-width: 820px) { .settings-account { padding: 18px; } }
</style>
