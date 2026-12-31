import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import Workout, { catalog } from '../src/lib/workout.js';
import { normalizeAgentWorkout } from '../src/lib/agent-workout.js';
import { activeSession, refreshSession, request, supabaseConfig } from './agent-record.mjs';
import { check, day, digest, fields, load, privateDir, saveOnce, shanghai } from './hanako-common.mjs';

// 账号与本仓运动出口的本人一致。任何认证失败都不回退到匿名视图。
export async function account() {
  const sql = readFileSync(new URL('../supabase/migrations/20261013120000_sport_readonly_feed.sql', import.meta.url), 'utf8');
  const owner = sql.match(/r\.user_id\s*=\s*'([\da-f-]+)'/)?.[1];
  const config = await supabaseConfig();
  let session;
  const headers = () => ({ apikey: config.anonKey, Authorization: `Bearer ${session.access_token}` });
  const identify = () => request(`${config.url}/auth/v1/user`, { headers: headers() });
  try {
    session = await activeSession();
    const user = await identify().catch(async error => {
      if (!error.message.includes('(401)')) throw error;
      session = await refreshSession(session);
      return identify();
    });
    check(owner && session.user.id === owner && user.id === owner && user.is_anonymous === false);
  } catch {
    check(false, 'authorization_unavailable');
  }
  return recordStore(config, headers(), owner);
}

export function recordStore(config, headers, owner, send = request) {
  const url = `${config.url}/rest/v1/workbench_records`;
  return {
    async read(filters) {
      const query = new URLSearchParams({ ...filters, user_id: `eq.${owner}`, select: 'id,module_key,updated_at,deleted_at,data' });
      const rows = await send(`${url}?${query}`, { headers });
      check(Array.isArray(rows), 'read_failed');
      return rows;
    },
    async write(data, previous) {
      // 新增只 INSERT，更正用服务端版本做条件更新，拒绝复活或覆盖并发修改。
      const query = previous ? '?' + new URLSearchParams({ user_id: `eq.${owner}`, id: `eq.${data.id}`,
        module_key: 'eq.sport', deleted_at: 'is.null', updated_at: `eq.${previous.updated_at}` }) : '';
      const values = { data, updated_at: data.updated_at };
      await send(url + query, {
        method: previous ? 'PATCH' : 'POST',
        headers: { ...headers, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        body: JSON.stringify(previous ? values : { ...values, user_id: owner, id: data.id, module_key: 'sport', deleted_at: null }),
      });
    },
  };
}

function positive(value, integer = false) {
  check(Number.isFinite(value) && value > 0 && (!integer || Number.isSafeInteger(value)), 'invalid_measurement');
  return value;
}

// sport_feed 可公开读取。只接收明确单位的训练数字，不透传文本、体征、设备标识。
const measurements = ['duration_seconds', 'distance_km', 'steps', 'jump_count', 'avg_step_rate_spm', 'floors'];
function cardio(input, activity, split = false) {
  fields(input, split ? measurements : [...measurements, 'splits']);
  const allowed = ['duration_seconds'];
  if (['outdoor_run', 'trail_run', 'outdoor_hike', 'treadmill', 'incline_walk', 'bike', 'elliptical', 'rowing_machine', 'swimming'].includes(activity)) allowed.push('distance_km');
  if (['outdoor_run', 'trail_run', 'treadmill', 'incline_walk', 'stair_climber'].includes(activity)) allowed.push('steps', 'avg_step_rate_spm');
  if (activity === 'jump_rope') allowed.push('jump_count');
  if (activity === 'stair_climber') allowed.push('floors');
  const set = {};
  for (const key of measurements) {
    if (!(key in input)) continue;
    check(allowed.includes(key), 'activity_mismatch');
    const value = positive(input[key], ['steps', 'jump_count'].includes(key));
    if (key === 'duration_seconds') set.duration_min = value / 60;
    else set[key] = value;
  }
  check(Workout.setHasRecord(set), 'empty_measurements');
  if ('splits' in input) {
    check(Array.isArray(input.splits) && input.splits.length);
    for (const part of input.splits) cardio(part, activity, true);
  }
  return set;
}

// 口述的下限和近似值只留在私有来源指标及备注，不进入精确时长、配速或组指标。
const hikeQualifiers = ['duration_gt_hours', 'elevation_gain_approx_above_m'];
function hikeReport(input, report) {
  check(input.source === 'reported' && input.primary === 'report' && Object.keys(input.devices).length === 1, 'device_mismatch');
  fields(report, ['distance_km', 'duration_seconds', ...hikeQualifiers]);
  const { duration_gt_hours: hours, elevation_gain_approx_above_m: gain, ...exact } = report;
  check(!('duration_seconds' in exact && hours !== undefined), 'ambiguous_duration');
  const notes = [];
  if (hours !== undefined) notes.push(`耗时超过 ${positive(hours)} 小时`);
  if (gain !== undefined) notes.push(`累计爬升约 ${positive(gain)} 米多一点`);
  return { exact, note: notes.join('，') };
}

const loads = { total: '总重', hand: '每手', side: '每侧重量', assistance: '助力', bodyweight: '自重', unknown: '重量未报' };

// 只选训练结束区可公开的状态词，排除睡眠、身体状况和自由文本。
const publicMoods = ['不错', '还阔以', '一般般', '练爽了', '起飞', '突破', '摸鱼'];
const fillStatuses = ['pending', 'filled', 'confirmed'];

function strengthFields(input) {
  check(input.source === 'reported', 'source_conflict');
  check(publicMoods.includes(input.mood), 'invalid_mood');
  check(fillStatuses.includes(input.assistant_fill_status), 'invalid_assistant_fill_status');
  const values = { mood: input.mood, assistant_fill_status: input.assistant_fill_status };
  if (input.correct || 'duration_seconds' in input) {
    values.source_metrics = { duration_seconds: positive(input.duration_seconds) };
  }
  return values;
}

function strength(set, exercise) {
  fields(set, ['reps', 'rep_basis', 'weight_kg', 'load_basis', 'estimated_from', 'warmup', 'rpe']);
  const result = { ...Workout.createSet(exercise), reps: positive(set.reps, true) };
  const reps = { total: '总次数', each: '每侧', left: '左侧', right: '右侧' };
  check(Object.hasOwn(reps, set.rep_basis) && Object.hasOwn(loads, set.load_basis)
    && typeof set.rep_basis === 'string' && typeof set.load_basis === 'string', 'ambiguous_basis');
  const notes = [reps[set.rep_basis], loads[set.load_basis]];
  if (['unknown', 'bodyweight'].includes(set.load_basis)) {
    check(!('weight_kg' in set) && !('estimated_from' in set), 'ambiguous_load');
    if (set.load_basis === 'bodyweight') result.weight_kg = 0;
  } else {
    const assist = set.load_basis === 'assistance';
    check(!assist || Workout.allowsAssist(exercise), 'invalid_assistance');
    result.weight_kg = positive(set.weight_kg) * (assist ? -1 : 1);
    if ('estimated_from' in set) notes.push(`重量推定自 ${day(set.estimated_from)}`);
  }
  if ('warmup' in set) check(typeof set.warmup === 'boolean');
  if (set.warmup) notes.push('热身');
  if ('rpe' in set) {
    check(positive(set.rpe) <= 10);
    result.rpe = set.rpe;
  }
  return { ...result, note: notes.join('，') };
}

// 仅开放本次自重卷腹更正，动作资料从库中取，不接受整项记录或重量。
function benchCrunchPatch(change) {
  fields(change, ['index', 'expected_id', 'id', 'sets']);
  check(change.index === 4 && typeof change.expected_id === 'string' && change.expected_id.trim(), 'invalid_target');
  const draft = { exercises: [] };
  Workout.addExercise(draft, change.id);
  const [exercise] = draft.exercises;
  check(exercise?.exercise_id === 'ab_bench_crunch' && Workout.isBodyweight(exercise) && !Workout.isCardio(exercise), 'invalid_replacement');
  check(Array.isArray(change.sets) && change.sets.length === 2, 'invalid_sets');
  exercise.sets = change.sets.map(set => {
    fields(set, ['reps', 'rep_basis', 'load_basis']);
    check(set.reps === 15 && set.rep_basis === 'total' && set.load_basis === 'bodyweight', 'invalid_sets');
    return strength(set, exercise);
  });
  exercise.planned_sets = exercise.sets.length;
  const { id, note, ...replacement } = exercise;
  return { index: change.index, expected_id: change.expected_id, exercise: replacement };
}

export function prepare(input, now = new Date()) {
  const common = ['intent', 'event', 'date', 'source', 'correct'];
  const running = input && typeof input === 'object' && 'activity' in input;
  const allowed = running ? ['start', 'activity', 'devices', 'primary'] : ['duration_seconds', 'mood', 'assistant_fill_status'];
  if (!running && input?.intent !== 'correction') allowed.push('start', 'training_day', 'exercises');
  if (!running && input?.intent === 'correction' && 'replace_exercise' in input) {
    fields(input, [...common, 'replace_exercise']);
  } else fields(input, [...common, 'separate_from', ...allowed]);
  check(['completed', 'correction'].includes(input.intent), 'not_completed');
  check(typeof input.event === 'string' && /^[\w.-]{1,128}$/.test(input.event), 'missing_event');
  check(day(input.date) <= shanghai(now), 'future_date');
  check(['reported', 'screenshot', 'mixed'].includes(input.source), 'unknown_source');
  if ('start' in input) check(typeof input.start === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(input.start)
    && Date.parse(`${input.date}T${input.start}:00+08:00`) <= now.getTime(), 'invalid_start');
  if (input.intent === 'correction') {
    fields(input.correct, ['id', 'version']);
    check(typeof input.correct.id === 'string' && /^agent-workout-[\w-]+$/.test(input.correct.id)
      && typeof input.correct.version === 'string' && /^[a-f0-9]{64}$/.test(input.correct.version), 'missing_version');
  } else check(!('correct' in input));
  if ('separate_from' in input) check(Array.isArray(input.separate_from) && input.separate_from.length
    && input.separate_from.every(id => typeof id === 'string' && id.length), 'missing_distinction');

  // 力量更正只准备补丁，确认目标与版本后再合并原记录。
  if (input.correct && !running) {
    if ('replace_exercise' in input) {
      check(input.source === 'reported', 'source_conflict');
      return { id: input.correct.id, date: input.date, source: 'hanako:reported', updated_at: now.toISOString(),
        replace_exercise: benchCrunchPatch(input.replace_exercise) };
    }
    const values = strengthFields(input);
    return { id: input.correct.id, date: input.date, source: 'hanako:reported', ...values,
      duration_min: Math.round(values.source_metrics.duration_seconds / 60), updated_at: now.toISOString() };
  }
  const training = running ? 'cardio' : input.training_day;
  check(catalog.trainingDays.some(item => item.id === training), 'unknown_training_day');
  const session = Workout.createSession(training, `${input.date}T12:00:00`);
  session.source = `hanako:${input.source}`;
  session.created_at = now.toISOString();
  if (input.start) session.source_started_at = `${input.date}T${input.start}:00+08:00`;
  const suffix = input.start ? '-' + input.start.replace(':', '') : '';
  session.id = input.correct?.id || `agent-workout-${input.date}-${running ? input.activity : training}${suffix}`;
  if (running) {
    Workout.addExercise(session, input.activity);
    const exercise = session.exercises[0];
    check(exercise && Workout.isCardio(exercise), 'unknown_activity');
    fields(input.devices, ['watch', 'treadmill', 'report', 'machine']);
    check(typeof input.primary === 'string' && Object.hasOwn(input.devices, input.primary), 'choose_primary');
    for (const [device, values] of Object.entries(input.devices)) {
      check(device !== 'treadmill' || ['treadmill', 'incline_walk'].includes(input.activity), 'device_mismatch');
      let exact = values;
      if (input.activity === 'outdoor_hike' && device === 'report' && hikeQualifiers.some(key => Object.hasOwn(values ?? {}, key))) {
        const report = hikeReport(input, values);
        exact = report.exact;
        session.note = report.note;
      }
      const set = cardio(exact, input.activity);
      if (device === input.primary) Object.assign(exercise.sets[0], set);
    }
    session.title = exercise.name;
    session.source_metrics = { ...input.devices, primary: input.primary, ...input.devices[input.primary] };
  } else {
    check(training !== 'cardio');
    Object.assign(session, strengthFields(input));
    check(Array.isArray(input.exercises) && input.exercises.length, 'empty_exercises');
    for (const item of input.exercises) {
      fields(item, ['id', 'name', 'sets']);
      // 只接受一种明确标识，口头搜索词不能决定保存到哪条历史。
      check(('id' in item) !== ('name' in item), 'ambiguous_exercise');
      const exerciseId = 'id' in item ? item.id : catalog.exercises.find(entry => entry.name === item.name)?.id;
      const index = session.exercises.length;
      Workout.addExercise(session, exerciseId);
      const exercise = session.exercises[index];
      check(exercise && !Workout.isCardio(exercise), 'unknown_or_duplicate_exercise');
      check(Array.isArray(item.sets) && item.sets.length, 'empty_sets');
      exercise.sets = item.sets.map(set => {
        const result = strength(set, exercise);
        if (set.estimated_from) check(day(set.estimated_from) < input.date, 'invalid_estimate');
        return result;
      });
      exercise.planned_sets = exercise.sets.length;
    }
  }
  if (session.source_metrics?.duration_seconds) session.duration_min = session.source_metrics.duration_seconds / 60;
  else if (!session.source_metrics?.duration_gt_hours) session.note = [session.note, '时长未报'].filter(Boolean).join('，');
  return normalizeAgentWorkout(session, { now });
}

const complete = row => row.module_key === 'sport' && row.deleted_at === null && Workout.isSession(row.data)
  && !row.data.__seed && row.data.status === 'completed' && !row.data.deleted_at
  && Array.isArray(row.data.exercises) && row.data.exercises.some(item => Workout.recordedSets(item).length);

async function readDays(cloud, from, to) {
  const rows = [];
  const filters = { module_key: 'eq.sport', and: `(data->>date.gte.${from},data->>date.lte.${to})`, order: 'id.asc', limit: '100' };
  // 即使网关把单页上限改小，也一直读到空页。
  const seen = new Set();
  for (;;) {
    const page = await cloud.read(filters);
    if (!page.length) return rows;
    for (const row of page) {
      check(typeof row.id === 'string' && !seen.has(row.id) && row.module_key === 'sport'
        && day(row.data?.date) >= from && row.data.date <= to, 'incomplete_read');
      seen.add(row.id);
      rows.push(row);
    }
    filters.id = `gt.${page.at(-1).id}`;
  }
}

export async function review(cloud, from, to = from) {
  check(day(from) <= day(to), 'invalid_range');
  const rows = await readDays(cloud, from, to);
  const sessions = rows.filter(complete).map(row => {
    const data = row.data;
    return {
      id: row.id, version: digest(row), date: data.date, title: data.title, source: data.source || 'unspecified',
      mood: publicMoods.includes(data.mood) ? data.mood : null,
      assistant_fill_status: fillStatuses.includes(data.assistant_fill_status) ? data.assistant_fill_status : null,
      start: data.source_started_at ?? null, duration_min: data.duration_min > 0 ? data.duration_min : null,
      source_metrics: data.source_metrics ?? null, note: data.note || '',
      exercises: data.exercises.map(item => ({ id: item.exercise_id, name: item.name, equipment: item.equipment,
        note: item.note || '', sets: Workout.recordedSets(item).map(set => Object.fromEntries(
          Object.entries(set).map(([key, value]) => [key, value === '' ? null : value]))) })),
    };
  }).sort((left, right) => left.date.localeCompare(right.date));
  return { status: 'read', from, to, sessions, excluded: rows.length - sessions.length };
}

async function lookup(cloud, id) {
  const rows = await cloud.read({ id: `eq.${id}` });
  check(rows.length <= 1 && (!rows.length || rows[0].id === id), 'ambiguous_id');
  return rows[0];
}

// 不用来源名或 ID 判断场次。不同设备可有偏差，时间重叠或缺失时交给本人辨别。
function distinct(left, right) {
  const first = Date.parse(left.source_started_at);
  const second = Date.parse(right.source_started_at);
  if (!Number.isFinite(first) || !Number.isFinite(second)) return false;
  const earlier = first < second ? left : right;
  const duration = earlier.source_metrics?.duration_seconds || earlier.duration_min * 60;
  return duration > 0 && Math.abs(first - second) >= Math.max(300, duration) * 1000;
}

function shape(data) {
  // 同距离的徒步若口述限定不同，留给调用方核对，不能直接判为已存在。
  return data.exercises.map(exercise => ({ id: exercise.exercise_id,
    ...(exercise.exercise_id === 'outdoor_hike' && { qualifiers: hikeQualifiers.map(key => data.source_metrics?.[key]) }),
    sets: Workout.recordedSets(exercise).map(set =>
    Object.fromEntries(['reps', 'weight_kg', 'duration_min', ...measurements].filter(key => set[key] !== '' && set[key] != null)
      .map(key => [key, set[key]]))) }));
}

function content(data) {
  const { created_at, updated_at, exercises, ...rest } = data;
  return { ...rest, exercises: exercises.map(({ id, ...exercise }) => exercise) };
}

function correctSession(original, data) {
  check(original.source === data.source, 'source_conflict');
  const running = data.training_day === 'cardio';
  check(catalog.trainingDays.some(item => item.id === original.training_day)
    && (original.training_day === 'cardio') === running
    && original.exercises.every(item => Workout.isCardio(item) === running), 'target_conflict');
  if (running) {
    // 更正不能把徒步与其他有氧记录互相替换。
    if ([...original.exercises, ...data.exercises].some(item => item.exercise_id === 'outdoor_hike')) {
      check(original.exercises.length === 1 && original.exercises[0].exercise_id === data.exercises[0].exercise_id, 'target_conflict');
    }
    data.created_at = original.created_at;
    for (const exercise of data.exercises) {
      const previous = original.exercises.find(item => item.exercise_id === exercise.exercise_id);
      if (previous) exercise.id = previous.id;
    }
    return data;
  }
  if (data.replace_exercise) {
    const { index, expected_id, exercise } = data.replace_exercise;
    const previous = original.exercises[index];
    // 位置和旧动作 ID 必须同时吻合，不能仅凭末项或名称选中目标。
    check(original.training_day === 'back' && original.exercises.length === index + 1
      && previous?.exercise_id === expected_id && typeof previous.name === 'string' && previous.name.includes('卷腹')
      && Workout.recordedSets(previous).length, 'target_conflict');
    const ids = new Set(original.exercises.map(item => item.exercise_id));
    check(ids.size === original.exercises.length && !ids.has(exercise.exercise_id), 'duplicate_exercise');
    // 保留训练内实例 ID、备注和扩展字段。汇总沿用 Workout.calculateStats 按组计算。
    const updated = { ...previous, ...exercise };
    return { ...original, exercises: original.exercises.with(index, updated), updated_at: data.updated_at };
  }
  // 时长与状态更正不重建动作组，也不覆盖其他指标或手写备注。
  const metrics = original.source_metrics;
  check(metrics == null || (typeof metrics === 'object' && !Array.isArray(metrics)), 'target_conflict');
  const updated = { ...original, mood: data.mood, assistant_fill_status: data.assistant_fill_status,
    source_metrics: { ...metrics, duration_seconds: data.source_metrics.duration_seconds },
    duration_min: data.duration_min, updated_at: data.updated_at };
  if (!original.duration_min && !metrics?.duration_seconds && original.note === '时长未报') updated.note = '';
  return updated;
}

// 推定必须有可比的实报组，不从未知口径或另一次推定继续外推。
async function verifyEstimates(input, data, cloud) {
  const cache = new Map();
  for (const [index, item] of (input.exercises || []).entries()) {
    for (const set of item.sets) {
      const date = set.estimated_from;
      if (!date) continue;
      if (!cache.has(date)) cache.set(date, (await readDays(cloud, date, date)).filter(complete));
      const weight = set.load_basis === 'assistance' ? -set.weight_kg : set.weight_kg;
      const matches = cache.get(date).some(row => row.data.exercises.some(previous =>
        previous.exercise_id === data.exercises[index].exercise_id && previous.equipment === data.exercises[index].equipment
        && Workout.recordedSets(previous).some(record => record.weight_kg === weight
          && record.note?.includes(loads[set.load_basis]) && !/推定|推算|估算|估计/.test(record.note))));
      check(matches, 'estimate_unverified');
    }
  }
}

export async function sync(input, cloud, root, preview = false) {
  let data = prepare(input);
  const dir = preview ? null : privateDir(root, 'workouts');
  const receipt = dir && join(dir, `.env.${digest(input.event)}`);
  const pending = receipt && existsSync(receipt) ? load(receipt) : null;
  if (pending) check(pending.input === digest(input), 'event_conflict');
  const rows = await readDays(cloud, data.date, data.date);
  const separate = input.separate_from || [];
  check(separate.every(id => rows.some(row => row.id === id && complete(row))), 'unknown_separate_session');
  if (!input.correct && separate.includes(data.id)) data.id += `-${digest(separate.slice().sort()).slice(0, 12)}`;
  const id = data.id;
  const current = await lookup(cloud, id);
  if (current) {
    check(current.module_key === 'sport', 'id_collision');
    check(current.deleted_at === null && !current.data?.deleted_at, 'soft_deleted');
    check(complete(current) && current.data.id === id && current.data.date === data.date, 'target_conflict');
    const original = current.data;
    if (pending && pending.payload === digest(original)) return { status: 'duplicate', verified: true, id };
    if (input.correct) {
      check(current.updated_at && digest(current) === input.correct.version, 'version_conflict');
      data = correctSession(original, data);
    }
    if (!pending && isDeepStrictEqual(content(original), content(data))) return { status: 'duplicate', verified: true, id };
    check(input.correct, 'target_conflict');
  } else check(!input.correct, 'target_missing');

  for (const row of rows) {
    if (row.id === id) {
      check(current && digest(current) === digest(row), 'concurrent_change');
      continue;
    }
    if (distinct(data, row.data)) continue;
    if (row.deleted_at || row.data.deleted_at) check(false, 'soft_deleted');
    if (separate.includes(row.id)) {
      check(!data.source_started_at || !row.data.source_started_at || data.source_started_at !== row.data.source_started_at, 'same_start');
      continue;
    }
    if (complete(row) && isDeepStrictEqual(shape(row.data), shape(data)) && !input.correct) {
      const verified = await lookup(cloud, row.id);
      check(verified && complete(verified) && digest(verified) === digest(row), 'concurrent_change');
      return { status: 'already_present', id: row.id, written: false, verified: true };
    }
    return { status: 'conflict', reason: 'possible_same_session', id: row.id, written: false };
  }
  await verifyEstimates(input, data, cloud);
  if (preview) return { status: 'preview', data };

  // 收据不含原消息。中断后重建同一个 payload，先查云端再决定能否续写。
  if (pending) {
    data.created_at = pending.created;
    data.updated_at = pending.updated;
    data.exercises.forEach((item, index) => { item.id = pending.ids[index]; });
  }
  saveOnce(receipt, { input: digest(input), payload: digest(data), created: data.created_at,
    updated: data.updated_at, ids: data.exercises.map(item => item.id) });
  let uncertain = false;
  try { await cloud.write(data, current); } catch { uncertain = true; }
  let row;
  try { row = await lookup(cloud, id); } catch { check(false, 'unverified'); }
  // 条件 PATCH 可能没有命中任何行，仍须对照回读内容确认写入。
  const changed = current && row && row.updated_at !== current.updated_at;
  check(row && complete(row) && isDeepStrictEqual(row.data, data), changed ? 'concurrent_change' : 'unverified');
  return { status: uncertain ? 'recovered' : 'saved', id, verified: true, version: digest(row) };
}
