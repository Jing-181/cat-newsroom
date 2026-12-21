import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { check, day, digest, fields, load, privateDir, saveOnce, shanghai } from './hanako-common.mjs';

const nutrients = ['kcal', 'protein_g', 'fat_g', 'carbs_g'];

function validate(input) {
  fields(input, ['event', 'date', 'meal', 'state', 'items', 'replaces']);
  check(typeof input.event === 'string' && /^[\w.-]{1,128}$/.test(input.event), 'missing_event');
  check(['eaten', 'planned'].includes(input.state), 'unknown_state');
  check(day(input.date) <= shanghai() || input.state === 'planned', 'future_date');
  check(typeof input.meal === 'string' && /^(breakfast|lunch|dinner|snack)(-[1-9]\d?)?$/.test(input.meal), 'invalid_meal');
  if ('replaces' in input) check(typeof input.replaces === 'string' && /^[a-f0-9]{64}$/.test(input.replaces), 'missing_version');
  check(Array.isArray(input.items) && input.items.length, 'empty_meal');
  for (const item of input.items) {
    fields(item, ['food', 'amount', 'label', 'estimate']);
    check(typeof item.food === 'string' && item.food.trim() && item.food.length <= 60, 'missing_food');
    if (item.amount != null) check(typeof item.amount === 'string' && item.amount.trim() && item.amount.length <= 40);
    for (const source of ['label', 'estimate']) {
      if (!(source in item)) continue;
      fields(item[source], nutrients);
      for (const value of Object.values(item[source])) {
        check(value === null || (Number.isFinite(value) && value >= 0), 'invalid_nutrition');
      }
    }
    for (const key of nutrients) check(item.label?.[key] == null || item.estimate?.[key] == null, 'ambiguous_nutrition');
  }
}

// 每个版本只有一个后继。并发更正不能分叉，也不能改回旧版。
function journal(dir) {
  const files = readdirSync(dir).filter(file => /^\.env\.[a-f0-9]{64}$/.test(file));
  const history = files.map(file => load(join(dir, file)));
  const replaced = new Set(history.map(entry => entry.replaces));
  return { history, active: history.filter(entry => !replaced.has(digest(entry))) };
}

export function recordMeal(root, input) {
  validate(input);
  const dir = privateDir(root, 'meals');
  const { history, active } = journal(dir);
  const data = { ...input, event: digest(input.event) };
  const version = digest(data);
  const prior = history.find(entry => entry.event === data.event);
  if (prior) {
    check(digest(prior) === version, 'event_conflict');
    return { status: 'duplicate', version, active: active.includes(prior) };
  }
  const sameSlot = entry => entry.date === data.date && entry.meal === data.meal;
  const duplicate = active.find(entry => sameSlot(entry) && entry.state === data.state && digest(entry.items) === digest(data.items));
  if (duplicate) return { status: 'duplicate', version: digest(duplicate), active: true };
  if (data.replaces) check(active.some(entry => digest(entry) === data.replaces && sameSlot(entry)), 'version_conflict');
  else check(!active.some(sameSlot), 'meal_exists');
  const slot = data.replaces || digest([data.date, data.meal]);
  saveOnce(join(dir, `.env.${slot}`), data);
  return { status: data.replaces ? 'corrected' : 'recorded', version };
}

function totals(items, key) {
  const result = { unknown: items.filter(item => item.label?.[key] == null && item.estimate?.[key] == null).length };
  for (const source of ['label', 'estimate']) {
    const values = items.map(item => item[source]?.[key]).filter(value => value != null);
    result[source] = values.length ? Number(values.reduce((sum, value) => sum + value, 0).toFixed(3)) : null;
  }
  return result;
}

export function dailyMeals(root, date) {
  day(date);
  const { active } = journal(privateDir(root, 'meals'));
  const meals = active.filter(entry => entry.date === date).map(entry => ({
    meal: entry.meal, state: entry.state, items: entry.items, version: digest(entry), corrected: !!entry.replaces,
  }));
  const eaten = meals.filter(entry => entry.state === 'eaten').flatMap(entry => entry.items);
  return { status: 'read', date, meals, eaten: Object.fromEntries(nutrients.map(key => [key, totals(eaten, key)])) };
}
