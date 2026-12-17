'use strict';
const $=s=>document.querySelector(s);
const make=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
let state={},workspaceState={},projectId=localStorage.getItem('workspace38Scope')||'home',threadId=localStorage.getItem('workspace38Thread'),docId=null,agentId=null,dirty=false,docBase=0,currentSearch=null,busy=false,polling=false;
let navigation={projects:[],threads:[]},viewEpoch=0,refreshSeq=0,ready=false;
const promptDrafts=new Map();
const composerRevisions=new Map();
function composerSnapshot(){return {projectId,threadId,text:$('#prompt').value,revision:composerRevisions.get(projectId+':'+threadId)||0};}
function completeComposer(submission){
 const key=submission.projectId+':'+submission.threadId;
 if((composerRevisions.get(key)||0)!==submission.revision)return;
 if(projectId===submission.projectId&&threadId===submission.threadId){
  if($('#prompt').value!==submission.text)return;
  $('#prompt').value='';promptDrafts.delete(key);
 }else if(promptDrafts.get(key)===submission.text)promptDrafts.delete(key);
}
const drafts=new Map(),projectSelections=new Map(),treeOpen=new Map();
let editorDocId=null,selectedItem=null;
const themeMedia=matchMedia('(prefers-color-scheme: dark)');
let explicitTheme=localStorage.getItem('workspaceTheme');
if(!['light','dark'].includes(explicitTheme))explicitTheme=null;
function applyTheme(theme){document.documentElement.dataset.theme=theme;const toggle=$('#themeToggle'),next=theme==='dark'?'라이트':'다크';toggle.textContent=next+' 모드';toggle.setAttribute('aria-label',next+' 모드로 전환');toggle.setAttribute('aria-pressed',String(theme==='dark'));}
applyTheme(explicitTheme||(themeMedia.matches?'dark':'light'));
$('#themeToggle').onclick=()=>{explicitTheme=document.documentElement.dataset.theme==='dark'?'light':'dark';localStorage.setItem('workspaceTheme',explicitTheme);applyTheme(explicitTheme);};
themeMedia.addEventListener('change',()=>{if(!explicitTheme)applyTheme(themeMedia.matches?'dark':'light');});
let pollFailures=0;
const status=(text,error=false)=>{$('#status').textContent=text;$('footer').classList.toggle('error',error);};
async function api(path,body,requestedScope=projectId){
 const epoch=viewEpoch;
 if(path.startsWith('/api/')&&path!=='/api/workspaces'){
  if(body)body={...body,project_id:requestedScope,...(path!=='/api/jobs'&&!body.request_key?{request_key:crypto.randomUUID()}:{})};
  else path+=(path.includes('?')?'&':'?')+'project_id='+encodeURIComponent(requestedScope);
 }
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),30000);
 try{const r=await fetch(path,{...(body?{method:'POST',headers:{'Content-Type':'application/json','X-Workspace-Request':'1'},body:JSON.stringify(body)}:{}),redirect:'error',signal:controller.signal});
  if(r.status===401||!r.headers.get('Content-Type')?.startsWith('application/json')){$('#reconnect').hidden=false;throw Error('로그인 또는 연결 승인이 필요합니다. 연결 복원을 누르세요. 변경 요청은 자동 재전송하지 않습니다.');}
  const data=await r.json();if(epoch!==viewEpoch){const e=Error('이전 스코프의 응답은 현재 화면에 적용하지 않았습니다.');e.staleScope=true;throw e;}if(!r.ok)throw Error(data.error||'요청 실패');return data;
 }catch(e){if(e instanceof TypeError){$('#reconnect').hidden=false;throw Error('연결 또는 Access 로그인을 확인하고 연결 복원을 누르세요. 변경 요청은 자동 재전송하지 않습니다.');}throw e;}finally{clearTimeout(timeout);}
}
const activeActions=new WeakSet();
function act(fn){return async(...args)=>{const target=args[0]?.currentTarget;if(target&&activeActions.has(target))return;if(target)activeActions.add(target);try{return await fn(...args);}catch(e){if(!e.staleScope)status(e.message,true);}finally{if(target)activeActions.delete(target);}};}
function button(text,fn,cls){const b=make('button',text,cls);b.type='button';b.onclick=act(fn);return b;}
function modal(title){$('#modalTitle').textContent=title;$('#modalBody').replaceChildren();if(!$('#modal').open)$('#modal').showModal();return $('#modalBody');}
function view(v){$('.workspace').dataset.view=v;$('.workspace').dataset.inspect=String(v==='documents');document.querySelectorAll('[data-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.view===v)));}
function panel(p){document.querySelectorAll('[data-panel]').forEach(b=>b.setAttribute('aria-selected',String(b.dataset.panel===p)));for(const k of ['draft','references','materials'])$('#'+k).hidden=k!==p;}
async function chooseProject(id){
 if(id===projectId&&ready)return;
 promptDrafts.set(projectId+':'+threadId,$('#prompt').value);
 projectSelections.set(projectId,{threadId,docId,selectedItem});projectId=id;viewEpoch++;ready=false;
 localStorage.setItem('workspace38Scope',id);
 const previous=projectSelections.get(id);threadId=previous?.threadId;docId=previous?.docId;selectedItem=previous?.selectedItem||null;
 agentId=null;currentSearch=null;$('#searchResults').replaceChildren();$('#searchQuery').value='';$('#prompt').value='';
 workspaceState=emptyState();render();await refresh();if(projectId===id)$('#prompt').value=promptDrafts.get(id+':'+threadId)||'';
}
async function chooseThread(id){const item=navigation.threads.find(t=>t.id===id);if(!item)return;promptDrafts.set(projectId+':'+threadId,$('#prompt').value);await chooseProject(item.project_id);if(projectId!==item.project_id||!ready)return;threadId=id;selectedItem={kind:'threads',id};localStorage.setItem('workspace38Thread',id);$('#prompt').value=promptDrafts.get(projectId+':'+id)||'';render();view('conversation');}
function chooseDoc(id){const item=state.documents.find(d=>d.id===id);if(!item)return;docId=id;selectedItem={kind:'documents',id};render();panel('draft');view('documents');}
function chooseSource(id,kind){const item=state.sources.find(s=>s.id===id);if(!item)return;selectedItem={kind,id};render();panel(kind);view('documents');const list=kind==='references'?$('#referenceList'):$('#sourceList');const target=[...list.children].find(e=>e.dataset.sourceId===id);if(target){list.parentElement.scrollTop=target.offsetTop-list.parentElement.offsetTop;target.focus({preventScroll:true});}}
function emptyState(){return Object.fromEntries(['projects','agents','threads','documents','messages','sources','proposals','summaries','query_proposals','searches','jobs'].map(k=>[k,[]]));}
function scopedState(){
 state={...emptyState(),...workspaceState};
 if(!ready)return;
 if(!state.threads.some(x=>x.id===threadId))threadId=state.threads[0]?.id;
 if(!state.documents.some(x=>x.id===docId))docId=state.documents[0]?.id;
 agentId=state.threads.find(t=>t.id===threadId)?.agent_id||state.dedicated_agent_id||state.agents[0]?.id;
 if(!selectedItem)selectedItem=threadId?{kind:'threads',id:threadId}:null;
}
function renderTree(){
 const focus=document.activeElement,focusKey=focus?.dataset.focusKey;
 const trees=navigation.projects.map(p=>{
  const tree=make('details',undefined,'project-tree');tree.dataset.projectId=p.id;tree.open=treeOpen.get(p.id)??true;
  tree.ontoggle=()=>treeOpen.set(p.id,tree.open);
  const summary=make('summary',undefined,p.id===projectId?'current-project':'');summary.dataset.focusKey='project:'+p.id;
  const open=button(p.title,async()=>{await chooseProject(p.id);view('conversation');},'project-open');open.setAttribute('aria-current',p.id===projectId?'page':'false');
  const add=button('＋',async()=>{await chooseProject(p.id);newThread();},'new-topic');add.setAttribute('aria-label','새 대화 · '+p.title);add.dataset.projectId=p.id;
  for(const b of [open,add])b.addEventListener('click',e=>e.preventDefault());summary.append(open,add);tree.append(summary);
  const content=make('div',undefined,'project-children');
  const owner=(navigation.agent_choices||[]).find(a=>a.id===p.agent_id);content.append(make('p','프로젝트 담당 · '+(owner?.name||'설정 필요'),'tree-empty'));
  const topics=navigation.threads.filter(t=>t.project_id===p.id);
  for(const t of topics){const b=button(t.title,()=>chooseThread(t.id),'nav-item topic'+(threadId===t.id&&p.id===projectId?' active':''));b.dataset.itemId=t.id;b.dataset.itemKind='threads';b.dataset.focusKey='threads:'+t.id;content.append(b);}
  if(!topics.length)content.append(make('p','＋로 주제 대화 추가','tree-empty'));
  if(p.id===projectId&&$('.workspace').dataset.inspect==='true')for(const [kind,label,key] of [['documents','문서','documents'],['references','참고','sources'],['materials','자료','sources']]){
   const group=make('section',undefined,'tree-group'),head=make('div',undefined,'tree-heading');head.append(make('h2',label));
   if(kind==='documents'){const create=button('＋',()=>newDoc());create.id='newDoc';create.setAttribute('aria-label','새 문서 · '+p.title);head.append(create);}
   group.append(head);
   // References are DOI-bearing views of stored sources, not separately invented objects.
   const items=state[key].filter(x=>kind!=='references'||x.doi);
   for(const item of items){const active=p.id===projectId&&selectedItem?.kind===kind&&selectedItem?.id===item.id;
    const b=button(item.title,()=>kind==='threads'?chooseThread(item.id):kind==='documents'?chooseDoc(item.id):chooseSource(item.id,kind),'nav-item'+(active?' active':''));
    b.dataset.itemId=item.id;b.dataset.itemKind=kind;b.dataset.focusKey=kind+':'+item.id;b.setAttribute('aria-current',active?'page':'false');group.append(b);
   }
   if(!items.length)group.append(make('p','없음','tree-empty'));content.append(group);
  }
  tree.append(content);return tree;
 });
 $('#projectTree').replaceChildren(...trees);
 $('#homeThreads').replaceChildren(...navigation.threads.filter(t=>t.project_id==='home').map(t=>button(t.title,()=>chooseThread(t.id),'nav-item topic'+(threadId===t.id&&projectId==='home'?' active':''))));
 $('#homeButton').classList.toggle('active',projectId==='home');$('#homeButton').setAttribute('aria-current',projectId==='home'?'page':'false');
 if(focusKey){const replacement=[...$('#projectTree').querySelectorAll('[data-focus-key]')].find(e=>e.dataset.focusKey===focusKey);replacement?.focus({preventScroll:true});}
}
function fillSelect(sel,items,id,label,empty){sel.replaceChildren();if(!items.length){const o=make('option',empty);o.value='';sel.append(o);}for(const item of items){const o=make('option',label(item));o.value=item.id;sel.append(o);}sel.value=id||'';}
function identity(p){return (p?.model_identity||[]).map(x=>`${x.canonical_model} · ${x.provider}`).join(', ');}
function inputRefs(p){return (p?.input_versions||[]).map(x=>`${x.entity_type} ${x.entity_id.slice(0,8)} v${x.revision}`).join(' / ');}
async function refresh(){
 const id=projectId,epoch=viewEpoch,seq=++refreshSeq;
 try{
  const [catalog,next]=await Promise.all([api('/api/workspaces'),api('/api/state')]);
  if(epoch!==viewEpoch||seq!==refreshSeq||id!==projectId)return false;
  if(next.contract!=='workspace.v39'||next.project_id!==id)throw Error('새 서버 계약 또는 응답 스코프가 맞지 않습니다. 새로고침 후 다시 연결하세요.');
  for(const key of ['agents','threads','messages','documents','sources','proposals','summaries','query_proposals','searches','jobs'])if(next[key].some(x=>x.project_id!==id))throw Error('응답 스코프가 맞지 않아 표시하지 않았습니다.');
  navigation=catalog;workspaceState=next;ready=true;render();return true;
 }catch(e){if(e.staleScope)return false;throw e;}
}
function render(){
 scopedState();
 $('#projectTitle').textContent='프로젝트';
 $('#projectButton').textContent=projectId==='home'?'홈':navigation.projects.find(p=>p.id===projectId)?.title||'프로젝트';
 $('#scopeNotice').textContent=projectId==='home'?'홈 · 독립 대화입니다. 프로젝트 문서·자료를 읽거나 자동으로 섞지 않습니다.':'프로젝트 전용 · 이 프로젝트의 대화와 저장 문서·자료·정리만 사용합니다. 저장 맥락은 최대 12개 발췌이며 심층 검색 엔진이 아닙니다.';
 $('#inspectButton').disabled=projectId==='home';
 renderTree();
 $('#threadTabs').replaceChildren(...state.threads.map(t=>{const b=button(t.title,()=>chooseThread(t.id),threadId===t.id?'active':'');b.setAttribute('aria-current',threadId===t.id?'page':'false');return b;}));
 $('#conversationTitle').textContent=state.threads.find(t=>t.id===threadId)?.title||'주제 대화를 만드세요';
 $('#conversationAgent').textContent='담당 · '+(state.agents.find(a=>a.id===agentId)?.name||'미설정');
 if(!state.threads.length)$('#threadTabs').append(make('span','열린 대화 없음','muted'));
 $('#agentList').replaceChildren(...state.agents.map(a=>button(a.name,()=>agentForm(a),'nav-item')));
 fillSelect($('#agentSelect'),state.agents,agentId,a=>a.name+(a.model?' · '+a.model:' · 모델 설정 필요'),'전담 에이전트 연결 중');
 fillSelect($('#docSelect'),state.documents,docId,d=>d.title,'새 문서를 만드세요');
 const messages=state.messages.filter(m=>m.thread_id===threadId);const nodes=messages.map(m=>{const e=make('article',undefined,'message '+m.role);const head=make('div',undefined,'message-header');head.append(make('strong',m.original_generation_ref?'사용자 정정 · 원래 AI 응답':(m.role==='user'?'나':'대화 동료')),button(`수정 · v${m.revision}`,()=>editMessage(m)));e.append(head,make('div',m.content,'message-text'));if(m.provenance)e.append(make('div',identity(m.provenance),'provenance'));if(m.original_generation_ref)e.append(button('생성 원본과 모델 기록',()=>showOriginal(m)));return e;});
 for(const s of state.summaries.filter(s=>s.thread_id===threadId)){const e=make('article',undefined,'message summary');e.append(make('strong',s.stale?'내용 정리 · 최신 변경 미반영':'내용 정리 · 파생 결과'),make('div',s.content,'message-text'),make('div',identity(s.provenance),'provenance'));nodes.push(e);}
 if(!nodes.length){const e=make('div',undefined,'empty');e.append(make('p',threadId?'질문과 생각을 이 대화에 이어가세요.':'프로젝트 이름 옆 ＋로 주제 대화를 만드세요.'));nodes.push(e);}
 const ms=$('#messages'),atBottom=ms.scrollHeight-ms.scrollTop-ms.clientHeight<70;ms.replaceChildren(...nodes);if(atBottom)ms.scrollTop=ms.scrollHeight;
 const doc=state.documents.find(d=>d.id===docId),draft=drafts.get(docId);dirty=!!draft;
 if(!dirty||editorDocId!==docId){$('#docTitle').value=draft?.title??doc?.title??'';$('#docContent').value=draft?.content??doc?.content??'';docBase=draft?.base_revision??doc?.revision??0;}editorDocId=docId;
 $('#docVersion').textContent=dirty?`v${docBase} · 저장하지 않은 편집`:(doc?`v${doc.revision} · 저장됨`:'');$('#docVersion').classList.toggle('dirty',dirty);
 $('#saveDoc').disabled=!doc;$('#history').disabled=!doc;
 $('#proposals').replaceChildren(...state.proposals.filter(p=>p.document_id===docId).map(p=>{const e=make('section',undefined,'proposal');e.append(make('h3',p.status==='applied'?'반영된 제안':'검토할 변경 제안'),make('div',`기준 v${p.base_revision} · ${identity(p.provenance)}`,'provenance'));const conflict=doc&&doc.revision!==p.base_revision;if(p.status==='pending'){if(conflict)e.append(make('p','현재 문서와 기준 버전이 다릅니다. 자동 반영하지 않습니다.','conflict'));const details=make('details');details.append(make('summary','변경 전 / 변경 후 비교'));details.append(make('h4','현재 문서'),make('pre',doc?.content||'(비어 있음)'),make('h4','제안된 문서'),make('pre',p.content));e.append(details,button('비교 검토 및 반영',()=>reviewProposal(p),'primary'));}e.append(make('div','입력: '+inputRefs(p.provenance),'provenance'));return e;}));
 $('#summaries').replaceChildren(...state.summaries.filter(s=>s.thread_id===threadId).map(s=>{const e=make('section',undefined,'summary');e.append(make('p',s.stale?'최신 변경 미반영 · 다시 정리하면 새 파생 결과로 남습니다.':'입력 버전 기준 정리 · 원본 이력 보존',s.stale?'conflict':'muted'),make('pre',s.content),make('div',identity(s.provenance)+' · watermark '+(s.provenance?.input_watermark??'없음')+' · 입력: '+inputRefs(s.provenance),'provenance'));return e;}));
 renderQueryProposals();renderSources();$('#searchHistory').replaceChildren(...[...state.searches].reverse().map(s=>{const e=make('section',undefined,'source');e.append(make('strong',s.query+' · '+(s.status||'succeeded')),make('p',s.started_at||s.updated_at));if(s.error)e.append(make('p',s.error.message));return e;}));const running=state.jobs.find(j=>['queued','running'].includes(j.state));busy=!!running;$('#send').disabled=!ready||busy||!threadId||!agentId;$('#saveMessage').disabled=!ready||!threadId;$('#cancel').hidden=!busy;$('#cancel').dataset.job=running?.id||'';
 const agent=state.agents.find(a=>a.id===agentId);$('#agentStatus').textContent=agent?.model?'기존 CLI 로그인 참조 · 접속/모델 사용 가능 여부는 호출 시 확인':'모델 미선택 · 설정에서 선택하세요. 메시지 저장은 가능합니다.';
 for(const o of $('#action').options)o.disabled=projectId==='home'&&!['chat','summarize'].includes(o.value);
 if($('#action').selectedOptions[0]?.disabled)$('#action').value='chat';
 if(busy){status('실제 LLM 실행 중 · 입력 버전을 고정했습니다. 취소 가능');schedulePoll();}
}
function renderQueryProposals(){
 $('#queryProposals').replaceChildren(...(state.query_proposals||[]).filter(q=>q.thread_id===threadId).map(q=>{
  const e=make('section',undefined,'source query-proposal');e.append(make('strong','LLM 검색어 제안 · 아직 검색 결과 아님'),make('p',q.query),make('p',identity(q.provenance)+' · '+q.updated_at,'provenance'),button('제안 확인 후 실제 검색',async()=>{
   const searchingProject=projectId;status('승인한 검색어로 Crossref 실제 검색 중…');const result=await api('/api/search',{query:q.query,query_proposal_id:q.id});if(projectId!==searchingProject)return;currentSearch=result;$('#searchQuery').value=q.query;renderSearch();await refresh();status('실제 검색 완료 · 결과를 확인하고 자료함에 추가하세요.');
  },'primary'));return e;
 }));
}
function sourceCard(s,kind){const selected=selectedItem?.id===s.id&&selectedItem?.kind===kind;const e=make('article',undefined,'source'+(selected?' selected-source':''));e.dataset.sourceId=s.id;e.tabIndex=-1;e.setAttribute('aria-label',s.title);return e;}
function renderSources(){
 const list=state.sources.map(s=>{const e=sourceCard(s,'materials'),a=make('a',s.title);a.href=s.url;a.target='_blank';a.rel='noopener noreferrer';e.append(a,make('p',`${s.provider} · ${s.material_type} · ${s.acquisition_level==='abstract'?'초록 확보':'메타데이터만 확보'} · 원문 미확보`),make('p',`검색어: ${s.query}\n검색 시각: ${s.searched_at}\n연결된 검색 이력: ${s.observations.length}`));for(const observation of s.observations){if(observation.query_provenance)e.append(make('p','LLM 검색어 제안: '+identity(observation.query_provenance)+' · '+observation.searched_at,'provenance'));}if(s.abstract){const details=make('details');details.append(make('summary','확보한 초록 보기'),make('p',s.abstract));e.append(details);}return e;});
 $('#sourceList').replaceChildren(...list);
 $('#referenceList').replaceChildren(...state.sources.filter(s=>s.doi).map(s=>{const e=sourceCard(s,'references');e.append(make('strong',s.title),make('p','DOI: '+s.doi),make('p',s.url));return e;}));
 if(!list.length)$('#sourceList').append(make('p','등록된 자료 없음','muted'));
 if(!state.sources.some(s=>s.doi))$('#referenceList').append(make('p','등록된 레퍼런스 없음','muted'));
}
function schedulePoll(){
 if(polling)return;polling=true;
 setTimeout(async()=>{
  polling=false;
  try{
   const old=state.jobs.filter(j=>['queued','running'].includes(j.state)).map(j=>j.id);
   if(!await refresh())return;pollFailures=0;$('#reconnect').hidden=true;
   if(!busy){const done=state.jobs.filter(j=>old.includes(j.id));const fail=done.find(j=>j.state!=='completed');status(fail?(fail.error||`작업 ${fail.state}`):'LLM 작업 완료 · 실제 모델 identity와 입력 버전을 저장했습니다.',!!fail);}
  }catch(e){
   if(e.staleScope)return;pollFailures++;
   if(pollFailures<=4){status(`상태 연결 오류 · 다시 확인 ${pollFailures}/4: ${e.message}`,true);schedulePoll();}
   else{status('상태 확인을 중단했습니다. 작업 상태는 미확인입니다. 연결 복원으로 다시 확인하거나 작업 취소를 시도하세요. '+e.message,true);$('#reconnect').hidden=false;}
  }
 },Math.min(8000,900*Math.pow(2,pollFailures)));
}
function simpleForm(title,fields,onSave){const root=modal(title),form=make('form',undefined,'form'),keys=new Map();for(const f of fields){const label=make('label',f.label),input=make(f.multiline?'textarea':'input');input.name=f.name;input.value=f.value||'';input.required=true;if(f.max)input.maxLength=f.max;label.append(input);form.append(label);}const submit=make('button','저장','primary');submit.type='submit';form.append(submit);form.onsubmit=act(async e=>{e.preventDefault();const values=Object.fromEntries(new FormData(form)),fp=JSON.stringify(values);if(!keys.has(fp))keys.set(fp,crypto.randomUUID());await onSave({...values,request_key:keys.get(fp)});$('#modal').close();await refresh();status('저장했습니다.');});root.append(form);}
function agentForm(agent){const root=modal(agent?'에이전트 편집':'에이전트 등록');root.append($('#agentForm').content.cloneNode(true));const form=root.querySelector('form');if(agent){for(const k of ['name','role','model','provider','credential_ref'])form.elements[k].value=agent[k];}form.onsubmit=act(async e=>{e.preventDefault();const values=Object.fromEntries(new FormData(form));delete values.tools;const a=await api('/api/agents',{...values,allowed_tools:[],...(agent?{id:agent.id,base_revision:agent.revision}:{})});agentId=a.id;localStorage.setItem('agentId',a.id);$('#modal').close();await refresh();status('에이전트 등록을 저장했습니다. 비밀 값은 저장하지 않았습니다.');});}
async function showOriginal(m){const versions=await api('/api/revisions?id='+encodeURIComponent(m.id));const original=versions.find(v=>v.revision===m.original_generation_ref.revision);if(!original)throw Error('생성 원본 버전을 찾을 수 없습니다.');const root=modal('사용자 정정 이전 생성 원본');root.append(make('p',identity(original.provenance),'provenance'),make('pre',original.content));}
function editMessage(m){simpleForm('대화 수정 · 이전 버전 보존',[{name:'content',label:'내용',value:m.content,multiline:true,max:30000}],v=>api('/api/messages/edit',{id:m.id,base_revision:m.revision,content:v.content}));}
async function reviewProposal(p){if(dirty)throw Error('먼저 문서 편집 내용을 저장하세요. 저장 후 제안의 버전 충돌을 검토할 수 있습니다.');const doc=state.documents.find(d=>d.id===docId),conflict=doc.revision!==p.base_revision;const root=modal('변경 제안 검토');root.append(make('h3',`현재 문서 v${doc.revision}`),make('pre',doc.content||'(비어 있음)'),make('h3',`제안 · 기준 v${p.base_revision}`),make('pre',p.content));const label=make('label'),check=make('input');check.type='checkbox';check.id='reviewed';check.style.width='auto';label.append(check,document.createTextNode(conflict?' 현재 문서와 오래된 제안의 충돌을 직접 비교했고 대체에 동의합니다.':' 변경 전후 내용을 비교했습니다.'));root.append(label);const apply=button('검토한 제안 반영',async()=>{if(!check.checked)throw Error('비교 검토 확인이 필요합니다.');const applied=await api('/api/proposals/apply',{id:p.id,base_revision:doc.revision,reviewed_conflict:conflict});dirty=false;docBase=applied.revision;$('#docTitle').value=applied.title;$('#docContent').value=applied.content;$('#modal').close();await refresh();status('제안 반영 및 새 문서 버전 저장 완료');},'primary');apply.id='applyProposal';root.append(apply);}
$('#reconnect').onclick=act(async()=>{if(location.origin==='https://whoknows.lipstiktubes.uk'){if(drafts.size&&!confirm('저장하지 않은 편집을 유지하려면 취소하고 내용을 별도로 보존하세요. 로그인 화면으로 이동할까요?'))return;location.assign('/login');return;}pollFailures=0;await refresh();$('#reconnect').hidden=true;status('현재 작업 상태를 다시 복원했습니다.');});
$('#closeModal').onclick=()=>$('#modal').close();
$('#newAgent').onclick=()=>agentForm();$('#settingsButton').onclick=()=>{const root=modal('공통 설정 · '+(projectId==='home'?'홈':navigation.projects.find(p=>p.id===projectId)?.title||'프로젝트'));root.append(make('p','실행기: Claude Code 하나 · 등록 에이전트의 역할과 모델을 관리합니다. 다른 CLI는 아직 연결되지 않았습니다.','muted'));for(const a of state.agents)root.append(button(a.name+(a.id===state.dedicated_agent_id?' · 프로젝트 기본 담당':'')+' · '+(a.model||'모델 설정 필요'),()=>agentForm(a),'nav-item'));root.append(button('에이전트 등록',()=>agentForm()));};
$('#homeButton').onclick=act(async()=>{await chooseProject('home');view('conversation');$('#prompt').value=promptDrafts.get(projectId+':'+threadId)||'';});
function creationForm(kind){
 const isProject=kind==='project',scopeId=projectId,root=modal(isProject?'새 프로젝트':'새 주제 대화'),form=make('form',undefined,'form');
 const nameLabel=make('label',isProject?'프로젝트 이름':'대화 이름'),name=make('input');name.name='title';name.required=true;name.maxLength=150;nameLabel.append(name);
 const label=make('label',isProject?'프로젝트 담당 에이전트':'이 대화의 담당 에이전트'),select=make('select');select.name='agent_id';select.required=true;
 const choices=isProject?(navigation.agent_choices||[]):state.agents.filter(a=>a.provider==='claude-code'&&a.model);
 const placeholder=make('option',choices.length?'담당 에이전트를 선택하세요':'등록된 실행 설정이 없습니다');placeholder.value='';select.append(placeholder);
 for(const a of choices){const option=make('option',a.name+' · Claude Code · 모델 '+a.model+(isProject?' · '+(a.project_id==='home'?'홈':navigation.projects.find(p=>p.id===a.project_id)?.title||'프로젝트'):''));option.value=a.id;select.append(option);}
 if(!isProject&&choices.some(a=>a.id===state.dedicated_agent_id))select.value=state.dedicated_agent_id;
 label.append(select);const detail=make('p',isProject?'선택한 등록의 이름·역할·실행 설정을 새 프로젝트 담당으로 저장합니다. 원래 등록은 변경하지 않습니다.':'프로젝트 담당이 기본값입니다. 이 대화만 다른 등록을 선택할 수 있습니다.','muted');
 const support=make('p','지원 실행기: Claude Code 하나. 에이전트는 등록된 역할/설정이며 모델과 다른 실행기가 아닙니다. 로그인·모델 가용성은 실제 호출 시 확인합니다.','muted');
 const submit=make('button','생성','primary');submit.type='submit';submit.disabled=!choices.length;
 form.append(nameLabel,label,detail,support,submit);root.append(form,button(choices.length?'등록·실행 설정 관리':'설정에서 에이전트 등록',()=>agentForm(state.agents.find(a=>a.id===state.dedicated_agent_id))),button('취소',()=>$('#modal').close()));
 const keys=new Map();form.onsubmit=act(async e=>{e.preventDefault();const a=choices.find(a=>a.id===select.value);if(!a)throw Error('담당 에이전트를 선택하세요.');const values={title:name.value,agent_id:a.id,...(isProject?{agent_scope:a.project_id,agent_revision:a.revision}:{})},fp=JSON.stringify(values);if(!keys.has(fp))keys.set(fp,crypto.randomUUID());submit.disabled=true;
 try{promptDrafts.set(projectId+':'+threadId,$('#prompt').value);const result=await api(isProject?'/api/projects':'/api/threads',{...values,request_key:keys.get(fp)},isProject?'home':scopeId);$('#modal').close();if(isProject)await chooseProject(result.id);else {threadId=result.id;selectedItem={kind:'threads',id:result.id};localStorage.setItem('workspace38Thread',result.id);$('#prompt').value='';await refresh();}view('conversation');status('이름과 담당 에이전트를 저장했습니다.');}finally{submit.disabled=false;}
 });name.focus();
}
$('#newProject').onclick=()=>creationForm('project');
$('#newHomeThread').onclick=act(async()=>{await chooseProject('home');newThread();});
$('#inspectButton').onclick=()=>{view($('.workspace').dataset.inspect==='true'?'conversation':'documents');renderTree();};
function newThread(){creationForm('thread');}
function newDoc(){simpleForm('새 문서',[{name:'title',label:'문서 제목',value:'연구 문서',max:200}],async v=>{const d=await api('/api/documents',{...v,content:''});docId=d.id;selectedItem={kind:'documents',id:d.id};localStorage.setItem('docId',d.id);panel('draft');view('documents');});}
$('#agentSelect').onchange=act(async e=>{const t=state.threads.find(t=>t.id===threadId);if(!t)return;await api('/api/threads',{id:t.id,title:t.title,agent_id:e.target.value,base_revision:t.revision});await refresh();status('이 대화의 담당만 변경했습니다.');});$('#docSelect').onchange=e=>chooseDoc(e.target.value);
for(const id of ['docTitle','docContent'])$('#'+id).oninput=()=>{if(!docId)return;dirty=true;drafts.set(docId,{base_revision:docBase,title:$('#docTitle').value,content:$('#docContent').value});$('#docVersion').textContent=`v${docBase} · 저장하지 않은 편집`;$('#docVersion').classList.add('dirty');};
$('#saveDoc').onclick=act(async()=>{const snapshot={id:docId,base_revision:docBase,title:$('#docTitle').value,content:$('#docContent').value};const d=await api('/api/documents',snapshot);const pending=drafts.get(snapshot.id);if(pending&&(pending.title!==snapshot.title||pending.content!==snapshot.content)){pending.base_revision=d.revision;}else drafts.delete(snapshot.id);if(docId===snapshot.id)docBase=d.revision;await refresh();status('문서 v'+d.revision+' 저장 완료'+(drafts.has(snapshot.id)?' · 저장 중 추가 편집은 아직 저장되지 않았습니다.':''));});
$('#prompt').oninput=()=>{const key=projectId+':'+threadId;composerRevisions.set(key,(composerRevisions.get(key)||0)+1);promptDrafts.set(key,$('#prompt').value);};
$('#saveMessage').onclick=act(async()=>{if(!ready||!threadId)return;const submission=composerSnapshot();if(!submission.text.trim())throw Error('내용을 입력하세요.');await api('/api/messages',{thread_id:submission.threadId,content:submission.text},submission.projectId);completeComposer(submission);await refresh();status('메시지 저장 완료 · 모델 호출 없음');});
$('#send').onclick=act(async()=>{if(busy||!ready)return;const agent=state.agents.find(a=>a.id===agentId);if(!agent?.model){agentForm(agent);status('모델을 선택해 저장한 뒤 보내세요. 아직 모델을 호출하지 않았습니다.');return;}const action=$('#action').value;if(['draft','revise'].includes(action)&&!docId)throw Error('새 문서를 먼저 만드세요.');if(dirty)throw Error('문서의 편집 내용을 먼저 저장하세요.');const submission=composerSnapshot();if(!submission.text.trim())throw Error('요청 내용을 입력하세요.');$('#send').disabled=true;try{await api('/api/jobs',{action,agent_id:agentId,thread_id:submission.threadId,document_id:submission.projectId==='home'?null:docId||null,text:submission.text,idempotency_key:crypto.randomUUID()},submission.projectId);completeComposer(submission);await refresh();if(action==='search_query'&&projectId===submission.projectId&&threadId===submission.threadId){panel('materials');view('documents');}}finally{if(!busy)$('#send').disabled=!ready||!threadId||!agentId;}});
$('#cancel').onclick=act(async()=>{await api('/api/jobs/cancel',{id:$('#cancel').dataset.job});await refresh();status('작업을 취소했습니다. 자동 재시도하지 않습니다.');});
$('#history').onclick=act(async()=>{const revisions=await api('/api/revisions?id='+encodeURIComponent(docId));const root=modal('문서 버전 이력 · 원본 보존');for(const v of revisions){const d=make('details');d.append(make('summary',`v${v.revision} · ${v.updated_at}`),make('pre',v.content));root.append(d);}});
$('#searchForm').onsubmit=act(async e=>{e.preventDefault();const submit=e.target.querySelector('button'),searchingProject=projectId;submit.disabled=true;status('Crossref 실제 검색 중…');try{const result=await api('/api/search',{query:$('#searchQuery').value});if(projectId!==searchingProject)return;currentSearch=result;renderSearch();await refresh();status('실제 검색 결과 '+currentSearch.results.length+'건. 선택한 결과만 자료함에 등록합니다.');}finally{submit.disabled=false;await refresh();}});
function renderSearch(){if(!currentSearch)return;$('#searchResults').replaceChildren(...currentSearch.results.map((r,index)=>{const e=make('article',undefined,'search-result');e.append(make('strong',r.title),make('p',r.url),make('p',`${r.material_type} · ${r.acquisition_level} · ${r.provider}`),button('자료함에 추가',async()=>{await api('/api/sources',{search_id:currentSearch.id,index});await refresh();status('실제 자료 등록 완료 · 동일 DOI는 검색 이력을 연결합니다.');}));return e;}));}
$('#jobsButton').onclick=()=>{const root=modal('작업목록');if(!state.jobs.length)root.append(make('p','아직 실행한 작업이 없습니다.'));for(const j of [...state.jobs].reverse()){const e=make('section',undefined,'job');e.append(make('strong',j.action+' · '+j.state),make('div',j.created_at,'muted'),make('div',(j.model_identity||[]).map(x=>x.canonical_model+' · '+x.provider).join(', '),'provenance'));if(j.error)e.append(make('p',j.error));root.append(e);}};
$('#globalSearch').onclick=()=>{const root=modal('전체검색 · 이 프로젝트');const input=make('input');input.placeholder='대화·문서·자료에서 찾기';input.setAttribute('aria-label','프로젝트 전체검색');const results=make('div');root.append(input,results);input.oninput=()=>{const q=input.value.toLowerCase().trim();results.replaceChildren();if(!q)return;for(const [kind,items] of [['대화',state.messages],['문서',state.documents],['자료',state.sources]])for(const item of items){const text=(item.title||'')+' '+(item.content||'');if(text.toLowerCase().includes(q))results.append(button(kind+' · '+text.slice(0,150),()=>{if(kind==='대화')chooseThread(item.thread_id);if(kind==='문서'){chooseDoc(item.id);view('documents');panel('draft');}if(kind==='자료')chooseSource(item.id,'materials');$('#modal').close();},'local-result'));}};input.focus();};
$('#projectButton').onclick=()=>{const project=state.projects.find(p=>p.id===projectId);if(project)simpleForm('프로젝트 이름',[{name:'title',label:'프로젝트 제목',value:project.title,max:150}],v=>api('/api/project',{...v,base_revision:project.revision}));};
$('#moreButton').onclick=()=>{const root=modal('이 작업공간에 관하여');root.append(make('p','로컬 단일 사용자용 기본 앱입니다. 등록된 실제 Claude Code 모델과 대화하고 문서 제안 및 내용 정리를 저장합니다. 검색은 Crossref 실제 메타데이터입니다.'),make('p','자동화, Zotero, PDF 원문 확보, 실험 실행, 심층 맥락 엔진은 아직 구현하지 않았습니다. 요약은 파생 결과이며 심층 맥락 엔진을 대체하지 않습니다.','muted'));if(location.origin==='https://whoknows.lipstiktubes.uk')root.append(button('Cloudflare 로그아웃',async()=>{if(drafts.size&&!confirm('저장하지 않은 편집이 있습니다. 로그아웃할까요?'))return;await api('/session/logout',{});location.assign('/cdn-cgi/access/logout');}));};
document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>view(b.dataset.view));document.querySelectorAll('[data-panel]').forEach(b=>{b.onclick=()=>panel(b.dataset.panel);b.onkeydown=e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){const tabs=[...document.querySelectorAll('[data-panel]')],next=tabs[(tabs.indexOf(b)+(e.key==='ArrowRight'?1:2))%3];next.click();next.focus();e.preventDefault();}};});
window.addEventListener('beforeunload',e=>{if(drafts.size){e.preventDefault();e.returnValue='';}});
act(async()=>{const catalog=await api('/api/workspaces');navigation=catalog;if(projectId!=='home'&&!catalog.projects.some(p=>p.id===projectId)){projectId='home';localStorage.setItem('workspace38Scope','home');}await refresh();status('로컬 데이터 복원 완료');})();
