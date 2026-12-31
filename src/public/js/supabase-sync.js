/* 猫咪生活报同步模块：初始化/手动全量，其余操作均为单项原子同步。 */
const SUPABASE_CONFIG = {
  url: "https://qqtasmilusrpyxhrqptd.supabase.co",
  anonKey: "sb_publishable_xnVYIwduEPYcIpV0aLSC0Q_Lz8U7nf5",
  mediaBucket: "card-images",
};

const SYNC_OUTBOX_KEY = "cat-newsroom-sync-outbox-v1";
const META_FIELDS = { __avatar: "avatar", __pomo: "pomo_stats", __trend: "trend_data", __homeOrder: "home_order" };
// 本机最近登录过的正式账号：用于区分「新访客」与「会话失效的老用户」，
// 避免老用户被静默降级成匿名账号后，新记录写进别的账号。
const LAST_ACCOUNT_KEY = "cat-newsroom-last-account";
const SUPABASE_PROJECT_REF = (SUPABASE_CONFIG.url.split("//")[1] || "").split(".")[0];
let sb = null;
let syncStatus = "offline";
let currentUser = null;
let onSyncReady = null;
let onRemoteUpdate = null;
let syncChannel = null;
const outboxWorkers = new Map();
let fullSyncWorker = null;
const accountGuards = new Map();
function raceGuard(accountId = currentUser?.id) {
  if (!accountGuards.has(accountId)) accountGuards.set(accountId, SyncCore.createRaceGuard());
  return accountGuards.get(accountId);
}
function accountOutbox(accountId) {
  let outbox = readOutbox();
  const owner = localAccountOwner || localStorage.getItem(LAST_ACCOUNT_KEY);
  if (owner && outbox.some(op => !op.accountId)) {
    outbox = outbox.map(op => op.accountId ? op : { ...op, accountId: owner });
    writeOutbox(outbox);
  }
  return outbox.filter(op => op.accountId === accountId);
}
function activeAccount(accountId) { return currentUser?.id === accountId; }
let deferOutboxProcessing = false;
let retryTimer = null;
let retryDelay = 5000;
const MAX_RETRY_DELAY = 60000;
const REQUEST_TIMEOUT = 15000;
const MAX_PARALLEL_WRITES = 3;
let regularAuthInit = null;
let authRetryAllowed = false;
let lastSyncAt = null;
let pageInitSyncDone = false;
let explicitSignOut = false;
let authStateUnsubscribe = null;
// Ownership of the currently loaded local snapshot survives auth callbacks.
let localAccountOwner = localStorage.getItem(LAST_ACCOUNT_KEY) || null;

const isoNow = () => new Date().toISOString();
const operationId = () => `op-${Date.now()}-${Math.random().toString(16).slice(2)}`;
const getLocalData = () => typeof data === "undefined" ? null : data;

// 演示数据守卫（实现在 src/lib/demo-data.js）：没被动过的样板记录不上云。
// 经典脚本没有模块系统，走 window.DemoData 桥；桥不在时退回到只看 __seed 标识。
function isDemoRecord(moduleKey, record) {
  const api = typeof window !== "undefined" ? window.DemoData : null;
  if (api && typeof api.isDemoRecord === "function") return api.isDemoRecord(moduleKey, record);
  return !!(record && typeof record === "object" && record.__seed === true);
}

function stripSeedFlag(record) {
  const api = typeof window !== "undefined" ? window.DemoData : null;
  return api && typeof api.stripSeedFlag === "function" ? api.stripSeedFlag(record) : record;
}

// 交给 ESM 侧的只读出口（src/lib/training-review.js 读训练复盘视图时用）。
// SUPABASE_CONFIG 是顶层 const，经典脚本里不会成为 window 属性，所以显式吐一个函数。
function getSupabaseConfig() {
  return { url: SUPABASE_CONFIG.url, anonKey: SUPABASE_CONFIG.anonKey };
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    const finish = error => {
      clearTimeout(timeout);
      script.onload = script.onerror = null;
      if (error) { script.remove(); reject(error); }
      else resolve();
    };
    const timeout = setTimeout(() => finish(new DOMException('同步 SDK 加载超时', 'AbortError')), REQUEST_TIMEOUT);
    script.src = src;
    script.onload = () => finish();
    script.onerror = () => finish(new Error('同步 SDK 加载失败'));
    document.head.appendChild(script);
  });
}

function readOutbox() {
  try {
    const parsed = JSON.parse(localStorage.getItem(SYNC_OUTBOX_KEY));
    // 必须是数组：损坏成 {} / 标量时，SyncCore.enqueue 的 outbox.filter 会抛 TypeError，
    // 沿 store.persist → window.syncRecord（无 try/catch）冒泡，保存后 UI 停止刷新。
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) { return []; }
}

function writeOutbox(outbox) {
  localStorage.setItem(SYNC_OUTBOX_KEY, JSON.stringify(outbox));
}

function browserOnline() { return typeof navigator === 'undefined' || navigator.onLine !== false; }

function hasPendingWrites() {
  const accountId = currentUser?.id || localStorage.getItem(LAST_ACCOUNT_KEY);
  return !!accountId && accountOutbox(accountId).length > 0;
}

function clearOutboxRetry() {
  if (retryTimer !== null) clearTimeout(retryTimer);
  retryTimer = null;
}

function scheduleOutboxRetry() {
  if (retryTimer !== null || explicitSignOut || !browserOnline() || !hasPendingWrites() || (!currentUser && !authRetryAllowed)) return;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    void resumeOutbox();
  }, retryDelay);
  retryDelay = Math.min(retryDelay * 2, MAX_RETRY_DELAY);
}

// 恢复触发只发待处理的原子写入，不重新全量读取或迁移本地快照。
function resumeOutbox(immediate = false) {
  if (explicitSignOut || deferOutboxProcessing || !browserOnline() || regularAuthInit || !hasPendingWrites()) return;
  if (!immediate && retryTimer !== null) return;
  if (currentUser && sb) return processOutbox();
  if (!authRetryAllowed) return;
  clearOutboxRetry();
  return initSupabase({ restoreAccountOnly: true });
}

window.addEventListener?.('online', () => { void resumeOutbox(true); });
window.addEventListener?.('pageshow', event => { if (event.persisted) void resumeOutbox(true); });
document.addEventListener?.('visibilitychange', () => {
  if (document.visibilityState === 'visible') void resumeOutbox(true);
});

function queueOperation(operation) {
  const accountId = currentUser?.id || localStorage.getItem(LAST_ACCOUNT_KEY) || null;
  const queued = { operationId: operation.operationId || operationId(), createdAt: isoNow(), ...operation, accountId };
  const next = SyncCore.enqueue(readOutbox(), queued);
  writeOutbox(next);
  raceGuard(accountId).pending(queued);
  updateSyncIndicator();
  void resumeOutbox();
  return next.at(-1);
}

let authInitGeneration = 0;
function attachBusinessAuthListener(client, generation) {
    if (authStateUnsubscribe) authStateUnsubscribe();
    const { data: { subscription } } = client.auth.onAuthStateChange((event, session) => {
      if (generation !== authInitGeneration || sb !== client) return;
      if (event === "SIGNED_OUT" || (event === "TOKEN_REFRESHED" && !session)) {
        currentUser = null;
        // 其他标签页退出时，本页也要立即撤下私人周报。
        window.dispatchEvent?.(new CustomEvent('cat-newsroom:auth-changed'));
        authRetryAllowed = false;
        clearOutboxRetry();
        retryDelay = 5000;
        syncStatus = "offline";
        if (syncChannel) { sb.removeChannel(syncChannel); syncChannel = null; }
        updateSyncIndicator();
        if (typeof window.updateAuthUI === "function") window.updateAuthUI();
        if (!explicitSignOut) notifyLoginRequired();
      } else if (session?.user) {
        const userChanged = !currentUser || currentUser.id !== session.user.id;
        currentUser = session.user;
        if (!session.user.is_anonymous) markRealAccount(session.user.id);
        window.dispatchEvent?.(new CustomEvent('cat-newsroom:auth-changed'));
        if (userChanged) setupRealtime();
        updateSyncIndicator();
        if (typeof window.updateAuthUI === "function") window.updateAuthUI();
        if (userChanged || event === 'TOKEN_REFRESHED') {
          // 等 SDK 释放认证锁后再发请求；切换账号后旧事件不得启动写入。
          setTimeout(() => {
            if (generation === authInitGeneration && sb === client && activeAccount(session.user.id)) void resumeOutbox(true);
          }, 0);
        }
      }
    });
    authStateUnsubscribe = () => subscription.unsubscribe();
}

function initSupabase(options = {}) {
  if (options.authCallback) return initializeSupabase(options);
  if (regularAuthInit) return regularAuthInit;
  regularAuthInit = initializeSupabase(options).then(ok => {
    regularAuthInit = null;
    if (ok) void resumeOutbox(true);
    else scheduleOutboxRetry();
    return ok;
  });
  return regularAuthInit;
}

async function initializeSupabase({ authCallback = false, signal, callbackKeys = [], restoreAccountOnly = false } = {}) {
  const generation = ++authInitGeneration;
  const inactive = () => signal?.aborted || generation !== authInitGeneration;
  if (!SUPABASE_CONFIG.url || !SUPABASE_CONFIG.anonKey) {
    syncStatus = "offline"; updateSyncIndicator(); return false;
  }
  if (!authCallback) authRetryAllowed = true;
  syncStatus = "connecting"; updateSyncIndicator();
  try {
    if (!window.supabase) await loadScript("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.8/dist/umd/supabase.min.js");
    const clientUrl = normalizeHeaderValue(SUPABASE_CONFIG.url, "Supabase 地址");
    const clientKey = normalizeHeaderValue(SUPABASE_CONFIG.anonKey, "Supabase 公钥");
    const callbackHasCode = authCallback && (new URLSearchParams(window.location.search).has('code') || new URLSearchParams(window.location.hash.replace(/^#/, '')).has('code'));
    if (inactive()) return false;
    const client = (!authCallback && sb) || supabase.createClient(clientUrl, clientKey, { auth: { persistSession: true, autoRefreshToken: true, ...(callbackHasCode ? { flowType: 'pkce' } : {}) } });
    if (authCallback) {
      // SDK may persist its own auth session; no business listener/user/outbox/realtime yet.
      const cancel = () => { void client.auth.stopAutoRefresh?.(); };
      signal?.addEventListener('abort', cancel, { once:true });
      const { error } = await client.auth.initialize();
      if (inactive() || error) { cancel(); return false; }
      const { data: { session }, error: sessionError } = await client.auth.getSession();
      if (inactive() || sessionError || !session || session.user?.is_anonymous) { cancel(); return false; }
      const query = new URLSearchParams(window.location.search);
      const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
      // PKCE must consume its code. Implicit query tokens may remain after SDK success;
      // the gate scrubs every callbackKeys entry before activation.
      if (query.has('code') || hash.has('code') || ['error','error_description','error_code'].some(k => query.has(k) || hash.has(k))) { cancel(); return false; }
      if (!callbackKeys.includes('access_token') || !callbackKeys.includes('provider_refresh_token')) { cancel(); return false; }
      let activated = false;
      return { cancel, activate() {
        if (inactive() || activated) return false;
        // Defense in depth: activation cannot expose any credential parameter to routing.
        const q = new URLSearchParams(window.location.search), h = new URLSearchParams(window.location.hash.replace(/^#/, ''));
        if (callbackKeys.some(k => q.has(k) || h.has(k))) return false;
        activated = true; signal?.removeEventListener('abort', cancel);
        sb = client; currentUser = session.user;
        markRealAccount(session.user.id);
        attachBusinessAuthListener(client, generation);
        syncStatus = 'online'; setupRealtime(); updateSyncIndicator();
        return true;
      } };
    }
    sb = client;
    // 监听认证状态变化：会话过期/登出/切换时及时更新 currentUser，
    // 避免用户在不知情的情况下以匿名身份记录数据（记录被写进别的账号）。
    // initSupabase 可能被重复调用（如离线时点击同步指示器重连），先退订旧监听避免累积。
    attachBusinessAuthListener(client, generation);
    const { data: { session }, error: sessionError } = await client.auth.getSession();
    if (inactive()) return false;
    if (sessionError) throw sessionError;
    if (session) {
      currentUser = session.user;
      if (!session.user.is_anonymous) markRealAccount(session.user.id);
    } else if (!restoreAccountOnly && !localStorage.getItem(LAST_ACCOUNT_KEY)) {
      const { data: anonymous, error } = await client.auth.signInAnonymously();
      if (inactive()) return false;
      if (error) throw error;
      currentUser = anonymous.user;
    } else {
      // 本机登录过正式账号但会话已失效：不静默降级成匿名账号，数据保留在本机，
      // 提示用户重新登录；登录成功后再把本地数据迁移上云。
      currentUser = null;
      authRetryAllowed = false;
      clearOutboxRetry();
      syncStatus = "offline"; updateSyncIndicator();
      notifyLoginRequired();
      return false;
    }
    syncStatus = "online";
    setupRealtime();
    updateSyncIndicator();
    return true;
  } catch (error) {
    recordSyncDiagnosticError('auth_init', error);
    // Callback failure/timeout never repairs business storage or activates a client.
    if (authCallback || inactive()) return false;
    currentUser = null;
    if (!authCallback) console.error("[sync] 初始化失败:", error);
    if (/ByteString|invalid character/i.test(String(error?.message || error))) {
      // 只清理本项目损坏的持久化会话，避免误删其它 Supabase 项目的登录态。
      for (let index = localStorage.length - 1; index >= 0; index -= 1) {
        const key = localStorage.key(index) || "";
        if (key.startsWith("sb-") && key.includes(SUPABASE_PROJECT_REF) && key.endsWith("-auth-token")) localStorage.removeItem(key);
      }
    }
    syncStatus = "error"; updateSyncIndicator(); return false;
  }
}

async function fetchAllCloudData(accountId = currentUser?.id) {
  const client = sb;
  if (!client || !accountId) return null;
  // 两张表没有查询依赖，可以省去一次串行等待；任一失败均不合并部分数据。
  const [{ data: records, error }, { data: meta, error: metaError }] = await Promise.all([
    client.from("workbench_records").select("module_key,id,data,updated_at,deleted_at").eq("user_id", accountId),
    client.from("workbench_meta").select("avatar,pomo_stats,trend_data,home_order,updated_at").eq("user_id", accountId).maybeSingle(),
  ]);
  if (error) throw error;
  if (metaError) throw metaError;
  const result = { __rows: records || [] };
  CONFIG.modules.forEach(module => { result[module.key] = []; });
  (records || []).forEach(row => {
    if (row.deleted_at) {
      (result.__deleted ||= []).push({ module_key: row.module_key, record_id: row.id, deleted_at: row.deleted_at, updated_at: row.updated_at });
      return;
    }
    const value = { ...(row.data || {}), id: row.data?.id ?? row.id, updated_at: row.updated_at || row.data?.updated_at };
    (result[row.module_key] ||= []).push(value);
  });
  result.__metaRow = meta;
  if (meta) {
    result.__avatar = meta.avatar || "";
    result.__pomo = meta.pomo_stats || { count: 0, min: 0 };
    result.__trend = meta.trend_data || [];
    result.__homeOrder = meta.home_order;
  }
  return result;
}

function mergeDataWithCloud(cloudData) {
  const local = getLocalData();
  if (!local || !cloudData || typeof CONFIG === "undefined") return { added: 0, conflicts: 0 };
  const before = CONFIG.modules.reduce((sum, module) => sum + (local[module.key] || []).length, 0);
  SyncCore.mergeFull(local, cloudData, CONFIG.modules.map(module => module.key));
  localStorage.setItem(CONFIG.storageKey, JSON.stringify(local));
  const after = CONFIG.modules.reduce((sum, module) => sum + (local[module.key] || []).length, 0);
  return { added: Math.max(0, after - before), conflicts: 0 };
}

function replaceLocalWithCloud(cloudData, pendingOperations = []) {
  const local = getLocalData();
  if (!local || !cloudData || typeof CONFIG === "undefined") return;
  CONFIG.modules.forEach(module => { local[module.key] = Array.isArray(cloudData[module.key]) ? cloudData[module.key] : []; });
  (cloudData.__deleted || []).forEach(tombstone => {
    local[tombstone.module_key] = (local[tombstone.module_key] || []).filter(item => String(item.id) !== String(tombstone.record_id));
  });
  ["__avatar", "__pomo", "__trend"].forEach(key => {
    if (Object.prototype.hasOwnProperty.call(cloudData, key)) local[key] = cloudData[key];
    else delete local[key];
  });
  SyncCore.applyPending(local, pendingOperations);
  localStorage.setItem(CONFIG.storageKey, JSON.stringify(local));
}

function visibleData(value) {
  return JSON.stringify(value, (key, item) => key === 'updated_at' ? undefined : item);
}

// Only this layer mutates cloud data; store callbacks render the merged result.
function reconcileCloud(cloud, accountId, snapshot) {
  if (!activeAccount(accountId) || !cloud) return false;
  const local = getLocalData();
  if (!local) return false;
  const before = JSON.stringify(local);
  const visibleBefore = visibleData(local);
  const guard = raceGuard(accountId);
  accountOutbox(accountId).forEach(op => guard.pending(op));
  if (readOutbox().some(op => !op.accountId)) return false;
  guard.beginReadMerge(snapshot);
  const next = structuredClone(local);
  if (!currentUser.is_anonymous) CONFIG.modules.forEach(m => { next[m.key] = []; });
  for (const row of cloud.__rows || []) {
    const key = SyncCore.entityKey({ moduleKey: row.module_key, recordId: row.id });
    if (guard.accept(key, row, null, snapshot)) {
      SyncCore.applyRecord(next, row.module_key, { ...row, __accepted: true });
    } else {
      const previous = (local[row.module_key] || []).find(item => String(item.id) === String(row.id));
      if (previous) SyncCore.applyPending(next, [{ type: 'record', moduleKey: row.module_key, record: previous }]);
    }
  }
  const present = new Set((cloud.__rows || []).map(row => SyncCore.entityKey({ moduleKey: row.module_key, recordId: row.id })));
  for (const key of guard.recordKeys()) if (!present.has(key)) guard.confirmMissing(key, snapshot);
  const meta = cloud.__metaRow;
  if (meta) for (const [field, column] of Object.entries(META_FIELDS)) {
    if (Object.prototype.hasOwnProperty.call(meta, column) && guard.accept(`meta:${field}`, meta, meta[column], snapshot)) {
      SyncCore.applyMeta(next, { [column]: meta[column] });
    }
  }
  SyncCore.applyPending(next, guard.protectedOperations(snapshot));
  // An older fetch must not erase entities changed/confirmed while it was in flight.
  for (const module of CONFIG.modules) for (const item of local[module.key] || []) {
    if (guard.preserve(SyncCore.entityKey({ moduleKey: module.key, recordId: item.id }), snapshot)) {
      SyncCore.applyPending(next, [{ type: 'record', moduleKey: module.key, record: item }]);
    }
  }
  if (JSON.stringify(next) === before) return false;
  Object.assign(local, next);
  localStorage.setItem(CONFIG.storageKey, JSON.stringify(local));
  return visibleData(local) !== visibleBefore;
}

function runFullSync(options = {}) {
  const reason = options.reason;
  if (!new Set(["page_init", "manual"]).has(reason)) return Promise.reject(new Error("不允许的全量同步原因"));
  const accountId = currentUser?.id;
  if (!sb || !accountId) return Promise.resolve(null);
  if (fullSyncWorker?.accountId === accountId) return fullSyncWorker.promise;
  if (reason === "page_init" && pageInitSyncDone) return Promise.resolve(null);
  if (reason === "page_init") pageInitSyncDone = true;
  const worker = { accountId };
  worker.promise = (async () => {
    try {
      const drained = await processOutbox();
      if (!activeAccount(accountId)) return null;
      const guard = raceGuard(accountId);
      accountOutbox(accountId).forEach(op => guard.pending(op));
      if (readOutbox().some(op => !op.accountId)) {
        console.warn('[sync] 旧队列归属未知，暂停全量覆盖；请确认原账号后重试');
        syncStatus = 'error'; updateSyncIndicator(); return null;
      }
      const snapshot = guard.snapshot();
      const cloudData = await fetchAllCloudData(accountId);
      if (!activeAccount(accountId)) return null;
      const changed = reconcileCloud(cloudData, accountId, snapshot);
      lastSyncAt = isoNow();
      if (drained) syncStatus = 'online';
      updateSyncIndicator();
      if (changed && onSyncReady) onSyncReady(cloudData);
      return cloudData;
    } catch (error) {
      recordSyncDiagnosticError('full_sync', error);
      console.error("[sync] 全量同步失败:", error);
      if (activeAccount(accountId)) { syncStatus = "error"; updateSyncIndicator(); }
      return null;
    } finally { if (fullSyncWorker === worker) fullSyncWorker = null; }
  })();
  fullSyncWorker = worker;
  return worker.promise;
}

// 一次性清理：把已经混进账号的演示数据（内容与样板模板完全一致的行）删掉。
// 默认只看不删；确认后传 { commit: true } 才真删。用户编辑过的记录不会命中。
async function purgeDemoRecords(options = {}) {
  const commit = options.commit === true;
  if (!sb || !currentUser) throw new Error("云端未连接");
  if (currentUser.is_anonymous) throw new Error("请先登录正式账号再清理");
  const cloudData = await fetchAllCloudData();
  const targets = [];
  CONFIG.modules.forEach(module => {
    (cloudData?.[module.key] || []).forEach(record => {
      if (!isDemoRecord(module.key, record)) return;
      targets.push({ moduleKey: module.key, id: String(record.id), title: record.title || record.name || String(record.id) });
    });
  });
  if (!commit) return { commit: false, found: targets.length, targets };
  for (const target of targets) {
    const { error } = await sb.from("workbench_records").delete().eq("user_id", currentUser.id).eq("id", target.id);
    if (error) throw error;
  }
  const local = getLocalData();
  if (local) {
    targets.forEach(({ moduleKey, id }) => {
      local[moduleKey] = (local[moduleKey] || []).filter(item => String(item.id) !== id);
    });
    localStorage.setItem(CONFIG.storageKey, JSON.stringify(local));
  }
  if (onRemoteUpdate) onRemoteUpdate({ table: "workbench_records", eventType: "DELETE" });
  return { commit: true, removed: targets.length, targets };
}

async function executeOperation(operation, accountId, client) {
  let table, row, conflict;
  if (operation.type === 'record' || operation.type === 'delete') {
    const deleted = operation.type === 'delete';
    row = { id: String(deleted ? operation.recordId : operation.record.id), user_id: accountId,
      module_key: operation.moduleKey, data: deleted ? {} : operation.record,
      updated_at: deleted ? operation.deletedAt : operation.record.updated_at || isoNow(),
      deleted_at: deleted ? operation.deletedAt : null };
    table = 'workbench_records'; conflict = 'user_id,id';
  } else {
    const column = META_FIELDS[operation.field];
    if (!column) throw new Error(`未知元数据字段: ${operation.field}`);
    row = { user_id: accountId, [column]: operation.value, updated_at: isoNow() };
    table = 'workbench_meta'; conflict = 'user_id';
  }
  // SDK 取令牌也可能卡住；超时释放 worker，并阻止迟到的请求继续发送。
  const controller = new AbortController();
  let timeout;
  const deadline = new Promise((_, reject) => {
    timeout = setTimeout(() => {
      controller.abort();
      reject(new DOMException('同步写入超时', 'AbortError'));
    }, REQUEST_TIMEOUT);
  });
  try {
    const request = client.from(table).upsert(row, { onConflict: conflict })
      .select().abortSignal(controller.signal).single();
    const { data: result, error, status } = await Promise.race([request, deadline]);
    if (controller.signal.aborted) throw new DOMException('同步写入超时', 'AbortError');
    if (error) throw Object.assign(new Error(error.message), { code: error.code, status, name: error.name || 'Error' });
    return result;
  } finally { clearTimeout(timeout); }
}

// 从 outbox 里剔掉演示数据的上传操作（修复前排队的老样板数据没有 __seed 标识，靠内容比对识别）
function dropDemoOperations(outbox) {
  return (outbox || []).filter(operation => {
    const demo = operation.type === "record" && isDemoRecord(operation.moduleKey, operation.record);
    if (demo) console.info("[sync] 跳过演示数据操作:", operation.moduleKey, operation.record?.id);
    return !demo;
  });
}

// 同一数据库行必须串行：即使两个模块碰巧用了同一个记录 ID，也不能并发覆盖。
function outboxWriteKey(operation) {
  return operation.type === 'meta' ? 'meta' : `record:${operation.recordId ?? operation.record?.id}`;
}

function processOutbox() {
  const accountId = currentUser?.id;
  const client = sb;
  if (!client || !accountId || explicitSignOut || deferOutboxProcessing || regularAuthInit || !browserOnline()) return Promise.resolve(false);
  const existing = outboxWorkers.get(accountId);
  if (existing) { existing.wake?.(); return existing.promise; }
  clearOutboxRetry();
  const active = () => activeAccount(accountId) && sb === client && !explicitSignOut;
  const worker = {};
  worker.promise = (async () => {
    // Defer execution one microtask so callers always observe the shared worker.
    await Promise.resolve();
    const inFlight = new Set(), failed = new Set();
    let wrote = false, needsRefresh = false, connectionFailed = false;

    async function send(operation, key) {
      try {
        const guard = raceGuard(accountId);
        guard.pending(operation);
        const row = await executeOperation(operation, accountId, client);
        guard.acknowledge(operation, row);
        // A newer edit of this record may have replaced the queued operation during the request.
        writeOutbox(readOutbox().filter(item => item.operationId !== operation.operationId));
        if (!active()) return;
        wrote = true;
        if (row?.updated_at) {
          const confirmed = operation.type === 'meta'
            ? { user_id: accountId, updated_at: row.updated_at, [META_FIELDS[operation.field]]: row[META_FIELDS[operation.field]] }
            : row;
          applyRealtimeChange({ table: operation.type === 'meta' ? 'workbench_meta' : 'workbench_records', eventType: 'UPDATE', newRow: confirmed }, accountId);
        } else needsRefresh = true;
      } catch (error) {
        failed.add(key);
        if (active()) {
          recordSyncDiagnosticError('outbox', error);
          // 明确的连接故障先退避；单条记录的错误不拦其他行。
          connectionFailed ||= ['auth', 'network', 'rate_limit', 'server'].includes(lastDiagnosticError.category);
          console.warn('[sync] 原子操作失败:', lastDiagnosticError.category);
          syncStatus = 'error'; updateSyncIndicator();
        }
      } finally {
        inFlight.delete(key);
        worker.wake?.();
      }
    }

    try {
      while (true) {
        if (active() && browserOnline() && !connectionFailed && inFlight.size < MAX_PARALLEL_WRITES) {
          const owned = accountOutbox(accountId);
          const cleaned = dropDemoOperations(owned);
          if (cleaned.length !== owned.length) {
            const kept = new Set(cleaned.map(op => op.operationId));
            const removed = new Set(owned.filter(op => !kept.has(op.operationId)).map(op => op.operationId));
            writeOutbox(readOutbox().filter(op => !removed.has(op.operationId)));
          }
          for (const operation of cleaned) {
            const key = outboxWriteKey(operation);
            if (inFlight.has(key) || failed.has(key)) continue;
            inFlight.add(key);
            void send(operation, key);
            if (inFlight.size === MAX_PARALLEL_WRITES) break;
          }
        }
        if (!inFlight.size) break;
        // 任意写入完成或新增记录入队，都可以填空位，无需等最慢的那笔。
        await new Promise(resolve => { worker.wake = resolve; });
        worker.wake = null;
      }
      if (active()) {
        if (wrote) lastSyncAt = isoNow();
        if (failed.size) scheduleOutboxRetry();
        else if (wrote) { retryDelay = 5000; syncStatus = 'online'; }
        updateSyncIndicator();
      }
      return active() && !failed.size;
    } catch (error) {
      recordSyncDiagnosticError('outbox', error);
      if (active()) {
        syncStatus = 'error'; updateSyncIndicator();
        scheduleOutboxRetry();
      }
      return false;
    } finally {
      outboxWorkers.delete(accountId);
      if (needsRefresh && active() && retryTimer === null && browserOnline()) {
        setTimeout(() => { if (active()) void runFullSync({ reason: 'manual' }); }, 0);
      }
    }
  })();
  outboxWorkers.set(accountId, worker);
  return worker.promise;
}

function syncRecord(input, recordId) {
  const moduleKey = typeof input === "string" ? input : input.moduleKey;
  const record = typeof input === "string"
    ? (getLocalData()?.[moduleKey] || []).find(item => String(item.id) === String(recordId))
    : input.record;
  if (!record) return null;
  // 样板记录不上云（用户改过 / 新加的记录内容与样板不同，照常同步）
  if (isDemoRecord(moduleKey, record)) return null;
  record.updated_at ||= isoNow();
  return queueOperation({ type: "record", moduleKey, record: stripSeedFlag(structuredClone(record)) });
}

function syncDelete(input, recordId) {
  const moduleKey = typeof input === "string" ? input : input.moduleKey;
  const id = typeof input === "string" ? recordId : input.recordId;
  const deletedAt = typeof input === "string" ? isoNow() : (input.deletedAt || isoNow());
  return queueOperation({ type: "delete", moduleKey, recordId: String(id), deletedAt });
}

function syncMetaField(input, value) {
  const field = typeof input === "string" ? input : input.field;
  const fieldValue = typeof input === "string" ? value : input.value;
  return queueOperation({ type: "meta", field, value: structuredClone(fieldValue) });
}

function markRecordDirty(moduleKey, recordId) { return syncRecord(moduleKey, recordId); }
function markRecordDeleted(moduleKey, recordId) { return syncDelete(moduleKey, recordId); }
function saveRecordCloud(moduleKey, recordId) { return syncRecord(moduleKey, recordId); }
function deleteRecordCloud(moduleKey, recordId) { return syncDelete(moduleKey, recordId); }
function saveMetaCloud(field, value) {
  const resolved = arguments.length > 1 ? value : getLocalData()?.[field];
  return syncMetaField(field, resolved);
}

function applyRealtimeChange(change, accountId = currentUser?.id) {
  const local = getLocalData();
  if (!local || !activeAccount(accountId)) return;
  const row = change.eventType === 'DELETE' ? change.oldRow : change.newRow;
  if (!row || (row.user_id && row.user_id !== accountId)) return;
  const guard = raceGuard(accountId);
  accountOutbox(accountId).forEach(op => guard.pending(op));
  const before = JSON.stringify(local);
  const visibleBefore = visibleData(local);
  if (change.table === 'workbench_records') {
    // Hard deletes carry no new server version: confirm by an authoritative read.
    if (change.eventType === 'DELETE') { runFullSync({ reason: 'manual' }); return; }
    const key = SyncCore.entityKey({ moduleKey: row.module_key, recordId: row.id });
    if (guard.accept(key, row)) SyncCore.applyRecord(local, row.module_key, { ...row, __accepted: true });
  } else if (change.table === 'workbench_meta') {
    for (const [field, column] of Object.entries(META_FIELDS)) {
      if (Object.prototype.hasOwnProperty.call(row, column) && guard.accept(`meta:${field}`, row, row[column])) {
        SyncCore.applyMeta(local, { [column]: row[column] });
      }
    }
  }
  if (JSON.stringify(local) === before) return;
  localStorage.setItem(CONFIG.storageKey, JSON.stringify(local));
  if (visibleData(local) !== visibleBefore && onRemoteUpdate) onRemoteUpdate(change);
}

function setupRealtime() {
  if (!sb || !currentUser) return;
  if (syncChannel) sb.removeChannel(syncChannel);
  const accountId = currentUser.id;
  syncChannel = sb.channel(`workbench_changes_${currentUser.id}`)
    .on("postgres_changes", { event: "*", schema: "public", table: "workbench_records", filter: `user_id=eq.${currentUser.id}` }, payload => {
      applyRealtimeChange({ table: "workbench_records", eventType: payload.eventType, oldRow: payload.old, newRow: payload.new }, accountId);
    })
    .on("postgres_changes", { event: "*", schema: "public", table: "workbench_meta", filter: `user_id=eq.${currentUser.id}` }, payload => {
      applyRealtimeChange({ table: "workbench_meta", eventType: payload.eventType, oldRow: payload.old, newRow: payload.new }, accountId);
    }).subscribe();
}

function usernameToEmail(username) { return `${String(username || "").trim()}@cat-newsroom.local`; }

// 记住本机最近登录的正式账号，用于区分「新访客」与「会话失效的老用户」。
function markRealAccount(userId) {
  // Bind legacy work before auth overwrites the last-account hint.
  const previousOwner = localAccountOwner || localStorage.getItem(LAST_ACCOUNT_KEY);
  if (previousOwner) {
    writeOutbox(readOutbox().map(op => op.accountId ? op : { ...op, accountId: previousOwner }));
  }
  if (!localAccountOwner) localAccountOwner = previousOwner || userId;
  try { localStorage.setItem(LAST_ACCOUNT_KEY, userId); } catch (_) {}
}

// 会话失效时提示用户重新登录：只发事件，提示不再依赖全局垫片（Toast 已收进 src/lib/toast.js）；
// App 层监听到事件后弹提示并打开登录弹窗。
function notifyLoginRequired() {
  try { window.dispatchEvent(new CustomEvent("cat-newsroom:login-required", { detail: { message: "登录状态已失效，数据已保留在本机，请重新登录" } })); } catch (_) {}
}

function queueLocalAccountMigration() {
  const local = getLocalData();
  if (!local || typeof CONFIG === "undefined" || (localAccountOwner && localAccountOwner !== currentUser?.id)) return;
  // 只把用户自己新增/改过的记录迁到新账号，样板数据留在本地
  CONFIG.modules.forEach(module => (local[module.key] || []).forEach(record => {
    if (isDemoRecord(module.key, record)) return;
    syncRecord({ moduleKey: module.key, record });
  }));
  ["__avatar", "__pomo", "__trend"].forEach(field => {
    if (Object.prototype.hasOwnProperty.call(local, field)) syncMetaField({ field, value: local[field] });
  });
}

// 登录正式账号后，只把「本地有、但该账号云端还没有」的记录迁移上云：
// 既保住匿名/离线期间产生的新记录，又不会用本地旧数据覆盖其它设备的新记录。
async function queueMissingLocalRecords() {
  const local = getLocalData();
  if (!local || !sb || !currentUser || typeof CONFIG === "undefined") return;
  const accountId = currentUser.id;
  if (localAccountOwner && localAccountOwner !== accountId) return;
  const { data: rows, error } = await sb.from("workbench_records")
    .select("id,deleted_at").eq("user_id", accountId);
  if (error || !activeAccount(accountId)) return;
  const existing = new Set((rows || []).map(row => String(row.id)));
  CONFIG.modules.forEach(module => (local[module.key] || []).forEach(record => {
    if (!existing.has(String(record.id))) syncRecord({ moduleKey: module.key, record });
  }));
  const { data: meta } = await sb.from("workbench_meta")
    .select("avatar,pomo_stats,trend_data").eq("user_id", accountId).maybeSingle();
  if (!activeAccount(accountId)) return;
  if (!meta) {
    ["__avatar", "__pomo", "__trend"].forEach(field => {
      if (Object.prototype.hasOwnProperty.call(local, field)) syncMetaField({ field, value: local[field] });
    });
  }
}

async function signUp(username, password) {
  if (!sb) return { error: new Error("Supabase 未初始化") };
  const { data: authData, error } = await sb.auth.signUp({ email: usernameToEmail(username), password });
  if (!error && authData.user) {
    currentUser = authData.user; syncStatus = "online"; setupRealtime();
    markRealAccount(authData.user.id);
    deferOutboxProcessing = true;
    queueLocalAccountMigration();
    deferOutboxProcessing = false;
    await processOutbox();
    window.location.reload();
  }
  return { data: authData, error };
}

async function signIn(username, password) {
  if (!sb) return { error: new Error("Supabase 未初始化") };
  const { data: authData, error } = await sb.auth.signInWithPassword({ email: usernameToEmail(username), password });
  if (!error && authData.user) {
    // 登录成功后：先记住正式账号，再把本地存在但云端缺失的记录迁移上云，
    // 避免 reload 后 replaceLocalWithCloud 用云端数据覆盖掉匿名/离线期间产生的记录。
    currentUser = authData.user; syncStatus = "online"; setupRealtime();
    markRealAccount(authData.user.id);
    deferOutboxProcessing = true;
    await queueMissingLocalRecords();
    deferOutboxProcessing = false;
    await processOutbox();
    window.location.reload();
  }
  return { data: authData, error };
}

async function signOut() {
  explicitSignOut = true;
  // Keep the last owner so retained offline data cannot migrate into a different account.
  if (sb) await sb.auth.signOut();
  if (syncChannel) { sb.removeChannel(syncChannel); syncChannel = null; }
  window.location.reload();
}

async function getAccessToken() {
  if (!sb) return null;
  try {
    const { data: { session } } = await sb.auth.getSession();
    return typeof session?.access_token === "string" ? session.access_token : null;
  } catch (error) {
    recordSyncDiagnosticError('access_token', error);
    if (/ByteString|invalid character/i.test(String(error?.message || error))) {
      await sb.auth.signOut({ scope: "local" }).catch(() => {});
      throw new Error("登录状态已损坏，请重新登录后再生成周报");
    }
    throw error;
  }
}

// 仅允许可安全放入 HTTP 请求头的 ASCII 值，避免浏览器抛出 ByteString 异常。
function normalizeHeaderValue(value, label) {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text || !/^[\x21-\x7E]+$/.test(text)) throw new Error(`${label}格式异常，请重新登录`);
  return text;
}

function sanitizeStoragePart(value, fallback = "item") {
  return String(value || fallback).replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || fallback;
}

async function uploadCardImage(file, options = {}) {
  if (!sb || !currentUser) throw new Error("云端未连接，暂时不能上传图片");
  if (currentUser.is_anonymous) throw new Error("请登录正式账号后上传图片");
  if (!file || !/^image\//.test(file.type || "")) throw new Error("请选择图片文件");
  if (!["image/jpeg", "image/png", "image/webp", "image/gif"].includes(file.type || "")) {
    if (/^image\/(heic|heif)$/i.test(file.type || "")) throw new Error("iPhone 的 HEIC 照片先导出成 JPG 再传（或在 Safari 里选照片）");
    throw new Error("仅支持 JPG、PNG、WebP 或 GIF 图片");
  }
  if (file.size > 6 * 1024 * 1024) throw new Error("图片不能超过 6MB，先在相册里压一下再传");
  const moduleKey = sanitizeStoragePart(options.moduleKey, "record");
  const recordId = sanitizeStoragePart(options.recordId || operationId(), "record");
  const ext = sanitizeStoragePart((file.name || "image").split(".").pop() || "jpg", "jpg").toLowerCase();
  // 缩略图加后缀，避开与原图同一毫秒落成同一路径（upsert 关闭时那会直接失败）。
  const path = `${currentUser.id}/${moduleKey}/${recordId}/${Date.now()}${options.thumb ? "-thumb" : ""}.${ext}`;
  const { error } = await sb.storage.from(SUPABASE_CONFIG.mediaBucket).upload(path, file, {
    contentType: file.type || "image/jpeg",
    upsert: false,
  });
  if (error) {
    // 未部署存储迁移时，Supabase 会返回 NoSuchBucket，给出可执行的修复提示。
    const message = String(error.message || "").toLowerCase();
    if (error.code === "NoSuchBucket" || error.statusCode === 404 || message.includes("bucket not found")) {
      throw new Error("图片存储桶尚未初始化，请在 Supabase SQL Editor 执行 supabase/migrations/20260907000000_repair_card_images_storage.sql");
    }
    throw error;
  }
  const { data: publicData } = sb.storage.from(SUPABASE_CONFIG.mediaBucket).getPublicUrl(path);
  return { path, url: publicData.publicUrl };
}

async function generateWorkoutPlan(options = {}) {
  if (!currentUser || currentUser.is_anonymous) throw new Error("登录正式账号后才能生成训练计划");
  const token = normalizeHeaderValue(await getAccessToken(), "登录令牌");
  const headers = { apikey: SUPABASE_CONFIG.anonKey, Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  return ApiClient.requestJson({ url: `${SUPABASE_CONFIG.url}/functions/v1/generate-workout-plan`, headers, body: options, timeoutMs: 50000 });
}

// 同一账号的只读周报，不参与记录同步或离线缓存。
async function fetchPrivateWeeklyReports(kind, signal) {
  if (!sb && !signal?.aborted) await initSupabase({ restoreAccountOnly: true });
  if (!sb || signal?.aborted) return null;

  const read = async () => {
    const { data: { session }, error: sessionError } = await sb.auth.getSession();
    if (sessionError) throw sessionError;
    const owner = session?.user;
    if (!owner || owner.is_anonymous) return null;
    currentUser = owner;
    let query = sb.from('private_weekly_reports')
      .select('week_start,week_end,markdown').eq('user_id', owner.id).eq('kind', kind)
      .order('week_start', { ascending: false });
    if (signal) query = query.abortSignal(signal);
    const { data: reports, error } = await query;
    if (signal?.aborted || !activeAccount(owner.id)) return null;
    if (error) throw error;
    return reports;
  };

  try {
    return await read();
  } catch (error) {
    if (signal?.aborted || !/401|JWT|token|auth/i.test(String(error?.message || error))) throw error;
    const { error: refreshError } = await sb.auth.refreshSession();
    if (refreshError) throw error;
    return read();
  }
}

// 读取用户网站配置（当前：首页排序 home_order）
async function fetchUserSettings() {
  if (!sb || !currentUser) return null;
  try {
    const accountId = currentUser.id;
    const guard = raceGuard(accountId);
    accountOutbox(accountId).forEach(op => guard.pending(op));
    const snapshot = guard.snapshot();
    const { data: row, error } = await sb.from("workbench_meta").select("home_order,updated_at").eq("user_id", accountId).maybeSingle();
    if (error) throw error;
    if (!activeAccount(accountId)) return null;
    accountOutbox(accountId).forEach(op => guard.pending(op));
    if (!row || !guard.accept('meta:__homeOrder', row, row.home_order, snapshot)) {
      const pending = guard.protectedOperations(snapshot).find(op => op.field === '__homeOrder');
      return { home_order: pending ? pending.value : getLocalData()?.__homeOrder };
    }
    return row;
  } catch (error) {
    recordSyncDiagnosticError('settings', error);
    return null;
  }
}

function updateSyncIndicator() {
  const elements = document.querySelectorAll("#sync-indicator");
  if (!elements.length) return;
  const map = {
    offline: { text: "本地模式", cls: "sync-off" }, connecting: { text: "连接中…", cls: "sync-connecting" },
    online: { text: readOutbox().length ? "等待同步" : (lastSyncAt ? "已同步" : "已连接"), cls: "sync-on" },
    error: { text: "同步异常", cls: "sync-error" },
  };
  const state = map[syncStatus] || map.offline;
  const title = lastSyncAt ? `最近同步：${new Date(lastSyncAt).toLocaleString()}` : state.text;
  elements.forEach(element => {
    element.textContent = state.text;
    element.className = `sync-indicator ${state.cls}`;
    element.title = title;
  });
}

// Only allowlisted metadata is retained; never keep the original error object/message.
let lastDiagnosticError = null;
function recordSyncDiagnosticError(stage, error) {
  const stages = ['auth_init', 'full_sync', 'outbox', 'access_token', 'settings'];
  const codes = ['401', '403', '408', '429', '500', '502', '503', '504', '42501', '23505', 'PGRST301', 'refresh_token_not_found', 'refresh_token_already_used'];
  const allowedCode = candidate => codes.find(value => value === candidate || (typeof candidate === 'number' && value === String(candidate)));
  const code = allowedCode(error?.code) || allowedCode(error?.status) || 'unknown';
  // Inspect known browser signatures only; neither the message nor name is retained.
  const networkError = error?.name === 'NetworkError' || (typeof error?.message === 'string'
    && /\b(?:Failed to fetch|Load failed|NetworkError|network request failed)\b/i.test(error.message));
  const category = error?.name === 'AbortError' ? 'timeout' : ['401', 'PGRST301', 'refresh_token_not_found', 'refresh_token_already_used'].includes(code) ? 'auth'
    : ['403', '42501'].includes(code) ? 'permission'
    : code === '429' ? 'rate_limit'
    : ['408', '504'].includes(code) || error?.name === 'AbortError' ? 'timeout'
    : ['500', '502', '503'].includes(code) ? 'server'
    : code === '23505' ? 'conflict' : networkError ? 'network' : 'unknown';
  lastDiagnosticError = { stage: stages.includes(stage) ? stage : 'unknown', code, category, at: isoNow() };
}

function getSyncDiagnostics() {
  const queue = { storage: 'ok', total: 0, record: 0, delete: 0, meta: 0, other: 0, unowned: 0, currentAccount: 0, otherAccount: 0 };
  try {
    const raw = localStorage.getItem(SYNC_OUTBOX_KEY);
    const items = raw === null ? [] : JSON.parse(raw);
    if (!Array.isArray(items)) queue.storage = 'invalid';
    else {
      queue.total = items.length;
      for (const item of items) {
        queue[['record', 'delete', 'meta'].includes(item?.type) ? item.type : 'other']++;
        if (!item?.accountId) queue.unowned++;
        else if (currentUser?.id && item.accountId === currentUser.id) queue.currentAccount++;
        else queue.otherAccount++;
      }
    }
  } catch (_) { queue.storage = 'unavailable'; }
  return {
    capturedAt: isoNow(), lastSyncAt,
    status: ['offline', 'connecting', 'online', 'error'].includes(syncStatus) ? syncStatus : 'unknown',
    clientReady: !!sb,
    session: !currentUser ? 'none' : currentUser.is_anonymous ? 'anonymous' : 'account',
    environment: {
      online: typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean' ? navigator.onLine : null,
      secure: typeof window.isSecureContext === 'boolean' ? window.isSecureContext : null,
      protocol: ['https:', 'http:', 'file:'].includes(window.location?.protocol) ? window.location.protocol : 'unknown',
    },
    queue, error: lastDiagnosticError ? { ...lastDiagnosticError } : null,
  };
}

function getSyncStatus() { return syncStatus; }
function getCurrentUser() { return currentUser; }
