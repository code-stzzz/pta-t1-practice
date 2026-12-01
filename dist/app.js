import { uid, grade, shuffled, practiceSession, examSession, secondsLeft, recordAttempt, finishExam, validateState } from './core.js';
import { storageAdapter, STORAGE_KEY } from './storage.js';
import { PROVIDERS, SAMPLE_LIMIT, collectEvidence, requestAnalysis, summarizeMistakes } from './analysis.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const paths = {
  book:'M4 19.5A2.5 2.5 0 0 1 6.5 17H20M6.5 3H20v19H6.5A2.5 2.5 0 0 1 4 19.5v-14A2.5 2.5 0 0 1 6.5 3Z',
  exam:'M9 3h6v4H9zM8 5H5v16h14V5h-3M8 12h8M8 16h5',
  wrong:'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8ZM14 2v6h6M9 13l6 5M15 13l-6 5',
  star:'m12 3 2.8 5.7 6.3.9-4.5 4.4 1 6.2L12 17.3l-5.6 2.9 1-6.2L3 9.6l6.2-.9Z',
  chart:'M4 3v18h17M8 16v-5M13 16V7M18 16v-8',
  arrow:'M5 12h14m-5-5 5 5-5 5', back:'M19 12H5m5-5-5 5 5 5',
  share:'M15 8a3 3 0 1 0 0-2m0 2L8 11m0 2 7 3m0 0a3 3 0 1 0 0 2M8 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  check:'m5 12 4 4L19 6', close:'m6 6 12 12M18 6 6 18',
  shuffle:'m4 4 16 16m-4 0h4v-4M4 20l5-5m6-6 5-5m-4 0h4v4',
  info:'M12 16v-4m0-4h.01M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',
  download:'M12 3v12m-5-5 5 5 5-5M5 16v5h14v-5',
  upload:'M12 16V4m-5 5 5-5 5 5M5 16v5h14v-5',
  clock:'M12 6v6l4 2M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',
  shield:'M12 3 3 7v5c0 5 9 9 9 9s9-4 9-9V7ZM8 12l3 3 5-6',
  grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
};
const icon = (name, size = 18) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name] || paths.book}"/></svg>`;
const button = (text, action, cls='', attrs='') => `<button class="btn ${cls}" data-action="${action}" ${attrs}>${text}</button>`;
const formatDate = t => new Date(t).toLocaleString('zh-CN', {month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false});
const timeText = s => `${String(Math.floor(s/60)).padStart(2,'0')}:${String(s%60).padStart(2,'0')}`;
let data, byId, state, store, warning = '', toastTimer, duration = 45;
let collectionFilter = { exam:'all', type:'all', search:'' }, onlyWrong = false;
let dialogAction = null, lastRoute = '';
let analysisProvider = 'deepseek', analysisRequest, analysisResult, analysisError = '';
const route = () => location.hash.slice(1) || 'home';
const go = r => { if (route() === r) { render(); window.scrollTo(0,0); $('#content')?.focus({preventScroll:true}); } else location.hash = r; };
const save = () => store.save(state);
function toast(message) {
  $('#toast').textContent = message;
  $('#toast').classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('#toast').classList.remove('visible'), 3000);
}
function confirmDialog(title, message, label, action) {
  const d = $('#dialog');
  if (d.open) d.close();
  d.innerHTML = `<h2 id="dialog-title">${esc(title)}</h2><p>${esc(message)}</p><div class="dialog-actions">${button('再想想','dialog-cancel')}${button(esc(label),'dialog-confirm','primary')}</div>`;
  dialogAction = action;
  d.showModal();
}
function stats() {
  const unique = new Set(state.attempts.map(a=>a.questionId));
  const correct = state.attempts.filter(a=>a.correct).length;
  return { done:unique.size, accuracy:state.attempts.length ? Math.round(correct / state.attempts.length * 100) : 0, unique };
}
function navItem(page, label, name, active, count='') {
  return `<a href="#${page}" class="${active===page?'active':''}" ${active===page?'aria-current="page"':''}>${icon(name)}<span>${label}</span>${count?`<span class="nav-count">${count}</span>`:''}</a>`;
}
function shell(content) {
  const r = route().split('/')[0];
  const active = r === 'practice' ? 'home' : r === 'result' ? 'records' : r === 'analysis' ? 'wrong' : r;
  const titles = {home:'真题题库',practice:'真题练习',exam:'模拟考试',wrong:'我的错题',favorites:'我的收藏',records:'学习记录',result:'考试回顾',about:'使用说明',analysis:'AI 错题分析'};
  return `<aside class="sidebar"><a class="brand" href="#home" aria-label="知序首页"><span class="brand-mark">序</span><div><div class="brand-name">知序</div><div class="brand-sub">LEARN IN ORDER</div></div></a><div class="nav-title">我的备考空间</div><nav class="nav" aria-label="主导航">${navItem('home','真题题库','grid',active)}${navItem('exam','模拟考试','exam',active)}${navItem('wrong','我的错题','wrong',active,state.wrong.length)}${navItem('favorites','我的收藏','star',active,state.favorites.length)}${navItem('records','学习记录','chart',active)}</nav><div class="sidebar-bottom"><div class="side-note"><strong>每一次练习，都算数。</strong><br>不用急着抵达，<br>先把眼前这一题弄懂。</div><a class="about-link" href="#about">${icon('info',15)} 使用说明与题源</a></div></aside><div class="workspace"><header class="topbar"><a class="mobile-brand" href="#home"><span class="brand-mark">序</span>知序</a><div class="breadcrumb"><span class="desktop-crumb">学习空间</span><span class="desktop-crumb">/</span><strong>${titles[r]||'真题题库'}</strong></div><div class="top-actions"><span class="local-chip"><span class="dot"></span>免登录 · 记录保存在本机</span>${button(icon('share',15)+' 分享题库','share','small')}</div></header><main id="content" class="main" tabindex="-1">${warning?`<div class="warning" role="status">${esc(warning)}${button('导出原始记录','export-raw','small')}</div>`:''}${content}<footer class="footer"><div>知序 · PTA T1 真题练习 &nbsp; / &nbsp; 个人整理，非官方考试平台</div><div>记录仅保存在当前浏览器 &nbsp;·&nbsp; <a href="#about">题源与使用说明</a></div></footer></main></div>`;
}
function intro(en, title, desc) { return `<div class="page-intro"><div class="eyebrow">${en}</div><h1>${title}</h1><p>${desc}</p></div>`; }
function examCard(exam, simulation=false) {
  const s = stats();
  const done = data.questions.filter(q=>q.examId===exam.id && s.unique.has(q.id)).length;
  const percent = Math.round(done/30*100);
  return `<article class="exam-card"><div class="card-top"><span class="edition">${String(exam.id).padStart(2,'0')}</span><span class="tag ${exam.id===10?'warm':'gray'}">${exam.id===10?'最新收录':`${exam.year} 年`}</span></div><h3>第 ${exam.id} 次师资认证</h3><p class="meta">T1 教学专业知识 &nbsp; / &nbsp; 30 题 · 100 分</p><div class="card-progress"><div class="progress-meta"><span>${done?'已练 '+done+' / 30 题':'还未开始，等你翻开'}</span><span>${percent}%</span></div><div class="track"><span style="width:${percent}%"></span></div></div><div class="card-actions">${simulation?button('开始模拟 '+icon('arrow',13),'start-exam','',`data-exam="${exam.id}"`):button('开始练习 '+icon('arrow',13),'edition-practice','',`data-exam="${exam.id}"`)}${simulation?'':`<button class="text-btn" data-action="start-exam" data-exam="${exam.id}">整卷模拟</button>`}</div></article>`;
}
function home() {
  const s = stats(); const p = Math.round(s.done/300*100);
  const hasPractice = !!state.practice && Object.keys(state.practice.submitted).length < state.practice.ids.length;
  return `<section class="hero"><div class="hero-text"><div class="eyebrow">CCF PTA · TEACHING KNOWLEDGE</div><h1>十届真题，循序掌握。<br><em>让每一次练习都有收获。</em></h1><p class="lead">300 道 T1 原题，配上判分与解析。<br>从一题开始，慢慢建立你的教学知识体系。</p><div class="hero-actions">${button((hasPractice?'继续上次练习':'从第一题开始')+' '+icon('arrow',16),hasPractice?'resume-practice':'all-practice','primary')}<span class="hero-note">${icon('shield',13)} 免费练习 · 无需注册</span></div></div><div class="hero-art" aria-label="已完成 ${p}%"><span class="spark">✳</span><div class="progress-card"><div class="mini-label">你的知识拼图</div><div class="ring"><svg width="130" height="130" viewBox="0 0 130 130"><circle cx="65" cy="65" r="56" fill="none" stroke="#e8eee4" stroke-width="5"/><circle cx="65" cy="65" r="56" fill="none" stroke="#8ba47b" stroke-width="5" stroke-linecap="round" stroke-dasharray="${p*3.519} 351.9"/></svg><b>${p}<small>%</small></b><span>已练 ${s.done} / 300 题</span></div><div class="card-bottom">一点一滴，积累从容。</div></div></div></section><section class="stats" aria-label="练习统计"><div class="stat"><div><div class="stat-label">已练习题目</div><div class="stat-value">${s.done}<small>/ 300 题</small></div></div><span class="stat-icon">${icon('book',21)}</span></div><div class="stat"><div><div class="stat-label">累计答题正确率</div><div class="stat-value">${state.attempts.length?s.accuracy:'—'}<small>${state.attempts.length?'% · 每次提交计入':'开始练习后显示'}</small></div></div><span class="stat-icon">${icon('chart',21)}</span></div><div class="stat"><div><div class="stat-label">待巩固错题</div><div class="stat-value">${state.wrong.length}<small>题需要再看一遍</small></div></div><span class="stat-icon">${icon('wrong',21)}</span></div></section><section><div class="section-heading"><div><h2>历届真题</h2><p>按届练习，保留每一份真题的原貌</p></div><span class="right-label">${icon('book',14)} 10 份试卷 · 300 道题</span></div><div class="filters"><label>练习范围 <select id="practice-exam"><option value="all">全部届次</option>${data.exams.map(e=>`<option value="${e.id}">第 ${e.id} 次认证</option>`).join('')}</select></label><label>题型 <select id="practice-type"><option value="all">全部题型</option><option value="single">单项选择</option><option value="multiple">多项选择</option></select></label>${button('按筛选练习','filtered-practice','small')}</div><div class="exam-grid">${[...data.exams].reverse().map(e=>examCard(e)).join('')}</div></section><section class="quick-grid"><button class="quick" data-action="random-practice"><span class="quick-icon">${icon('shuffle',21)}</span><div><h3>随机练习</h3><p>打破题目顺序，检验真正的掌握</p></div>${icon('arrow',18)}</button><a class="quick" href="#wrong"><span class="quick-icon">${icon('wrong',21)}</span><div><h3>把错题变成会的题</h3><p>${state.wrong.length?`${state.wrong.length} 道错题，值得再花一点时间`:'每一次纠错，都是一次进步'}</p></div>${icon('arrow',18)}</a></section>`;
}
function explanation(q, selected, showGrade=true) {
  const g = grade(q, selected);
  return `<section class="explanation ${g.correct?'':'wrong'}" aria-label="答案与解析">${showGrade?`<h2 class="answer-heading">${icon(g.correct?'check':'info',18)} ${g.correct?'回答正确，继续保持':'再巩固一下这道题'}</h2>`:''}<div class="answer-row"><span>卷内参考答案<strong>${q.answer.join('、')}</strong></span><span>你的答案<strong>${selected?.length?esc([...selected].sort().join('、')):'未作答'}</strong></span></div><h3>补充解析 · 非原卷内容</h3><p>${esc(q.explanation)}</p>${q.issue?`<div class="issue"><strong>原卷疑点提示</strong><br>${esc(q.issue)}</div>`:''}${q.references?.length?`<div class="authority-links">${q.references.map(r=>`<a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">${esc(r.title)} ↗</a>`).join('')}</div>`:''}<details class="source"><summary>查看真题出处与知识点</summary>${esc(q.source.file)} · 第 ${q.source.page} 页<br>答案来自：${esc(q.source.answerLocation)} · 知识点：${esc(q.topic)}<br>题目编号：${q.id}</details></section>`;
}
function optionsHTML(q, selected, revealed=false, disabled=false) {
  return `<div class="options" role="group" aria-label="${q.type==='single'?'单选题选项':'多选题选项，可选择多项'}">${q.options.map(o=>{
    const picked = selected.includes(o.key), correct = revealed && q.answer.includes(o.key), bad = revealed && picked && !q.answer.includes(o.key);
    return `<button class="option ${picked?'selected':''} ${correct?'correct':''} ${bad?'incorrect':''}" data-action="select" data-key="${o.key}" aria-pressed="${picked}" ${disabled?'disabled':''}><span class="letter">${o.key}</span><span>${esc(o.text)}</span>${revealed&&(correct||bad)?`<span class="option-state">${icon(correct?'check':'close',16)}<span class="sr-only">${correct?'正确选项':'错误选项'}</span></span>`:''}</button>`;
  }).join('')}</div>`;
}
function study(isExam=false) {
  const session = isExam ? state.exam : state.practice;
  if (!session) return isExam ? examLanding() : `${intro('YOUR NEXT QUESTION','从一题开始','先选择一份试卷，开启今天的练习。')}${button('去选择真题','home','primary')}`;
  const q = byId[session.ids[session.index]], selected = session.answers[q.id] || [];
  const submitted = !isExam && session.submitted[q.id];
  const answered = isExam ? Object.values(session.answers).filter(a=>a.length).length : Object.keys(session.submitted).length;
  const favorite = state.favorites.includes(q.id);
  const time = isExam ? timeText(secondsLeft(session)) : '';
  return `${isExam?`<div class="mobile-exam-timer">考试进行中 · 切换页面继续计时<strong data-timer>${time}</strong></div>`:''}<a class="back" href="#home">${icon('back',14)} 返回真题题库</a><div class="study-top"><div><div class="eyebrow">${isExam?'MOCK EXAMINATION':'ONE QUESTION AT A TIME'}</div><h1>${isExam?`第 ${session.examId} 次认证 · 整卷模拟`:esc(session.label)}</h1><p>${isExam?'交卷后统一查看答案与解析':'提交后查看答案，多选题需选全所有正确选项'}</p></div><span class="tag gray">${session.index+1} / ${session.ids.length} 题</span></div><div class="study-layout"><article class="panel question-card"><div class="question-meta"><span class="tag">${q.type==='single'?'单项选择':'多项选择'}</span><span>${q.points} 分</span><span class="right">第 ${q.examId} 次 · 第 ${q.number} 题</span><button class="icon-btn ${favorite?'on':''}" data-action="favorite" data-id="${q.id}" aria-label="${favorite?'取消收藏':'收藏这道题'}" aria-pressed="${favorite}">${icon('star',17)}</button></div><h2 class="question-stem">${esc(q.stem)}</h2>${optionsHTML(q,selected,!!submitted,!!submitted)}${submitted?explanation(q,selected):''}<div class="question-controls">${button(icon('back',14)+' 上一题','previous','',session.index===0?'disabled':'')}${!isExam&&!submitted?button('提交答案 '+icon('check',15),'submit-practice','primary submit',!selected.length?'disabled':''):''}${isExam||submitted?button(session.index===session.ids.length-1?(isExam?'提交试卷':'完成本轮'):'下一题 '+icon('arrow',14),session.index===session.ids.length-1?(isExam?'finish-exam':'practice-complete'):'next','primary next'):''}</div></article><aside class="panel navigator">${isExam?`<div class="timer"><span>${session.duration} 分钟模拟 · 剩余时间</span><strong data-timer>${time}</strong></div>`:''}<h2>${isExam?'答题卡':'练习进度'}</h2><p>${isExam?'已作答':'已提交'} ${answered} / ${session.ids.length} 题</p><div class="answer-grid" aria-label="跳转题目">${session.ids.map((id,i)=>{
    const a = !isExam && state.attempts.find(a=>a.id===session.submitted[id]);
    return `<button data-action="jump" data-index="${i}" class="${i===session.index?'current':''} ${a?(a.correct?'correct':'incorrect'):session.answers[id]?.length?'done':''}" aria-label="第 ${i+1} 题${a?(a.correct?'，已答对':'，已答错'):session.answers[id]?.length?'，已作答':''}" ${i===session.index?'aria-current="step"':''}>${i+1}</button>`;
  }).join('')}</div><div class="legend"><span><i></i>${isExam?'已作答':'正确'}</span>${isExam?'':'<span><i class="red"></i>错误</span>'}<span>空白：未作答</span></div>${isExam?button('提前交卷','finish-exam'):button(icon('shuffle',14)+' 重新打乱练习','reshuffle','')}<div class="note-box">本站练习计分：单选 3 分，多选 4 分。多选少选、多选、错选均不得分。${isExam?'切换页面或关闭浏览器不会暂停计时。':'记录自动保存在当前浏览器。'}</div></aside></div>`;
}
function examLanding() {
  return `${intro('A REHEARSAL FOR CONFIDENCE','模拟考试','完整走一遍真题，把知识和节奏一起练熟。')}${state.exam?`<div class="banner"><div><strong>第 ${state.exam.examId} 次模拟还在进行</strong><br><span class="muted">倒计时仍在继续，回到试卷完成作答。</span></div>${button('继续考试 '+icon('arrow',14),'resume-exam','primary')}</div>`:''}<div class="panel mode-explain"><div><strong>30 道真题，满分 100 分</strong><p>单选 20 题 × 3 分 · 多选 10 题 × 4 分；多选须全对，漏答记 0 分。<br>本站练习规则，交卷前不显示答案。开始后持续计时，刷新可恢复。</p></div><div class="duration" aria-label="模拟时长"><button class="${duration===45?'active':''}" data-action="duration" data-minutes="45" aria-pressed="${duration===45}">45 分钟</button><button class="${duration===60?'active':''}" data-action="duration" data-minutes="60" aria-pressed="${duration===60}">60 分钟</button></div></div><div class="exam-grid">${[...data.exams].reverse().map(e=>examCard(e,true)).join('')}</div>`;
}
function empty(iconName, title, description, label='去练习真题') { return `<div class="panel empty"><span class="empty-icon">${icon(iconName,28)}</span><h2>${title}</h2><p>${description}</p>${button(label,'home','primary')}</div>`; }
function collection(kind) {
  const wrong = kind==='wrong';
  const list = state[kind];
  const filtered = list.map(id=>byId[id]).filter(q=>(collectionFilter.exam==='all'||q.examId===Number(collectionFilter.exam))&&(collectionFilter.type==='all'||q.type===collectionFilter.type)&&(!collectionFilter.search||q.stem.includes(collectionFilter.search)||q.topic.includes(collectionFilter.search)));
  return `${intro(wrong?'MAKE MISTAKES COUNT':'KEEP WHAT MATTERS',wrong?'我的错题':'我的收藏',wrong?'错题不是终点，是下一次进步的起点。掌握后可以手动移出。':'把值得再看一遍的题，留在这里。')}${wrong ? analysisEntry() : ''}<div class="section-heading"><span class="tag gray">共 ${list.length} 题</span>${list.length?button((wrong?'重练全部错题':'练习全部收藏')+' '+icon('arrow',14),'collection-practice','primary',`data-kind="${kind}"`):''}</div>${list.length?`<div class="filters"><label>届次 <select id="collection-exam"><option value="all">全部届次</option>${data.exams.map(e=>`<option value="${e.id}" ${collectionFilter.exam===String(e.id)?'selected':''}>第 ${e.id} 次</option>`).join('')}</select></label><label>题型 <select id="collection-type"><option value="all">全部题型</option><option value="single" ${collectionFilter.type==='single'?'selected':''}>单选</option><option value="multiple" ${collectionFilter.type==='multiple'?'selected':''}>多选</option></select></label><label class="search"><input id="collection-search" type="search" placeholder="搜索题干或知识点" aria-label="搜索题干或知识点" value="${esc(collectionFilter.search)}"></label></div>${filtered.length?`<div class="list">${filtered.map((q,i)=>`<article class="list-item"><span class="list-no">${String(i+1).padStart(2,'0')}</span><div class="list-item-main"><span class="tag gray">第 ${q.examId} 次 · ${q.type==='single'?'单选':'多选'} ${q.number}</span><h3>${esc(q.stem)}</h3></div><div class="list-actions">${button('练习这题','one-practice','small',`data-id="${q.id}"`)}${button(wrong?'已掌握，移出':'取消收藏',wrong?'mastered':'favorite','small ghost',`data-id="${q.id}"`)}</div></article>`).join('')}</div>`:empty('book','没有找到符合条件的题','试试调整届次、题型或搜索词。')}`:empty(wrong?'check':'star',wrong?'暂时没有待巩固的错题':'收藏你的第一道题',wrong?'练习或交卷后，答错和漏答的题会自动加入这里。':'练习时点击题目右上角的星标，就能在这里找到它。')}`;
}
function analysisEntry() {
  return `
    <section class="analysis-entry">
      <div>
        <h2>AI 错题分析</h2>
        <p>看看哪些知识点反复答错，哪些一度答对、复练时又错了。</p>
      </div>
      <a class="btn primary" href="#analysis">查看错题分析</a>
    </section>`;
}

function mistakeAnalysis() {
  const summary = summarizeMistakes(state, byId);
  const provider = PROVIDERS[analysisProvider];
  const shown = analysisResult && analysisResult.evidence === JSON.stringify(collectEvidence(summary))
    ? analysisResult : null;
  const topicList = summary.topics.map((topic, index) => `
    <li class="analysis-topic">
      <div>
        <strong>${esc(topic.name)}</strong>
        <p>${topic.items.length} 道错题 · ${topic.errors} 次实答错误 · ${topic.skips} 次未作答
          ${topic.relapse ? ` · ${topic.relapse} 道答对后又答错` : ''}
          ${topic.lastCorrect ? ` · ${topic.lastCorrect} 道最近答对` : ''}</p>
      </div>
      ${button('复练','analysis-review-topic','small',`data-topic="${index}" aria-label="复练 ${esc(topic.name)}"`)}
    </li>`).join('');
  return `
    <a class="back" href="#wrong">${icon('back',14)} 返回我的错题</a>
    <header class="page-intro"><h1>AI 错题分析</h1><p>找出容易混淆的知识点，安排下一轮复习。</p></header>
    ${summary.total ? `
      <section class="panel analysis-panel">
        <h2>错题本统计</h2>
        <div class="analysis-metrics">
          <div><strong>${summary.total}</strong><span>错题数</span></div>
          <div><strong>${summary.repeated}</strong><span>至少答错两次的题</span></div>
          <div><strong>${summary.relapsed}</strong><span>答对后又答错的题</span></div>
          <div><strong>${summary.skips}</strong><span>未作答次数</span></div>
        </div>
        <details ${summary.topics.length <= 5 ? 'open' : ''}>
          <summary>按知识点查看 ${summary.topics.length} 组错题</summary>
          <ul class="analysis-topics">${topicList}</ul>
        </details>
      </section>
      <section class="panel analysis-panel">
        <h2>生成 AI 复习报告</h2>
        <form id="analysis-form" autocomplete="off">
          <div class="analysis-fields">
            <label>AI 服务商
              <select id="analysis-provider" ${analysisRequest ? 'disabled' : ''}>
                ${Object.entries(PROVIDERS).map(([id, entry]) => `
                  <option value="${id}" ${id === analysisProvider ? 'selected' : ''}>${entry.label}</option>`).join('')}
              </select>
            </label>
            <label>${provider.label} API Key
              <input id="analysis-key" type="password" autocomplete="off" autocapitalize="off" spellcheck="false"
                maxlength="256" placeholder="粘贴 API Key" required ${analysisRequest ? 'disabled' : ''}>
            </label>
          </div>
          <p class="analysis-note">
            点击生成后，浏览器会把知识点统计和 ${Math.min(SAMPLE_LIMIT, summary.total)} 道代表题的题干、选项及作答记录直接发送给 ${provider.label}。
            网站仅在本次请求使用密钥，服务商可能收取 API 用量费用。
            <a href="${provider.keyPage}" target="_blank" rel="noopener noreferrer">获取 ${provider.label} API Key</a>
          </p>
          <div class="analysis-actions">
            <button class="btn primary" type="submit" ${analysisRequest ? 'disabled' : ''}>
              ${analysisRequest ? '正在生成报告…' : '发送错题并生成报告'}
            </button>
            ${analysisRequest ? button('取消','analysis-cancel','small') : ''}
          </div>
          <p class="analysis-status" role="status">${analysisRequest ? `正在等待 ${provider.label} 返回分析` : ''}</p>
          ${analysisError ? `<p class="analysis-error" role="alert">${esc(analysisError)}</p>` : ''}
        </form>
      </section>
      ${shown ? analysisReport(shown) : ''}
    ` : empty('wrong','错题本里暂时没有题','练习提交或模拟交卷后，回到错题本生成分析。')}
  `;
}

function analysisReport({ report, label }) {
  return `
    <section class="panel analysis-panel analysis-report" aria-labelledby="ai-report-title">
      <div class="analysis-report-header">
        <h2 id="ai-report-title" tabindex="-1">AI 复习报告</h2>
        <span class="tag gray">${esc(label)}</span>
      </div>
      <p>${esc(report.summary)}</p>
      ${report.findings.map(item => `
        <article class="analysis-finding">
          <h3>${esc(item.topic)}</h3>
          <p>${esc(item.evidence)}</p>
          <p><strong>怎么复习</strong> ${esc(item.action)}</p>
          ${item.questionIds.map(id => {
            const question = byId[id];
            const label = `复练第 ${question.examId} 次 · ${question.type === 'single' ? '单选' : '多选'} ${question.number}`;
            return button(label, 'one-practice', 'small', `data-id="${id}"`);
          }).join('')}
        </article>
      `).join('')}
      ${report.review.length ? `
        <h3>复测安排</h3>
        <ol class="analysis-review">
          ${report.review.map(item => `<li><strong>${esc(item.when)}</strong> ${esc(item.task)}</li>`).join('')}
        </ol>
      ` : ''}
      <p class="analysis-note">报告依据错题本和代表题生成。复练后的作答结果可以帮助你确认哪些知识点仍不稳定。</p>
    </section>
  `;
}

function cancelAnalysis() {
  const request = analysisRequest;
  analysisRequest = null;
  request?.abort();
}

async function generateAnalysis(event) {
  if (event.target.id !== 'analysis-form') return;
  event.preventDefault();
  if (analysisRequest || route() !== 'analysis') return;

  const field = $('#analysis-key');
  const key = field.value.trim();
  field.value = '';
  const providerId = analysisProvider;
  const evidence = collectEvidence(summarizeMistakes(state, byId));
  if (!evidence.错题总数) return;
  const request = new AbortController();
  analysisRequest = request;
  analysisError = '';
  const timeout = setTimeout(() => request.abort(new Error('等待 AI 响应超时，请重试或切换服务商。')), 90000);
  render();
  try {
    const report = await requestAnalysis(providerId, key, evidence, request.signal);
    if (analysisRequest !== request) return;
    analysisResult = { report, label: PROVIDERS[providerId].label, evidence: JSON.stringify(evidence) };
  } catch (error) {
    if (analysisRequest !== request) return;
    analysisError = error.message;
  } finally {
    clearTimeout(timeout);
    if (analysisRequest === request) {
      analysisRequest = null;
      render();
      if (!analysisError) $('#ai-report-title')?.focus();
      else $('#analysis-key')?.focus({ preventScroll: true });
    }
  }
}

function reviewResult(id) {
  const result = state.history.find(h=>h.id===id);
  if (!result) return empty('exam','这份成绩还不存在','请先完成一次模拟考试。');
  const qs = result.ids.map(id=>byId[id]);
  const mistakes = qs.filter(q=>!grade(q,result.answers[q.id]||[]).correct);
  const display = onlyWrong ? mistakes : qs;
  return `<a class="back" href="#records">${icon('back',14)} 返回学习记录</a><section class="result-hero"><div class="score">${result.score}<small> / 100</small></div><div><div class="eyebrow">KEEP GROWING</div><h1>第 ${result.examId} 次认证 · 模拟回顾</h1><p>答对 ${result.correctCount} / 30 题 · ${result.duration} 分钟制<br>${formatDate(result.endedAt)} · ${result.reason==='timeout'?'时间到，自动交卷':'已提交试卷'}</p></div>${mistakes.length?button('重练本卷错题 '+icon('arrow',14),'result-practice','primary',`data-result="${result.id}"`):button('再练一份真题','home','primary')}</section><div class="section-heading"><div><h2>答案与回顾</h2><p>错题已加入错题本；以下是本次作答的完整记录</p></div>${button(onlyWrong?'查看全部':'只看错题（'+mistakes.length+'）','toggle-result','small')}</div>${display.length?display.map((q,i)=>{const selected=result.answers[q.id]||[],g=grade(q,selected);return `<details class="panel review-item"><summary><span class="result-dot ${g.correct?'':'bad'}">${g.correct?'✓':'×'}</span><span><span class="tag gray">${q.type==='single'?'单选':'多选'} ${q.number}</span> &nbsp;${esc(q.stem)}</span></summary><div class="review-body"><div class="review-options">${optionsHTML(q,selected,true,true)}</div>${explanation(q,selected,false)}</div></details>`;}).join(''):empty('check','本次全部答对','保持节奏，换一份真题检验掌握程度。')}`;
}
function records() {
  const s = stats();
  return `${intro('YOUR LEARNING FOOTPRINT','学习记录','每一次认真作答，都留下了进步的痕迹。')}<div class="section-heading"><span class="tag gray">仅保存在当前浏览器 · 不跨设备同步</span><div style="display:flex;gap:8px">${button(icon('download',14)+' 导出备份','export','small')}${button(icon('upload',14)+' 恢复备份','import','small')}</div></div><section class="stats"><div class="stat"><div><div class="stat-label">累计提交</div><div class="stat-value">${state.attempts.length}<small>次作答</small></div></div></div><div class="stat"><div><div class="stat-label">已练习题目</div><div class="stat-value">${s.done}<small>/ 300 题（去重）</small></div></div></div><div class="stat"><div><div class="stat-label">完成模拟</div><div class="stat-value">${state.history.length}<small>份试卷</small></div></div></div></section>${state.history.length?`<div class="panel" style="margin-bottom:25px"><div class="section-heading"><h2>最近模拟成绩</h2><span class="tag gray">满分 100</span></div><div class="record-bars" role="img" aria-label="最近${Math.min(10,state.history.length)}次模拟成绩：${state.history.slice(0,10).reverse().map(h=>h.score).join('、')}">${state.history.slice(0,10).reverse().map(h=>`<div class="record-bar"><b>${h.score}</b><span style="height:${Math.max(h.score,1)}%"></span><small>第${h.examId}次</small></div>`).join('')}</div></div><div class="section-heading"><h2>模拟考试历史</h2><span class="right-label">点击回顾查看答案与解析</span></div><div class="list">${state.history.map(h=>`<article class="record-card"><div class="record-score">${h.score}</div><div class="record-meta"><h3>第 ${h.examId} 次师资认证 · T1</h3><p>${formatDate(h.endedAt)} · ${h.duration} 分钟制 · 答对 ${h.correctCount} / 30 题</p></div><a class="btn small" href="#result/${h.id}">查看回顾 ${icon('arrow',13)}</a></article>`).join('')}</div>`:empty('chart','还没有模拟考试记录','平时多练一题，考场就多一分从容。')}`;
}
function about() {
  return `${intro('ABOUT ZHIXU','让练习有序，让备考从容','一个为 PTA T1 备考者整理的免费真题练习空间。')}<article class="panel prose"><h2>题目从哪里来？</h2><p>本站依据用户提供的第 1—10 次 CCF PTA T1 试卷整理，共 300 道题。每道题都保留届次、原题号、来源文件和页码；不同届次的重复题分别保留。本站为个人整理的练习工具，非 CCF 官方平台。</p><h2>答案和解析有什么区别？</h2><p>自动判分依据 PDF 所附参考答案。补充解析是本站另行整理的学习说明，不是原卷解析，也不等同于官方结论。原卷存在疑点的题目，会保留原答案并单独提示。涉及法规的说明提供权威来源链接，旧题按题干规定的历史背景理解。</p><h2>怎样计分？</h2><p>每卷 20 道单选，每题 3 分；10 道多选，每题 4 分，共 100 分。多选必须完整选中全部正确选项且不含错误项，少选、多选、错选均得 0 分，漏答也得 0 分。这是本站练习计分规则。练习提交后揭晓答案，模拟考试交卷后统一揭晓。</p><h2>模拟时间如何设置？</h2><p>默认 45 分钟，另可选 60 分钟。45 分钟参考<a href="https://pta.ccf.org.cn/cms/show.action?channelid=0000000114&code=publish_ff80808178ae1c9d0178ae34ff2d000a&newsid=467a0143729f49e39b860f3d06222631&siteid=100000" target="_blank" rel="noopener noreferrer">第十次官方考试安排</a>；较早的部分试卷为 60 分钟。刷新、切换页面和关闭浏览器都不会暂停倒计时，回来时如已到时，将自动交卷。</p><h2>我的记录会上传吗？</h2><p>练习进度、错题、收藏和成绩存放在当前浏览器的本地存储中，生成 AI 错题报告时，只有在你主动点击发送后，浏览器才会把知识点统计和代表题的作答记录直接发送给所选服务商。API Key 仅用于这次请求。更换设备、换浏览器或在不同 App 内打开，不会自动同步；清理浏览器数据会清除记录。建议定期在“学习记录”中导出 JSON 备份，在其他设备恢复。免登录，免费练习，不提供班级管理或收费服务。</p><h2>分享给一起备考的人</h2><p>点击右上角“分享题库”即可复制网址。若社交 App 的内置浏览器限制访问，可复制链接到系统浏览器打开。每个人拥有自己独立的本地练习记录。</p><h2>题源清单</h2><div class="sources-list">${data.exams.map(e=>`${esc(e.sourceFile)}<br>`).join('')}</div><p style="margin-top:20px">题库版本：1.0 · 整理日期：2026 年 11 月 11 日</p></article>`;
}
function render() {
  if (!data) return;
  const r = route(), changed = r !== lastRoute; lastRoute = r;
  let content;
  if (r==='home') content=home();
  else if (r==='practice') content=study(false);
  else if (r==='exam') content=state.exam?study(true):examLanding();
  else if (r==='wrong'||r==='favorites') content=collection(r);
  else if (r==='analysis') content=mistakeAnalysis();
  else if (r==='records') content=records();
  else if (r.startsWith('result/')) content=reviewResult(r.slice(7));
  else if (r==='about') content=about();
  else content=home();
  $('#app').innerHTML = shell(content);
  if (changed) { window.scrollTo(0,0); $('#content').focus({preventScroll:true}); }
  updateTimers();
}
function launchPractice(ids, label) {
  if (!ids.length) { toast('这个范围里还没有题目'); return; }
  const start = () => { state.practice=practiceSession(ids,label); save(); go('practice'); };
  if (state.practice && Object.keys(state.practice.submitted).length < state.practice.ids.length) confirmDialog('开始新的练习？','已有答题记录、错题和收藏会保留；新的练习会替换上次的续练位置。','开始练习',start);
  else start();
}
function completeExam(reason='manual') {
  if (!state.exam) return;
  const result=finishExam(state,byId,reason);
  save();
  if ($('#dialog').open) $('#dialog').close();
  dialogAction=null;
  onlyWrong=false;
  go('result/'+result.id);
  if (reason==='timeout') toast('模拟时间已到，试卷已自动提交');
}
function updateTimers() {
  if (!state?.exam) return;
  const seconds=secondsLeft(state.exam);
  if (seconds<=0) { completeExam('timeout'); return; }
  document.querySelectorAll('[data-timer]').forEach(el=>{el.textContent=timeText(seconds);el.parentElement.classList.toggle('urgent',seconds<=300);});
}
function download(text, name) {
  const url=URL.createObjectURL(new Blob([text],{type:'application/json;charset=utf-8'}));
  const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),5000);
}
document.addEventListener('click',async event=>{
  const el=event.target.closest('[data-action]');
  if (!el || el.disabled || !state) return;
  const action=el.dataset.action;
  if (state.exam && secondsLeft(state.exam)<=0 && !action.startsWith('dialog')) { completeExam('timeout'); return; }
  const isExam=route()==='exam'&&!!state.exam;
  const session=isExam?state.exam:state.practice;
  if (action==='dialog-cancel') { $('#dialog').close();dialogAction=null;return; }
  if (action==='dialog-confirm') { const run=dialogAction;dialogAction=null;$('#dialog').close();run?.();return; }
  if (action==='home') { go('home'); return; }
  if (action==='share') {
    const url=location.origin+location.pathname;
    try { await navigator.clipboard.writeText(url);toast('题库链接已复制，可以分享给一起备考的人'); }
    catch { const d=$('#dialog'); d.innerHTML=`<h2 id="dialog-title">分享真题题库</h2><p>长按或选中下方网址复制，在浏览器中打开即可练习。</p><input aria-label="题库网址" value="${esc(url)}" readonly style="width:100%;padding:12px;margin-top:15px;border:1px solid #dce4d6;border-radius:8px"><div class="dialog-actions">${button('完成','dialog-cancel','primary')}</div>`;d.showModal();d.querySelector('input').select(); }
    return;
  }
  if (action==='all-practice') { launchPractice(data.questions.map(q=>q.id),'全部真题 · 顺序练习');return; }
  if (action==='resume-practice') { go('practice');return; }
  if (action==='filtered-practice'||action==='random-practice') {
    const edition=$('#practice-exam')?.value||'all', type=$('#practice-type')?.value||'all';
    const ids=data.questions.filter(q=>(edition==='all'||q.examId===Number(edition))&&(type==='all'||q.type===type)).map(q=>q.id);
    launchPractice(action==='random-practice'?shuffled(ids):ids,`${edition==='all'?'全部真题':'第 '+edition+' 次认证'} · ${action==='random-practice'?'随机练习':type==='single'?'单选专项':type==='multiple'?'多选专项':'顺序练习'}`);return;
  }
  if (action==='edition-practice') { const edition=Number(el.dataset.exam);launchPractice(data.questions.filter(q=>q.examId===edition).map(q=>q.id),`第 ${edition} 次认证 · 真题练习`);return; }
  if (action==='one-practice') { launchPractice([el.dataset.id],'单题巩固');return; }
  if (action==='collection-practice') { const kind=el.dataset.kind;launchPractice(shuffled(state[kind]),kind==='wrong'?'错题巩固':'收藏练习');return; }
  if (action==='favorite') {
    const id=el.dataset.id;
    if (!byId[id]) return;
    const i=state.favorites.indexOf(id);
    if(i>=0)state.favorites.splice(i,1);else state.favorites.push(id);
    save();render();toast(i>=0?'已取消收藏':'已加入收藏');return;
  }
  if (action==='mastered') { state.wrong=state.wrong.filter(id=>id!==el.dataset.id);save();render();toast('已标记掌握，继续保持');return; }
  if (action==='analysis-cancel') { cancelAnalysis(); render(); return; }
  if (action==='analysis-review-topic') {
    const topic = summarizeMistakes(state, byId).topics[Number(el.dataset.topic)];
    if (topic) launchPractice(topic.items.map(item => item.question.id), `${topic.name} · 错题复练`);
    return;
  }
  if (action==='duration') { duration=Number(el.dataset.minutes);render();return; }
  if (action==='start-exam') {
    if (state.exam) { go('exam');toast('请先完成正在进行的模拟考试');return; }
    const edition=Number(el.dataset.exam);
    state.exam=examSession(edition,data.questions.filter(q=>q.examId===edition).map(q=>q.id),duration);save();go('exam');return;
  }
  if (action==='resume-exam') {go('exam');return;}
  if (action==='finish-exam') {
    if (!state.exam) return;
    const blank=state.exam.ids.filter(id=>!state.exam.answers[id]?.length).length;
    confirmDialog('确认提交试卷？',blank?`还有 ${blank} 道题没有作答，未答题将按 0 分计。提交后可查看完整答案与解析。`:'全部题目已作答。提交后可查看成绩、答案和解析。','确认交卷',()=>completeExam());return;
  }
  if (action==='export'||action==='export-raw') {
    const raw=action==='export-raw'?store.raw():null;
    download(raw||JSON.stringify({app:'zhixu-pta-t1',exportedAt:new Date().toISOString(),...state},null,2),`知序-PTA备份-${new Date().toLocaleDateString('sv-SE')}.json`);toast('备份已生成，请保存在安全的位置');return;
  }
  if (action==='import') {$('#import-file').value='';$('#import-file').click();return;}
  if (action==='toggle-result') {onlyWrong=!onlyWrong;render();return;}
  if (action==='result-practice') {
    const result=state.history.find(h=>h.id===el.dataset.result);
    launchPractice(result.ids.filter(id=>!grade(byId[id],result.answers[id]||[]).correct),`第 ${result.examId} 次 · 错题巩固`);return;
  }
  if (!session) return;
  if (action==='select') {
    const q=byId[session.ids[session.index]], key=el.dataset.key;
    if ((!isExam && session.submitted[q.id])||!q.options.some(o=>o.key===key)) return;
    const current=session.answers[q.id]||[];
    session.answers[q.id]=q.type==='single'?[key]:current.includes(key)?current.filter(k=>k!==key):[...current,key].sort();save();render();return;
  }
  if (action==='submit-practice') {
    if(isExam)return;
    const q=byId[session.ids[session.index]], selected=session.answers[q.id]||[];
    if (!selected.length||session.submitted[q.id]) return;
    const id=uid();recordAttempt(state,q,selected,id,'practice');session.submitted[q.id]=id;save();render();return;
  }
  if (action==='previous'||action==='next'||action==='jump') {
    session.index=Math.max(0,Math.min(session.ids.length-1,action==='jump'?Number(el.dataset.index):session.index+(action==='next'?1:-1)));save();render();window.scrollTo({top:0,behavior:'instant'});return;
  }
  if (action==='reshuffle') {launchPractice(shuffled(session.ids),session.label);return;}
  if (action==='practice-complete') {toast(`本轮已提交 ${Object.keys(session.submitted).length} / ${session.ids.length} 题，记录已保存`);go('home');}
});
document.addEventListener('change',event=>{
  if (event.target.id === 'analysis-provider') {
    if (Object.hasOwn(PROVIDERS, event.target.value)) {
      analysisProvider = event.target.value;
      analysisError = '';
      render();
      $('#analysis-provider')?.focus({ preventScroll: true });
    }
    return;
  }
  if (event.target.id==='collection-exam') collectionFilter.exam=event.target.value;
  else if (event.target.id==='collection-type') collectionFilter.type=event.target.value;
  else return;
  render();
});
document.addEventListener('input',event=>{
  if(event.target.id!=='collection-search')return;
  const start=event.target.selectionStart;
  collectionFilter.search=event.target.value;
  render();
  const search=$('#collection-search');search.focus();search.setSelectionRange(start,start);
});
$('#import-file').addEventListener('change',async event=>{
  const file=event.target.files[0];if(!file)return;
  if(file.size>10*1024*1024){toast('备份不能大于 10 MB');return;}
  try {
    const imported=validateState(JSON.parse(await file.text()),byId);
    confirmDialog('恢复这份备份？',`将恢复 ${imported.attempts.length} 次作答、${imported.favorites.length} 道收藏和 ${imported.history.length} 份模拟成绩，并替换当前浏览器的记录。建议先导出当前备份。`,'恢复并替换',()=>{state=imported;warning='';const saved=store.restore(state);go('records');render();updateTimers();toast(saved?'备份已恢复':'备份已载入，本地保存失败，请保留备份文件');});
  } catch(error) {toast('无法恢复：'+(error instanceof SyntaxError?'文件不是有效的 JSON 备份':error.message));}
});
$('#dialog').addEventListener('cancel',()=>{dialogAction=null;});
document.addEventListener('submit', generateAnalysis);
window.addEventListener('hashchange',()=>{
  if (route() !== 'analysis') {
    cancelAnalysis();
    analysisError = '';
  }
  render();
});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)updateTimers();});
window.addEventListener('storage',event=>{if(event.key===STORAGE_KEY&&store){state=store.load();render();updateTimers();}});
async function boot() {
  try {
    const response=await fetch('./data/questions.json');
    if(!response.ok)throw new Error('题库加载失败');
    data=await response.json();byId=Object.fromEntries(data.questions.map(q=>[q.id,q]));
    store=storageAdapter(byId,message=>{warning=message;});state=store.load();
    render();updateTimers();setInterval(updateTimers,1000);
  } catch(error) {
    $('#app').innerHTML=`<div class="loading-error"><span class="brand-mark" style="margin:auto">序</span><h1>题库暂时未能打开</h1><p>请检查网络连接并刷新页面。如果是本地使用，请通过启动脚本打开网站。</p><button class="btn primary" id="reload">重新加载</button></div>`;
    $('#reload').onclick=()=>location.reload();
    console.error(error);
  }
}
boot();
