# Agent 数据录入

Cat Life Daily 提供一个不经过浏览器界面的运动录入入口。它复用现有 Supabase 账号、`workout_session` 记录模型与 `workbench_records` 表，不修改本地数据键和同步协议。

快速查看命令：

```bash
npm run agent:help
```

## 首次登录

```bash
npm run agent:login -- --email 你的账号
```

命令会在终端隐藏输入密码。密码只用于向 Supabase 换取会话，不写入磁盘。脚本把 access token 与 refresh token 保存到 `~/.config/cat-newsroom/agent-session.json`，文件权限为 `0600`。

access token 过期时会自动用 refresh token 续期，不需要每次重新登录。只有刷新会话也失效时，才再次运行 `agent:login`。

```bash
npm run agent:status
npm run agent:logout
```

不要把密码、token 或登录态文件发到聊天里。

## 最简单的运动输入

agent 可以先把输入写到仓库外或 `.artifacts/` 下的 JSON 文件。`.artifacts/` 已被 Git 忽略，适合放带心率等私人信息的原始数据。

```json
{
  "date": "2026-12-02",
  "title": "户外跑步",
  "activity": "outdoor_run",
  "duration_min": 62.4667,
  "distance_km": 10,
  "steps": 10904,
  "avg_step_rate_spm": 174,
  "source": "HUAWEI WATCH GT Runner",
  "source_started_at": "2026-12-02T19:30:00+08:00",
  "source_metrics": {
    "average_heart_rate_bpm": 174,
    "max_heart_rate_bpm": 188,
    "calories_kcal": 641
  },
  "note": "平均心率 174（最高 188）bpm，平均配速 6'15\"/km。"
}
```

先校验规范化结果，再写入账号：

```bash
npm run agent:workout -- --file .artifacts/agent-records/2026-12-02-outdoor-run.json --dry-run
npm run agent:workout -- --file .artifacts/agent-records/2026-12-02-outdoor-run.json
```

也可以直接传 JSON：

```bash
npm run agent:workout -- --json '{"date":"2026-12-02","activity":"outdoor_run","duration_min":30,"distance_km":5}'
```

## 完整记录

传入带 `exercises` 的 `workout_session` v2 对象时，脚本按原结构校验并写入。也可以用以下包装，方便 agent 区分数据类型：

```json
{
  "kind": "cat_newsroom_agent_record",
  "schema_version": 1,
  "module_key": "sport",
  "record_kind": "workout",
  "record": {
    "kind": "workout_session",
    "schema_version": 2,
    "date": "2026-12-02",
    "title": "户外跑步",
    "exercises": []
  }
}
```

未知但可 JSON 序列化的字段会随完整记录保留，例如运动手表提供的心率区间、恢复时间和分段。精简格式的扩展指标放在 `source_metrics` 中。

## 行为边界

- 写入是单条原子 upsert，冲突键与现有客户端一致，为 `(user_id, id)`。
- 同一天同一动作再次运行会覆盖同一 ID 的 agent 记录；需要保留两次训练时传入不同 `id`，或给 `source_started_at` 提供不同时间。
- 其他浏览器正在登录时，会通过现有 Realtime 链路收到变更；页面下次初始化也会全量校验收取。
- 当前 CLI 只开放运动模块。后续扩到日记、待办等模块时，应继续复用各自现有记录结构。

## Hanako 口述户外徒步

独立动作 ID 为 `outdoor_hike`，名称为「户外徒步」。只用这个 ID，不能改记为户外跑、越野跑、坡度快走或跑步机。以下为虚构输入，实际操作前先按下节要求确认公开视图已采用受限字段投影。

```json
{"intent":"completed","event":"demo-hike","date":"2025-01-02","source":"reported","activity":"outdoor_hike","primary":"report","devices":{"report":{"distance_km":8.4,"duration_gt_hours":3,"elevation_gain_approx_above_m":400}}}
```

- `distance_km` 按口述公里数记录。`duration_gt_hours` 表示耗时严格超过给定小时数，不能与确报的 `duration_seconds` 同传。`elevation_gain_approx_above_m` 表示累计爬升约为给定米数再多一点。三个值均为有限正数，未知的限定项省略，不推算时长、爬升或配速。
- 限定项仅适用于 `source=reported`、单来源 `devices.report`、`primary=report`。限定值保存在私有 `source_metrics` 及其中的 `report`，系统据此生成私有备注。只有时长下限时必须提供距离，精确分钟在预览中沿用会话 `0` 和组内空串表示未报，回读均为 `null`。
- 正式录入由 Hanako 使用本人账号完成。将日期、事件号和指标换为本次已确认值，先运行 `node scripts/hanako.mjs workouts 2025-01-02` 查重。把同一 JSON 分别通过标准输入交给 `node scripts/hanako.mjs preview` 和 `node scripts/hanako.mjs workout`，仅在 `status=preview` 且核对无误后执行后者。预览会读云端。仅 `saved` 或 `recovered` 且 `verified=true` 表示已写入，重复或冲突时停止并核对，不能换 ID 绕过。

再次执行同日 `workouts`，按返回 ID 核对 `sessions`。下例节选模拟回读字段。

```json
{"id":"agent-workout-2025-01-02-outdoor_hike","title":"户外徒步","duration_min":null,"source_metrics":{"report":{"distance_km":8.4,"duration_gt_hours":3,"elevation_gain_approx_above_m":400},"primary":"report","distance_km":8.4,"duration_gt_hours":3,"elevation_gain_approx_above_m":400},"note":"耗时超过 3 小时，累计爬升约 400 米多一点","exercises":[{"id":"outdoor_hike","name":"户外徒步","equipment":"有氧","note":"","sets":[{"duration_min":null,"distance_km":8.4,"rpe":null,"note":null}]}]}
```

## Hanako 力量记录与更正

实际写入前先确认已应用 `supabase/migrations/20261220000000_sport_feed_status.sql`。初始迁移和增量迁移都使用显式公开投影，避免旧入口原样透传记录。`sport_feed.data` 仅包含训练日期、训练日、完成状态、时长、动作 ID 和非敏感训练数值，并只在白名单命中时返回 `mood`。备注、来源指标、设备时间、重量、心率、其他心情和 `assistant_fill_status` 均不公开。

通过标准输入把同一份 JSON 先交给 `node scripts/hanako.mjs preview`，核对 `status=preview` 后再交给 `node scripts/hanako.mjs workout`。两者都需要本人登录。以下为虚构输入。

```json
{"intent":"completed","event":"demo-lift","date":"2025-01-02","source":"reported","training_day":"legs","exercises":[{"id":"leg_press","sets":[{"reps":8,"rep_basis":"total","load_basis":"unknown"}]}],"mood":"不错","assistant_fill_status":"pending"}
```

- 仅接受 `source=reported`，保存为 `hanako:reported`。新增和更正时长、状态时两个状态均为必填字符串，禁止输入原话或解释。
- 力量动作在 `id` 和动作库完整 `name` 中选填一项。腹直板上自重卷腹可填 `{"id":"ab_bench_crunch","sets":[{"reps":12,"rep_basis":"total","load_basis":"bodyweight"}]}`，或将 `id` 换为 `"name":"腹直板卷腹"`。每组一项，省略 `weight_kg`。仅说「卷腹机」时先确认是腹直板还是配重器械。
- `mood` 可选 `不错`、`还阔以`、`一般般`、`练爽了`、`起飞`、`突破`、`摸鱼`。
- `assistant_fill_status` 可选 `pending`（待补）、`filled`（已补）、`confirmed`（已确认）。
- 新增可省略 `duration_seconds`。更正时长和状态须同时提供正数秒数和两个状态。秒数保存在 `source_metrics.duration_seconds`，同步换算整数分钟，补齐时长时清除系统的“时长未报”提示。

更正前用 `node scripts/hanako.mjs workouts 2025-01-02` 获取同日原记录的 `id` 与 64 位小写十六进制 `version`，替换示例值。使用新事件号，保留原日期和来源，无需重传动作、组或训练日。遇到版本冲突先重新查询。

```json
{"intent":"correction","event":"demo-fix","date":"2025-01-02","source":"reported","correct":{"id":"agent-workout-2025-01-02-legs","version":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"},"duration_seconds":1895,"mood":"突破","assistant_fill_status":"confirmed"}
```

### 单独更正背日末项卷腹

仅用于本人已完成的 `hanako:reported` 背日五项训练。将第五项卷腹改为腹直板卷腹，两组各 15 次自重。使用单独的 `replace_exercise`，不得混传 `exercises`、时长、状态、重量或其他字段。原记录的训练 ID、日期、来源、前四项、时长、心情、填充状态、动作实例 ID 和动作备注保持不变。训练统计按更正后的组重新计算。

1. 用 `node scripts/hanako.mjs workouts 2025-01-02` 查询目标日期。按已确认的训练 ID 从 `sessions` 选中唯一目标，核对来源、日期及五项顺序。取同一条的 `id`、当前 `version` 和 `exercises[4].id`。后者是旧动作库 ID，填到 `expected_id`。`index` 从 0 起，必须为 4。旧动作名称须含「卷腹」，且不能已有 `ab_bench_crunch` 或重复动作。
2. 下例为离线模拟数据，`crunch` **只属于虚构样本**。真实旧 ID 未知，必须由 Hanako 现场查取，不能照抄或按名称推断。替换日期、训练 ID、版本、旧动作 ID，使用新事件号。

```json
{"intent":"correction","event":"demo-back-fix","date":"2025-01-02","source":"reported","correct":{"id":"agent-workout-2025-01-02-back","version":"3cafd1d7375af1807d35e8db0bf53cafc18cd302a734cb3d9c6408dc832e8ee5"},"replace_exercise":{"index":4,"expected_id":"crunch","id":"ab_bench_crunch","sets":[{"reps":15,"rep_basis":"total","load_basis":"bodyweight"},{"reps":15,"rep_basis":"total","load_basis":"bodyweight"}]}}
```

3. 将 JSON 通过标准输入传给 `node scripts/hanako.mjs preview`。确认 `status=preview`、`data.training_day=back`，前四项和训练信息不变，`data.exercises[4].exercise_id=ab_bench_crunch`，两组各 15 次且内部 `weight_kg=0`。预览会读云端，不写入。
4. 将同一份 JSON 通过标准输入传给 `node scripts/hanako.mjs workout`。用 `node scripts/hanako.mjs workouts 2025-01-02` 再查原 ID，核对新版本、前四项、训练信息和 `exercises[4].id`、组次。`saved` 或 `recovered` 应有 `verified=true`；`duplicate` 表示事件已生效，核对后不再写入。
5. 遇到冲突、`concurrent_change`、`unverified`、非零退出或回读不符，停止写入并重查。目标不明时先确认，禁止强制覆盖或改用新增。确需重新更正时，按最新版本和旧动作 ID 重新预览，变更输入须使用新事件号。
