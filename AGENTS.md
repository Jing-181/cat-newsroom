# 猫屿 · Neko Isle（cat-newsroom）

给 Jing 和 AI 助手看的项目地图。动手之前先读完这一页。
这是 Jing 的**私人生活工作台**。工作项目在 `/Users/hugecore/project`，两个工作区独立维护。

## 这是什么

猫屿（Neko Isle）有十个模块，包括首页、洞察周报、事项、习惯、阅读、训练场、账本、随记、收藏和设置，另有生活时间线聚合页与运动图鉴。

周报归档放在阅读屋的「周报」入口，包含「周一全览」和其中的「周运动复盘」两个栏目。数据由 Hanako 的周一任务写入私有表 `private_weekly_reports`，前端只读取本人正式账号的数据，不在浏览器里生成，也不保留独立的训练周复盘入口。
只有 Jing 一个用户。数据存浏览器 localStorage，可选经 Supabase 跨设备同步。

## 跑起来

```bash
npm install
npm run dev:start   # 启动 dev server（默认 5176，绑 0.0.0.0）：nohup 后台跑，日志 .dev-server.log，关掉终端不会被杀
                    # 启动时会打印本机地址和局域网地址（同 WiFi 的手机直接开）
npm run dev:local   # 同上，但只绑 127.0.0.1，局域网访问不了
npm run dev:restart # 重启（改完脚本或换 host 时用）
npm run dev:status  # 看是否在跑 + 本机/局域网地址 + 日志末尾
npm run dev:stop    # 停掉（PID 存在 .dev-server.pid）
npm run dev:vue     # 前台跑（调试用，同样绑 0.0.0.0），终端一关就结束
npm test            # node --test tests/*.test.js
npm run check       # 语法检查（supabase-sync.js）+ 全部测试
npm run build       # 产出 dist/（含 prebuild 拷贝步骤）
```

推送 main 时 CI（`.github/workflows/deploy.yml`）会依次跑 `npm run check` 与 `npm run build`，**任一失败就不会部署**——所以「本地跑通了」这件事现在有机械兜底。

端口被占或想换端口：`sh scripts/dev-server.sh start 5180`。脚本用的是 `--strictPort`，端口被占会直接报错，不会偷偷换端口。
第三参数是 host：`sh scripts/dev-server.sh start 5176 127.0.0.1` 只给本机。

局域网地址由脚本自己探（默认路由所在网卡优先，再兜底 en0–en3，跳过 169.254 自分配），不用手查 IP。
Vite 6 的 host 校验允许 IP 字面量，所以手机用 `http://192.168.x.x:5176/` 能直接开；用机器名（`xxx.local`）访问会被拦，不用试。

改视觉必须看 `docs/design-demo.html` 和 `docs/design-system.md`。

## 架构一览

| 层 | 位置 | 说明 |
| --- | --- | --- |
| 统一入口 | `index.html` → `src/` | Vue 3 + Vite，root 指向 `src` |
| 视图 | `src/modules/<key>/<Name>View.vue` | 12 个模块路由；打卡、阅读、记账、收藏复用 `src/components/ModuleView.vue`，首页、事项、日记、时间线有独立模板 |
| 生活捕获与回看 | `src/components/QuickCapture.vue`、`src/lib/life-feed.js` | 首页快速写日记/事项；时间线只读聚合日记、收藏、已完成训练，不新增同步模块 |
| 助手编辑部 | `src/components/AssistantCrew.vue`、`AssistantPortrait.vue`、`src/lib/assistants.js` | 三位助手的角色卡、模块入口和短表情动画；素材与来源在 `src/assets/assistants/`，播放复用 motion 时间层 |
| 领域库 | `src/lib/*.js` | 全部业务领域模块：config / store / record-view / training-review / editor / icons / utils，以及从 `js/` 迁过来的弹窗、设备模式、备份、toast、记录列表与配图、番茄钟界面、训练家族（catalog / workout / plan / view / ui）。数据读写统一走 `store.js`（`getData` / `persist` / `remove` / `saveMetaField`），视图不再自己碰数据键。动作动画在 `src/lib/motion/`（core / clips / player / svg-skin），规则见 `docs/motion-system.md` |
| 共享运行时 | `js/*.js` | 只剩三个同步层经典脚本（`sync-core` / `api-client` / `sync-hooks`），挂到 `window`，由 `src/main.js` 副作用导入。其余模块已全部迁到 `src/lib/` 的 ESM 且**不再挂全局垫片**：消费者一律直接 `import`，与经典脚本之间只剩 `window.CONFIG` / `window.data` / `window.store` / `window.updateAuthUI` / `window.DemoData` 这几个明确契约，见 `docs/refactor-plan-2026-10.md` |
| 共享样式 | `css/*.css`（theme / components / workout-ui / app-dialog / record-media） | 全局 token 与组件 |
| 桌面布局样式 | `src/desktop.css`、`src/responsive.css` | 由 `src/styles.css` @import |
| 构建副本 | `src/public/` | **自动生成，不要手改** |

关键点：部分 Vue 组件仍用 `innerHTML` 渲染 HTML 字符串（`record-view.js`、各 module 的 JS 里）；首页表单和时间线使用 Vue 模板。样式主要在全局 CSS，不在 SFC 的 `<style scoped>` 里；首页与时间线样式在 `css/life-home.css`。

`src/lib/package.json` 里只有 `{"type":"module"}`，作用是把 `src/lib` 划成 ES 模块作用域：这些文件本来就全是 ESM 语法，`tests/` 会直接 `import` 它们，少了这个标记 Node 会按 CommonJS 解析并报 `Cannot use import statement outside a module`。Vite 打包不依赖它。

### 模块 → 视图

`home` `insight` `todo` `checkin` `read` `sport`(workout) `money` `note` `hot` `settings`
模块定义（图标、配色、seed 数据、字段）都在 `src/lib/config.js` 的 `CONFIG.modules`。
附加路由：`timeline`（`/timeline`）、`exerciseAtlas`（`/exercises/:exerciseId?`）。图鉴入口在运动页。

## 构建副本的坑

`scripts/copy-supabase-sync.mjs` 在 `predev:vue` / `prebuild` 时把运行时按 URL 加载的文件拷进
`src/public/`：`supabase-sync.js` → `js/supabase-sync.js`、`js/sync-hooks.js`、`workbench-desktop.html`、
`workbench-mobile.html`、`favicon.svg`、`favicon.png`、`apple-touch-icon.png` 和 `assets/`。
再由 Vite 原样输出到 `dist/`。

应用自己的 `css/` 与 `js/` 由 Vite 直接从源码树取（`src/styles.css` @import、`src/main.js` 副作用 import），
**不再往里拷副本**——之前源文件与副本并存，出现过“改了根文件、页面读的却是旧副本”的坑。

- 改样式/脚本请改根目录的 `css/`、`src/lib/`、`src/*.css`（`js/` 下只剩同步层三个脚本）。
- **绝不直接改 `src/public/` 里的东西**，下次构建会被覆盖。站点图标请改仓库根目录的源文件。
- `workbench-desktop.html` / `workbench-mobile.html` 已退役，只剩跳转壳；真实设备切换由 `src/responsive.css` 的 820px 断点完成。

## 数据与同步

- localStorage 键：`cat-newsroom-data-v2`（`CONFIG.storageKey`）。**不要改这个键名**，会丢用户数据。
- **演示数据隔离**：`load()` 造样板记录时给每条打 `__seed: true`（`src/lib/demo-data.js`）。同步层不看标识本身，而是拿「记录内容与 `CONFIG` 样板模板逐字段比对（忽略 `__seed` / `updated_at`）」来判是不是演示数据：完全一致的不上云，用户新增或改过的记录内容不同，照常同步（`syncRecord`、`queueLocalAccountMigration`、outbox 三处都设了卡）。上云副本会去掉 `__seed`。经典脚本读守卫走 `window.DemoData` 桥。
- 已经混进账号的样板数据用 `purgeDemoRecords({ commit: true })` 清（浏览器控制台 `await purgeDemoRecords()` 先盘点），只删内容与样板完全一致的行，用户改过的不会命中。
- 同步：`supabase-sync.js` 负责认证与记录同步；AI 相关的 Edge Function 只剩 `generate-daily-copy` 与 `generate-workout-plan`；`src/main.js` 里把 `onSyncReady` / `onRemoteUpdate` 桥接到 `src/lib/store.js`。
- 版本号：`src/lib/config.js` 的 `CONFIG.APP_VERSION`，发布新功能时手动 bump。

## Agent 数据录入

需要不经过页面直接补录运动时，先运行 `npm run agent:help` 查看命令。首次登录用 `npm run agent:login -- --email <账号>` 在终端隐藏输入密码，会话保存到 `~/.config/cat-newsroom/agent-session.json`；不要把密码或 token 发到聊天、写进代码或提交仓库。

`npm run agent:workout` 接受精简运动 JSON 或完整 `workout_session` v2，复用现有 Supabase 账号、`workbench_records` 和同步协议。输入格式、登录态与行为边界见 `docs/agent-data-entry.md`，心率等私人原始数据放在 Git 忽略的 `.artifacts/` 下。

## 硬约束（改代码前先确认没踩线）

来自 `docs/任务表.md` 的执行约束：

- 不改本地数据键、不改 `workout_session` 数据模型、不改同步协议。
- 复杂 Todo、打卡奖励、社交、AI 聊天**不进近期排期**。
- 共享颜色/字体/状态语义两端一致，桌面与移动只在布局尺寸和导航形态上覆盖。
- 新 token 必须先说明用途，不为单个页面造相似 token。

## 视觉规范

设计系统正本：`docs/design-system.md`；实物样例：`docs/design-demo.html`。
token 在 `css/theme.css`：颜色（`--page-bg` `--surface-*` `--text*` `--accent` `--module-1..5` `--danger`）、深色卡专用（`--ink-*`：暖棕渐变底加米色文字与分隔线，番茄钟、时钟卡、概览侧栏共用）、字体（`--font` 报刊衬线 / `--font-sans` 控件）、圆角（`--radius-control|tile|card|sheet|pill`）、阴影（`--shadow-card` / `--shadow-hover` / `--shadow-overlay`）、动效（`--dur-fast` / `--dur-base` / `--ease-out`）。

形状与层级约定：

- 圆角：控件 10px，卡面统一 12px（`--radius-tile` 与 `--radius-card` 同值），弹窗/大抽屉 20px，胶囊 999px。新样式只用 token，不写一次性字面量。
- 阴影：默认 `--shadow-card`；浮层/弹窗/Toast 用 `--shadow-overlay`；hover 用 `--shadow-hover`。
- hover **只**增强边框或底色，不做位移抬升（`translateY`）；active 才允许轻微位移。
- 层级靠字号与字重区分，正文 14px，标题 700，超大数字/刊头才用 800。

动效分两层，不要混：

- **界面反馈**（hover、focus、弹窗淡入、列表入场）走 CSS transition，只用 `--dur-fast` / `--dur-base` / `--ease-out`。
- **有角色的动作**（训练小人这类会自己演一段的线条图形）走 `src/lib/motion/`，规则见 `docs/motion-system.md`。不要在组件里自己起 rAF，也不要把动作节奏写成 CSS keyframes。

## 文档索引

- `docs/任务表.md` — 当前排期与执行约束（最该先看）
- `docs/agent-data-entry.md` — agent 直接补录运动、登录态与 CLI 用法
- `docs/home-life-batch-2026-11.md` — 首页减负、随手记与生活时间线的实现边界和验收
- `docs/design-system.md` — 视觉规范正本（颜色 / 字体 / 圆角 / 阴影 / 动效 token）
- `docs/motion-system.md` — 动作动画系统（分层、姿势契约、加动作与换项目的步骤）；实物入口 `/preview/motion.html`
- `docs/设计系统` → `docs/design-system.md`
- `docs/design-review-prompts.md` — 设计审查提示词手册（八条，各配一个本仓库的真实示例）
- `docs/design-review-2026-10.md` — 审美与代码细节审查
- `docs/refactor-plan-2026-10.md` — 业务代码整理方案（现状 / 目标结构 / 四阶段 / 不碰清单）
- `docs/开发经验.md`、`docs/development-guidelines.md` — 约定与历史
- `docs/frontend-migration-plan.md`、`docs/implementation-plan-v3.md` — 迁移/演进记录
