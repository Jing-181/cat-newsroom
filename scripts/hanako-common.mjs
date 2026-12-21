import { createHash, randomUUID } from 'node:crypto';
import { linkSync, lstatSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export function check(condition, code = 'invalid_input') {
  if (!condition) throw Object.assign(new Error(code), { reason: code });
}

export function fields(value, allowed) {
  check(value && typeof value === 'object' && !Array.isArray(value));
  check(Object.keys(value).every(key => allowed.includes(key)), 'unexpected_field');
}

export function day(value) {
  check(typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value)
    && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().startsWith(value), 'invalid_date');
  return value;
}

export function shanghai(time = Date.now()) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(time);
}

export function digest(value) {
  // JSONB 会重排对象键，数组顺序仍有意义。
  const json = JSON.stringify(value, (_, item) => item && typeof item === 'object' && !Array.isArray(item)
    ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]])) : item);
  return createHash('sha256').update(json).digest('hex');
}

export function privateDir(parent, name) {
  const dir = join(parent, name);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const info = lstatSync(dir);
  check(info.isDirectory() && info.uid === process.getuid() && !(info.mode & 0o077), 'unsafe_directory');
  return dir;
}

export function load(file) {
  const info = lstatSync(file);
  check(info.isFile() && info.uid === process.getuid() && !(info.mode & 0o077), 'unsafe_file');
  return JSON.parse(readFileSync(file, 'utf8'));
}

// 同目录写完再独占链接。撞名或中断不会覆盖已存在的事件。
export function saveOnce(file, value) {
  const temp = `${file}.${randomUUID()}.tmp`;
  writeFileSync(temp, JSON.stringify(value) + '\n', { flag: 'wx', mode: 0o600, flush: true });
  try {
    linkSync(temp, file);
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    check(digest(load(file)) === digest(value), 'concurrent_change');
  } finally {
    unlinkSync(temp);
  }
}
