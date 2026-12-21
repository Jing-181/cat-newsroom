import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { runInNewContext } from 'node:vm';
import { check, digest, fields, load, privateDir, saveOnce, shanghai } from './hanako-common.mjs';

const volumes = ['timeline', 'tastes', 'resume', 'training'];
const documents = [...volumes, 'site'].map(name => `data/${name}.md`).concat('STATE.md', 'log.md', 'CHANGELOG.md');
const read = (dir, file) => readFileSync(join(dir, file), 'utf8');
const snapshot = dir => Object.fromEntries(documents.map(file => [file, read(dir, file)]));
const normalized = text => text.normalize('NFKC').replace(/[\p{P}\s]/gu, '').toLowerCase();

// 仅接受模型已脱敏的第一人称短文，二次拦截常见误传。敏感或第三人材料另行人工处理。
function prose(value, limit) {
  check(typeof value === 'string' && value === value.trim() && normalized(value).length && value.length <= limit, 'invalid_copy');
  const text = value.normalize('NFKC');
  check(!/[\p{C}<>@|`#\\\[\]]|https?:|\d{7}|(?:user|assistant|Jing|Hanako|用户|助手)\s*[:：]|账号|账户|密码|密钥|电话|住址|身份证|微信号|心率|体重|体脂|血压|体征|围度|病历|诊断|经期|腰围|工资|薪资|同事|朋友|家人|同学|爸|妈|外婆|外公|男友|女友|他|她|\b(?:token|password|bpm|kg|kcal)\b/iu.test(text), 'privacy_review');
  check(!/\d\s*(?:kg|cm|bpm|kcal|mmhg|千克|公斤|斤|厘米|千卡)|邮箱|手机号|银行卡|聊天记录|身高|睡眠|血糖|病史|伴侣|亲人|爷爷|奶奶|哥哥|弟弟|姐姐|妹妹/iu.test(text), 'privacy_review');
}

export function renderStory(item) {
  fields(item, ['intent', 'privacy', 'fact', 'reason', 'volume', 'title', 'copy', 'kind', 'date']);
  check(item.intent === 'life_summary' && item.privacy === 'self_non_sensitive', 'privacy_review');
  check(['confirmed', 'verified'].includes(item.fact) && ['milestone', 'habit', 'turning_point', 'memory'].includes(item.reason), 'not_selected');
  check(volumes.includes(item.volume), 'unknown_volume');
  prose(item.title, 40);
  prose(item.copy, 360);
  const { title, copy, date, kind, volume } = item;
  const lines = [`### ${title}`];
  let section;
  if (volume === 'tastes') {
    check(!('date' in item) && ['放在心上的', '灯下读的', '追的动画', '电影', '玩的', '吃的', '动的', '走过的地方'].includes(kind), 'invalid_category');
    section = kind;
    lines.push('kind: 记', `note: ${copy}`);
  } else {
    check(typeof date === 'string' && /^\d{4}(-(0[1-9]|1[0-2]))?$/.test(date) && date <= shanghai(), 'invalid_date');
    if (volume === 'resume') {
      check(!('kind' in item));
      section = '经历';
      lines.push('variant: compact', `time: ${date}`, `sub: ${copy}`);
    } else {
      if (volume === 'training') {
        check(item.reason === 'milestone' && date.length === 7 && ['力量', '跑步', '功能性', '有氧', '其他'].includes(kind), 'not_milestone');
        section = '档案';
      } else check(['童年', '学业', '工作', '迁徙', '旅行', '生活'].includes(kind), 'invalid_category');
      lines.push(`date: ${date}`, `kind: ${kind}`, `note: ${copy}`);
    }
  }
  return { volume, section: section || null, markdown: lines.join('\n') };
}

function match(item, docs) {
  return volumes.filter(volume => {
    const source = normalized(docs[`data/${volume}.md`]);
    return source.includes(normalized(item.copy)) || docs[`data/${volume}.md`].split('\n')
      .some(line => line.startsWith('### ') && normalized(line.slice(4)) === normalized(item.title));
  });
}

export function propose(root, project, item) {
  const proposal = renderStory(item);
  const docs = snapshot(project);
  const found = match(item, docs);
  if (found.length) return { status: 'already_present', volumes: found };
  const dir = privateDir(root, 'drafts');
  const base = digest(docs);
  const draft = { base, item };
  const review = digest(draft);
  for (const file of readdirSync(dir).filter(file => /^\.env\.[a-f0-9]{64}$/.test(file))) {
    const previous = load(join(dir, file));
    if (previous.base === base && (normalized(previous.item.title) === normalized(item.title)
      || normalized(previous.item.copy) === normalized(item.copy))) {
      check(digest(previous) === review, 'draft_conflict');
      return { status: 'duplicate', review, ...proposal };
    }
  }
  saveOnce(join(dir, `.env.${review}`), draft);
  return { status: 'candidate', review, ...proposal };
}

function revised(docs, proposal, today) {
  const file = `data/${proposal.volume}.md`;
  const text = docs[file];
  const heading = `\n## ${proposal.section}\n`;
  const start = proposal.section ? text.indexOf(heading) : 0;
  check(start >= 0, 'missing_section');
  const next = text.indexOf('\n## ', start + 1);
  check(next > start && (proposal.section || text.startsWith('\n## 素材导航', next)), 'missing_anchor');
  const update = value => {
    check(/^updated: \d{4}-\d\d-\d\d$/m.test(value), 'missing_date');
    return value.replace(/^updated: .*$/m, `updated: ${today}`);
  };
  const note = `${today} · Hanako · 经本人审阅，${proposal.volume} 卷新增一条，已校验数据和私有过滤，未生成 PDF、未发布。`;
  return {
    [file]: update(`${text.slice(0, next)}\n${proposal.markdown}\n${text.slice(next)}`),
    'data/site.md': update(docs['data/site.md']),
    'STATE.md': `${docs['STATE.md']}\n${note}\n`,
    'log.md': `${docs['log.md']}${docs['log.md'].endsWith('\n') ? '' : '\n'}${note}\n`,
    'CHANGELOG.md': `${docs['CHANGELOG.md']}\n### ${today} · 生活总结\n\n${note}\n`,
  };
}

// 与 check-publication.js 一样，仅提取过滤函数，不执行站点组装和 PDF 入口。
export function verifyStory(root, project, docs, item) {
  const dir = mkdtempSync(join(root, 'verify-'));
  try {
    mkdirSync(join(dir, 'scripts'));
    for (const file of ['scripts/data.js', 'scripts/workout-blocks.js']) cpSync(join(project, file), join(dir, file));
    mkdirSync(join(dir, 'data'));
    for (const file of documents.filter(file => file.startsWith('data/'))) writeFileSync(join(dir, file), docs[file]);
    execFileSync(process.execPath, ['scripts/data.js'], { cwd: dir, env: {}, timeout: 15000, stdio: 'pipe' });
    const source = read(project, 'scripts/build.js');
    const filter = source.slice(source.indexOf('function stripPrivate('), source.indexOf('function countNodes('));
    const stripPrivate = runInNewContext(`(${filter.trim()})`, {}, { timeout: 1000 });
    const sentinel = stripPrivate([{ private: true, text: 'hidden' }, { visible: true }]);
    check(sentinel.length === 1 && sentinel[0].visible, 'private_filter_failed');
    let filtered = 0;
    const parsed = {};
    for (const volume of [...volumes, 'site']) {
      const raw = read(dir, `data/${volume}.json`);
      const hidden = raw.match(/"private"\s*:\s*true/g)?.length || 0;
      filtered += hidden;
      parsed[volume] = stripPrivate(JSON.parse(raw));
      check(!/"private"\s*:\s*true/.test(JSON.stringify(parsed[volume])), 'private_filter_failed');
    }
    check(parsed.site.volumes.some(volume => volume.id === item.volume), 'private_volume');
    const output = parsed[item.volume];
    const items = item.volume === 'resume' ? output.experience.items : output.items;
    check(items.filter(entry => (entry.title ?? entry.name) === item.title && (entry.note ?? entry.sub) === item.copy).length === 1,
      'copy_not_rendered');
    return { data_check: true, private_filter: true, filtered, pdf_generated: false };
  } catch (error) {
    check(false, error.reason || 'build_failed');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function replace(project, file, text) {
  const target = join(project, file);
  const temporary = `${target}.${randomUUID()}.tmp`;
  writeFileSync(temporary, text, { flag: 'wx', flush: true });
  renameSync(temporary, target);
}

export function applyStory(root, project, input, verify = verifyStory) {
  fields(input, ['review', 'approval']);
  check(input.approval === 'jing_approved_local_copy' && typeof input.review === 'string'
    && /^[a-f0-9]{64}$/.test(input.review), 'review_required');
  const file = join(privateDir(root, 'drafts'), `.env.${input.review}`);
  check(existsSync(file), 'unknown_review');
  const draft = load(file);
  check(digest(draft) === input.review, 'draft_changed');
  const proposal = renderStory(draft.item);
  const before = snapshot(project);
  check(digest(before) === draft.base, 'source_changed');
  const changes = revised(before, proposal, shanghai());
  const result = verify(root, project, { ...before, ...changes }, draft.item);
  check(digest(snapshot(project)) === draft.base, 'source_changed');
  const written = [];
  try {
    for (const [name, text] of Object.entries(changes)) {
      check(read(project, name) === before[name], 'source_changed');
      replace(project, name, text);
      written.push(name);
      check(read(project, name) === text, 'local_write_failed');
    }
  } catch (error) {
    for (const name of written.reverse()) if (read(project, name) === changes[name]) replace(project, name, before[name]);
    throw error;
  }
  return { status: 'updated_local', volume: proposal.volume, files: written, published: false, ...result };
}
