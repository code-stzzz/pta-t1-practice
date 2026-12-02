import { restorePersonalBank } from './personal-bank.js';

export const VERSION = 1;
export const uid = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
export const sameAnswer = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && new Set(a).size === a.length && [...a].sort().join('') === [...b].sort().join('');
export function grade(question, selected = []) {
  const correct = sameAnswer(selected, question.answer);
  return { correct, points: correct ? question.points : 0 };
}
export const emptyState = () => ({ version: VERSION, attempts: [], favorites: [], wrong: [], practice: null, exam: null, history: [], personalQuestions: [] });
export function shuffled(ids, random = Math.random) {
  const list = [...ids];
  for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
  return list;
}
export function practiceSession(ids, label) {
  return { id: uid(), ids: [...ids], index: 0, label, answers: {}, submitted: {} };
}
export function examSession(examId, ids, minutes, now = Date.now()) {
  return { id: uid(), examId, ids: [...ids], index: 0, answers: {}, startedAt: now, endAt: now + minutes * 60000, duration: minutes };
}
export const secondsLeft = (session, now = Date.now()) => Math.max(0, Math.ceil((session.endAt - now) / 1000));
export function recordAttempt(state, question, selected, id, mode, now = Date.now()) {
  const existing = state.attempts.find(a => a.id === id);
  if (existing) return existing;
  const result = { id, questionId: question.id, selected: [...selected], ...grade(question, selected), at: now, mode };
  state.attempts.push(result);
  if (!result.correct && !state.wrong.includes(question.id)) state.wrong.push(question.id);
  return result;
}
export function finishExam(state, byId, reason = 'manual', now = Date.now()) {
  const session = state.exam;
  if (!session) return null;
  const existing = state.history.find(x => x.id === session.id);
  if (existing) { state.exam = null; return existing; }
  let score = 0, correctCount = 0;
  for (const id of session.ids) {
    const result = recordAttempt(state, byId[id], session.answers[id] || [], `${session.id}:${id}`, 'exam', now);
    score += result.points;
    correctCount += Number(result.correct);
  }
  const result = { id: session.id, examId: session.examId, ids: session.ids, answers: session.answers, startedAt: session.startedAt, endedAt: now, duration: session.duration, score, correctCount, reason };
  state.history.unshift(result);
  state.exam = null;
  return result;
}

// Validate imported backups, including references and session shape, before replacing local records.
export function validateState(input, originalById) {
  if (!input || input.version !== VERSION) throw new Error('备份版本不兼容');
  const state = emptyState();
  state.personalQuestions = restorePersonalBank(input.personalQuestions, originalById);
  const byId = { ...originalById, ...Object.fromEntries(state.personalQuestions.map(question => [question.id, question])) };
  const questionCount = Object.keys(byId).length;
  const validIds = ids => Array.isArray(ids) && ids.length <= questionCount && new Set(ids).size === ids.length && ids.every(id => Object.hasOwn(byId, id));
  const validSelection = a => Array.isArray(a) && a.length <= 4 && new Set(a).size === a.length && a.every(x => ['A','B','C','D'].includes(x));
  const answersOK = (answers, ids) => answers && typeof answers === 'object' && !Array.isArray(answers) && Object.entries(answers).every(([id, a]) => ids.includes(id) && validSelection(a));
  if (!validIds(input.favorites) || !validIds(input.wrong) || !Array.isArray(input.attempts) || !Array.isArray(input.history)) throw new Error('备份记录格式不正确');
  if (input.attempts.length > 100000 || input.history.length > 10000) throw new Error('备份记录过多');
  state.favorites = [...input.favorites]; state.wrong = [...input.wrong];
  const attemptIds = new Set();
  for (const a of input.attempts) {
    if (!a || typeof a.id !== 'string' || a.id.length > 160 || !Object.hasOwn(byId, a.questionId) || !validSelection(a.selected) || !Number.isFinite(a.at) || !['practice','exam'].includes(a.mode) || attemptIds.has(a.id)) throw new Error('答题记录无效或重复');
    attemptIds.add(a.id);
    state.attempts.push({ id:a.id, questionId:a.questionId, selected:[...a.selected], at:a.at, mode:a.mode, ...grade(byId[a.questionId], a.selected) });
  }
  const sessionOK = s => s && typeof s.id === 'string' && s.id.length <= 120 && validIds(s.ids) && s.ids.length > 0 && Number.isInteger(s.index) && s.index >= 0 && s.index < s.ids.length && answersOK(s.answers, s.ids);
  if (input.practice) {
    const p = input.practice;
    if (!sessionOK(p) || typeof p.label !== 'string' || p.label.length > 150 || !p.submitted || typeof p.submitted !== 'object' || Array.isArray(p.submitted)) throw new Error('练习进度无效');
    const submitted = {};
    for (const [id, aid] of Object.entries(p.submitted)) {
      const a = state.attempts.find(x => x.id === aid && x.questionId === id);
      if (!p.ids.includes(id) || !a) throw new Error('练习提交记录无效');
      submitted[id] = aid;
    }
    state.practice = { id:p.id, ids:[...p.ids], index:p.index, label:p.label, answers:structuredClone(p.answers), submitted };
    if (['analysis', 'targeted', 'bank'].includes(p.returnTo)) state.practice.returnTo = p.returnTo;
  }
  const validExam = s => sessionOK(s) && Number.isInteger(s.examId) && s.examId >= 1 && s.examId <= 10 && [45,60].includes(s.duration) && Number.isFinite(s.startedAt) && Number.isFinite(s.endAt) && s.endAt - s.startedAt === s.duration * 60000 && s.ids.length === 30 && s.ids.every(id => byId[id].examId === s.examId);
  if (input.exam) {
    if (!validExam(input.exam)) throw new Error('模拟考试进度无效');
    state.exam = { id:input.exam.id, examId:input.exam.examId, ids:[...input.exam.ids], index:input.exam.index, answers:structuredClone(input.exam.answers), startedAt:input.exam.startedAt, endAt:input.exam.endAt, duration:input.exam.duration };
  }
  const historyIds = new Set();
  for (const h of input.history) {
    if (!h || typeof h.id !== 'string' || h.id.length > 120 || historyIds.has(h.id) || !validIds(h.ids) || h.ids.length !== 30 || !answersOK(h.answers, h.ids) || !Number.isInteger(h.examId) || !h.ids.every(id => byId[id].examId === h.examId) || !Number.isFinite(h.startedAt) || !Number.isFinite(h.endedAt) || ![45,60].includes(h.duration)) throw new Error('模拟成绩记录无效');
    historyIds.add(h.id);
    const graded = h.ids.map(id => grade(byId[id], h.answers[id] || []));
    state.history.push({ id:h.id, examId:h.examId, ids:[...h.ids], answers:structuredClone(h.answers), startedAt:h.startedAt, endedAt:h.endedAt, duration:h.duration, score:graded.reduce((s,g)=>s+g.points,0), correctCount:graded.filter(g=>g.correct).length, reason:h.reason === 'timeout' ? 'timeout' : 'manual' });
  }
  if (state.exam && historyIds.has(state.exam.id)) state.exam = null;
  return state;
}
