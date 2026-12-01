import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { emptyState, recordAttempt } from '../dist/core.js';
import { PROVIDERS, SAMPLE_LIMIT, collectEvidence, requestAnalysis, summarizeMistakes } from '../dist/analysis.js';

const { questions } = JSON.parse(readFileSync(new URL('../dist/data/questions.json', import.meta.url), 'utf8'));
const byId = Object.fromEntries(questions.map(question => [question.id, question]));
const wrongChoice = question => [question.options.find(option => !question.answer.includes(option.key)).key];

function exampleEvidence() {
  const question = questions.find(q => q.type === 'single');
  const state = emptyState();
  recordAttempt(state, question, wrongChoice(question), 'local-only-identity', 'practice', 123456789);
  return collectEvidence(summarizeMistakes(state, byId));
}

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
