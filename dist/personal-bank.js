export const BANK_LIMIT = 300;
export const SET_SIZE = 4;
const letters = ['A', 'B', 'C', 'D'];
const origins = new Set(['generated', 'web', 'upload']);

function field(value, limit) {
  return typeof value === 'string' && value.trim().length <= limit ? value.trim() : '';
}

export function sourceUrl(value) {
  if (typeof value !== 'string' || value.length > 1800) return '';
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password) return '';
    url.hash = '';
    return url.href;
  } catch {
    return '';
  }
}

function stemKey(value) {
  return value.normalize('NFKC').toLowerCase().replace(/\s/gu, '').replace(/[。.!?]+$/u, '');
}

export function normalizePersonalQuestion(input, { id, origin, topic = input?.topic, source } = {}) {
  const stem = field(input?.stem, 1400);
  const explanation = field(input?.explanation, 900);
  const name = field(topic, 100);
  const type = input?.type;
  if (!stemKey(stem) || !explanation || !name || !['single', 'multiple'].includes(type) ||
      !origins.has(origin) || typeof id !== 'string' || !/^p-[a-z0-9-]{8,100}$/i.test(id)) return null;
  if (!Array.isArray(input.options) || input.options.length !== 4 || !Array.isArray(input.answer)) return null;
  const options = input.options.map((option, index) => ({
    key: letters[index],
    text: field(typeof option === 'string' ? option : option?.key === letters[index] ? option.text : '', 400)
  }));
  const keys = options.map(option => option.text.normalize('NFKC').replace(/\s/gu, ''));
  if (keys.some(key => !key) || new Set(keys).size !== 4) return null;

  const answer = [...new Set(input.answer)].sort();
  if (answer.length !== input.answer.length || answer.some(key => !letters.includes(key)) ||
      (type === 'single' ? answer.length !== 1 : answer.length < 2)) return null;

  const result = { id, origin, topic: name, type, stem, options, answer, explanation, points: type === 'single' ? 3 : 4 };
  if (origin !== 'web') return result;
  const url = sourceUrl(source?.url);
  if (!url) return null;
  return { ...result, source: { url, title: field(source?.title, 250) || new URL(url).hostname } };
}

export function restorePersonalBank(value, originalById) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > BANK_LIMIT) throw new Error('我的题库格式不正确或超过容量');
  const ids = new Set(Object.keys(originalById));
  const questions = [];
  for (const row of value) {
    const question = normalizePersonalQuestion(row, { id: row?.id, origin: row?.origin, source: row?.source });
    if (!question || ids.has(question.id)) throw new Error('我的题库包含无效题目或重复编号');
    ids.add(question.id);
    questions.push(question);
  }
  return questions;
}

export function uniqueQuestions(candidates, existing, limit) {
  const seen = new Set(existing.map(question => stemKey(question.stem)));
  const added = [];
  for (const question of candidates) {
    if (added.length >= limit) break;
    if (!question) continue;
    const key = stemKey(question.stem);
    if (seen.has(key)) continue;
    added.push(question);
    seen.add(key);
  }
  return added;
}

const relatedTopics = [
  ['学习动机', '需要层次', '自我效能', '动机冲突'],
  ['强化方式', '行为强化', '行为主义'],
  ['学习迁移', '定势与迁移', '问题解决'],
  ['创造性思维', '问题解决'],
  ['德育过程', '德育原则', '德育方法'],
  ['教学原则', '教学方法', '教学过程', '教学认识过程'],
  ['记忆与复习', '记忆规律', '记忆分类'],
  ['学习策略', '学习策略分类', '精加工策略'],
  ['皮亚杰认知发展', '认知发展阶段'],
  ['课堂导入', '导入技能'],
  ['教学评价', '形成性评价']
];

function matchRank(topic, candidateTopic) {
  if (candidateTopic === topic) return 2;
  return Number(relatedTopics.some(group => group.includes(topic) && group.includes(candidateTopic)));
}

export function findSimilarQuestions(questions, topic, anchors, attempts, limit = SET_SIZE) {
  const tried = new Set(attempts.map(attempt => attempt.questionId));
  const type = anchors[0]?.type;
  const ranked = questions
    .map(question => ({ question, rank: matchRank(topic, question.topic) }))
    .filter(item => item.rank)
    .sort((a, b) => b.rank - a.rank ||
      Number(b.question.type === type) - Number(a.question.type === type) ||
      Number(tried.has(a.question.id)) - Number(tried.has(b.question.id)));
  return uniqueQuestions(ranked.map(item => item.question), anchors, limit)
    .map(question => ({ question, exact: question.topic === topic, tried: tried.has(question.id) }));
}

export function questionOrigin(question) {
  if (question.origin === 'generated') return 'AI 原创';
  if (question.origin === 'web') return '联网资料改编';
  if (question.origin === 'upload') return '导入题目';
  return '历届真题';
}

export function questionLabel(question) {
  const type = question.type === 'single' ? '单选' : '多选';
  return question.origin ? `${questionOrigin(question)} · ${type}` : `第 ${question.examId} 次 · ${type} ${question.number}`;
}
