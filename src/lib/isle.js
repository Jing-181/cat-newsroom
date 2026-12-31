import { today, weekDates } from './utils.js';
import Workout from './workout.js';

export const spaces = [
  ['home', '小岛', '我的一天', ''], ['todo', '事项', '我的事项', '安排今天'],
  ['checkin', '习惯', '习惯花园', '每天浇一点水'], ['read', '阅读', '阅读屋', '慢慢读一本书'],
  ['sport', '运动', '训练场', '动起来'], ['money', '账本', '小岛账本', '收支小记'],
  ['note', '随记', '随记', '留住这一刻'], ['hot', '收藏', '我的收藏', '灵感收集箱'],
  ['weekly', '周报', '周报', '回看这一周'],
  ['timeline', '回顾', '生活时间线', '这一路的足迹'], ['insight', '洞察', '生活洞察', '这一周的你'],
  ['games', '游戏', '猫屿游乐场', '轻松玩一局'],
  ['plane', '飞机大战', '猫屿空战', '躲开风暴'],
  ['tank', '坦克大战', '猫屿坦克', '守住猫屋'],
  ['exerciseAtlas', '图鉴', '运动图鉴', '探索新动作'], ['settings', '设置', '小岛设置', '你的私人小岛'],
].map(([key, label, title, greeting]) => ({ key, label, title, greeting }));
export const spaceByKey = Object.fromEntries(spaces.map(space => [space.key, space]));
// 只调整入口，收起的空间仍参与搜索、备份与同步。
export const secondaryKeys = ['checkin', 'read', 'money', 'hot', 'games'];
export const searchOnlyKeys = ['plane', 'tank'];
export const arcadeKeys = ['games', ...searchOnlyKeys];
export const quickKeys = ['todo', 'sport', 'note'];
export const mobileDock = ['home', ...quickKeys, 'weekly'];
export const desktopDock = [...mobileDock, 'timeline'];
export const trainingNames = { chest: '胸部力量', back: '背部力量', legs: '腿部力量', shoulders: '肩部力量', arms: '手臂力量', full_body: '全身训练', cardio: '有氧恢复' };
export const weekNames = ['一', '二', '三', '四', '五', '六', '日'];

export function trainingWeek(records, date = today()) {
  const days = weekDates(new Date(`${date}T12:00:00`)).map(key => ({ key, minutes: 0, count: 0 }));
  let minutes = 0, count = 0;
  for (const item of records || []) {
    if (!Workout.isSession(item) || item.status !== 'completed' || item.deleted_at || item.date > date) continue;
    const day = days.find(entry => entry.key === item.date);
    if (!day) continue;
    const duration = Math.max(0, Number(item.duration_min) || 0);
    day.minutes += duration;
    day.count++;
    minutes += duration;
    count++;
  }
  return { days, minutes, count };
}

export function spaceSummary(key, data, date) {
  const records = (data[key] || []).filter(record => !record.deleted_at);
  if (key === 'sport') {
    const week = trainingWeek(records, date);
    return `本周 ${week.count} 次 · 共 ${week.minutes} 分钟`;
  }
  if (key === 'todo') return `${records.filter(item => !item.done).length} 件待办 · ${records.filter(item => item.done).length} 件完成`;
  if (key === 'checkin') return `今天打卡 ${records.filter(item => item.log?.[date]).length} / ${records.length} 项`;
  if (key === 'read') return `书架里有 ${records.length} 本书`;
  if (key === 'weekly') return '周一全览 · 周运动复盘';
  if (key === 'note') return `写下了 ${records.length} 条随记`;
  if (key === 'hot') return `收藏了 ${records.length} 条灵感`;
  if (key === 'money') return `本月记了 ${records.filter(item => item.date?.slice(0, 7) === date.slice(0, 7)).length} 笔`;
  if (key === 'timeline') return '随记 · 收藏 · 训练';
  if (key === 'exerciseAtlas') return '按肌群、器械找动作';
  if (key === 'games') return '猫窝 2048 · 猫屿空战 · 猫屿坦克';
  if (key === 'insight') return '心情与模块概况';
  if (key === 'settings') return '外观、账号与备份';
  return '';
}
