import test from 'node:test';
import assert from 'node:assert/strict';
import { periodLabel, reportBody, selectWeek } from '../src/lib/weekly-archive.js';

test('首次打开取最新一期，切栏不替换指定周次，缺期也不串周', () => {
  const reports = [{ week_start: '2026-12-28' }, { week_start: '2026-12-21' }];
  assert.equal(selectWeek([], ''), '');
  assert.equal(selectWeek(reports, ''), '2026-12-28');
  assert.equal(selectWeek(reports, '2026-12-21'), '2026-12-21');
  assert.equal(selectWeek(reports, '2026-12-14'), '2026-12-14');
});

test('期次标签在跨年时展示两个年份', () => {
  assert.equal(periodLabel({ week_start: '2026-12-21', week_end: '2026-12-27' }), '2026.12.21 – 12.27');
  assert.equal(periodLabel({ week_start: '2026-12-28', week_end: '2027-01-03' }), '2026.12.28 – 2027.01.03');
});

test('只移除开头的标准刊头，保留自定义标题和正文', () => {
  const body = '## 速览\n\n正文';
  assert.equal(reportBody(`# 周一全览 · 2026-12-21 ~ 12-27\n${body}`), body);
  assert.equal(reportBody(`# 训练周复盘 · 2026-12-28 ~ 2027-01-03\r\n${body}`), body);
  const special = `# 特刊\n${body}\n# 周一全览 · 2026-12-21 ~ 12-27`;
  assert.equal(reportBody(special), special);
});
