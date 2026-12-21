// Agent 数据录入 CLI：登录一次后直接写 Supabase，全程不操作页面。
import { chmod, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { normalizeAgentWorkout, workoutSummary } from "../src/lib/agent-workout.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SESSION_FILE = process.env.CATNEWS_AGENT_SESSION_FILE
  || join(homedir(), ".config", "cat-newsroom", "agent-session.json");
const REQUEST_TIMEOUT = 20000;

function usage() {
  console.log(`Cat Newsroom Agent

  npm run agent:login -- --email you@example.com
  npm run agent:status
  npm run agent:logout
  npm run agent:workout -- --file path/to/workout.json [--dry-run]
  npm run agent:workout -- --json '{"date":"..."}' [--dry-run]

密码只在 login 时交给 Supabase，不写磁盘。登录态保存到
${SESSION_FILE} (0600)。`);
}

function parseArgs(argv) {
  const args = { _: [] };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith("--")) {
      args._.push(token);
      continue;
    }
    const key = token.slice(2);
    if (key === "dry-run" || key === "help") {
      args[key] = true;
      continue;
    }
    const value = argv[index + 1];
    if (value == null || value.startsWith("--")) throw new Error(`参数 --${key} 缺少值`);
    args[key] = value;
    index += 1;
  }
  return args;
}

async function supabaseConfig() {
  const source = await readFile(join(ROOT, "supabase-sync.js"), "utf8");
  const url = source.match(/\burl:\s*"([^"]+)"/)?.[1];
  const anonKey = source.match(/\banonKey:\s*"([^"]+)"/)?.[1];
  if (!url || !anonKey) throw new Error("无法从 supabase-sync.js 读取 Supabase 配置");
  return { url, anonKey };
}

async function request(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    const text = await response.text();
    let body = null;
    try { body = text ? JSON.parse(text) : null; } catch { body = text; }
    if (!response.ok) {
      const message = body?.msg || body?.message || body?.error_description || body?.error || text || `HTTP ${response.status}`;
      throw new Error(`Supabase 请求失败 (${response.status}): ${message}`);
    }
    return body;
  } catch (error) {
    if (error?.name === "AbortError") throw new Error("Supabase 请求超时");
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function readSession() {
  try {
    return JSON.parse(await readFile(SESSION_FILE, "utf8"));
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    throw new Error(`登录态文件无法读取: ${error.message}`);
  }
}

async function writeSession(session) {
  await mkdir(dirname(SESSION_FILE), { recursive: true, mode: 0o700 });
  const temporary = `${SESSION_FILE}.tmp`;
  await writeFile(temporary, `${JSON.stringify(session, null, 2)}\n`, { mode: 0o600 });
  await chmod(temporary, 0o600);
  await rename(temporary, SESSION_FILE);
}

function sessionFromAuth(payload, email) {
  return {
    access_token: payload.access_token,
    refresh_token: payload.refresh_token,
    expires_at: payload.expires_at || Math.floor(Date.now() / 1000) + Number(payload.expires_in || 3600),
    user: { id: payload.user?.id, email: payload.user?.email || email || "" },
  };
}

async function passwordLogin(email, password) {
  const config = await supabaseConfig();
  const payload = await request(`${config.url}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: config.anonKey, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const session = sessionFromAuth(payload, email);
  if (!session.access_token || !session.refresh_token || !session.user.id) throw new Error("Supabase 未返回完整登录态");
  await writeSession(session);
  return session;
}

async function refreshSession(session) {
  const config = await supabaseConfig();
  const payload = await request(`${config.url}/auth/v1/token?grant_type=refresh_token`, {
    method: "POST",
    headers: { apikey: config.anonKey, "Content-Type": "application/json" },
    body: JSON.stringify({ refresh_token: session.refresh_token }),
  });
  const refreshed = sessionFromAuth(payload, session.user?.email);
  await writeSession(refreshed);
  return refreshed;
}

async function activeSession() {
  let session = await readSession();
  if (!session?.access_token || !session?.refresh_token) throw new Error("尚未登录，请先运行 npm run agent:login");
  if (Number(session.expires_at || 0) <= Math.floor(Date.now() / 1000) + 60) session = await refreshSession(session);
  return session;
}

async function promptHidden(label) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error("请先运行 npm run agent:login，在终端中交互输入密码");
  process.stdout.write(label);
  process.stdin.setRawMode(true);
  process.stdin.resume();
  process.stdin.setEncoding("utf8");
  return new Promise((resolve, reject) => {
    let value = "";
    const done = (error) => {
      process.stdin.off("data", onData);
      process.stdin.setRawMode(false);
      process.stdin.pause();
      process.stdout.write("\n");
      if (error) reject(error);
      else resolve(value);
    };
    const onData = chunk => {
      for (const char of chunk) {
        if (char === "\u0003") return done(new Error("已取消登录"));
        if (char === "\r" || char === "\n") return done();
        if (char === "\u007f" || char === "\b") {
          if (value) {
            value = value.slice(0, -1);
            process.stdout.write("\b \b");
          }
          continue;
        }
        if (char >= " ") {
          value += char;
          process.stdout.write("*");
        }
      }
    };
    process.stdin.on("data", onData);
  });
}

async function readInput(args) {
  if (args.file) {
    if (args.file === "-") return JSON.parse(await new Promise((resolve, reject) => {
      let text = "";
      process.stdin.setEncoding("utf8");
      process.stdin.on("data", chunk => { text += chunk; });
      process.stdin.on("end", () => resolve(text));
      process.stdin.on("error", reject);
    }));
    return JSON.parse(await readFile(args.file, "utf8"));
  }
  if (args.json) return JSON.parse(args.json);
  throw new Error("请用 --file 或 --json 提供运动记录");
}

async function login(args) {
  const email = args.email || process.env.CATNEWS_AGENT_EMAIL;
  if (!email) throw new Error("请用 --email 提供登录邮箱/用户名");
  const password = await promptHidden("密码（不会回显）: ");
  if (!password) throw new Error("密码不能为空");
  const session = await passwordLogin(email, password);
  console.log(`已登录 ${session.user.email || email} (${session.user.id})`);
}

async function status() {
  const session = await activeSession();
  console.log(`已登录 ${session.user.email || "(无邮箱)"} (${session.user.id})`);
  console.log(`登录态文件: ${SESSION_FILE}`);
}

async function logout() {
  await rm(SESSION_FILE, { force: true });
  console.log("已删除本机 agent 登录态");
}

async function saveWorkout(args) {
  const input = await readInput(args);
  const record = normalizeAgentWorkout(input);
  const summary = workoutSummary(record);
  if (args["dry-run"]) {
    console.log(JSON.stringify(summary, null, 2));
    return;
  }

  let session = await activeSession();
  const config = await supabaseConfig();
  const row = {
    id: String(record.id),
    user_id: session.user.id,
    module_key: "sport",
    data: record,
    updated_at: record.updated_at,
    deleted_at: null,
  };
  const send = () => request(`${config.url}/rest/v1/workbench_records?on_conflict=user_id,id`, {
    method: "POST",
    headers: {
      apikey: config.anonKey,
      Authorization: `Bearer ${session.access_token}`,
      "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates,return=representation",
    },
    body: JSON.stringify(row),
  });
  try {
    await send();
  } catch (error) {
    // 过期 token 可能尚未到本地时间阈值，刷新一次后重试。
    if (!/\(401\)|JWT|token/i.test(error.message)) throw error;
    session = await refreshSession(session);
    await send();
  }
  console.log(`已写入 ${summary.date} ${summary.title}`);
  console.log(JSON.stringify(summary, null, 2));
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  const args = parseArgs(rest);
  if (!command || command === "help" || args.help) return usage();
  if (command === "login") return login(args);
  if (command === "status") return status();
  if (command === "logout") return logout();
  if (command === "workout") return saveWorkout(args);
  throw new Error(`未知命令: ${command}`);
}

// 供本机助手复用同一套会话续期与项目配置，导入时不执行命令。
export { activeSession, supabaseConfig, request, refreshSession };

if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch(error => {
  console.error(`错误: ${error.message}`);
  process.exitCode = 1;
});
