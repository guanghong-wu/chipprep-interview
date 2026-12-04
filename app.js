'use strict';

const $ = id => document.getElementById(id);
const STORAGE_KEY = 'chipprep-progress-v1';
const CONTENT_VERSION = 'knowledge-v7-zhihu';
const escapeHtml = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon = name => `<svg aria-hidden="true"><use href="#i-${name}"/></svg>`;
let database, questions = [], questionMap, chapterMap, sectionMap, pathMap;
let careerRole = 'all';
let records = {}, currentId, queue = [], scope = 'all', sectionFilter = 'all', statusFilter = 'all';
let orderMode = 'sequential', revealed = false, activeTab = 'answer';
let learningMode = 'study';
let timerElapsed = 0, timerStarted = 0, timerRunning = false, timerInterval;
let saveAvailable = true, toastTimeout, searchTimeout, initialState = {};

function toast(message) {
  $('toast').textContent = message;
  $('toast').hidden = false;
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => { $('toast').hidden = true; }, 3500);
}

function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({schema:'chipprep-v1', records, currentId, scope, sectionFilter, statusFilter, orderMode, learningMode, ...extraState()}));
    if (!saveAvailable) toast('本机自动保存已恢复');
    saveAvailable = true;
  } catch {
    if (saveAvailable) toast('浏览器暂时无法保存，请通过「练习记录」导出进度');
    saveAvailable = false;
  }
  $('draft-save-status').innerHTML = `<span class="save-dot"></span>${saveAvailable ? '已自动保存在当前设备' : '暂未保存 · 可导出进度'} `;
}

function cleanRecord(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return {
    draft: typeof value.draft === 'string' ? value.draft.slice(0,40000) : '',
    starred: value.starred === true,
    status: ['review','mastered'].includes(value.status) ? value.status : '',
    seen: value.seen === true || ['review','mastered'].includes(value.status),
    updatedAt: Number.isFinite(value.updatedAt) && value.updatedAt >= 0 ? Math.min(value.updatedAt, Date.now()) : 0
  };
}

function readStoredState() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    if (!parsed || typeof parsed !== 'object' || parsed.schema !== 'chipprep-v1') return;
    initialState = parsed;
    if (parsed.records && typeof parsed.records === 'object') {
      for (const [id,value] of Object.entries(parsed.records)) {
        const clean = cleanRecord(value);
        if (questionMap.has(id) && clean) records[id] = clean;
      }
    }
  } catch { saveAvailable = false; }
}

function getRecord(id = currentId) { return records[id] || {draft:'',starred:false,status:'',seen:false,updatedAt:0}; }
function updateRecord(patch, id = currentId) {
  if (!questionMap.has(id)) return;
  records[id] = {...getRecord(id), ...patch, updatedAt:Date.now()};
  persist();
}

function filteredQuestions() {
  const pool=extraQuestionPool() || (scope.startsWith('path:')?(pathMap.get(scope.slice(5))?.questionIds||[]).map(id=>questionMap.get(id)).filter(Boolean):questions);
  if (isExam()) return pool;
  return pool.filter(q => {
    const r = getRecord(q.id);
    if (scope === 'starred' && !r.starred) return false;
    if (scope === 'review' && r.status !== 'review') return false;
    if (scope.startsWith('chapter:') && q.chapterId !== scope.slice(8)) return false;
    if (sectionFilter !== 'all' && q.sectionId !== sectionFilter) return false;
    if (statusFilter === 'unpracticed' && r.seen) return false;
    if (['mastered','review'].includes(statusFilter) && r.status !== statusFilter) return false;
    return true;
  });
}

function shuffle(array) {
  const copy = [...array];
  for (let i=copy.length-1;i>0;i--) {
    const j = Math.floor(Math.random()*(i+1));
    [copy[i],copy[j]] = [copy[j],copy[i]];
  }
  return copy;
}

function rebuildQueue(keepCurrent = false) {
  queue = filteredQuestions().map(q => q.id);
  if (orderMode === 'random') queue = shuffle(queue);
  if (!keepCurrent || !queue.includes(currentId)) currentId = queue[0] || null;
  if (orderMode === 'random' && keepCurrent && currentId) queue = [currentId, ...queue.filter(id=>id!==currentId)];
  renderQuestion();
}

function renderNavigation() {
  document.querySelectorAll('[data-scope]').forEach(b => {
    b.classList.toggle('active', b.dataset.scope === scope);
    b.setAttribute('aria-current', b.dataset.scope === scope ? 'true' : 'false');
  });
  $('chapter-list').innerHTML = database.chapters.map(c => `<button class="chapter-button ${scope===`chapter:${c.id}`?'active':''}" data-chapter="${c.id}" ${scope===`chapter:${c.id}`?'aria-current="true"':''}><span class="chapter-index">${c.id.padStart(2,'0')}</span><span class="chapter-title">${escapeHtml(c.title)}</span><span class="chapter-total">${questions.filter(q=>q.chapterId===c.id).length}</span></button>`).join('');
  $('paths-launch').classList.toggle('active',scope.startsWith('path:'));
  let name = extraScopeName() || (scope === 'all' ? '全部题目' : scope === 'starred' ? '我的收藏' : scope === 'review' ? '待复习' : scope.startsWith('path:')?pathMap.get(scope.slice(5))?.title:chapterMap.get(scope.slice(8))?.title || '全部题目');
  $('breadcrumb').innerHTML = `题库 <span>／ ${escapeHtml(name)}</span>`;
  const pathSections=new Set((pathMap.get(scope.slice(5))?.questionIds||[]).map(id=>questionMap.get(id)?.sectionId));
  const extraSections = new Set((extraQuestionPool() || []).map(q => q.sectionId));
  const secs = extraQuestionPool() ? database.sections.filter(s => extraSections.has(s.id)) : scope.startsWith('chapter:') ? database.sections.filter(s=>s.chapterId===scope.slice(8)) : scope.startsWith('path:')?database.sections.filter(s=>pathSections.has(s.id)):database.sections;
  $('section-filter').innerHTML = '<option value="all">全部小节</option>' + secs.map(s=>`<option value="${s.id}">${s.id} ${escapeHtml(s.title)}</option>`).join('');
  if (!secs.some(s=>s.id===sectionFilter)) sectionFilter='all';
  $('section-filter').value = sectionFilter;
  $('status-filter').value = statusFilter;
  $('sequential-mode').classList.toggle('selected',orderMode==='sequential');
  $('sequential-mode').setAttribute('aria-pressed',String(orderMode==='sequential'));
  $('random-mode').classList.toggle('selected',orderMode==='random');
  $('random-mode').setAttribute('aria-pressed',String(orderMode==='random'));
  renderJobControls();
}

function renderStats() {
  const values = Object.values(records);
  const practiced = values.filter(r=>r.seen).length;
  const mastered = values.filter(r=>r.status==='mastered').length;
  const review = values.filter(r=>r.status==='review').length;
  const stars = values.filter(r=>r.starred).length;
  const percent = Math.round(mastered/questions.length*100);
  $('practiced-stat').textContent = practiced;
  $('practiced-caption').textContent = practiced ? `已走过 ${Math.round(practiced/questions.length*100)}% 的题库` : '从第一题开始';
  $('mastered-stat').textContent = mastered;
  $('mastered-caption').textContent = mastered ? `还有 ${questions.length-mastered} 题等你探索` : '慢慢积累，持续进步';
  $('star-count').textContent = stars;
  $('review-count').textContent = review;
  $('overall-mastered').textContent = `已掌握 ${mastered} / ${questions.length}`;
  $('overall-percent').textContent = `${percent}%`;
  $('overall-progress').style.width = `${percent}%`;
}

function renderRating() {
  const r = isExam() ? {...getRecord(), status:activeExam.ratings[currentId] || ''} : getRecord();
  $('favorite-button').setAttribute('aria-pressed',String(r.starred));
  $('favorite-button').setAttribute('aria-label',r.starred?'取消收藏此题':'收藏此题');
  $('favorite-button').querySelector('span').textContent = r.starred?'已收藏':'收藏';
  $('question-status').hidden = !r.status;
  $('question-status').textContent = r.status==='mastered'?'已掌握':'待复习';
  $('question-status').classList.toggle('review',r.status==='review');
  $('mark-mastered').setAttribute('aria-pressed',String(r.status==='mastered'));
  $('mark-review').setAttribute('aria-pressed',String(r.status==='review'));
}

function renderLearningMode() {
  const study=learningMode==='study';
  document.body.dataset.learningMode=learningMode;
  document.querySelectorAll('.learning-switch [data-learning-mode]').forEach(button=>{
    const selected=button.dataset.learningMode===learningMode;
    button.classList.toggle('selected',selected);
    button.setAttribute('aria-pressed',String(selected));
  });
  $('learning-mode-description').textContent=study?'答案直接显示，先理解，再记忆。':'先用自己的话回答，再对照答案与讲解。';
  $('answer-editor').hidden=study;
  $('question-actions').hidden=study;
  $('timer-toggle').hidden=study;
  $('sequential-mode').innerHTML=icon('list')+(study?'顺序学习':'顺序练习');
}

function changeLearningMode(mode) {
  if(isExam() && mode==='study') return;
  if(!['study','quiz'].includes(mode)||mode===learningMode)return;
  learningMode=mode;
  renderQuestion();
}

function renderQuestion() {
  resetTimer();
  revealed = learningMode==='study';
  activeTab = 'answer';
  $('loading-state').hidden = true;
  $('answer-panel').hidden = true;
  $('original-details').open=false;
  $('related-knowledge').open=false;
  $('practice-details').open=false;
  $('reveal-button').setAttribute('aria-expanded',String(revealed));
  $('reveal-button').querySelector('span').textContent = '查看精简答案与讲解';
  renderLearningMode();
  renderNavigation();
  const q = questionForDisplay(questionMap.get(currentId));
  $('question-card').hidden = !q;
  $('question-navigation').hidden = !q;
  $('empty-state').hidden = !!q;
  if (!q) {
    $('empty-title').textContent = scope==='starred'?'把值得再看的题，留在这里。':scope==='review'?'薄弱点，练过就会更清楚。':'没有符合筛选条件的题目';
    $('empty-description').textContent = scope==='starred'?'点击题目右上角的「收藏」，即可加入你的专属题单。':scope==='review'?'阅读答案后，点击「还需复习」，即可加入这里。':'换一个小节或掌握状态，继续开始练习。';
    persist();
    return;
  }
  const r = getRecord();
  const localIndex = queue.indexOf(q.id);
  $('question-number').textContent = '题目';
  $('question-id').textContent = q.id;
  const articleLabel=questionArticleLabel(q.id);
  const questionLabel=(q.repoLabel?` · ${q.repoLabel}`:q.careerQuestionNumber?` · 岗位 R${q.careerQuestionNumber}`:q.topicQuestionNumber?` · 基础 Q${q.topicQuestionNumber} · ${q.isExtension?'扩展题':'原题'}`:q.sourceQuestionNumber?` · 面经第 ${q.sourceQuestionNumber} 题`:'')+(articleLabel?` · ${articleLabel}`:'');
  $('section-name').textContent = `${q.sectionId}  ${sectionMap.get(q.sectionId)?.title || ''}${questionLabel}`;
  $('question-title').textContent = q.title;
  $('experience-note').hidden=q.answerType!=='experience';
  $('knowledge-tags').innerHTML = q.keywords.slice(0,5).map(k=>`<span class="knowledge-tag">${escapeHtml(k)}</span>`).join('');
  $('draft-answer').value = r.draft;
  $('character-count').textContent = `${r.draft.length} 字`;
  $('source-link').href = q.sourceUrl || `./assets/source.pdf#page=${q.pageStart}`;
  $('source-link').querySelector('span').textContent = q.sourceLabel || `原文第 ${q.pageStart}${q.pageEnd!==q.pageStart?`–${q.pageEnd}`:''} 页`;
  const foundation=q.sourceId==='llm-foundations',career=q.sourceId==='career-focus';
  const repo=q.sourceId==='llm-interview-notes';
  const designed=q.sourceId==='baidu-job-designed';
  const zhihu=q.sourceId==='zhihu-inference-2031444649823449112';
  const referenceOnly=foundation||career||repo||designed||zhihu;
  $('source-context-note').hidden=!referenceOnly&&q.sourceId!=='huawei-infra-48';
  $('source-context-note').textContent=designed?'本题依据百度官方JD设计，用于训练加速岗位练习，不是声称已考过的原题。':repo?'题目根据来源仓库整理，答案为学习解析；其他公司的面经题也保留在全量题库中，百度岗位题单按官方JD单独筛选。':career?'本题由岗位备考问题合并整理，回答依据技术资料核对；项目自定义名称需按实际实现解释。':foundation?(q.isExtension?'本题是结合原40题补充的扩展内容，回答依据下列技术资料整理。':'本题来自你提供的40题清单，回答与讲解依据下列技术资料整理。'):'原资料含示例经历及待修正表述，学习时以上方整理版为主；经历与收益请以自己的真实项目为准。';
  if(zhihu)$('source-context-note').textContent='本题由知乎推理面试文章的问题独立整理，答案按官方资料核对。原作者未声明具体公司，作为百度岗位的推理补充，不视为同岗已考原题。';
  if(q.articleView)$('source-context-note').textContent='按知乎原题号合并同义问法，速记与讲解覆盖该组问题，详细部分复用已有原理与参考实现。文章未说明具体公司，作为百度岗位的推理补充。';
  $('original-summary').textContent=referenceOnly?'题目来源与参考资料':'原资料完整内容与知识点';
  document.querySelector('.answer-tabs').hidden=referenceOnly;
  $('tab-content').hidden=referenceOnly;
  const extraReference=articleReference(q.id);
  const references=[...(q.references||[]),...(extraReference?[extraReference]:[])].filter(ref=>/^https:\/\//.test(ref.url||''));
  $('question-references').hidden=!references.length;
  $('question-references').innerHTML=references.map(ref=>`<li><a href="${escapeHtml(ref.url)}" target="_blank" rel="noopener">${escapeHtml(ref.title)}</a></li>`).join('');
  $('extension-label').textContent=q.sourceId==='huawei-infra-48'?'原资料提醒':'原书拓展思考';
  $('position-label').textContent = `第 ${localIndex+1} / ${queue.length} 题`;
  $('previous-button').disabled = localIndex<=0;
  $('next-button').textContent = localIndex===queue.length-1?'完成本轮':'下一题';
  renderRating();
  if(revealed){
    renderAnswer();
    $('answer-panel').hidden=false;
    if(!r.seen)updateRecord({seen:true});
    renderStats();
  }
  try {
    const hash=new URLSearchParams({q:q.id});
    if(scope.startsWith('chapter:'))hash.set('chapter',scope.slice(8));
    if(scope.startsWith('path:'))hash.set('path',scope.slice(5));
    extendQuestionHash(hash);
    history.replaceState(null,'','#'+hash.toString());
  } catch {}
  persist();
}

function formattedText(text) {
  const colon = text.search(/[：:]/);
  if (colon>0 && colon<48) return `<strong>${escapeHtml(text.slice(0,colon+1))}</strong>${escapeHtml(text.slice(colon+1))}`;
  return escapeHtml(text);
}

function renderAnswer() {
  const q = questionForDisplay(questionMap.get(currentId));
  if (!q) return;
  markExamViewed();
  if(isExam()) {persist();renderJobControls();}
  renderDetailedAnswer();
  $('quick-answer').textContent=q.shortAnswer;
  $('topic-explanation').textContent=q.explanation;
  const followups=q.followups||[];
  $('practice-details').hidden=!followups.length&&!q.practice;
  $('followup-list').hidden=!followups.length;
  $('followup-list').innerHTML=followups.map(text=>`<li>${escapeHtml(text)}</li>`).join('');
  $('practice-body').hidden=!q.practice;
  $('practice-prompt').textContent=q.practice?.prompt||'';
  $('practice-language').textContent=q.practice?.language||'';
  $('practice-code').textContent=q.practice?.code||'';
  $('practice-note').textContent=q.practice?.note||'';
  $('answer-reading-time').textContent=`约 ${Math.max(10,Math.ceil(q.shortAnswer.length/7/5)*5)} 秒读完`;
  const related=(q.relatedQuestionIds||[]).map(id=>questionMap.get(id)).filter(Boolean);
  $('related-knowledge').hidden=!related.length;
  $('related-summary').textContent=`关联知识 · ${related.length} 题`;
  $('related-links').innerHTML=related.map(item=>`<button class="related-question-link" data-related-id="${escapeHtml(item.id)}"><span>${escapeHtml(item.id)}</span><span>${escapeHtml(item.title)}</span></button>`).join('');
  document.querySelectorAll('[data-tab]').forEach(b=>{
    b.classList.toggle('selected',b.dataset.tab===activeTab);
    b.setAttribute('aria-selected',String(b.dataset.tab===activeTab));
    b.tabIndex=b.dataset.tab===activeTab?0:-1;
  });
  $('tab-content').setAttribute('aria-labelledby',`tab-${activeTab}`);
  if (activeTab==='knowledge') {
    $('tab-content').innerHTML = '<div class="knowledge-tags">'+q.keywords.map(k=>`<span class="knowledge-tag">${escapeHtml(k)}</span>`).join('')+'</div>';
  } else {
    $('tab-content').innerHTML = q[activeTab].map(p=>{
      const m = p.match(/^(\d+)[.．、]\s*(.*)$/s);
      return m?`<div class="answer-point"><span class="point-number">${escapeHtml(m[1])}</span><p>${formattedText(m[2])}</p></div>`:`<p>${formattedText(p)}</p>`;
    }).join('');
  }
  $('extension').hidden = !q.extension.length || activeTab!=='answer';
  $('extension').open = false;
  $('extension-content').innerHTML = q.extension.map(p=>`<p>${escapeHtml(p)}</p>`).join('');
}

function openRelatedQuestion(id) {
  const q=questionMap.get(id);
  if(!q)return;
  $('related-id').textContent=`关联知识 · ${q.id}`;
  $('related-title').textContent=q.title;
  $('related-answer').textContent=q.shortAnswer;
  $('related-explanation').textContent=q.explanation;
  $('related-return-note').textContent=$('paths-dialog').open?'关闭后返回岗位专题。':'关闭后继续当前题。';
  if(!getRecord(id).seen){updateRecord({seen:true},id);renderStats();}
  $('related-dialog').showModal();
}

function toggleAnswer() {
  if (!currentId || learningMode==='study') return;
  revealed = !revealed;
  $('answer-panel').hidden = !revealed;
  $('reveal-button').setAttribute('aria-expanded',String(revealed));
  $('reveal-button').querySelector('span').textContent = revealed?'收起答案与讲解':'查看精简答案与讲解';
  if (revealed) {
    pauseTimer();
    updateRecord({seen:true});
    renderStats();
    renderAnswer();
    $('answer-panel').scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth',block:'start'});
  }
}

function navigateQuestion(direction) {
  if (!currentId) return;
  const oldIndex = queue.indexOf(currentId);
  const matching = filteredQuestions().map(q=>q.id);
  if (orderMode==='random') {
    const set = new Set(matching);
    queue = queue.filter(id=>set.has(id));
    queue.push(...shuffle(matching.filter(id=>!queue.includes(id))));
  } else queue = matching;
  const newIndex = queue.indexOf(currentId);
  if (direction===1 && newIndex===queue.length-1 && newIndex>=0) {
    pauseTimer();
    const mastered = queue.filter(id=>getRecord(id).status==='mastered').length;
    const practiced = queue.filter(id=>getRecord(id).seen).length;
    $('complete-description').textContent = examCompletionText() || `当前题单共 ${queue.length} 题，你已看过 ${practiced} 题，自评掌握 ${mastered} 题。可以再看一轮，或回到需要复习的题目。`;
    $('review-round').textContent = isExam() ? '复习本次薄弱题' : '复习薄弱题目';
    openDialog('complete-dialog');
    return;
  }
  const target = newIndex<0 ? Math.min(Math.max(oldIndex+(direction<0?-1:0),0),queue.length-1) : newIndex+direction;
  if (target<0 || target>=queue.length) {
    if (!queue.length) {currentId=null; renderQuestion();}
    return;
  }
  currentId=queue[target];
  renderQuestion();
  $('question-card').scrollIntoView({block:'start'});
  $('question-title').focus({preventScroll:true});
}

function selectScope(nextScope) {
  scope=nextScope;
  sectionFilter='all'; statusFilter='all';
  closeSidebar();
  rebuildQueue();
  window.scrollTo({top:0,behavior:'instant'});
}

function openDialog(id) {
  closeSidebar();
  if (id==='library-dialog') {
    $('library-chapter').value = scope.startsWith('chapter:')?scope.slice(8):'all';
    renderSearch();
  }
  if (id==='records-dialog') renderRecords();
  if (id==='paths-dialog') {
    renderPaths();
    const hash=new URLSearchParams(location.hash.slice(1));hash.set('topics','1');if(currentId)hash.set('q',currentId);
    history.replaceState(null,'','#'+hash.toString());
  }
  $(id).showModal();
  if (id==='library-dialog') $('library-search').focus();
}

function renderSearch() {
  const query=$('library-search').value.trim().toLocaleLowerCase();
  const terms=query.split(/\s+/).filter(Boolean);
  const exactId=/^\d+\.\d+\.\d+$/.test(query);
  const sourceQuery=query.match(/^(?:华为\s*)?(?:ai\s*infra\s*)?面经\s*(?:第\s*)?(\d+)\s*题?$/i);
  const foundationQuery=query.match(/^(?:(?:大模型\s*)?基础(?:知识)?\s*(?:q\s*|第\s*)?|q\s*)(\d+)\s*题?$/i);
  const foundationNumber=foundationQuery&&foundationQuery[1];
  const repoQuery=query.match(/^(?:仓库|repo)\s*([a-d]|\d{1,2})\s*[-:：]\s*q\s*(\d+)$/i);
  const careerQuery=query.match(/^(?:岗位\s*)?r\s*(\d+)\s*题?$/i);
  const articleIds=articleSearchIds(query);
  let chapter=$('library-chapter').value;
  if((exactId&&questionMap.has(query)&&chapter!=='all'&&questionMap.get(query).chapterId!==chapter)||(sourceQuery&&chapter!=='all'&&chapter!=='15')||(foundationNumber&&chapter!=='all'&&chapter!=='16')||(careerQuery&&chapter!=='all'&&chapter!=='17')||(repoQuery&&chapter!=='all'&&chapter!=='18')){
    chapter='all';$('library-chapter').value='all';
  }
  if(articleIds!==null){chapter='all';$('library-chapter').value='all';}
  const matches=questions.filter(q=>(chapter==='all'||q.chapterId===chapter)&&(articleIds!==null?articleIds.includes(q.id):repoQuery?q.sourceAliases?.includes(`repo:${/^[a-d]$/i.test(repoQuery[1])?repoQuery[1].toUpperCase():repoQuery[1].padStart(2,'0')}:q${Number(repoQuery[2])}`):sourceQuery?q.sourceId==='huawei-infra-48'&&q.sourceQuestionNumber===Number(sourceQuery[1]):foundationNumber?q.sourceId==='llm-foundations'&&q.topicQuestionNumber===Number(foundationNumber):careerQuery?q.careerQuestionNumber===Number(careerQuery[1]):exactId?q.id===query:terms.every(term=>q.searchText.includes(term))));
  $('search-result-count').textContent=`${matches.length} 道题目`;
  $('search-results').innerHTML=matches.length?matches.map(original=>{
    const q=questionForDisplay(original,articleIds!==null);
    const r=getRecord(q.id);
    const articleLabel=questionArticleLabel(q.id);
    const source=[q.repoLabel||articleLabel||(q.careerQuestionNumber?`岗位 R${q.careerQuestionNumber}`:q.topicQuestionNumber?`基础 Q${q.topicQuestionNumber} · ${q.isExtension?'扩展题':'原题'}`:q.sourceQuestionNumber?`面经第 ${q.sourceQuestionNumber} 题`:`原文 ${q.pageStart} 页`),q.repoLabel&&articleLabel?articleLabel:''].filter(Boolean).join(' · ');
    return `<button class="search-result" data-question="${q.id}"><span class="result-index">${q.id}</span><span class="result-main"><span class="result-title">${escapeHtml(q.title)}</span><span class="result-subtitle" style="display:block">${escapeHtml(chapterMap.get(q.chapterId)?.title||'')} · ${source}</span></span><span class="result-status">${r.status==='mastered'?'已掌握':r.status==='review'?'待复习':r.starred?'★':''}</span></button>`;
  }).join(''):'<p class="search-empty">没有找到相关题目。<br>试试更短的关键词，或切换到全部章节。</p>';
  $('search-results').scrollTop=0;
}

function jumpToQuestion(id,chapterId=null,pathId=null) {
  if (!questionMap.has(id)) return;
  scope=extraJumpScope(id) || (pathMap.get(pathId)?.questionIds.includes(id)?`path:${pathId}`:chapterMap.has(chapterId)&&questionMap.get(id).chapterId===chapterId?`chapter:${chapterId}`:'all');
  sectionFilter='all';statusFilter='all';currentId=id;
  rebuildQueue(true);
  if ($('library-dialog').open) $('library-dialog').close();
  if ($('paths-dialog').open) $('paths-dialog').close();
  window.scrollTo({top:0,behavior:'instant'});
  $('question-title').focus({preventScroll:true});
}

function renderPaths() {
  const paths=database.learningPaths||[];
  const core=paths.filter(path=>path.core);
  $('paths-intro').textContent=`${core.length}个核心专题，加项目与编码补充，共精选${new Set(paths.flatMap(path=>path.questionIds)).size}题。本轮只补28题，其余复用旧题；先学薄弱项，再用项目和代码验证。`;
  const mastered=path=>path.questionIds.filter(id=>getRecord(id).status==='mastered').length;
  $('paths-progress').textContent=`${core.filter(path=>mastered(path)===path.questionIds.length).length} / ${core.length} 个核心专题已掌握`;
  const selected=paths.filter(path=>careerRole==='all'||path.roles.includes(careerRole));
  const card=path=>{
    const count=mastered(path),total=path.questionIds.length;
    return `<article class="path-card"><div class="path-card-top"><span class="path-priority">${escapeHtml(path.priority)}</span><span>${count} / ${total} 已掌握</span></div><h3>${escapeHtml(path.title)}</h3><p>${escapeHtml(path.description)}</p><div class="path-keywords">${escapeHtml(path.keywords.join(' · '))}</div><button class="outline-button" data-start-path="${escapeHtml(path.id)}">${count===total?'再看一遍':'开始学习'} · ${total} 题</button></article>`;
  };
  $('core-paths').innerHTML=selected.filter(path=>path.core).map(card).join('');
  $('extra-paths').innerHTML=selected.filter(path=>!path.core).map(card).join('');
  $('extra-paths-section').hidden=!selected.some(path=>!path.core);
  const groups=(database.keywordGroups||[]).filter(group=>careerRole==='all'||group.role===careerRole);
  $('career-keywords').innerHTML=groups.map(group=>`<section class="keyword-group"><h3>${escapeHtml(group.title)}</h3>${group.items.map(item=>`<details class="keyword-item"><summary><span>${escapeHtml(item.term)}</span><span class="keyword-priority">${item.priority}/5</span></summary><p>${escapeHtml(item.note)}</p><div class="keyword-links">${item.questionIds.map(id=>`<button data-career-question="${escapeHtml(id)}">阅读 ${escapeHtml(id)}</button>`).join('')}</div></details>`).join('')}</section>`).join('');
  document.querySelectorAll('[data-career-role]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.careerRole===careerRole)));
}

function startPath(id) {
  const path=pathMap.get(id);if(!path)return;
  scope=`path:${id}`;sectionFilter='all';statusFilter='all';
  orderMode='sequential';currentId=path.questionIds[0];
  $('paths-dialog').close();closeSidebar();rebuildQueue(true);
  window.scrollTo({top:0,behavior:'instant'});
}

function renderRecords() {
  const values=Object.values(records);
  $('records-summary').innerHTML=`<div><strong>${values.filter(r=>r.seen).length}</strong><span>已看过题目</span></div><div><strong>${values.filter(r=>r.status==='mastered').length}</strong><span>自评已掌握</span></div><div><strong>${values.filter(r=>r.status==='review').length}</strong><span>需要再复习</span></div>`;
  $('records-chapters').innerHTML=database.chapters.map(c=>{
    const chapterQs=questions.filter(q=>q.chapterId===c.id);
    const count=chapterQs.filter(q=>getRecord(q.id).status==='mastered').length;
    return `<div class="chapter-progress-row"><div><span>${c.id.padStart(2,'0')} · ${escapeHtml(c.title)}</span><span>${count} / ${chapterQs.length}</span></div><div class="progress-track"><div style="width:${count/chapterQs.length*100}%"></div></div></div>`;
  }).join('');
}

function exportProgress() {
  const content=JSON.stringify({schema:'chipprep-v1',exportedAt:new Date().toISOString(),currentId,records},null,2);
  const url=URL.createObjectURL(new Blob([content],{type:'application/json'}));
  const anchor=document.createElement('a');anchor.href=url;
  anchor.download=`芯练-练习进度-${new Date().toLocaleDateString('sv-SE')}.json`;
  document.body.append(anchor);anchor.click();anchor.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
  toast('进度已导出，可在另一台设备导入');
}

async function importProgress(file) {
  if (!file) return;
  if (file.size>12*1024*1024) {toast('文件过大，请选择芯练导出的进度 JSON 文件');return;}
  try {
    const parsed=JSON.parse(await file.text());
    if (!parsed || parsed.schema!=='chipprep-v1' || !parsed.records || typeof parsed.records!=='object' || Array.isArray(parsed.records)) throw Error('format');
    let count=0;
    for(const [id,value] of Object.entries(parsed.records)) {
      if(!questionMap.has(id)) continue;
      const clean=cleanRecord(value);
      if(clean&&(!records[id]||clean.updatedAt>=getRecord(id).updatedAt)) {records[id]=clean;count++;}
    }
    persist();renderStats();renderRecords();
    // Preserve the active textarea: importing must not discard a newer local draft.
    const q=questionMap.get(currentId);
    if(q) {$('draft-answer').value=getRecord().draft;$('character-count').textContent=`${getRecord().draft.length} 字`;renderRating();}
    toast(count?`已合并 ${count} 条练习记录`:'没有需要更新的记录，本机进度已保留');
  } catch {toast('文件格式不正确，请选择芯练导出的进度 JSON 文件');}
  $('import-file').value='';
}

function updateTimerDisplay() {
  const total=Math.floor((timerElapsed+(timerRunning?Date.now()-timerStarted:0))/1000);
  $('timer-value').textContent=`${String(Math.floor(total/60)).padStart(2,'0')}:${String(total%60).padStart(2,'0')}`;
  $('timer-action').textContent=timerRunning?'暂停计时':timerElapsed?'继续计时':'开始计时';
  $('timer-toggle').classList.toggle('running',timerRunning);
  $('timer-toggle').setAttribute('aria-label',timerRunning?'暂停答题计时':'开始或继续答题计时');
}
function pauseTimer() {
  if(timerRunning) timerElapsed+=Date.now()-timerStarted;
  timerRunning=false;clearInterval(timerInterval);updateTimerDisplay();
}
function resetTimer() {pauseTimer();timerElapsed=0;updateTimerDisplay();}
function toggleTimer() {
  if(!currentId)return;
  if(timerRunning) {pauseTimer();return;}
  timerStarted=Date.now();timerRunning=true;
  timerInterval=setInterval(updateTimerDisplay,300);updateTimerDisplay();
}

function closeSidebar() {
  $('sidebar').classList.remove('open');$('sidebar-backdrop').hidden=true;
  $('menu-toggle').setAttribute('aria-expanded','false');
  if($('sidebar').contains(document.activeElement) && window.innerWidth<=800)$('menu-toggle').focus({preventScroll:true});
  $('sidebar').inert=window.innerWidth<=800;
}
function toggleSidebar() {
  const open=$('sidebar').classList.toggle('open');
  $('sidebar-backdrop').hidden=!open;$('menu-toggle').setAttribute('aria-expanded',String(open));
  $('sidebar').inert=!open&&window.innerWidth<=800;
  if(open)$('sidebar').querySelector('button').focus({preventScroll:true});
}

function bindEvents() {
  bindJobTools();
  closeSidebar();
  matchMedia('(max-width: 800px)').addEventListener('change',()=>closeSidebar());
  $('search-launch').addEventListener('click',()=>openDialog('library-dialog'));
  $('library-nav').addEventListener('click',()=>{ $('library-search').value='';openDialog('library-dialog'); });
  $('practice-nav').addEventListener('click',()=>{window.scrollTo({top:0,behavior:'smooth'});});
  document.querySelectorAll('.learning-switch [data-learning-mode]').forEach(button=>button.addEventListener('click',()=>changeLearningMode(button.dataset.learningMode)));
  ['records-nav','progress-button','mobile-progress-button'].forEach(id=>$(id).addEventListener('click',()=>openDialog('records-dialog')));
  $('about-button').addEventListener('click',()=>openDialog('about-dialog'));
  ['paths-launch','paths-shortcut'].forEach(id=>$(id).addEventListener('click',()=>openDialog('paths-dialog')));
  $('paths-dialog').addEventListener('close',()=>{const hash=new URLSearchParams(location.hash.slice(1));hash.delete('topics');history.replaceState(null,'','#'+hash.toString());});
  $('paths-dialog').addEventListener('click',event=>{
    const role=event.target.closest('[data-career-role]');if(role){careerRole=role.dataset.careerRole;renderPaths();return;}
    const start=event.target.closest('[data-start-path]');if(start){startPath(start.dataset.startPath);return;}
    const question=event.target.closest('[data-career-question]');if(question)openRelatedQuestion(question.dataset.careerQuestion);
  });
  document.querySelectorAll('[data-close]').forEach(b=>b.addEventListener('click',()=>$(b.dataset.close).close()));
  document.querySelectorAll('dialog').forEach(d=>d.addEventListener('click',e=>{if(e.target===d){const r=d.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)d.close();}}));
  $('menu-toggle').addEventListener('click',toggleSidebar);
  $('sidebar-backdrop').addEventListener('click',closeSidebar);
  document.querySelectorAll('[data-scope]').forEach(b=>b.addEventListener('click',()=>selectScope(b.dataset.scope)));
  $('chapter-list').addEventListener('click',e=>{const b=e.target.closest('[data-chapter]');if(b)selectScope(`chapter:${b.dataset.chapter}`);});
  $('section-filter').addEventListener('change',e=>{sectionFilter=e.target.value;rebuildQueue();});
  $('status-filter').addEventListener('change',e=>{statusFilter=e.target.value;rebuildQueue();});
  $('sequential-mode').addEventListener('click',()=>{if(orderMode!=='sequential'){orderMode='sequential';rebuildQueue(true);toast('已切换为顺序练习');}});
  $('random-mode').addEventListener('click',()=>{orderMode='random';rebuildQueue();toast('已打乱当前题单，同一轮内不重复出题');});
  $('favorite-button').addEventListener('click',()=>{updateRecord({starred:!getRecord().starred});renderRating();renderStats();});
  $('draft-answer').addEventListener('input',e=>{updateRecord({draft:e.target.value});$('character-count').textContent=`${e.target.value.length} 字`;});
  $('reveal-button').addEventListener('click',toggleAnswer);
  document.querySelectorAll('[data-tab]').forEach(b=>b.addEventListener('click',()=>{activeTab=b.dataset.tab;renderAnswer();}));
  document.querySelector('.answer-tabs').addEventListener('keydown',e=>{
    if(!['ArrowRight','ArrowLeft','Home','End'].includes(e.key))return;
    e.preventDefault();e.stopPropagation();
    const tabs=['answer','interpretation','knowledge'];let i=tabs.indexOf(activeTab);
    i=e.key==='Home'?0:e.key==='End'?2:(i+(e.key==='ArrowRight'?1:2))%3;
    activeTab=tabs[i];renderAnswer();$(`tab-${activeTab}`).focus();
  });
  ['review','mastered'].forEach(status=>$(`mark-${status}`).addEventListener('click',()=>{
    markExamRating(status);updateRecord({status,seen:true});renderRating();renderStats();renderJobControls();toast(status==='review'?'已加入待复习题单':'已记录为掌握，继续保持');
  }));
  $('previous-button').addEventListener('click',()=>navigateQuestion(-1));
  $('next-button').addEventListener('click',()=>navigateQuestion(1));
  $('reset-filter').addEventListener('click',()=>selectScope('all'));
  $('timer-toggle').addEventListener('click',toggleTimer);
  $('library-search').addEventListener('input',()=>{clearTimeout(searchTimeout);searchTimeout=setTimeout(renderSearch,100);});
  $('library-chapter').addEventListener('change',renderSearch);
  $('search-results').addEventListener('click',e=>{const b=e.target.closest('[data-question]');if(b){const q=questionMap.get(b.dataset.question);if(articleSearchIds($('library-search').value.trim())!==null){jobLevel='article';jobDimension='all';scope=`job:${BAIDU_JOB}`;}jumpToQuestion(q.id,scope===`chapter:${q.chapterId}`?q.chapterId:null,scope.startsWith('path:')?scope.slice(5):null);}});
  $('related-links').addEventListener('click',e=>{const b=e.target.closest('[data-related-id]');if(b)openRelatedQuestion(b.dataset.relatedId);});
  $('export-progress').addEventListener('click',exportProgress);
  $('import-progress').addEventListener('click',()=>$('import-file').click());
  $('import-file').addEventListener('change',e=>importProgress(e.target.files[0]));
  $('restart-round').addEventListener('click',()=>{$('complete-dialog').close();if(restartExamRound())return;rebuildQueue();window.scrollTo({top:0,behavior:'instant'});});
  $('review-round').addEventListener('click',()=>{$('complete-dialog').close();if(reviewExamRound())return;selectScope('review');});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)pauseTimer();});
  window.addEventListener('hashchange',()=>{
    const hash=new URLSearchParams(location.hash.slice(1));const id=hash.get('q');const chapter=hash.get('chapter'),path=hash.get('path');
    if(hash.has('topics')&&!$('paths-dialog').open){openDialog('paths-dialog');return;}
    if(pathMap.has(path)&&(!questionMap.has(id)||!pathMap.get(path).questionIds.includes(id))){startPath(path);return;}
    if(questionMap.has(id)&&(id!==currentId||(chapterMap.has(chapter)&&scope!==`chapter:${chapter}`)||(pathMap.has(path)&&scope!==`path:${path}`)))jumpToQuestion(id,chapter,path);
  });
  document.addEventListener('keydown',e=>{
    if(e.key==='Tab'&&$('sidebar').classList.contains('open')&&window.innerWidth<=800){
      const first=$('menu-toggle');const buttons=$('sidebar').querySelectorAll('button');const last=buttons[buttons.length-1];
      if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}
      else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}
    }
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k') {e.preventDefault();if(!document.querySelector('dialog[open]'))openDialog('library-dialog');return;}
    if(e.key==='Escape')closeSidebar();
    if(document.querySelector('dialog[open]')||e.target.closest('input,textarea,select,button,a,[contenteditable="true"]'))return;
    if(e.key==='ArrowRight'){e.preventDefault();navigateQuestion(1);}
    if(e.key==='ArrowLeft'){e.preventDefault();navigateQuestion(-1);}
    if(e.code==='Space'&&learningMode==='quiz'){e.preventDefault();toggleAnswer();}
  });
}

async function init() {
  try {
    const [response,answersResponse]=await Promise.all([fetch(`./questions.json?v=${CONTENT_VERSION}`),fetch(`./answers.json?v=${CONTENT_VERSION}`)]);
    if(!response.ok||!answersResponse.ok)throw Error('load');
    const [original,knowledge]=await Promise.all([response.json(),answersResponse.json()]);
    database=original;questions=database.questions;
    const answerMap=new Map(knowledge.answers.map(answer=>[answer.id,answer]));
    if(answerMap.size!==questions.length)throw Error('incomplete answer bank');
    for(const q of questions){
      const answer=answerMap.get(q.id);
      if(!answer?.shortAnswer?.trim()||!answer?.explanation?.trim())throw Error('missing answer '+q.id);
      q.shortAnswer=answer.shortAnswer;q.explanation=answer.explanation;
    }
    questionMap=new Map(questions.map(q=>[q.id,q]));
    chapterMap=new Map(database.chapters.map(c=>[c.id,c]));sectionMap=new Map(database.sections.map(s=>[s.id,s]));
    pathMap=new Map((database.learningPaths||[]).map(path=>[path.id,path]));
    for(const [id,supplement] of Object.entries(database.questionSupplements||{})){if(questionMap.has(id))Object.assign(questionMap.get(id),supplement);}
    const aliases=new Map();
    for(const group of database.keywordGroups||[])for(const item of group.items)for(const id of item.questionIds)aliases.set(id,`${aliases.get(id)||''} ${item.term}`);
    questions.forEach(q=>{q.searchText=`${q.id} ${q.title} ${(q.sourceAliases||[]).join(' ')} ${q.repoLabel||''} ${q.keywords.join(' ')} ${q.shortAnswer} ${q.explanation} ${(q.followups||[]).join(' ')} ${aliases.get(q.id)||''} ${q.careerQuestionNumber?`岗位r${q.careerQuestionNumber}`:''} ${q.sourceQuestionNumber?`面经${q.sourceQuestionNumber}`:''} ${q.topicQuestionNumber?`基础q${q.topicQuestionNumber}`:''} ${chapterMap.get(q.chapterId)?.title||''}`.toLocaleLowerCase();});
    document.querySelectorAll('[data-question-count]').forEach(element=>{element.textContent=questions.length;});
    document.querySelectorAll('[data-chapter-count]').forEach(element=>{element.textContent=database.chapters.length;});
    $('infra-topic-count').textContent=questions.filter(q=>q.sourceId==='huawei-infra-48').length;
    $('foundation-topic-count').textContent=questions.filter(q=>q.sourceId==='llm-foundations').length;
    setupJobTools();
    readStoredState();
    scope=['all','starred','review',...database.chapters.map(c=>`chapter:${c.id}`),...Array.from(pathMap.keys(),id=>`path:${id}`)].includes(initialState.scope)||validExtraScope(initialState.scope)?initialState.scope:'all';
    sectionFilter=sectionMap.has(initialState.sectionFilter)?initialState.sectionFilter:'all';
    statusFilter=['all','unpracticed','review','mastered'].includes(initialState.statusFilter)?initialState.statusFilter:'all';
    orderMode=initialState.orderMode==='random'?'random':'sequential';
    learningMode=initialState.learningMode==='quiz'?'quiz':'study';
    const hash=new URLSearchParams(location.hash.slice(1));
    const hashId=hash.get('q'),hashChapter=hash.get('chapter'),hashPath=hash.get('path'),showTopics=hash.has('topics');
    currentId=questionMap.has(hashId)?hashId:questionMap.has(initialState.currentId)?initialState.currentId:questions[0].id;
    if(chapterMap.has(hashChapter)&&(!questionMap.has(hashId)||questionMap.get(hashId).chapterId===hashChapter)){
      scope=`chapter:${hashChapter}`;sectionFilter='all';statusFilter='all';
      if(!questionMap.has(hashId))currentId=questions.find(q=>q.chapterId===hashChapter)?.id;
    }
    if(pathMap.has(hashPath)&&(!questionMap.has(hashId)||pathMap.get(hashPath).questionIds.includes(hashId))){scope=`path:${hashPath}`;sectionFilter='all';statusFilter='all';if(!questionMap.has(hashId))currentId=pathMap.get(hashPath).questionIds[0];}
    restoreJobTools(hash);
    if(questionMap.has(hashId)&&!filteredQuestions().some(q=>q.id===hashId)){if(isExam())currentId=filteredQuestions()[0]?.id||null;else{scope='all';sectionFilter='all';statusFilter='all';}}
    $('library-chapter').innerHTML='<option value="all">全部章节</option>'+database.chapters.map(c=>`<option value="${c.id}">${c.id.padStart(2,'0')} ${escapeHtml(c.title)}</option>`).join('');
    $('editorial-sources').innerHTML=(knowledge.sources||[]).filter(source=>/^https:\/\//.test(source.url||'')).map(source=>`<li><a href="${escapeHtml(source.url)}" target="_blank" rel="noopener">${escapeHtml(source.title||source.url)}</a></li>`).join('');
    renderNavigation();renderStats();bindEvents();rebuildQueue(true);
    if(showTopics)openDialog('paths-dialog');
    if(!saveAvailable)toast('浏览器存储暂不可用，建议定期导出进度');
    if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).catch(()=>{});
  } catch(error) {
    console.error('题库加载失败',error);
    $('loading-state').innerHTML='题库暂时未能加载，请检查网络后<button class="text-button" id="retry-load" style="display:inline;margin-left:6px;font-size:13px">重新加载</button>';
    $('retry-load').addEventListener('click',()=>location.reload());
  }
}
init();
