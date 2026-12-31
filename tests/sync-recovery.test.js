import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import SyncCore from '../js/sync-core.js';

const source = readFileSync(new URL('../supabase-sync.js', import.meta.url), 'utf8');

function harness({ online = true, session = { user: { id: 'A' } } } = {}) {
  const timers = new Map(), storage = new Map([['cat-newsroom-last-account', 'A']]);
  const windowTarget = new EventTarget(), document = new EventTarget();
  const writes = [], reads = [], failures = [];
  let timerId = 0, authListener, authCalls = 0, loginPrompts = 0;
  document.querySelectorAll = () => [];
  document.visibilityState = 'hidden';
  const client = {
    auth: {
      async getSession() { authCalls++; return { data: { session }, error: failures.shift() }; },
      onAuthStateChange(callback) { authListener = callback; return { data: { subscription: { unsubscribe() {} } } }; },
      signInAnonymously() { assert.fail('已有正式账号时不得降级为匿名账号'); },
    },
    channel() { return { on() { return this; }, subscribe() { return this; } }; },
    removeChannel() {},
    from(table) {
      return {
        upsert(row) {
          return {
            select() { return this; },
            abortSignal(signal) { this.signal = signal; return this; },
            single() { return new Promise(resolve => writes.push({ table, row, signal: this.signal, resolve })); },
          };
        },
        select() {
          reads.push(table);
          const response = Promise.resolve({ error: new Error('Load failed') });
          return { eq: () => Object.assign(response, { maybeSingle: () => response }) };
        },
      };
    },
  };
  const context = vm.createContext({ SyncCore, structuredClone, AbortController, DOMException, document,
    console: { error() {}, warn() {} }, navigator: { onLine: online }, supabase: { createClient: () => client },
    localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) },
    CONFIG: { storageKey: 'local', modules: [{ key: 'sport' }] }, data: { sport: [] },
    setTimeout(callback, delay) { timers.set(++timerId, { callback, delay }); return timerId; },
    clearTimeout(id) { timers.delete(id); },
  });
  windowTarget.addEventListener('cat-newsroom:login-required', () => loginPrompts++);
  context.window = { supabase: context.supabase, addEventListener: windowTarget.addEventListener.bind(windowTarget),
    dispatchEvent: windowTarget.dispatchEvent.bind(windowTarget) };
  context.CustomEvent = Event;
  const run = code => vm.runInContext(code, context);
  run(source);
  const tick = () => new Promise(resolve => setImmediate(resolve));
  const fireTimer = async delay => {
    const match = [...timers].find(([, timer]) => timer.delay === delay);
    assert.ok(match, `应安排 ${delay}ms 定时器`);
    timers.delete(match[0]);
    match[1].callback();
    await tick();
  };
  const save = (id = 'workout-test') => run(`data.sport.push({id:${JSON.stringify(id)},kind:'workout_session',status:'completed',updated_at:'2026-11-19T12:07:55.456Z'});
    syncRecord({moduleKey:'sport',record:data.sport.at(-1)})`);
  const ack = async index => { writes[index].resolve({ data: writes[index].row }); await tick(); };
  const networkOnline = () => { context.navigator.onLine = true; windowTarget.dispatchEvent(new Event('online')); };
  const showPage = () => windowTarget.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
  const foreground = () => { document.visibilityState = 'visible'; document.dispatchEvent(new Event('visibilitychange')); };
  return { run, save, writes, reads, timers, failures, fireTimer, tick, ack, networkOnline, showPage, foreground,
    emitAuth(event, restoredSession) { authListener(event, restoredSession); },
    get authCalls() { return authCalls; }, get loginPrompts() { return loginPrompts; } };
}

test('退出或会话丢失时，私人周报收到的账号已经清空', async () => {
  for (const event of ['SIGNED_OUT', 'TOKEN_REFRESHED']) {
    const app = harness();
    await app.run('initSupabase()');
    app.run(`window.addEventListener('cat-newsroom:auth-changed', () => { window.reader = getCurrentUser(); })`);
    app.emitAuth(event, null);
    assert.equal(app.run('window.reader'), null);
    assert.equal(app.loginPrompts, 1);
  }
});

test('启动全量读取失败后，新训练仍立即原子入库', async () => {
  const h = harness();
  assert.equal(await h.run('initSupabase()'), true);
  assert.equal(await h.run('runFullSync({ reason: "page_init" })'), null);
  assert.equal(h.run('syncStatus'), 'error');
  h.save();
  assert.equal(h.run('readOutbox().length'), 1);
  await h.tick();
  assert.equal(h.writes.length, 1);
  assert.equal(h.writes[0].row.module_key, 'sport');
  assert.equal(h.writes[0].row.updated_at, '2026-11-19T12:07:55.456Z');
  await h.ack(0);
  assert.equal(h.run('readOutbox().length'), 0);
  assert.equal(h.run('syncStatus'), 'online');
  assert.deepEqual(h.reads, ['workbench_records', 'workbench_meta']);
});

test('补传最多并行三条，较早的挂起或坏记录不会挡住新训练', async () => {
  const h = harness();
  await h.run('initSupabase()');
  for (const id of ['bad', 'slow', 'third', 'fourth']) h.save(id);
  await h.tick();
  assert.deepEqual(h.writes.map(write => write.row.id), ['bad', 'slow', 'third']);
  h.writes[0].resolve({ error: { code: '23505' } }); await h.tick();
  assert.deepEqual(h.writes.map(write => write.row.id), ['bad', 'slow', 'third', 'fourth']);
  await h.ack(2); await h.ack(3);
  h.save('new-workout'); await h.tick();
  assert.equal(h.writes[4].row.id, 'new-workout');
  await h.ack(4); await h.ack(1);
  assert.equal(h.run('readOutbox().length'), 1);
  assert.equal(h.run('readOutbox()[0].record.id'), 'bad');
  await h.fireTimer(5000);
  assert.equal(h.writes[5].row.id, 'bad');
  await h.ack(5);
  assert.equal(h.run('readOutbox().length'), 0);
  assert.deepEqual(h.reads, []);
});

test('服务限流时保留队列，正常结束已在途的写入后再退避', async () => {
  const h = harness();
  await h.run('initSupabase()');
  for (const id of ['limited', 'second', 'third', 'fourth']) h.save(id);
  await h.tick();
  h.writes[0].resolve({ error: { code: 'unrecognized', message: 'Too Many Requests' }, status: 429 });
  await h.tick();
  await h.ack(1); await h.ack(2);
  assert.equal(h.writes.length, 3);
  assert.equal(h.run('getSyncDiagnostics().error.category'), 'rate_limit');
  assert.equal(h.run('readOutbox().length'), 2);
  await h.fireTimer(5000);
  assert.deepEqual(h.writes.slice(3).map(write => write.row.id), ['limited', 'fourth']);
  await h.ack(3); await h.ack(4);
  assert.equal(h.run('readOutbox().length'), 0);
});

test('离线冷启动保留训练，联网后恢复会话；多个唤醒事件共用同一写入', async () => {
  const h = harness({ online: false });
  h.save();
  h.failures.push(new Error('Failed to fetch'));
  assert.equal(await h.run('initSupabase()'), false);
  assert.equal(h.authCalls, 1);
  assert.equal(h.writes.length, 0);
  h.networkOnline(); h.foreground(); h.showPage();
  await h.tick();
  assert.equal(h.authCalls, 2);
  assert.equal(h.writes.length, 1);
  assert.equal(h.writes[0].row.user_id, 'A');
  await h.ack(0);
  assert.equal(h.run('readOutbox().length'), 0);
  assert.deepEqual(h.reads, []);
});

test('冷启动认证暂时失败时，退避后续传已落盘的训练', async () => {
  const h = harness();
  h.save();
  h.failures.push(new Error('Failed to fetch'));
  assert.equal(await h.run('initSupabase()'), false);
  await h.fireTimer(5000);
  assert.equal(h.writes.length, 1);
  await h.ack(0);
  assert.deepEqual(h.reads, []);
});

test('写入挂住时超时并保留训练；回到前台可跳过退避完成上传', async () => {
  const h = harness();
  await h.run('initSupabase()');
  h.save(); await h.tick();
  await h.fireTimer(15000);
  assert.equal(h.writes[0].signal.aborted, true);
  assert.equal(h.run('readOutbox().length'), 1);
  assert.equal(h.run('getSyncDiagnostics().error.category'), 'timeout');
  h.foreground(); h.showPage();
  await h.tick();
  assert.equal(h.writes.length, 2);
  await h.ack(1);
  assert.equal(h.run('readOutbox().length'), 0);
  assert.equal(h.timers.size, 0);
  assert.deepEqual(h.reads, []);
});

test('写入失败后可由 bfcache 恢复或令牌刷新单独唤醒', async () => {
  for (const wake of [h => h.showPage(), async h => { h.emitAuth('TOKEN_REFRESHED', { user: { id: 'A' } }); await h.fireTimer(0); }]) {
    const h = harness();
    await h.run('initSupabase()');
    h.save(); await h.tick();
    h.writes[0].resolve({ error: new Error('Load failed') }); await h.tick();
    await wake(h); await h.tick();
    assert.equal(h.writes.length, 2);
    await h.ack(1);
    assert.equal(h.run('readOutbox().length'), 0);
  }
});

test('会话失效时不反复认证、不清空队列，也不会替其他账号续传', async () => {
  const h = harness({ session: null });
  h.save();
  assert.equal(await h.run('initSupabase()'), false);
  h.networkOnline(); h.foreground(); h.showPage();
  assert.equal(h.loginPrompts, 1);
  assert.equal(h.authCalls, 1);
  h.emitAuth('SIGNED_IN', { user: { id: 'B' } });
  await h.fireTimer(0);
  assert.equal(h.writes.length, 0);
  assert.equal(h.run('readOutbox()[0].accountId'), 'A');
});
