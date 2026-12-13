import test from 'node:test';
import assert from 'node:assert/strict';
import { taskDate, dailyTasks } from '../src/lib/life-feed.js';
import { trainingWeek, spaceSummary } from '../src/lib/isle.js';
import { miniArt, sticker } from '../src/lib/isle-art.js';
import Workout from '../src/lib/workout.js';

test('导航、菜单和随记插画各自引用安全的渐变标识', () => {
  const artwork = [sticker('sport', 'menu'), sticker('sport', 'dock'), miniArt('blue', 'note-1'), miniArt('blue', 'note 2"/>')];
  const ids = artwork.map(svg => {
    const id = svg.match(/<linearGradient id="([\w-]+)"/)?.[1];
    assert.ok(id);
    assert.ok(svg.includes(`fill="url(#${id})"`));
    return id;
  });
  assert.equal(new Set(ids).size, artwork.length);
});

test('首页按本地日期归档无日期事项，定时事项按优先级和时间排序', () => {
  const current = '2026-12-13';
  const items = [
    { id: 'undated' }, { id: 'late', time: '19:30' }, { id: 'early', time: '08:00' },
    { id: 'pinned', pinned: true }, { id: 'past', done: true, updated_at: '2026-12-12T23:50:00' },
    { id: 'done', done: true, date: current, updated_at: '2026-12-14T00:05:00' },
    { id: 'tomorrow', date: '2026-12-14' }, { id: 'deleted', deleted_at: current },
  ];
  const ids = date => dailyTasks(items, date, current).map(item => item.id);
  assert.deepEqual(ids(current), ['pinned', 'early', 'late', 'undated', 'done']);
  assert.deepEqual(ids('2026-12-12'), ['past']);
  assert.deepEqual(ids('2026-12-14'), ['tomorrow']);
  assert.equal(taskDate({ done: true, updated_at: 'invalid' }, current), null);
  assert.equal(items[0].id, 'undated');
});

test('训练统计跨年从周一开始，按次合并当日分钟并排除未来和未完成记录', () => {
  const session = Workout.createSession('legs');
  const complete = { ...session, status: 'completed', date: '2026-12-28', duration_min: 32 };
  const records = [complete, { ...complete, duration_min: '18' }, { ...complete, date: '2027-01-01', duration_min: null },
    { ...complete, status: 'draft' }, { ...complete, deleted_at: '2027-01-01' }, { ...complete, date: '2026-12-27' },
    { ...complete, date: '2027-01-02' }, { date: '2026-12-28', current: 10 }];
  const week = trainingWeek(records, '2027-01-01');
  assert.equal(week.count, 3);
  assert.equal(week.minutes, 50);
  assert.deepEqual(week.days[0], { key: '2026-12-28', count: 2, minutes: 50 });
  assert.equal(week.days[6].key, '2027-01-03');
  assert.equal(spaceSummary('sport', { sport: records }, '2027-01-01'), '本周 3 次 · 共 50 分钟');
});
