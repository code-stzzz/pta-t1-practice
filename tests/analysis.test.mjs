import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { emptyState, grade, practiceSession, recordAttempt, validateState } from '../dist/core.js';
import { PROVIDERS, SAMPLE_LIMIT, collectEvidence, requestAnalysis, requestPracticeQuestions, summarizeMistakes } from '../dist/analysis.js';
import { findSimilarQuestions, uniqueQuestions } from '../dist/personal-bank.js';
import { savedApiKey, saveApiKey } from '../dist/api-keys.js';
import { STORAGE_KEY, storageAdapter } from '../dist/storage.js';

const { questions } = JSON.parse(readFileSync(new URL('../dist/data/questions.json', import.meta.url), 'utf8'));
const byId = Object.fromEntries(questions.map(question => [question.id, question]));
const wrongChoice = question => [question.options.find(option => !question.answer.includes(option.key)).key];

test('remembered keys are isolated by provider and kept out of study backups', () => {
  const entries = new Map();
  const storage = {
    getItem: key => entries.get(key),
    setItem: (key, value) => entries.set(key, value),
    removeItem: key => entries.delete(key)
  };
  const study = storageAdapter(byId, () => assert.fail('Study storage should be writable'), storage);
  study.save(emptyState());
  assert.equal(saveApiKey('deepseek', 'test-deepseek-key', storage), true);
  assert.equal(saveApiKey('kimi', 'test-kimi-key', storage), true);
  assert.equal(saveApiKey('deepseek', 'invalid key', storage), false);
  assert.equal(savedApiKey('deepseek', storage), 'test-deepseek-key');
  assert.equal(savedApiKey('kimi', storage), 'test-kimi-key');
  assert.equal(study.raw(), entries.get(STORAGE_KEY));
  assert.doesNotMatch(study.raw(), /test-deepseek-key|test-kimi-key/);
  study.restore(emptyState());
  assert.equal(saveApiKey('deepseek', '', storage), true);
  assert.equal(savedApiKey('deepseek', storage), '');
  assert.equal(savedApiKey('kimi', storage), 'test-kimi-key');
});

test('key storage failures still allow callers to try using a manually entered key', () => {
  const fail = () => { throw new Error('Local storage blocked'); };
  const storage = { getItem: fail, setItem: fail, removeItem: fail };
  assert.equal(savedApiKey('deepseek', storage), '');
  assert.equal(saveApiKey('deepseek', 'test-deepseek-key', storage), false);
  assert.equal(saveApiKey('deepseek', '', storage), false);
});

function exampleEvidence() {
  const question = questions.find(q => q.type === 'single');
  const state = emptyState();
  recordAttempt(state, question, wrongChoice(question), 'local-only-identity', 'practice', 123456789);
  return collectEvidence(summarizeMistakes(state, byId));
}

const returnedMessage = message => Response.json({ choices: [{ finish_reason: 'stop', message }] });
const newQuestion = (topic, stem = '例题：学生在没有奖励时反复练习，主要体现什么？') => ({
  topic, type: 'single', stem,
  options: ['内部动机', '外部动机', '惩罚', '负强化'],
  answer: ['A'], explanation: '练习源于活动本身的兴趣。'
});

test('recommendation skips the original and its duplicates, and ranks unseen matches ahead of related topics', () => {
  const anchor = { id: 'original', ...newQuestion('学习动机') };
  const duplicate = { ...anchor, id: 'other-paper', stem: anchor.stem.replace('：', ':').replace('？', '。') };
  const tried = { id: 'tried', ...newQuestion(anchor.topic, '学习动机对应例题一。') };
  const fresh = { id: 'fresh', ...newQuestion(anchor.topic, '学习动机对应例题二。') };
  const related = { id: 'related', ...newQuestion('自我效能', '自我效能对应例题。') };
  const unrelated = { id: 'unrelated', ...newQuestion('课堂导入', '课堂导入对应例题。') };
  const kept = findSimilarQuestions([anchor, duplicate, tried, related, unrelated, fresh], anchor.topic, [anchor], [{ questionId: tried.id }]);
  assert.deepEqual(kept.map(({ question, exact, tried }) => [question.id, exact, tried]), [
    ['fresh', true, false], ['tried', true, true], ['related', false, false]
  ]);
  assert.equal(uniqueQuestions([duplicate], [anchor], 4).length, 0);
});

test('report only supplements recognized review topics with the planned type and count', async () => {
  const evidence = exampleEvidence();
  const topic = evidence.知识点统计[0].知识点;
  const row = newQuestion(topic);
  const report = await requestAnalysis('kimi', 'test-key-123', evidence, undefined, async (url, init) => {
    const sent = JSON.parse(JSON.parse(init.body).messages[1].content);
    assert.equal(sent.可补题知识点[0].count, 1);
    return returnedMessage({ content: JSON.stringify({
      summary: '需要复测',
      findings: [],
      review: [{ when: '次日', task: '复习后再做一题', topics: [topic, '非错题知识点'] }],
      practiceQuestions: [newQuestion('非错题知识点'), { ...row, type: 'multiple', answer: ['A', 'B'] }, row, { ...row, stem: '超出本次缺题数' }]
    }) });
  }, [{ topic, type: 'single', count: 1 }]);
  assert.deepEqual(report.review[0].topics, [topic]);
  assert.equal(report.questions.length, 1);
  assert.equal(report.questions[0].stem, row.stem);
  assert.equal(report.questions[0].origin, 'generated');
});

test('web questions retain verified citation metadata and can be graded and restored from a backup', async () => {
  const topic = '学习动机';
  const url = 'https://example.org/lesson';
  const unmatched = 'https://example.org/not-returned';
  const annotations = [url, unmatched].map(url => ({ type: 'url_citation', url_citation: { url } }));
  const server_tool_calls = [{ index: 0, calls: [{ type: 'deepseek_web_search', status: 'completed', sources: [{ url, title: '学习资料' }] }] }];
  const fetcher = async (endpoint, init) => {
    assert.equal(endpoint, PROVIDERS.deepseek.endpoint);
    const sent = JSON.parse(init.body);
    assert.deepEqual(sent.response_format, { type: 'text' });
    assert.deepEqual(sent.tools.map(tool => tool.type), ['deepseek_web_search', 'deepseek_read_url']);
    return returnedMessage({ annotations, server_tool_calls, content: JSON.stringify({ questions: [
      { ...newQuestion(topic), sourceUrl: unmatched },
      { ...newQuestion(topic), sourceUrl: url }
    ] }) });
  };
  const target = { topic, count: 4, type: 'single' };
  const items = await requestPracticeQuestions('deepseek', 'test-key-123', target, true, undefined, fetcher);
  assert.equal(items.length, 1);
  const [question] = items;
  assert.deepEqual(question.source, { url, title: '学习资料' });
  assert.equal(question.origin, 'web');
  await assert.rejects(requestPracticeQuestions('deepseek', 'test-key-123', target, true, undefined,
    async () => returnedMessage({ content: '{"questions":[]}', annotations })), /没有返回可核对/);
  const state = emptyState();
  delete state.personalQuestions;
  assert.deepEqual(validateState(state, byId).personalQuestions, []);
  state.personalQuestions = items;
  state.practice = { ...practiceSession([question.id], '同类题'), returnTo: 'targeted' };
  state.practice.answers[question.id] = ['B'];
  recordAttempt(state, question, ['B'], 'personal-attempt', 'practice', 1);
  state.practice.submitted[question.id] = 'personal-attempt';
  state.favorites.push(question.id);
  const restored = validateState(JSON.parse(JSON.stringify(state)), byId);
  assert.deepEqual(restored, state);
  assert.deepEqual(restored.wrong, [question.id]);
  assert.deepEqual(grade(restored.personalQuestions[0], ['A']), { correct: true, points: 3 });
});

test('analysis distinguishes a missed answer, repeated wrong choices and errors after a correct review', () => {
  const [question, skipped, removed] = questions.filter(q => q.type === 'single');
  const state = emptyState();
  recordAttempt(state, question, wrongChoice(question), 'later', 'practice', 30);
  recordAttempt(state, question, question.answer, 'middle', 'practice', 20);
  recordAttempt(state, question, wrongChoice(question), 'earlier', 'practice', 10);
  recordAttempt(state, skipped, [], 'skipped', 'exam', 11);
  recordAttempt(state, removed, wrongChoice(removed), 'removed', 'practice', 50);
  state.wrong = state.wrong.filter(id => id !== removed.id);
  const summary = summarizeMistakes(state, byId);
  assert.deepEqual([summary.total, summary.repeated, summary.relapsed, summary.skips], [2, 1, 1, 1]);
  const examples = collectEvidence(summary).代表错题;
  const mistake = examples.find(item => item.编号 === question.id);
  assert.equal(mistake.答对过又答错, true);
  assert.deepEqual(mistake.近期作答.map(attempt => attempt.结果), ['答错', '答对', '答错']);
  assert.equal(examples.find(item => item.编号 === skipped.id).最近结果, '未作答');
  assert.equal(examples.find(item => item.编号 === skipped.id).实答错误次数, 0);
  assert.equal(examples.some(item => item.编号 === removed.id), false);
});

test('send all topic counts and a bounded representative sample without session IDs or timestamps', () => {
  const state = emptyState();
  const earlyTopic = questions.filter(q => q.topic === questions[0].topic).slice(0, 4);
  const distinct = [...new Map(questions.map(q => [q.topic, q])).values()]
    .filter(q => q.topic !== questions[0].topic).slice(0, SAMPLE_LIMIT);
  for (const [index, question] of [...earlyTopic, ...distinct].entries()) {
    recordAttempt(state, question, [], `private-session-${index}`, 'exam', 1234567890000);
  }
  const evidence = collectEvidence(summarizeMistakes(state, byId));
  assert.equal(evidence.知识点统计.length, SAMPLE_LIMIT + 1);
  assert.equal(evidence.代表错题.length, SAMPLE_LIMIT);
  assert.equal(new Set(evidence.代表错题.map(item => item.知识点)).size, SAMPLE_LIMIT);
  assert.doesNotMatch(JSON.stringify(evidence), /private-session-|1234567890000/);
});

test('both providers receive direct requests using their model and validate report question links', async () => {
  const evidence = exampleEvidence();
  const sample = evidence.代表错题[0];
  for (const providerId of Object.keys(PROVIDERS)) {
    const result = await requestAnalysis(providerId, 'test-key-123', evidence, undefined, async (url, init) => {
      assert.equal(url, PROVIDERS[providerId].endpoint);
      assert.equal(init.headers.Authorization, 'Bearer test-key-123');
      assert.equal(init.redirect, 'error');
      assert.equal(init.credentials, 'omit');
      assert.doesNotMatch(init.body, /test-key-123|local-only-identity|123456789/);
      const request = JSON.parse(init.body);
      assert.equal(request.model, PROVIDERS[providerId].model);
      assert.deepEqual(JSON.parse(request.messages[1].content), JSON.parse(JSON.stringify(evidence)));
      return Response.json({ choices: [{ message: { content: JSON.stringify({
        summary: '总览',
        findings: [
          { topic: sample.知识点, evidence: '依据', action: '复习', questionIds: [sample.编号, 'invalid', sample.编号] },
          { topic: '虚构主题', evidence: '错误依据', action: '错误建议' }
        ],
        review: [{ when: '明天', task: '闭卷做一题' }]
      }) } }] });
    });
    assert.equal(result.findings.length, 1);
    assert.deepEqual(result.findings[0].questionIds, [sample.编号]);
    assert.equal(result.review[0].task, '闭卷做一题');
  }
});

test('provider failures expose readable errors instead of raw responses or credentials', async () => {
  const evidence = exampleEvidence();
  const request = (provider, fetcher) => requestAnalysis(provider, 'test-key-123', evidence, undefined, fetcher);
  await assert.rejects(request('constructor', () => assert.fail('provider request must not run')), /服务商/);
  await assert.rejects(request('deepseek', () => new Response('test-key-123', { status: 401 })), error =>
    /API Key 无效/.test(error.message) && !error.message.includes('test-key-123'));
  await assert.rejects(request('kimi', () => Response.json({ choices: [{ finish_reason: 'length' }] })), /完整报告/);
  await assert.rejects(request('kimi', () => { throw new TypeError('Network error'); }), /连接不到/);
});
