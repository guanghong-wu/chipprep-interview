'use strict';

let jobMap = new Map(), jobLevel = 'core', jobDimension = 'all', detailDisplay = 'full', activeExam = null;
let articleMap = new Map(), articleQuestionMap = new Map();
let detailRenderToken = 0;
const detailFiles = new Map();
const REPO_SCOPE = 'source:llm-interview-notes';
const BAIDU_JOB = 'baidu-training';

function isExam() { return scope === `exam:${BAIDU_JOB}` && !!activeExam; }
function currentJob() { return jobMap.get(scope.startsWith('job:') ? scope.slice(4) : isExam() ? activeExam.jobId : ''); }
function jobIds(profile, level = jobLevel) {
  if (level === 'article') return [...new Set(articleForJob(profile)?.primaryQuestionIds || [])];
  return profile ? [...new Set(level === 'core' ? profile.coreQuestionIds : [...profile.coreQuestionIds, ...profile.relatedQuestionIds])] : [];
}
function articleForJob(profile = jobMap.get(BAIDU_JOB)) { return articleMap.get(profile?.articleCollectionId); }
function questionForDisplay(q, forceArticle = false) {
  if (!q) return q;
  const articleView = forceArticle || (scope.startsWith('job:') && jobLevel === 'article') || (isExam() && activeExam.sourceMode === 'article');
  const overlay = articleView && database.articleAnswerOverlays?.[q.id];
  return overlay ? {...q,...overlay,articleView:true} : q;
}
function questionArticleLabel(id) {
  const items = (articleQuestionMap.get(id) || []).filter(item => item.primaryQuestionId === id);
  return items.length ? items.map(item => `知乎Q${item.originalNumber}`).join(' / ') : '';
}
function articleSearchIds(query) {
  const match = query.match(/^知乎(?:推理)?\s*(?:第\s*)?q?\s*(\d+)\s*题?$/i);
  if (!match) return null;
  const item = articleForJob()?.items.find(row => row.originalNumber === Number(match[1]));
  return item ? [item.primaryQuestionId] : [];
}
function articleReference(id) {
  const items = articleQuestionMap.get(id) || [], article = articleForJob();
  return items.length && article ? {title:`知乎推理面试原文 · ${items.map(item => `Q${item.originalNumber}`).join('、')}`,url:article.url} : null;
}
function extraQuestionPool() {
  if (isExam()) return activeExam.questionIds.filter(id => !activeExam.reviewOnly || activeExam.ratings[id] === 'review').map(id => questionMap.get(id)).filter(Boolean);
  if (scope === REPO_SCOPE) return questions.filter(q => q.sourceId === 'llm-interview-notes');
  if (scope.startsWith('job:')) return jobIds(currentJob()).map(id => questionMap.get(id)).filter(q => q && (jobDimension === 'all' || q.baiduDimensions?.includes(jobDimension)));
  return null;
}
function extraScopeName() {
  if (isExam()) return activeExam.reviewOnly ? '百度训练加速 · 本次薄弱题' : '百度训练加速 · 20题模拟自测';
  if (scope.startsWith('job:')) return jobLevel === 'article' ? '百度训练加速 · 知乎推理补充' : currentJob()?.title;
  if (scope === REPO_SCOPE) return 'llm-interview-notes 全量题库';
  return '';
}
function extraState() { return {jobLevel, jobDimension, detailDisplay, activeExam}; }
function validExtraScope(value) { return value === REPO_SCOPE || value === `job:${BAIDU_JOB}` || value === `exam:${BAIDU_JOB}`; }
function setupJobTools() {
  jobMap = new Map((database.jobProfiles || []).map(profile => [profile.id, profile]));
  articleMap = new Map((database.articleCollections || []).map(article => [article.id, article]));
  articleQuestionMap = new Map();
  for (const article of articleMap.values()) for (const item of article.items) {
    for (const id of item.questionIds) {
      if (!articleQuestionMap.has(id)) articleQuestionMap.set(id, []);
      articleQuestionMap.get(id).push(item);
      const q = questionMap.get(id);
      if (q) q.searchText += ` 知乎q${item.originalNumber} ${item.title}`.toLocaleLowerCase();
    }
  }
}
function restoreJobTools(hash) {
  jobLevel = ['all','article'].includes(initialState.jobLevel) ? initialState.jobLevel : 'core';
  detailDisplay = initialState.detailDisplay === 'quick' ? 'quick' : 'full';
  const candidate = initialState.activeExam;
  const profile = jobMap.get(candidate?.jobId);
  const related = new Set(jobIds(profile, 'all'));
  if (profile && Array.isArray(candidate.questionIds) && candidate.questionIds.length === 20 && new Set(candidate.questionIds).size === 20 && candidate.questionIds.every(id => related.has(id))) {
    const cleanMap = (object, validate) => Object.fromEntries(Object.entries(object || {}).filter(([id, value]) => candidate.questionIds.includes(id) && validate(value)));
    const sourceMode = candidate.sourceMode === 'article' ? 'article' : 'job';
    if (sourceMode !== 'article' || candidate.questionIds.every(id => jobIds(profile,'article').includes(id))) activeExam = {jobId:profile.id,sourceMode,questionIds:[...candidate.questionIds], startedAt:Number.isFinite(candidate.startedAt) ? candidate.startedAt : Date.now(), ratings:cleanMap(candidate.ratings, value => ['mastered','review'].includes(value)), viewed:cleanMap(candidate.viewed, value => value === true), reviewOnly:candidate.reviewOnly === true};
  }
  const jobId = hash.get('job');
  if (jobMap.has(jobId)) {
    scope = `job:${jobId}`; sectionFilter = 'all'; statusFilter = 'all';
    jobLevel = ['all','article'].includes(hash.get('level')) ? hash.get('level') : 'core';
  } else if (hash.get('source') === 'llm-interview-notes') {
    scope = REPO_SCOPE; sectionFilter = 'all'; statusFilter = 'all';
  }
  const dimension = hash.get('dimension') || initialState.jobDimension;
  jobDimension = jobMap.get(BAIDU_JOB)?.dimensions.some(item => item.id === dimension) ? dimension : 'all';
  if (hash.get('exam') === BAIDU_JOB && activeExam) scope = `exam:${BAIDU_JOB}`;
  if (scope.startsWith('exam:') && !activeExam) scope = `job:${BAIDU_JOB}`;
  if (isExam()) { learningMode = 'quiz'; orderMode = 'sequential'; sectionFilter = 'all'; statusFilter = 'all'; }
}
function extendQuestionHash(hash) {
  if (scope.startsWith('job:')) {
    hash.set('job', scope.slice(4)); hash.set('level', jobLevel);
    if (jobDimension !== 'all') hash.set('dimension', jobDimension);
  }
  if (scope === REPO_SCOPE) hash.set('source', 'llm-interview-notes');
  if (isExam()) { hash.set('exam', BAIDU_JOB); if(activeExam.reviewOnly)hash.set('round','review'); }
}
function extraJumpScope(id) {
  if (isExam() && activeExam.questionIds.includes(id)) { if(activeExam.ratings[id] !== 'review')activeExam.reviewOnly=false; return scope; }
  if (scope.startsWith('job:') && jobIds(currentJob(), 'all').includes(id)) {
    if (jobLevel === 'article' && !jobIds(currentJob(),'article').includes(id)) jobLevel = jobIds(currentJob(),'core').includes(id) ? 'core' : 'all';
    else if (jobLevel !== 'article' && !jobIds(currentJob(), 'core').includes(id)) jobLevel = 'all';
    if (!questionMap.get(id)?.baiduDimensions?.includes(jobDimension)) jobDimension = 'all';
    return scope;
  }
  if (scope === REPO_SCOPE && questionMap.get(id)?.sourceId === 'llm-interview-notes') return scope;
  return '';
}

function renderJobControls() {
  const job = currentJob(), exam = isExam();
  $('learning-scope').value = job ? `job:${job.id}` : scope === REPO_SCOPE ? REPO_SCOPE : 'all';
  $('job-panel').hidden = !job;
  $('job-launch').classList.toggle('active', !!job);
  $('repo-launch').classList.toggle('active', scope === REPO_SCOPE);
  $('repo-topic-count').textContent = questions.filter(q => q.sourceId === 'llm-interview-notes').length;
  if (job) {
    const article = articleForJob(job), requestedMode = jobLevel === 'article' ? 'article' : 'job';
    $('job-title').textContent = job.title;
    $('job-description').textContent = job.description;
    $('job-question-count').textContent = jobLevel === 'article' && article ? `知乎原文 ${article.coveredQuestionCount} 问 · 同义合并为 ${article.primaryQuestionIds.length} 项练习` : `${job.coreQuestionIds.length} 题核心必练 · ${jobIds(job, 'all').length} 题岗位相关`;
    $('job-level').value = jobLevel;
    $('job-dimension').innerHTML = '<option value="all">全部能力方向</option>' + job.dimensions.map(item => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.title)}</option>`).join('');
    $('job-dimension').value = jobDimension;
    $('job-filters').hidden = exam;
    $('exam-banner').hidden = !exam;
    $('start-exam').textContent = activeExam && activeExam.sourceMode === requestedMode ? '继续本次自测' : requestedMode === 'article' ? '从知乎专题抽20题自测' : '抽20题模拟自测';
    $('new-exam').hidden = !activeExam;
    $('job-article-strip').hidden = !article || exam;
    if (article) {
      $('job-article-launch').textContent = `知乎推理补充 · 原文${article.coveredQuestionCount}问`;
      $('job-article-launch').classList.toggle('active', jobLevel === 'article');
    }
    if (exam) {
      $('exam-progress').textContent = `${activeExam.reviewOnly?'本次薄弱题复习 · ':''}本次 ${Object.keys(activeExam.ratings).length} / 20 题已自评 · ${Object.keys(activeExam.viewed).length} 题已对照答案`;
    }
  }
  ['section-filter','status-filter','random-mode','sequential-mode','study-mode'].forEach(id => { $(id).disabled = exam; });
  $('learning-mode-description').textContent = exam ? '20道岗位题，先回答再对照详解；掌握情况由你自评。' : learningMode === 'study' ? '答案直接显示，先理解，再记忆。' : '先用自己的话回答，再对照答案与讲解。';
  $('reveal-button').querySelector('span').textContent = revealed ? '收起答案与讲解' : '查看答案与详细解析';
  $('question-job-note').hidden = !job || !questionMap.get(currentId)?.baiduDimensions?.length;
  if (!$('question-job-note').hidden) $('question-job-note').textContent = '对应岗位能力：' + (questionMap.get(currentId).baiduDimensions || []).map(id => job.dimensions.find(item => item.id === id)?.title).filter(Boolean).join(' · ');
}

function markExamViewed() {
  if (isExam() && currentId && activeExam.questionIds.includes(currentId)) activeExam.viewed[currentId] = true;
}
function markExamRating(status) {
  if (isExam() && currentId && activeExam.questionIds.includes(currentId)) { activeExam.ratings[currentId] = status; markExamViewed(); }
}
function examCompletionText() {
  if (!isExam()) return '';
  const ratings = Object.values(activeExam.ratings), mastered = ratings.filter(value => value === 'mastered').length;
  return `本次20题已对照答案 ${Object.keys(activeExam.viewed).length} 题，自评已掌握 ${mastered} 题、还需复习 ${ratings.length - mastered} 题，未自评 ${20 - ratings.length} 题。这是你本次的自评记录，不是自动判分。`;
}
function startJobExam(fresh = false) {
  const profile = jobMap.get(BAIDU_JOB); if (!profile) return;
  const sourceMode = jobLevel === 'article' ? 'article' : 'job';
  if (fresh || !activeExam || activeExam.sourceMode !== sourceMode) {
    const core = shuffle(jobIds(profile, 'core')), related = shuffle(jobIds(profile, 'all'));
    const article = shuffle(jobIds(profile,'article'));
    const selected = [];
    const candidates = sourceMode === 'article' ? article : [...core,...related];
    for (const dimension of profile.dimensions) {
      const match = candidates.find(id => !selected.includes(id) && questionMap.get(id)?.baiduDimensions?.includes(dimension.id));
      if (match) selected.push(match);
    }
    if (sourceMode === 'job') {
      let count = selected.filter(id=>article.includes(id)).length;
      for (const id of article) { if (count >= 4 || selected.length >= 20) break; if (!selected.includes(id)) {selected.push(id);count++;} }
    }
    for (const id of sourceMode === 'article' ? article : core) { if (selected.length >= 20) break; if (!selected.includes(id)) selected.push(id); }
    if (sourceMode === 'job') for (const id of related) { if (selected.length >= 20) break; if (!selected.includes(id)) selected.push(id); }
    if (selected.length !== 20) { toast('岗位题单尚未加载完整，请刷新后重试'); return; }
    activeExam = {jobId:profile.id,sourceMode,questionIds:shuffle(selected), startedAt:Date.now(), ratings:{}, viewed:{}};
  }
  scope = `exam:${BAIDU_JOB}`; sectionFilter = 'all'; statusFilter = 'all'; orderMode = 'sequential'; learningMode = 'quiz';
  activeExam.reviewOnly = false;
  currentId = activeExam.questionIds.find(id => !activeExam.ratings[id]) || activeExam.questionIds[0];
  closeSidebar(); rebuildQueue(true); window.scrollTo({top:0, behavior:'instant'});
}

function restartExamRound() {
  if (!isExam()) return false;
  activeExam.ratings = {}; activeExam.viewed = {}; activeExam.reviewOnly = false; activeExam.startedAt = Date.now();
  rebuildQueue(); window.scrollTo({top:0,behavior:'instant'}); return true;
}
function reviewExamRound() {
  if (!isExam()) return false;
  if (!Object.values(activeExam.ratings).includes('review')) { toast('本次没有标记为需要复习的题目'); return true; }
  activeExam.reviewOnly = true; rebuildQueue(); window.scrollTo({top:0,behavior:'instant'}); return true;
}

function showJobEvidence() {
  const profile = jobMap.get(BAIDU_JOB); if (!profile) return;
  $('job-jd-link').href = profile.jdUrl;
  $('job-jd-link').textContent = `百度官方 JD · ${profile.jdCode}`;
  $('job-evidence-intro').textContent = profile.evidenceNote;
  $('job-evidence-list').innerHTML = profile.evidence.map(item => `<article class="evidence-card"><h3><a href="${escapeHtml(item.url)}" target="_blank" rel="noopener">${escapeHtml(item.title)}</a></h3><p class="evidence-meta">${escapeHtml(item.reportedDate || item.publishDate || '日期见原文')} · ${escapeHtml(item.role || '')}</p><p>${escapeHtml((item.questionTypes || []).join('；'))}</p><p class="evidence-limit">${escapeHtml(item.limitations || '')}</p></article>`).join('');
  openDialog('job-evidence-dialog');
}

async function renderDetailedAnswer(force = false) {
  const token = ++detailRenderToken, q = questionForDisplay(questionMap.get(currentId)), ref = q?.detailRef;
  const refs = q?.articleDetailRefs || (ref ? [ref] : []);
  $('detailed-answer').hidden = !refs.length;
  if (!refs.length) return;
  $('detail-quick').setAttribute('aria-pressed', String(detailDisplay === 'quick'));
  $('detail-full').setAttribute('aria-pressed', String(detailDisplay === 'full'));
  $('detail-content').hidden = detailDisplay !== 'full';
  if (detailDisplay !== 'full') return;
  $('detail-content').innerHTML = '<p class="detail-loading" role="status">正在加载详细解析…</p>';
  try {
    for (const item of refs) {
      if (!/^details\/[a-z0-9-]+\.json$/.test(item.file)) throw Error('Invalid detail path');
      if (force) detailFiles.delete(item.file);
    }
    const parts = await Promise.all(refs.map(async item => {
      if (!detailFiles.has(item.file)) detailFiles.set(item.file, fetch(`./${item.file}?v=${CONTENT_VERSION}`).then(response => {
        if (!response.ok) throw Error(`HTTP ${response.status}`);
        return response.json();
      }).then(data => { if (data.version !== CONTENT_VERSION || !data.entries) throw Error('Version mismatch'); return data.entries; }).catch(error => { detailFiles.delete(item.file); throw error; }));
      const entries = await detailFiles.get(item.file), part = entries[item.key];
      if (!part || !Array.isArray(part.details) || !part.details.length) throw Error('Missing detail');
      return part;
    }));
    let entry = parts[0];
    if (parts.length > 1) {
      entry = {details:[],groups:[]};
      parts.forEach((part,index)=>{
        const offset=entry.details.length;
        entry.details.push(...part.details);
        if(part.groups?.length)entry.groups.push(...part.groups.map(group=>({...group,start:group.start+offset})));
        else entry.groups.push({title:refs[index].title || '相关原理',start:offset,count:part.details.length});
      });
    }
    if (token !== detailRenderToken || currentId !== q.id || !revealed || detailDisplay !== 'full') return;
    const sectionsHtml = sections => sections.map(section => `<section class="detail-section"><h4>${escapeHtml(section.title)}</h4>${(section.paragraphs || []).map(paragraph => `<p>${escapeHtml(paragraph)}</p>`).join('')}${section.formula ? `<pre class="detail-formula" aria-label="公式">${escapeHtml(section.formula)}</pre>` : ''}${section.code ? `<div class="detail-code-label">${escapeHtml(section.language || '代码示例')}</div><pre><code>${escapeHtml(section.code)}</code></pre>` : ''}</section>`).join('');
    $('detail-content').innerHTML = entry.groups?.length ? entry.groups.map((group,index)=>`<details class="detail-subtopic" ${index===0?'open':''}><summary>${escapeHtml(group.title)}</summary>${sectionsHtml(entry.details.slice(group.start,group.start+group.count))}</details>`).join('') : sectionsHtml(entry.details);
  } catch {
    if (token === detailRenderToken && currentId === q.id && revealed) $('detail-content').innerHTML = '<p>详细解析暂时未能加载，快速回答仍可阅读。</p><button class="outline-button" id="retry-detail">重新加载详解</button>';
  }
}

function bindJobTools() {
  $('learning-scope').addEventListener('change', event => selectScope(event.target.value));
  $('job-launch').addEventListener('click', () => selectScope(`job:${BAIDU_JOB}`));
  $('job-article-launch').addEventListener('click', () => { jobLevel='article';jobDimension='all';selectScope(`job:${BAIDU_JOB}`); });
  $('paths-job-launch').addEventListener('click', () => { $('paths-dialog').close(); selectScope(`job:${BAIDU_JOB}`); });
  $('repo-launch').addEventListener('click', () => selectScope(REPO_SCOPE));
  $('job-level').addEventListener('change', event => { jobLevel = event.target.value; sectionFilter = 'all'; statusFilter = 'all'; rebuildQueue(); });
  $('job-dimension').addEventListener('change', event => { jobDimension = event.target.value; sectionFilter = 'all'; statusFilter = 'all'; rebuildQueue(); });
  $('job-evidence-button').addEventListener('click', showJobEvidence);
  $('start-exam').addEventListener('click', () => startJobExam());
  $('new-exam').addEventListener('click', () => startJobExam(true));
  $('exit-exam').addEventListener('click', () => selectScope(`job:${BAIDU_JOB}`));
  $('detailed-answer').addEventListener('click', event => {
    if (event.target.closest('#retry-detail')) { renderDetailedAnswer(true); return; }
    const control = event.target.closest('[data-detail-display]');
    if (control) { detailDisplay = control.dataset.detailDisplay; persist(); renderDetailedAnswer(); }
  });
}
