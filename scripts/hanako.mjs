import { fileURLToPath } from 'node:url';
import { lstatSync, mkdirSync } from 'node:fs';
import { check, privateDir, shanghai } from './hanako-common.mjs';
import { account, prepare, review, sync } from './hanako-workout.mjs';
import { dailyMeals, recordMeal } from './hanako-meals.mjs';
import { applyStory, propose } from './hanako-story.mjs';

// 个人志与猫屿现在是同级独立仓。
const project = fileURLToPath(new URL('../../portfolio/', import.meta.url));
const commands = ['workouts', 'preview', 'workout', 'meal', 'meals', 'propose', 'apply'];

function storage() {
  const parent = fileURLToPath(new URL('../.artifacts', import.meta.url));
  mkdirSync(parent, { recursive: true, mode: 0o700 });
  check(lstatSync(parent).isDirectory(), 'unsafe_directory');
  return privateDir(parent, 'hanako');
}

async function main([command, ...args]) {
  if (!command || command === 'help') return { status: 'help', commands, guide: 'docs/hanako/SKILL.md' };
  check(commands.includes(command), 'unknown_command');
  if (command === 'workouts') {
    check(args.length <= 2);
    return review(await account(), args[0] ?? shanghai(), args[1]);
  }
  if (command === 'meals') {
    check(args.length <= 1);
    return dailyMeals(storage(), args[0] ?? shanghai());
  }
  // 只从 stdin 接收结构化 JSON，避免原值出现在进程参数里。
  check(!args.length && !process.stdin.isTTY, 'stdin_required');
  process.stdin.setEncoding('utf8');
  let text = '';
  for await (const chunk of process.stdin) {
    text += chunk;
    check(text.length <= 256 * 1024, 'input_too_large');
  }
  let input;
  try { input = JSON.parse(text); } catch { check(false, 'invalid_json'); }
  if (command === 'meal') return recordMeal(storage(), input);
  if (command === 'propose') return propose(storage(), project, input);
  if (command === 'apply') return applyStory(storage(), project, input);
  if (['plan', 'question', 'forward', 'handoff', 'uncertain'].includes(input?.intent)) {
    return { status: 'skipped', reason: input.intent, written: false };
  }
  prepare(input);
  const cloud = await account();
  return sync(input, cloud, command === 'preview' ? null : storage(), command === 'preview');
}

main(process.argv.slice(2)).then(result => {
  console.log(JSON.stringify(result));
  if (result.status === 'conflict') process.exitCode = 2;
}).catch(error => {
  // 不回显会话、请求体、构建日志或文件内容。
  const reason = error.reason || 'operation_failed';
  const status = /conflict|collision|deleted|concurrent|changed|exists/.test(reason) ? 'conflict' : 'error';
  console.log(JSON.stringify({ status, reason, verified: false }));
  process.exitCode = 2;
});
