import test from "node:test";
import assert from "node:assert/strict";
import { normalizeAgentWorkout, workoutSummary } from "../src/lib/agent-workout.js";

const now = new Date("2026-12-03T08:00:00.000Z");

test("agent 精简输入规范为 workout_session v2", () => {
  const record = normalizeAgentWorkout({
    date: "2026-12-02",
    title: "户外跑步",
    activity: "outdoor_run",
    duration_min: 62.4667,
    distance_km: 10,
    steps: 10904,
    avg_step_rate_spm: 174,
    source: "HUAWEI WATCH GT Runner",
    source_started_at: "2026-12-02T19:30:00+08:00",
    source_metrics: { average_heart_rate_bpm: 174 },
    note: "平均心率 174",
  }, { now });

  assert.equal(record.kind, "workout_session");
  assert.equal(record.schema_version, 2);
  assert.equal(record.status, "completed");
  assert.equal(record.date, "2026-12-02");
  assert.equal(record.id, "agent-workout-2026-12-02-outdoor_run-1930");
  assert.equal(record.duration_min, 62);
  assert.equal(record.exercises[0].exercise_id, "outdoor_run");
  assert.equal(record.exercises[0].sets[0].distance_km, 10);
  assert.equal(record.exercises[0].sets[0].steps, 10904);
  assert.deepEqual(record.source_metrics, { average_heart_rate_bpm: 174 });
});

test("agent wrapper 与完整 workout_session 兼容", () => {
  const wrapped = normalizeAgentWorkout({
    kind: "cat_newsroom_agent_record",
    schema_version: 1,
    module_key: "sport",
    record_kind: "workout",
    record: {
      kind: "workout_session",
      schema_version: 2,
      id: "existing-workout",
      title: "有氧恢复",
      training_day: "cardio",
      date: "2026-12-01",
      duration_min: 20,
      status: "completed",
      note: "",
      exercises: [{
        id: "existing-exercise",
        exercise_id: "outdoor_run",
        name: "户外跑",
        body_part: "心肺",
        equipment: "有氧",
        planned_sets: 1,
        sets: [{ duration_min: 20, distance_km: 3, steps: 3000 }],
      }],
    },
  }, { now });
  assert.equal(wrapped.id, "existing-workout");
  assert.equal(workoutSummary(wrapped).distance_km, 3);
});

test("agent 输入拒绝无效日期和未知有氧动作", () => {
  assert.throws(() => normalizeAgentWorkout({
    date: "2026-02-30",
    activity: "outdoor_run",
    duration_min: 20,
    distance_km: 3,
  }), /date/);
  assert.throws(() => normalizeAgentWorkout({
    date: "2026-12-02",
    activity: "not-in-catalog",
    duration_min: 20,
    distance_km: 3,
  }), /activity/);
});
