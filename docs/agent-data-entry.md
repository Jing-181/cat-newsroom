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

## Hanako 力量记录与更正

实际写入前先确认已应用 `supabase/migrations/20261220000000_sport_feed_status.sql`。初始迁移和增量迁移都使用显式公开投影，避免旧入口原样透传记录。`sport_feed.data` 仅包含训练日期、训练日、完成状态、时长、动作 ID 和非敏感训练数值，并只在白名单命中时返回 `mood`。备注、来源指标、设备时间、重量、心率、其他心情和 `assistant_fill_status` 均不公开。

通过标准输入把同一份 JSON 先交给 `node scripts/hanako.mjs preview`，核对 `status=preview` 后再交给 `node scripts/hanako.mjs workout`。两者都需要本人登录。以下为虚构输入。

```json
{"intent":"completed","event":"demo-lift","date":"2025-01-02","source":"reported","training_day":"legs","exercises":[{"id":"leg_press","sets":[{"reps":8,"rep_basis":"total","load_basis":"unknown"}]}],"mood":"不错","assistant_fill_status":"pending"}
```

- 仅接受 `source=reported`，保存为 `hanako:reported`。两个状态均为必填字符串，禁止输入原话或解释。
- `mood` 可选 `不错`、`还阔以`、`一般般`、`练爽了`、`起飞`、`突破`、`摸鱼`。
- `assistant_fill_status` 可选 `pending`（待补）、`filled`（已补）、`confirmed`（已确认）。
- 新增可省略 `duration_seconds`。更正时须同时提供正数秒数和两个状态。秒数保存在 `source_metrics.duration_seconds`，同步换算整数分钟，补齐时长时清除系统的“时长未报”提示。

更正前用 `node scripts/hanako.mjs workouts 2025-01-02` 获取同日原记录的 `id` 与 64 位小写十六进制 `version`，替换示例值。使用新事件号，保留原日期和来源，无需重传动作、组或训练日。遇到版本冲突先重新查询。

```json
{"intent":"correction","event":"demo-fix","date":"2025-01-02","source":"reported","correct":{"id":"agent-workout-2025-01-02-legs","version":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"},"duration_seconds":1895,"mood":"突破","assistant_fill_status":"confirmed"}
```
