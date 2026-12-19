'use strict';
// v55: 기존 스코프·초안·편집 리비전 경계를 보존하고 전송 선택만 분리한다.
const projectLabel=id=>id==='home'?'홈':navigation.projects.find(p=>p.id===id)?.title||'프로젝트';
const jobLabel=s=>({queued:'대기',running:'실행 중',completed:'완료',failed:'실패',cancelled:'취소',interrupted:'중단'}[s]||'실행 전');
const selection=()=>state.threads.find(t=>t.id===threadId)?.context_selection||{includes:[],excludes:[]};
const evidenceLabel=v=>({invalid:'원본 정정/삭제 · 전송 불가',unverified:'근거 미확인 · 전송 불가',uncovered:'이후 발언 미반영',valid:'저장 버전 기준'}[v.evidence_status?.state]||'저장 원문');
const entities=()=>[...state.documents.map(v=>({...v,kind:'document'})),...state.sources.map(v=>({...v,kind:'source'})),...state.summaries.map(v=>({...v,kind:'summary'})),...state.messages.map(v=>({...v,kind:'message'}))];
let anchor=null;
function jumpTo(v,phrase=''){
 return (async()=>{
  if(v.kind==='document'){chooseDoc(v.id);if(phrase){const i=$('#docContent').value.toLowerCase().indexOf(phrase.toLowerCase());if(i>=0){$('#docContent').focus();$('#docContent').setSelectionRange(i,i+phrase.length);}}return;}
  if(v.kind==='source'){chooseSource(v.id,'materials');return;}
  anchor={id:v.id,phrase};await chooseThread(v.thread_id);
 })();
}
function showVersion(v,revision){return act(async()=>{const versions=await api('/api/revisions?id='+encodeURIComponent(v.id));const original=versions.find(x=>x.revision===revision);const root=modal('선택 원문 · v'+revision);root.append(make('p',projectLabel(projectId)+' / '+(state.threads.find(t=>t.id===v.thread_id)?.title||v.title||v.kind)),make('pre',original?.content||original?.abstract||'원문 없음'));})();}
async function saveSelection(includes,excludes,target=threadId){
 const t=state.threads.find(t=>t.id===target);if(!t)throw Error('대화를 선택하세요.');
 await api('/api/context-selection',{thread_id:target,base_revision:t.revision,includes,excludes});await refresh();
}
async function includeEvidence(v){const s=selection();await saveSelection([...s.includes.filter(r=>r.entity_id!==v.id),{entity_id:v.id,revision:v.revision}],s.excludes.filter(id=>id!==v.id));status('이 대화의 입력 근거로 선택했습니다. 원문 버전이 바뀌면 재확인이 필요합니다.');}
function requestBody(submission=composerSnapshot()){
 const action=$('#action').value;
 return {action,agent_id:agentId,thread_id:submission.threadId,document_id:['draft','revise'].includes(action)?docId||null:null,text:submission.text};
}
async function inputPreview(){
 const body=requestBody();if(!body.text.trim())body.text='입력 범위 미리보기';
 const p=await api('/api/input-preview',body),root=modal('입력 미리보기 · 모델 호출 없음');
 root.append(make('p','서버의 최종 입력 조립 규칙입니다. 열람 문서와 전문 첨부는 별개이며, 제외가 모든 자동 경로보다 우선합니다.','muted'));
 root.append(make('p',p.blocking?'전송 차단 · 아래 항목을 조정하세요.':'현재 입력으로 전송 가능',p.blocking?'conflict':'muted'));
 root.append(make('p','입력 SHA-256 · '+p.context_sha256,'provenance'));
 for(const w of p.warnings)root.append(make('p',(w.entity_id?.slice(0,8)||'전체')+' · '+w.reason,w.blocking?'conflict':'muted'));
 for(const r of p.input_versions){const d=make('details',undefined,'input-record');d.append(make('summary',(r.title||r.entity_type+' '+r.entity_id.slice(0,8))+' · v'+r.revision+' · '+({full:'명시 전문',automatic_excerpt:'자동 발췌',conversation:'현재 대화'}[r.scope]||r.scope)+(r.truncated?' · 절단':'')),make('p',r.acquisition_level+' · SHA-256 '+r.content_sha256,'provenance'),make('pre',r.text));root.append(d);}
 root.append(button('선택·제외 조정',contextChooser),button('다시 미리보기',inputPreview));
 return p;
}
function contextChooser(){
 const target=threadId,s=selection(),includes=new Map(s.includes.map(r=>[r.entity_id,r.revision])),excludes=new Set(s.excludes),root=modal('전송 맥락 · 이 대화에 저장'),list=make('div',undefined,'context-list');
 root.append(make('p','일반 대화의 문서 전문은 기본 해제입니다. 자동 발췌는 별도 범위입니다. 명시 포함은 버전을 고정하며, 제외는 전문·현재 대화·파생 결과·자동 후보보다 우선합니다.','muted'));
 const filter=make('input');filter.placeholder='문서·주제·원문에서 찾기';filter.setAttribute('aria-label','전송 맥락 검색');root.append(filter,list);
 const draw=()=>{list.replaceChildren();const values=entities();for(const id of includes.keys())if(!values.some(v=>v.id===id)){const orphan=make('section',undefined,'context-row');orphan.append(make('p','삭제/누락된 선택 · '+id.slice(0,8)+' v'+includes.get(id),'conflict'),button('선택 해제',()=>{includes.delete(id);draw();}));list.append(orphan);}for(const v of values){
  const title=v.title||v.content?.slice(0,70)||v.kind,thread=state.threads.find(t=>t.id===v.thread_id),text=[title,v.content,v.abstract,thread?.title].join(' ');
  if(filter.value&&!text.toLowerCase().includes(filter.value.toLowerCase()))continue;
  const row=make('section',undefined,'context-row');row.dataset.entityId=v.id;
  const info=make('div');info.append(make('strong',title),make('small',(thread?thread.title+' · ':'')+v.kind+' · v'+v.revision+' · '+evidenceLabel(v)));
  const select=make('select');select.setAttribute('aria-label','전송 선택 · '+title);
  for(const [value,label] of [['auto','자동 범위만'],['include','명시 포함'],['exclude','이번 입력 제외']]){const o=make('option',label);o.value=value;select.append(o);}
  select.value=excludes.has(v.id)?'exclude':includes.has(v.id)?'include':'auto';
  if(['invalid','unverified'].includes(v.evidence_status?.state))select.querySelector('[value=include]').disabled=true;
  select.onchange=()=>{includes.delete(v.id);excludes.delete(v.id);if(select.value==='include')includes.set(v.id,v.revision);if(select.value==='exclude')excludes.add(v.id);};
  info.append(button('원문 v'+(includes.get(v.id)||v.revision),()=>showVersion(v,includes.get(v.id)||v.revision),'text-action'));
  if(includes.has(v.id)&&includes.get(v.id)!==v.revision){info.append(make('p','선택 v'+includes.get(v.id)+' → 현재 v'+v.revision+' · 확인 후 갱신 필요','conflict'),button('현재 버전 확인 후 갱신',()=>{includes.set(v.id,v.revision);draw();}));}
  row.append(info,select);list.append(row);
 }};
 filter.oninput=draw;draw();root.append(button('선택 저장',async()=>{await saveSelection([...includes].map(([entity_id,revision])=>({entity_id,revision})),[...excludes],target);$('#modal').close();status('대화별 전송 선택과 제외를 저장했습니다.');},'primary'),button('입력 미리보기',inputPreview));
}
const render55Base=render;
render=function(){
 render55Base();
 const s=selection(),a=state.agents.find(a=>a.id===agentId);
 $('#composerModel').textContent=engineLabel(a?.provider)+' · '+(a?.model||'모델 선택 필요')+' · 실행 설정';
 $('#conversationAgent').textContent=a?.name||'대화 동료';
 const values=entities();$('#selectionCaption').replaceChildren(make('span','명시 포함 '+s.includes.length+' · 제외 '+s.excludes.length+(projectId==='home'?' · 홈 독립 대화':' · 자동 발췌 별도')));
 for(const ref of s.includes){const v=values.find(v=>v.id===ref.entity_id);$('#selectionCaption').append(make('span',(v?.title||v?.content?.slice(0,22)||ref.entity_id.slice(0,8))+' · v'+ref.revision,'selection-chip'));}
 const switcher=$('.doc-switcher summary');if(switcher)switcher.textContent='문서 전환 · '+state.documents.length;
 $('#attachDoc').disabled=!docId||!threadId;$('#attachDoc').textContent=s.includes.some(r=>r.entity_id===docId)?'전송 포함됨':'전송에 포함';
 $('#inspectButton').disabled=false;
 for(const tab of $('#threadTabs').children){const t=navigation.threads.find(t=>t.id===tab.dataset.threadId);if(!t)continue;const duplicates=navigation.threads.filter(x=>x.project_id===t.project_id&&x.title===t.title).length>1;const b=tab.querySelector('button');b.replaceChildren(make('small',projectLabel(t.project_id),'tab-project'),make('span',t.title+(duplicates?' · '+t.id.slice(0,6):'')));}
 for(const b of document.querySelectorAll('.topic')){const t=navigation.threads.find(t=>t.id===b.dataset.itemId)||navigation.threads.filter(t=>t.project_id==='home').find(t=>t.title===b.textContent);if(!t)continue;b.dataset.jobState=t.job_state||'none';b.append(make('small',jobLabel(t.job_state),'topic-state'));}
 const ms=[...state.messages.filter(m=>m.thread_id===threadId),...state.summaries.filter(m=>m.thread_id===threadId)];
 [...$('#messages').children].forEach((el,i)=>{const v=ms[i];if(!v)return;el.dataset.entityId=v.id;const controls=make('div',undefined,'evidence-actions');controls.append(button('입력 근거로 선택',()=>includeEvidence(v)),button('전송한 입력',()=>showSentInput(v)));if(v.evidence_status&&v.evidence_status.state!=='valid')controls.append(make('span',evidenceLabel(v),'muted'));el.append(controls);});
 [...$('#messages').querySelectorAll('.message.summary')].forEach((el,i)=>{const v=state.summaries.filter(s=>s.thread_id===threadId)[i];if(v)el.querySelector('strong').textContent='내용 정리 · '+evidenceLabel(v);});
 [...$('#summaries').children].forEach((el,i)=>{el.classList.add('derived-result');const v=state.summaries.filter(s=>s.thread_id===threadId)[i];if(v)el.querySelector('p').textContent=evidenceLabel(v)+' · 이전 원문/버전은 보존됩니다.';});
 if(anchor){const el=[...$('#messages').children].find(e=>e.dataset.entityId===anchor.id);if(el){el.tabIndex=-1;el.classList.add('search-target');const text=el.querySelector('.message-text'),phrase=anchor.phrase;if(text&&phrase){const raw=text.textContent,i=raw.toLowerCase().indexOf(phrase.toLowerCase());if(i>=0){text.replaceChildren(document.createTextNode(raw.slice(0,i)),make('mark',raw.slice(i,i+phrase.length)),document.createTextNode(raw.slice(i+phrase.length)));}}$('#messages').scrollTop=el.offsetTop-$('#messages').offsetTop-20;el.focus({preventScroll:true});anchor=null;}}
};
function showSentInput(v){const j=state.jobs.find(j=>j.id===v.provenance?.job_id),root=modal('전송한 입력 · 모델 사용 근거라는 뜻이 아닙니다');if(!j){root.append(make('p','이전 기록에는 실제 전송문 전체가 없을 수 있습니다.','muted'));return;}root.append(make('p','작업 '+j.id+' · SHA-256 '+(j.context_sha256||'이전 기록 없음'),'provenance'));for(const ref of j.input_versions||[]){const d=make('details');d.append(make('summary',(ref.title||ref.entity_type)+' · '+ref.entity_id.slice(0,8)+' v'+ref.revision+' · '+(ref.scope||'이전 기록')),make('p',ref.content_sha256||'해시 없음','provenance'),make('pre',ref.text??'이전 기록에는 전송 발췌문이 없습니다.'));root.append(d);}}
$('#contextInfo').onclick=contextChooser;$('#previewInput').onclick=act(inputPreview);
$('#attachDoc').onclick=act(async()=>{const doc=state.documents.find(d=>d.id===docId),s=selection();if(!doc)return;if(s.includes.some(r=>r.entity_id===doc.id))await saveSelection(s.includes.filter(r=>r.entity_id!==doc.id),s.excludes);else await includeEvidence(doc);});
$('#panelWidth').onclick=()=>{const wide=$('.workspace').classList.toggle('wide-inspector');$('#panelWidth').textContent=wide?'좁게':'넓게';};
$('#inspectButton').onclick=()=>{if(projectId==='home'){const root=modal('문서·자료');root.append(make('p','문서·자료는 프로젝트에 저장합니다. 프로젝트를 열거나 새로 만드세요.'),button('새 프로젝트',()=>creationForm('project')));return;}view($('.workspace').dataset.inspect==='true'?'conversation':'documents');renderTree();};
for(const b of document.querySelectorAll('[data-view=documents]'))b.onclick=()=>$('#inspectButton').click();
$('#send').onclick=act(async()=>{
 if(busy||!ready)return;
 const a=state.agents.find(a=>a.id===agentId);
 if(!a?.model){const root=modal('대화 실행기 선택'),select=make('select');for(const m of ['claude-sonnet-5-5','claude-opus-5-5']){const o=make('option',m);o.value=m;select.append(o);}root.append(make('p','Claude Code · 도구 없음 · 기존 로그인 참조. 선택은 모델 가용성 보장이 아닙니다.'),select,button('이 대화에 실행 설정 저장',async()=>{const agent=await api('/api/agents',{id:a?.id,name:a?.name||'대화 동료',role:a?.role||'근거와 불확실성을 구분하는 대화 동료',provider:'claude-code',model:select.value,credential_ref:'local:claude-code-login',allowed_tools:[],base_revision:a?.revision||0});const t=state.threads.find(t=>t.id===threadId);await api('/api/threads',{id:t.id,title:t.title,agent_id:agent.id,base_revision:t.revision});$('#modal').close();await refresh();status('실행 설정을 저장했습니다. 초안을 확인하고 보내세요. 아직 호출하지 않았습니다.');},'primary'));return;}
 const submission=composerSnapshot(),body=requestBody(submission);
 if(!submission.text.trim())throw Error('요청 내용을 입력하세요.');
 if(['draft','revise'].includes(body.action)&&!docId)throw Error('수정 대상 문서를 선택하세요.');
 if(dirty&&(body.document_id||selection().includes.some(r=>r.entity_id===docId)))throw Error('전송에 포함할 문서의 편집 내용을 먼저 저장하세요.');
 $('#send').disabled=true;
 try{await api('/api/jobs',{...body,idempotency_key:crypto.randomUUID()},submission.projectId);completeComposer(submission);await refresh();if(body.action==='search_query'&&projectId===submission.projectId&&threadId===submission.threadId){panel('materials');view('documents');}}
 finally{if(!busy)$('#send').disabled=!ready||!threadId||!agentId;}
});
$('#globalSearch').onclick=()=>{const target=threadId,root=modal('검색 · '+projectLabel(projectId)),input=make('input'),results=make('div');input.placeholder='정확한 원문 구절 찾기';input.setAttribute('aria-label','프로젝트 전체검색');root.append(input,results);input.oninput=()=>{const q=input.value.trim().toLowerCase();results.replaceChildren();if(!q)return;for(const v of entities()){const text=v.content||v.abstract||v.title||'',i=text.toLowerCase().indexOf(q);if(i<0)continue;const row=make('section',undefined,'search-hit');row.append(make('small',(state.threads.find(t=>t.id===v.thread_id)?.title||v.title||v.kind)+' · v'+v.revision),make('p',text.slice(Math.max(0,i-45),i+q.length+100)),button('원문 구절로 이동',async()=>{$('#modal').close();await jumpTo(v,input.value.trim());}),button('현재 대화 입력에 연결',async()=>{if(threadId!==target)throw Error('검색 대상 대화가 변경되었습니다. 검색을 다시 여세요.');await includeEvidence(v);$('#modal').close();}));results.append(row);}};input.focus();};
const docSwitcher=make('details',undefined,'doc-switcher'),docSelect=$('#docSelect');docSwitcher.append(make('summary','문서 전환'));docSelect.replaceWith(docSwitcher);docSwitcher.append(docSelect);
if(ready)render();
