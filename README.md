# 猫咪生活报

复古报刊风格的个人生活工作台，提供桌面版和移动版布局，并通过 Supabase 在同一正式账号下同步数据。

## 功能概览

- 统一入口自动识别桌面或移动布局，也可手动选择 `自动 / 桌面 / 移动`；偏好保存在当前浏览器。
- 切换布局时保留当前业务模块，同源页面共享一份本地数据。
- 番茄钟启动后进入全页面专注模式，支持暂停、继续、提前结束、刷新恢复和 5 分钟休息。
- 运动模块按胸、背、肩、腿、手臂、全身和有氧恢复日提供快捷动作。
- 每个动作可记录重量、次数、RPE、完成组、训练日期、训练时长和备注，支持补录历史训练。
- 训练历史支持查看完整动作与组次详情，也可原地修改日期、重量、次数和备注。
- H5 快捷动作使用弹窗集中选择，整张动作卡可点击添加；训练保存栏针对窄屏重新排版。
- 旧版运动目标继续兼容展示；新训练以 Session 形式保存和同步。
- 训练计划：本地规则引擎生成"2 轮 × 3 天推拉腿（PPL）"计划，点击计划日自动创建训练记录，保存后标记完成；渐进超负荷规则见 [生成原理](docs/workout-plan-generation-principles.md)。
- 训练周复盘从云端只读视图 `training_reports_feed` 读取（每周一 07:30 由定时任务写入），前端只渲染、不生成；支持往期切换与导出 Markdown。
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
`npm run dev:vue` 启动 Vue 组件入口（`src/`）开发服务；`npm run build` 构建 `src/` 为 `dist/`，每个业务模块独立压缩 chunk，文件名带内容 hash（部署后强制浏览器拉取新样式，规避 Pages 缓存导致旧样式残留），部署到子路径时访问地址不变。桌面端全部 7 个业务模块已组件化（首页/洞察/待办/打卡/阅读/运动/记账/日记/收藏），构建后的 `dist/index.html` 即为完整页面；旧的 `workbench-desktop.html` / `workbench-mobile.html` 已退役，仅保留自动跳转到 `index.html`，旧书签访问时直接进入最新版。

## 端模式与数据互通

端模式已从「两个 HTML + 设备跳转」改为**同一页面的响应式样式切换**（Vue 入口）：≤820px 自动变为移动外壳（顶栏 + 底部导航 + 侧栏抽屉），PC 保持侧栏布局；`DeviceMode` 的页面跳转与设备切换器已废弃。

当前模块保存在 `cat-newsroom-last-view-v1`，切换后会恢复该模块。桌面版和移动版共享 `cat-newsroom-data-v2`；不同浏览器或物理设备需登录同一正式账号后通过 Supabase 互通。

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

训练周复盘不再由前端 Edge Function 生成：写入方是 Hana 的定时任务（每周一 07:30），结果 upsert 到 `training_reports`，前端通过只读视图 `training_reports_feed` 读取。旧的 `generate-weekly-report` 已下线。

## 本地天气审图

`npm run dev:local` 后，首页右下角「调试天气」打开悬浮面板，可收起重开；手机避开底部导航。角色、天气、素材集按钮即时切换，更多设置支持温度、地点和复制复现链接。`?mock=weather` 仅开发服务有效，模拟不调用天气/定位服务、不写正式角色偏好。生产构建忽略 mock、weatherPreview、weatherSet 等调试参数，不展示入口或面板。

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
- `training_reports` 存训练周复盘（`payload` 结构化结果 + `markdown` 归档原文），`training_reports_feed` 是对 anon 开放的只读视图。
- `card-images` 公开读取图片文件；写入、替换和删除均按用户目录隔离，并要求正式账号。
- 所有表使用 RLS 按 `auth.uid()` 隔离，匿名用户也拥有独立用户 ID。
