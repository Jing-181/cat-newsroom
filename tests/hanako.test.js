import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { shanghai } from '../scripts/hanako-common.mjs';
import { prepare, recordStore, review, sync } from '../scripts/hanako-workout.mjs';
import { dailyMeals, recordMeal } from '../scripts/hanako-meals.mjs';
import { applyStory, propose, renderStory } from '../scripts/hanako-story.mjs';

const date = '2025-01-02';
const run = { intent: 'completed', date, event: 'example-1', source: 'screenshot', activity: 'treadmill',
  start: '10:00', devices: { watch: { duration_seconds: 1450, distance_km: 3.1 },
    treadmill: { duration_seconds: 1442, distance_km: 3, splits: [{ distance_km: 1 }, { distance_km: 2 }] } }, primary: 'treadmill' };
const lift = { intent: 'completed', date, event: 'example-2', source: 'reported', training_day: 'legs',
  mood: '不错', assistant_fill_status: 'pending',
  exercises: [{ id: 'leg_press', sets: [{ reps: 12, rep_basis: 'each', load_basis: 'side', weight_kg: 10,
    warmup: true, estimated_from: '2024-12-31' }] }] };

function temp(context) {
  const root = mkdtempSync(join(tmpdir(), 'hanako-'));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

// 模拟跨模块主键、分页查询与版本条件，绝不连接真实服务。
function simulated() {
  const rows = new Map();
  return {
    rows, writes: 0,
    async read(filters) {
      if (filters.id?.startsWith('eq.')) return structuredClone([rows.get(filters.id.slice(3))].filter(Boolean));
      const [from, to] = filters.and.match(/\d{4}-\d\d-\d\d/g);
      return structuredClone([...rows.values()].filter(row => row.module_key === 'sport' && row.data.date >= from
        && row.data.date <= to && row.id > (filters.id?.slice(3) || '')).sort((left, right) => left.id < right.id ? -1 : 1).slice(0, 1));
    },
    async write(data, prior) {
      this.writes++;
      assert.equal(prior?.updated_at, rows.get(data.id)?.updated_at);
      rows.set(data.id, { id: data.id, updated_at: String(this.writes), data: structuredClone(data), module_key: 'sport', deleted_at: null });
    },
  };
}

test('上海日期和输入边界，拒绝计划、模糊单位与空值', () => {
  assert.equal(shanghai(Date.parse('2025-01-01T16:00Z')), date);
  for (const patch of [{ intent: 'plan' }, { date: '2025-02-30' }, { start: '24:00' }, { primary: null }, { note: 'raw' },
    { devices: { treadmill: { distance_km: null } } }, { devices: { treadmill: { heart_rate: 100 } } },
    { devices: { treadmill: { duration_seconds: '10' } } }, { devices: { treadmill: { splits: [] } } }]) {
    assert.throws(() => prepare({ ...run, ...patch }));
  }
  for (const change of [{ rep_basis: null }, { weight_kg: 0 }, { load_basis: 'lb' }, { reps: null }, { reps: 1.5 }, { unit: '斤' }]) {
    const invalid = structuredClone(lift);
    Object.assign(invalid.exercises[0].sets[0], change);
    assert.throws(() => prepare(invalid));
  }
});

test('双设备一次写入、重试、同日多场和分页，排除草稿与软删', async context => {
  const root = temp(context);
  const cloud = simulated();
  assert.equal((await sync(run, cloud, root, true)).status, 'preview');
  assert.equal(cloud.writes, 0);
  const saved = await sync(run, cloud, root);
  assert.equal(saved.status, 'saved');
  assert.equal((await sync(run, cloud, root)).status, 'duplicate');
  const data = cloud.rows.get(saved.id).data;
  assert.deepEqual(data.source_metrics.watch, run.devices.watch);
  assert.deepEqual(data.source_metrics.treadmill, run.devices.treadmill);
  assert.equal(data.exercises[0].sets[0].duration_min, 1442 / 60);
  assert.equal(data.duration_min, 24);
  await assert.rejects(sync({ ...run, start: '19:00' }, cloud, root), /event_conflict/);
  assert.equal((await sync({ ...run, event: 'evening', start: '19:00' }, cloud, root)).status, 'saved');
  assert.equal(cloud.writes, 2);
  assert.equal((await review(cloud, date)).sessions.length, 2);
  cloud.rows.get(saved.id).deleted_at = 'deleted';
  await assert.rejects(sync(run, cloud, root), /soft_deleted/);
  for (const row of cloud.rows.values()) row.data.status = 'draft';
  assert.equal((await review(cloud, date)).sessions.length, 0);
});

test('力量组保留每侧、热身、推定与缺失时长，无时间的第二场需辨明', async context => {
  const root = temp(context);
  const cloud = simulated();
  await assert.rejects(sync(lift, cloud, root), /estimate_unverified/);
  const original = structuredClone(lift);
  original.date = original.exercises[0].sets[0].estimated_from;
  delete original.exercises[0].sets[0].estimated_from;
  await cloud.write(prepare(original));
  const { id } = await sync(lift, cloud, root);
  const [entry] = (await review(cloud, date)).sessions;
  assert.equal(entry.duration_min, null);
  assert.equal(entry.mood, lift.mood);
  assert.equal(entry.assistant_fill_status, lift.assistant_fill_status);
  assert.match(entry.exercises[0].sets[0].note, /每侧.*推定自.*热身/);
  const second = { ...lift, event: 'extra', duration_seconds: 300 };
  await assert.rejects(sync(second, cloud, root), /target_conflict/);
  assert.equal((await sync({ ...second, separate_from: [id] }, cloud, root)).status, 'saved');
  assert.equal((await review(cloud, date)).sessions.length, 2);
});

// 更正仅凭查询所得的场次和版本定位，不重复提交整组训练。
function correction({ id, version }) {
  return { intent: 'correction', event: 'lift-fix', date, source: 'reported', correct: { id, version },
    duration_seconds: 1895, mood: '突破', assistant_fill_status: 'confirmed' };
}

test('力量状态必须是受限字符串，更正还必须带时长、ID 和版本', () => {
  const update = correction({ id: 'agent-workout-test', version: 'a'.repeat(64) });
  for (const input of [lift, update]) {
    for (const key of ['mood', 'assistant_fill_status']) {
      const missing = { ...input };
      delete missing[key];
      assert.throws(() => prepare(missing), new RegExp(`invalid_${key}`));
      for (const value of ['', '自定义描述', 1, true, null, [input[key]], { value: input[key] }]) {
        assert.throws(() => prepare({ ...input, [key]: value }), new RegExp(`invalid_${key}`));
      }
      assert.throws(() => prepare({ ...run, [key]: input[key] }), /unexpected_field/);
    }
    for (const source of ['screenshot', 'mixed']) assert.throws(() => prepare({ ...input, source }), /source_conflict/);
  }
  const { duration_seconds, ...missingDuration } = update;
  assert.throws(() => prepare(missingDuration), /invalid_measurement/);
  for (const value of [0, -1, null, '100', [], Infinity]) {
    assert.throws(() => prepare({ ...update, duration_seconds: value }), /invalid_measurement/);
  }
  for (const correct of [undefined, {}, { id: update.correct.id }, { version: update.correct.version },
    { ...update.correct, id: 'app' }, { ...update.correct, version: 1 }, { ...update.correct, version: 'short' }]) {
    assert.throws(() => prepare({ ...update, correct }));
  }
});

test('力量按原版本预览和更正，保留原始组、备注和额外指标，过期版本不可重放', async context => {
  const root = temp(context);
  const cloud = simulated();
  const original = prepare({ ...lift, start: '12:00', duration_seconds: 600, assistant_fill_status: 'filled' });
  original.note = '示例备注';
  original.source_metrics.extra = 4;
  await cloud.write(original);
  const [entry] = (await review(cloud, date)).sessions;
  const update = correction(entry);
  const preview = await sync(update, cloud, root, true);
  assert.equal(preview.status, 'preview');
  assert.equal(cloud.writes, 1);
  const result = await sync(update, cloud, root);
  assert.equal(result.status, 'saved');
  assert.equal(result.id, original.id);
  assert.notEqual(result.version, entry.version);
  const saved = cloud.rows.get(result.id).data;
  for (const data of [preview.data, saved]) {
    assert.deepEqual(data, { ...original, source: 'hanako:reported', updated_at: data.updated_at,
      source_metrics: { extra: 4, duration_seconds: 1895 }, duration_min: 32, mood: '突破', assistant_fill_status: 'confirmed' });
  }
  assert.equal((await sync(update, cloud, root)).status, 'duplicate');
  await assert.rejects(sync({ ...update, event: 'stale' }, cloud, root), /version_conflict/);
  assert.equal(cloud.writes, 2);
  assert.equal(cloud.rows.size, 1);
});

test('力量更正拒绝改写其他字段、换源、换日期、伪装有氧和缺失目标', async context => {
  const cloud = simulated();
  const root = temp(context);
  const original = prepare(lift);
  await cloud.write(original);
  const [entry] = (await review(cloud, date)).sessions;
  const update = correction(entry);
  for (const extra of [{ note: '' }, { start: '10:00' }, { training_day: 'legs' }, { exercises: lift.exercises },
    { source_metrics: {} }, { id: original.id }, { updated_at: 'now' }, { correct: { ...update.correct, source: 'reported' } }]) {
    await assert.rejects(sync({ ...update, ...extra }, cloud, root), /unexpected_field/);
  }
  await assert.rejects(sync({ ...update, date: '2025-01-03' }, cloud, root), /target_conflict/);
  await assert.rejects(sync(correction({ ...entry, id: 'agent-workout-none' }), cloud, root), /target_missing/);
  await assert.rejects(sync({ ...run, source: 'reported', intent: 'correction', correct: update.correct }, cloud, root), /target_conflict/);
  for (const source of ['manual', 'hanako:mixed', 'hanako:screenshot']) {
    cloud.rows.get(entry.id).data.source = source;
    const [other] = (await review(cloud, date)).sessions;
    await assert.rejects(sync(correction(other), cloud, root), /source_conflict/);
  }
  assert.equal(cloud.writes, 1);
  cloud.rows.get(entry.id).data.source = original.source;
  assert.equal((await sync(update, cloud, root)).status, 'saved');
  assert.equal(cloud.rows.get(entry.id).data.note, '');
});

test('公开视图去掉内部状态和原始心情，仅回填允许的训练词，保留原有行限制', async () => {
  const migration = name => readFileSync(new URL(`../supabase/migrations/${name}.sql`, import.meta.url), 'utf8');
  const before = migration('20261013120000_sport_readonly_feed');
  const after = migration('20261220000000_sport_feed_status');
  for (const sql of [before, after]) {
    assert.match(sql, /create or replace view public\.sport_feed/);
    assert.match(sql, /jsonb_strip_nulls\(jsonb_build_object\(/);
    assert.match(sql, /from (?:public\.)?workbench_records r/);
    assert.match(sql, /r\.data->>'status' = 'completed'/);
    assert.match(sql, /then jsonb_build_object\('mood', r\.data->'mood'\)\s+else '\{\}'::jsonb end as data/);
    assert.doesNotMatch(sql, /select\s+[^;]*\br\.data\s*\n?from/s);
    for (const privateField of ['assistant_fill_status', 'source_metrics', 'source_started_at', 'note', 'weight_kg', 'rpe']) {
      assert.doesNotMatch(sql, new RegExp(`['"]${privateField}['"]`));
    }
  }
  const publicKeys = ['kind', 'schema_version', 'date', 'training_day', 'status', 'duration_min', 'exercises', 'exercise_id',
    'sets', 'reps', 'duration_min', 'distance_km', 'steps', 'jump_count', 'avg_step_rate_spm', 'floors', 'mood'];
  for (const key of publicKeys) assert.match(after, new RegExp(`'${key}'`));
  const words = after.match(/->>'mood' in \(([^)]+)\)/)[1].split(', ').map(word => word.slice(1, -1));
  assert.deepEqual(words, ['不错', '还阔以', '一般般', '练爽了', '起飞', '突破', '摸鱼']);
  for (const mood of words) assert.equal(prepare({ ...lift, mood }).mood, mood);
  const cloud = simulated();
  await cloud.write(prepare(lift));
  const [entry] = (await review(cloud, date)).sessions;
  // 私有复盘可见内部填充状态，公开 SQL 投影则明确排除该字段和原始细节。
  assert.equal(entry.assistant_fill_status, lift.assistant_fill_status);
  assert.equal(entry.mood, lift.mood);
  const unsafe = prepare(lift);
  unsafe.mood = '自由文本';
  unsafe.assistant_fill_status = { internal: true };
  cloud.rows.get(unsafe.id).data = unsafe;
  const [filtered] = (await review(cloud, date)).sessions;
  assert.equal(filtered.mood, null);
  assert.equal(filtered.assistant_fill_status, null);
  assert.match(after, /comment on view public\.sport_feed[\s\S]*省略助手填充状态/);
});

test('模拟 REST 检查本人过滤、无覆盖插入、条件更新和独立回读', async context => {
  const root = temp(context);
  const calls = [];
  let current;
  const cloud = recordStore({ url: 'https://example.invalid' }, {}, 'mock-owner', async (url, options) => {
    const params = new URL(url).searchParams;
    calls.push(options.method || 'GET');
    if (options.method === 'POST') {
      assert.equal(params.has('on_conflict'), false);
      assert.equal(options.headers.Prefer, 'return=minimal');
      const { user_id, ...row } = JSON.parse(options.body);
      assert.equal(user_id, 'mock-owner');
      current = row;
      return null;
    }
    assert.equal(params.get('user_id'), 'eq.mock-owner');
    if (options.method === 'PATCH') {
      assert.equal(params.get('updated_at'), `eq.${current.updated_at}`);
      assert.equal(params.get('id'), `eq.${current.id}`);
      assert.equal(params.get('deleted_at'), 'is.null');
      Object.assign(current, JSON.parse(options.body));
      return null;
    }
    return current && !params.get('id')?.startsWith('gt.') ? [structuredClone(current)] : [];
  });
  const { id, version } = await sync(run, cloud, root);
  assert.deepEqual(calls, ['GET', 'GET', 'POST', 'GET']);
  const correction = { ...run, intent: 'correction', event: 'rev-2', correct: { id, version }, primary: 'watch' };
  assert.equal((await sync(correction, cloud, root)).status, 'saved');
  assert.deepEqual(calls.slice(-2), ['PATCH', 'GET']);
});

test('跨来源相同或可疑场次、跨模块占用、空墓碑均不写入', async context => {
  const root = temp(context);
  const cloud = simulated();
  const data = prepare(run);
  await cloud.write({ ...data, id: 'app', source: 'manual' });
  assert.equal((await sync(run, cloud, root)).status, 'already_present');
  cloud.rows.get('app').data.exercises[0].sets[0].distance_km++;
  assert.equal((await sync(run, cloud, root)).status, 'conflict');
  cloud.rows.set(data.id, { id: data.id, data: {}, module_key: 'note' });
  await assert.rejects(sync(run, cloud, root), /id_collision/);
  cloud.rows.set(data.id, { id: data.id, data: {}, module_key: 'sport', deleted_at: 'deleted' });
  await assert.rejects(sync(run, cloud, root), /soft_deleted/);
  assert.equal(cloud.writes, 1);
});

test('更正要求目标版本，旧版不能覆盖，也不能被旧事件重放', async context => {
  const root = temp(context);
  const cloud = simulated();
  const { id, version } = await sync(run, cloud, root);
  const update = { ...run, event: 'correction', intent: 'correction', correct: { id, version }, primary: 'watch' };
  assert.equal((await sync(update, cloud, root)).status, 'saved');
  assert.equal((await sync(update, cloud, root)).status, 'duplicate');
  await assert.rejects(sync({ ...update, event: 'stale', start: '10:01' }, cloud, root), /version_conflict/);
  await assert.rejects(sync(run, cloud, root), /target_conflict/);
  assert.equal(cloud.rows.size, 1);
});

test('中断后回读、重试与嵌套字段错误', async context => {
  for (const failure of ['before', 'after', 'altered', 'offline']) {
    const root = temp(context);
    const cloud = simulated();
    const { read, write } = cloud;
    cloud.write = async function (data) {
      if (failure === 'before') throw new Error();
      await write.call(this, data);
      if (failure === 'after') throw new Error();
      if (failure === 'offline') this.read = async () => { throw new Error(); };
      if (failure === 'altered') this.rows.get(data.id).data.source_metrics.watch.distance_km++;
    };
    if (failure === 'after') assert.equal((await sync(run, cloud, root)).status, 'recovered');
    else await assert.rejects(sync(run, cloud, root), /unverified/);
    Object.assign(cloud, { read, write });
    if (failure === 'altered') await assert.rejects(sync(run, cloud, root), /conflict/);
    else assert.equal((await sync(run, cloud, root)).status, failure === 'before' ? 'saved' : 'duplicate');
    assert.equal(cloud.writes, 1);
  }
});

test('命令跳过非完成意图且无授权时拒绝写入', context => {
  const root = temp(context);
  const cli = fileURLToPath(new URL('../scripts/hanako.mjs', import.meta.url));
  for (const intent of ['plan', 'question', 'handoff', 'uncertain', 'forward', 'completed']) {
    const result = spawnSync(process.execPath, [cli, 'workout'], { encoding: 'utf8', cwd: root,
      env: { ...process.env, CATNEWS_AGENT_SESSION_FILE: join(root, 'absent') }, input: JSON.stringify({ ...run, intent }) });
    assert.equal(JSON.parse(result.stdout).reason, intent === 'completed' ? 'authorization_unavailable' : intent);
    assert.equal(result.status, intent === 'completed' ? 2 : 0);
  }
});

test('报餐分开计划、已吃、修订、未知与零，同版不能更正两次', context => {
  const root = temp(context);
  const meal = { event: 'meal-1', date, meal: 'lunch', state: 'planned',
    items: [{ food: '甲', label: { kcal: 200, protein_g: 0 } }, { food: '乙', estimate: { kcal: 100, fat_g: null } }] };
  const plan = recordMeal(root, meal);
  assert.equal(dailyMeals(root, date).eaten.kcal.label, null);
  const eaten = { ...meal, event: 'meal-2', state: 'eaten', replaces: plan.version };
  assert.equal(recordMeal(root, eaten).status, 'corrected');
  assert.equal(recordMeal(root, meal).active, false);
  assert.equal(recordMeal(root, { ...eaten, event: 'repeat' }).status, 'duplicate');
  const report = dailyMeals(root, date);
  assert.deepEqual(report.eaten.kcal, { label: 200, estimate: 100, unknown: 0 });
  assert.deepEqual(report.eaten.protein_g, { label: 0, estimate: null, unknown: 1 });
  assert.equal(report.eaten.fat_g.unknown, 2);
  assert.throws(() => recordMeal(root, { ...eaten, event: 'meal-3', items: [{ food: '丙' }] }), /version_conflict/);
  assert.throws(() => recordMeal(root, { ...meal, items: [] }), /empty_meal/);
  assert.throws(() => recordMeal(root, { ...meal, items: [{ food: '丙', label: { kcal: 0 }, estimate: { kcal: 1 } }] }), /ambiguous/);
  const dir = join(root, 'meals');
  assert.equal(statSync(dir).mode & 0o777, 0o700);
  assert.ok(readdirSync(dir).every(file => (statSync(join(dir, file)).mode & 0o777) === 0o600));
});

const story = { intent: 'life_summary', privacy: 'self_non_sensitive', fact: 'confirmed', reason: 'memory',
  volume: 'timeline', title: '隔离样本纸风车', copy: '我在窗台折了第一只纸风车。', kind: '生活', date: '2025-01' };
const approval = 'jing_approved_local_copy';

test('候选过滤在保存之前，人工同意和源码版本缺一不可', context => {
  const root = temp(context);
  for (const patch of [{ privacy: 'third_party' }, { privacy: 'sensitive' }, { intent: 'chat' }, { fact: 'idea' },
    { copy: '体重数字' }, { copy: '５０㎏' }, { copy: '我的同事' }, { copy: '账号' }, { raw: '内容' }, { copy: '换行\n' }, { copy: null }]) {
    assert.throws(() => propose(root, root, { ...story, ...patch }));
  }
  assert.deepEqual(readdirSync(root), []);
  mkdirSync(join(root, 'data'));
  for (const file of ['timeline', 'resume', 'training', 'tastes', 'site']) writeFileSync(join(root, `data/${file}.md`), 'updated: 2025-01-01\n\n## 素材导航\n');
  for (const file of ['STATE.md', 'log.md', 'CHANGELOG.md']) writeFileSync(join(root, file), 'existing\n');
  const { review } = propose(root, root, story);
  assert.equal(propose(root, root, story).status, 'duplicate');
  assert.throws(() => applyStory(root, root, { review }), /review_required/);
  const before = readFileSync(join(root, 'data/timeline.md'), 'utf8');
  assert.throws(() => applyStory(root, root, { review, approval }, () => { throw new Error('build_failed'); }), /build_failed/);
  assert.equal(readFileSync(join(root, 'data/timeline.md'), 'utf8'), before);
  writeFileSync(join(root, 'log.md'), 'changed');
  assert.throws(() => applyStory(root, root, { review, approval }), /source_changed/);
});

// 只有显式启用时才从本机复制个人志源码，产物与样本均在临时副本。
test('真实四卷解析器与私有过滤的隔离演练，全程不调用浏览器', { skip: process.env.HANAKO_TEST_PORTFOLIO !== '1' }, context => {
  const root = temp(context);
  const project = join(root, 'project');
  const source = fileURLToPath(new URL('../../portfolio/', import.meta.url));
  mkdirSync(join(project, 'data'), { recursive: true });
  mkdirSync(join(project, 'scripts'));
  for (const file of ['scripts/data.js', 'scripts/workout-blocks.js', 'scripts/build.js', 'STATE.md', 'log.md', 'CHANGELOG.md',
    ...['site', 'timeline', 'tastes', 'training', 'resume'].map(name => `data/${name}.md`)]) {
    cpSync(join(source, file), join(project, file), { recursive: true });
  }
  const { date: ignored, ...taste } = story;
  const { kind: excluded, ...resume } = story;
  for (const item of [story, { ...taste, volume: 'tastes', kind: '玩的', title: '样本风筝', copy: '我喜欢折风筝。' },
    { ...resume, volume: 'resume', title: '样本实习', copy: '我第一次给小程序画图标。' },
    { ...story, volume: 'training', reason: 'milestone', kind: '跑步', title: '样本跑道', copy: '我第一次跑过这座桥。' }]) {
    const { review } = propose(root, project, item);
    const outcome = applyStory(root, project, { review, approval });
    assert.equal(outcome.data_check, true);
    assert.equal(outcome.private_filter, true);
    assert.equal(outcome.pdf_generated, false);
    assert.equal(outcome.published, false);
    assert.equal(propose(root, project, item).status, 'already_present');
    assert.ok(readFileSync(join(project, `data/${item.volume}.md`), 'utf8').includes(renderStory(item).markdown));
    context.diagnostic(`${item.volume} private filtered ${outcome.filtered}`);
  }
  assert.equal(existsSync(join(project, 'dist')), false);
});
