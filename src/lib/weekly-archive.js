// 两栏可能分批出刊。缺期时保留原周次，避免把另一周的内容当成本期。
export function selectWeek(reports, requested) {
  return requested || reports[0]?.week_start || '';
}

export function periodLabel({ week_start: start, week_end: end }) {
  const sameYear = start.slice(0, 4) === end.slice(0, 4);
  return `${start.replaceAll('-', '.')} – ${(sameYear ? end.slice(5) : end).replaceAll('-', '.')}`;
}

// 标准刊头的栏目和日期已在控件里显示，保留带自定义标题的旧稿。
export function reportBody(markdown) {
  return markdown.replace(/^# (?:周一全览|训练周复盘|周运动复盘) · \d{4}-\d{2}-\d{2} ~ (?:\d{4}-)?\d{2}-\d{2}(?:\r?\n|$)/, '');
}
