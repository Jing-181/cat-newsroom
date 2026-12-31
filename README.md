# 猫屿 · Neko Isle

猫屿是一款个人生活工作台，把事项、运动和随记放在同一座互动小岛上。数据保存在浏览器里，可登录同一正式账号通过 Supabase 跨设备同步。

## 功能概览

- 首页按日期查看事项和训练。底栏直达事项、运动、随记和周报，桌面另有回顾。习惯、阅读、账本和收藏收在「所有空间 → 其他空间」，仍支持搜索和原链接。
- 左右拖动小岛，点指南针回正。轻点小猫让它跳起来，长按摸头，点风车吹一阵风，点小鸭看它们依次点头。键盘聚焦岛景后，可用左右键旋转，空格键摸猫。
- 首页调色板和小岛设置都能选择橘猫、奶牛猫、蓝灰猫、三花猫。鼠标悬停可试色，点击后保存在本机。默认头像跟随毛色，自定义头像保持原样。缺少 WebGL 2 时使用带地标的静态插画。
- 按 `⌘ K` 或 `Ctrl K` 搜索空间、记录和动作，按 `N` 打开快速记录。点头像进入小岛设置，切换昼夜、地标和动画，管理账号与备份。
- 「搜索小岛」下方可直接开玩。猫窝 2048 `/#/games` 支持滑动合成、撤销和续局。[猫屿空战](docs/arcade-plane-shooter.md) `/#/games/plane` 用鼠标或单指控制飞行，拆掉双炮台再打核心。[猫屿坦克](docs/arcade-tank.md) `/#/games/tank` 点地面行驶，点敌车集火，守住猫屋。游戏进度和成绩仅保存在本机。
- 点击顶栏播放按钮在后台计时，点击时间进入全屏专注。番茄钟支持暂停、继续、提前结束、刷新恢复和 5 分钟休息。
- 运动模块按胸、背、肩、腿、手臂、全身和有氧恢复日提供快捷动作。
- 每个动作可记录重量、次数、RPE、完成组、训练日期、训练时长和备注，支持补录历史训练。
- 训练历史支持查看完整动作与组次详情，也可原地修改日期、重量、次数和备注。
- H5 快捷动作使用弹窗集中选择，整张动作卡可点击添加；训练保存栏针对窄屏重新排版。
- 旧版运动目标继续兼容展示；新训练以 Session 形式保存和同步。
- 训练计划：本地规则引擎生成"2 轮 × 3 天推拉腿（PPL）"计划，点击计划日自动创建训练记录，保存后标记完成；渐进超负荷规则见 [生成原理](docs/workout-plan-generation-principles.md)。
- 「周报」入口为 `/#/weekly`，兼容旧书签 `/#/read?tab=weekly`。默认打开最新的「周一全览」，可按期翻阅、用目录跳转，切到「周运动复盘」时留在同一周。内容由 Hanako 周一任务写入私有表 `private_weekly_reports`，只对本人正式账号可见。
- 记录卡片支持标准、大图、引文三种样式；图片可上传到 Supabase Storage、粘贴外链，或使用内置默认配图。

## 产品与设计基线

- [产品基线（2026-09）](docs/product-baseline-2026-09.md)：使用反馈、代码事实和分批路线。
- [设计规范](docs/design-system.md)：主题 token、组件状态和双端规则。
- [设计演示页](docs/design-demo.html)：共享 CSS 的视觉回归入口，可直接在浏览器打开。
- [任务表](docs/任务表.md)：当前批次、原任务处理策略和后续队列。
- [前端架构迁移计划](docs/frontend-migration-plan.md)：Vue 组件化、服务层拆分、今日头版和运动计划的执行顺序。

## 本地运行

项目是静态页面，需要通过 HTTP 服务运行，避免直接打开文件时产生不同 Origin：

```bash
python3 -m http.server 8765
```

访问 `http://127.0.0.1:8765/`。默认入口 [index.html](index.html) 会根据当前视口和输入能力进入合适页面。


开发校验：

```bash
npm test
npm run check
npm run build
```

`npm test` 执行设备模式、番茄钟、训练模型和同步核心测试；`npm run check` 额外检查同步脚本语法。
`npm run dev:vue` 启动 Vue 开发服务。`npm run build` 把 `src/` 构建到 `dist/`。应用按模块分包，岛景引擎异步加载，资源文件名包含内容哈希。部署到 GitHub Pages 子路径后，旧书签仍可通过 `workbench-desktop.html` 和 `workbench-mobile.html` 跳转到统一入口 `index.html`。

## 端模式与数据互通

桌面左侧为岛景，右侧面板可独立滚动。屏幕宽度在 900px 及以下时改为上下布局，底栏常驻小岛、事项、运动、随记和周报，其他模块可在「全部」里找到。

当前模块由地址栏中的路由决定。桌面和移动布局共享同源的 `cat-newsroom-data-v2`。昵称和小岛外观偏好单独保存在当前浏览器的 `cat-newsroom-isle-v1`。

## 同步约束

同步层严格区分全量同步和原子同步：

| 入口 | 允许场景 | 行为 |
| --- | --- | --- |
| `runFullSync({ reason: "page_init" })` | 页面每次重新进入后的首次初始化 | 处理 outbox，再拉取 records/meta 并合并 |
| `runFullSync({ reason: "manual" })` | 用户点击“立即同步” | 处理 outbox，再执行一次全量冲突合并 |
| `syncRecord({ moduleKey, record })` | 新增或编辑一条记录 | 只 upsert 对应记录 |
| `syncDelete({ moduleKey, recordId })` | 删除一条记录 | 只写对应 tombstone |
| `syncMetaField({ field, value })` | 头像、番茄统计或趋势变化 | 只更新对应 meta 字段 |

普通业务操作、自动重试和 Realtime 事件不会触发全量回拉。失败操作保存在 `cat-newsroom-sync-outbox-v1`，恢复连接后只重试对应单项操作。完整训练 Session 作为一条 JSONB 记录原子 upsert。

同步指示器的异常状态不会阻止已登录账号发送新记录。写请求超过 15 秒会中止并保留在待发队列；联网时从 5 秒开始退避重试，间隔最多 60 秒。网络恢复、页面回到前台、从浏览器缓存恢复或会话恢复时，会尝试立即补发。短暂的初始化错误也会重试恢复有待发操作的本机账号；会话确实失效时保留队列，等待原账号重新登录。页面完全关闭或被系统挂起时无法继续发送，重新打开后继续。

补传时每个页面为当前账号同时发送最多三条独立的数据库行，同一行的编辑、删除与撤销按序发送。单条数据错误不挡其他行；连接故障则退避。初始化或手动同步时，记录和元数据并行读取，两个读取都成功后才合并。

### 本地备份与恢复

同步区提供“导出备份”和“导入备份”。备份是版本化 JSON 文件，包含当前浏览器的业务记录、头像和番茄统计；导入前会校验格式并确认覆盖本地数据。导入只修改当前浏览器的 `cat-newsroom-data-v2`，不会自动写入 Supabase，确认内容无误后再使用“立即同步”。同源的其他标签页会通过 `storage` 事件刷新本地视图。

## Supabase 配置

1. 创建 Supabase 项目。
2. 在 SQL Editor 执行 [supabase-schema.sql](supabase-schema.sql)。
3. 在 Authentication 中开启 Anonymous 认证。
4. 在 [supabase-sync.js](supabase-sync.js) 顶部配置 Project URL 和 Publishable key。

```js
const SUPABASE_CONFIG = {
  url: "https://xxxxx.supabase.co", // Supabase Project URL
  anonKey: "sb_publishable_...", // 仅使用 Publishable/anon key
  mediaBucket: "card-images", // 卡片图片公开读取桶
};
```

Publishable/anon key 可放在前端，并由 RLS 限制数据访问；不要把 `service_role` key 写入仓库或前端代码。

需要通过 agent 或脚本补运动记录时，见 [Agent 数据录入](docs/agent-data-entry.md)。首次登录只在终端隐藏输入密码，后续写入复用本机保存的刷新会话。

卡片图片上传使用 `card-images` Storage bucket。SQL 脚本会创建公开读取桶，并限制正式登录用户只能写入自己 `userId/模块/记录/文件名` 目录；匿名会话仍可使用默认配图，但不能上传图片。若线上提示 `Bucket not found`，请在 Supabase SQL Editor 执行 [修复迁移](supabase/migrations/20260907000000_repair_card_images_storage.sql)，或使用 `supabase db push` 部署迁移后再重试。

### AI 功能

每日一卡与训练计划仍由 Edge Function 生成，需执行数据库脚本后用 Supabase CLI 部署：

```bash
supabase link --project-ref <project-ref>
supabase db push
supabase functions deploy generate-daily-copy
supabase functions deploy generate-workout-plan
```

在 Edge Function Secrets 中配置 `AIXLUV_API_KEY`，可选配置 `AIXLUV_MODEL`。AI 密钥只存在服务端。

周报不由前端 Edge Function 生成：写入方是 Hanako 的周一任务，先把正式 Markdown 归档到私有 workspace 仓，再 upsert 到 `private_weekly_reports`。前端通过当前登录账号读取这张私有表，训练内容作为「周运动复盘」栏目展示。旧的 `training_reports_feed` 读取权限和独立训练周复盘入口均已停用。

## 本地天气审图

`npm run dev:local` 后，在首页底部展开「天气与插画」，点击「调试天气」打开悬浮面板。角色、天气、素材集按钮即时切换，更多设置支持温度、地点和复制复现链接。`?mock=weather` 仅开发服务有效，模拟不调用天气/定位服务、不写正式角色偏好。生产构建忽略 mock、weatherPreview、weatherSet 等调试参数，不展示入口或面板。

天气正式素材保留现有六种场景，多云采用已确认 B 半身图；其余 B 图仅供候选审图，状态见 `src/assets/weather-pilot/candidates.json`。统一派生脚本为 `scripts/build-weather-art.py`、`scripts/build-weather-pilot.py`，原始资料库文件不修改。`.artifacts/` 的截图和临时验证日志不提交。

## 部署

将仓库完整部署到 GitHub Pages，并让站点默认打开根目录的 `index.html`。仓库已内置 `.github/workflows/deploy.yml`：推送 `main` 后自动 `npm run build` 并把 `dist/` 发布到 Pages 根路径，因此直接访问 `https://jing-181.github.io/cat-newsroom/` 即可看到完整页面（无需 `/dist/` 后缀）。需在仓库 Settings → Pages 把构建来源设为「GitHub Actions」一次。`workbench-desktop.html` 和 `workbench-mobile.html` 为旧版退役入口，访问会自动跳转到 `index.html` 最新版。

## 项目结构

| 路径 | 说明 |
| --- | --- |
| `index.html` | 统一入口和端模式解析 |
| `workbench-desktop.html` | 桌面端页面与 DOM 适配 |
| `workbench-mobile.html` | 移动端页面与 DOM 适配 |
| `src/` | Vue 组件迁移入口：`index.html` + `main.js` + `App.vue` + `modules/*` 独立组件 + `lib/*` 共享层 |
| `scripts/` | 构建辅助脚本（拷贝 supabase-sync 等） |
| `js/device-mode.js` | 自动识别、模式偏好和模块恢复 |
| `js/pomodoro.js` | 番茄钟状态机与全页面专注层 |
| `js/workout-catalog.js` | 训练日与动作目录 |
| `js/workout.js` | 训练 Session 模型与统计 |
| `js/workout-ui.js` | 两端共享的训练状态、事件和原子保存控制器 |
| `js/workout-view.js` | 训练编辑器、历史卡片与详情弹窗视图 |
| `css/workout-ui.css` | 训练模块两端响应式样式与轻量动效 |
| `js/workbench-core.js` | 本地记录和元数据保存入口 |
| `js/data-backup.js` | 本地数据备份快照、校验、导入和导出 |
| `js/record-media.js` | 记录默认配图、图片 URL 回退和图库选择 |
| `js/sync-core.js` | 全量合并、Realtime 应用和 outbox 去重 |
| `supabase-sync.js` | Supabase 认证、原子同步和手动/初始化全量同步 |
| `supabase/functions/generate-daily-copy/` | 每日一卡 Edge Function |
| `supabase/functions/generate-workout-plan/` | 训练计划 Edge Function |
| `supabase/migrations/20260901000000_card_images_storage.sql` | 卡片图片 Storage bucket 与 RLS 策略 |
| `supabase/migrations/20260907000000_repair_card_images_storage.sql` | 修复线上缺失的卡片图片 bucket 与 RLS 策略 |
| `tests/` | Node 核心逻辑测试 |
| `docs/implementation-plan-v3.md` | V3 需求、架构和验收依据 |

## 数据安全

- `workbench_records` 按记录存储各模块 JSONB 数据，训练 Session 也是其中一条记录。
- `workbench_meta` 存储头像、番茄统计和趋势数据；番茄运行倒计时只保存在本机。
- `weekly_reports` 保留旧的 AI 生活报历史数据（前端与生成函数已下线，不再写入）。
- `private_weekly_reports` 存私人周报（`kind` 区分 `monday-brief` 和 `fitness-review`，`payload` 只保留训练展示字段）；RLS 只允许本人正式账号读取和写入。
- `card-images` 公开读取图片文件；写入、替换和删除均按用户目录隔离，并要求正式账号。
- 所有表使用 RLS 按 `auth.uid()` 隔离，匿名用户也拥有独立用户 ID。
