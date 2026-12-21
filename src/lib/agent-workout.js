// Agent 运动录入：把精简输入规范成现有 workout_session，不另建数据模型。
import Workout, { catalog } from "./workout.js";

const COMPACT_DATE = /^\d{4}-\d{2}-\d{2}$/;
const WRAPPER_KIND = "cat_newsroom_agent_record";

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function finiteNumber(value, field, { min = 0, integer = false } = {}) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < min || (integer && !Number.isInteger(number))) {
    throw new Error(`${field} 需要是不小于 ${min} 的${integer ? "整数" : "数字"}`);
  }
  return number;
}

function validDate(value) {
  if (!COMPACT_DATE.test(String(value || ""))) return false;
  const date = new Date(`${value}T12:00:00`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function safeIdPart(value) {
  return String(value || "record").replace(/[^a-zA-Z0-9_-]+/g, "_");
}

function defaultId(input) {
  // 时间明确时把时分也放进 ID，同一天跑两次不会互相覆盖。
  const time = String(input.source_started_at || input.started_at || "").match(/T(\d{2}):(\d{2})/);
  return `agent-workout-${input.date}-${safeIdPart(input.activity_id || input.activity)}${time ? `-${time[1]}${time[2]}` : ""}`;
}

function buildCompactSession(input, now) {
  const activityId = input.activity_id || input.activity;
  const source = catalog.exercises.find(item => item.id === activityId);
  if (!source || !Workout.isCardio(source)) {
    throw new Error("activity 需要是动作库中的有氧动作 ID，例如 outdoor_run");
  }
  if (!validDate(input.date)) throw new Error("date 需要是有效的 YYYY-MM-DD");

  const duration = finiteNumber(input.duration_min, "duration_min", { min: 0.01 });
  const distance = finiteNumber(input.distance_km, "distance_km", { min: 0 });
  if (distance <= 0 && !input.steps && !input.jump_count) {
    throw new Error("有氧记录至少需要 distance_km、steps 或 jump_count");
  }

  const session = Workout.createSession("cardio", `${input.date}T12:00:00`);
  session.id = String(input.id || defaultId({ ...input, activity_id: activityId }));
  session.title = String(input.title || source.name);
  session.status = "completed";
  session.duration_min = duration;
  session.note = String(input.note || "");
  session.mood = String(input.mood || "");
  session.created_at = String(input.created_at || now.toISOString());
  if (input.source) session.source = String(input.source);
  if (input.source_started_at) session.source_started_at = String(input.source_started_at);
  if (input.source_metrics) session.source_metrics = clone(input.source_metrics);

  Workout.addExercise(session, activityId);
  const set = session.exercises[0].sets[0];
  set.duration_min = duration;
  set.distance_km = distance;
  if (input.steps != null) set.steps = finiteNumber(input.steps, "steps", { integer: true });
  if (input.avg_step_rate_spm != null) {
    set.avg_step_rate_spm = finiteNumber(input.avg_step_rate_spm, "avg_step_rate_spm", { integer: true });
  }
  if (input.jump_count != null) set.jump_count = finiteNumber(input.jump_count, "jump_count", { integer: true });
  if (input.pace) set.pace = String(input.pace);
  if (input.rpe != null && input.rpe !== "") set.rpe = finiteNumber(input.rpe, "rpe");
  if (input.set_note) set.note = String(input.set_note);
  return session;
}

export function normalizeAgentWorkout(input, { now = new Date() } = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("运动记录必须是 JSON 对象");
  }
  const wrapped = input.kind === WRAPPER_KIND;
  if (wrapped && input.schema_version !== 1) throw new Error("Agent 记录包装版本需要是 1");
  if (wrapped && input.module_key !== "sport") throw new Error("当前只支持 module_key=sport");

  const payload = wrapped ? input.record : input;
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("record 必须是 JS对象");
  }

  // 没带 exercises 的输入视为精简格式，适合 agent 直接根据一句描述生成。
  const compact = input.kind !== "workout_session" && !Array.isArray(payload.exercises);
  if (compact && wrapped && input.record_kind !== "workout") throw new Error("当前只支持 record_kind=workout");
  const candidate = compact ? buildCompactSession(payload, now) : clone(payload);
  if (candidate.kind !== "workout_session" || candidate.schema_version !== 2) {
    throw new Error("完整记录需要是 workout_session v2");
  }
  if (!validDate(candidate.date)) throw new Error("date 需要是有效的 YYYY-MM-DD");
  if (!Array.isArray(candidate.exercises) || candidate.exercises.length === 0) {
    throw new Error("训练记录至少需要一个动作");
  }

  const saved = Workout.upsertSession([], candidate, now);
  const hasData = saved.exercises.some(exercise => Workout.recordedSets(exercise).length > 0);
  if (!hasData) throw new Error("训练记录没有可保存的组数据");
  return saved;
}

export function workoutSummary(record) {
  const sets = (record.exercises || []).flatMap(exercise => Workout.recordedSets(exercise));
  const distance = sets.reduce((sum, set) => sum + Number(set.distance_km || 0), 0);
  const cardio = sets.map(set => Workout.formatSetText(set, record.exercises.find(exercise => exercise.sets?.includes(set)) || {}));
  return {
    id: record.id,
    date: record.date,
    title: record.title,
    duration_min: record.duration_min,
    distance_km: Number(distance.toFixed(2)),
    detail: cardio.join(" / "),
  };
}
