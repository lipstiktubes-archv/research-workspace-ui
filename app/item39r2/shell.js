'use strict';
// v39 persistence/scope/composer core is intentionally reused, not forked.
// This layer owns the new shell composition, open-tab navigation and create sheet.
let openTabs=[];
try{openTabs=JSON.parse(localStorage.getItem('workspace39OpenTabs')||'[]').filter(x=>typeof x==='string').slice(-30);}catch{}
const rememberTabs=()=>localStorage.setItem('workspace39OpenTabs',JSON.stringify(openTabs));
const engineLabel=id=>id==='claude-code'?'Claude Code':id==='codex'?'Codex':id==='hermes'?'Hermes':id||'미설정';
const coreRender=render;
render=function(){
 coreRender();
 $('#prompt').disabled=!ready;
 const current=state.threads.find(t=>t.id===threadId),agent=state.agents.find(a=>a.id===agentId);
 if(current&&!openTabs.includes(current.id)){openTabs.push(current.id);rememberTabs();}
 openTabs=openTabs.filter(id=>navigation.threads.some(t=>t.id===id));
 $('#threadTabs').replaceChildren(...openTabs.map(id=>{
  const t=navigation.threads.find(t=>t.id===id),active=id===threadId&&t.project_id===projectId,tab=make('div',undefined,'tab'+(active?' active':''));
  tab.dataset.threadId=id;
  const select=button(t.title,()=>chooseThread(id));select.title=(t.project_id==='home'?'홈':navigation.projects.find(p=>p.id===t.project_id)?.title||'프로젝트')+' / '+t.title;
  select.setAttribute('aria-current',active?'page':'false');
  const close=button('×',async()=>{openTabs=openTabs.filter(x=>x!==id);rememberTabs();if(active&&openTabs.length)await chooseThread(openTabs.at(-1));else if(active){await chooseProject('home');}render();},'tab-close');close.setAttribute('aria-label','탭 닫기 · '+t.title);
  close.disabled=active&&openTabs.length===1&&t.project_id==='home';
  tab.append(select,close);return tab;
 }));
 $('#conversationAgent').textContent=engineLabel(agent?.provider)+' · '+(agent?.name||'프로필 미설정');
 $('#engineBadge').textContent=engineLabel(agent?.provider);
 $('#composerModel').textContent=agent?.model?agent.model+' · 호출 시 가용성 확인':'모델 미선택 · 보내기에서 설정';
 $('#agentSelect').setAttribute('aria-label','등록 프로필');
 const generated=state.messages.filter(m=>m.thread_id===threadId&&m.role==='assistant');
 [...$('#messages').querySelectorAll('.message.assistant')].forEach((article,index)=>{
  const message=generated[index],job=state.jobs.find(j=>j.id===message?.provenance?.job_id),author=state.agents.find(a=>a.id===job?.agent_id);
  const heading=article.querySelector('.message-header strong');
  if(heading)heading.textContent=author?engineLabel(author.provider)+' · '+author.name:'대화 동료 · 저장된 응답';
 });
 $('#inspectButton').setAttribute('aria-pressed',String($('.workspace').dataset.inspect==='true'));
};
const coreRenderTree=renderTree;
renderTree=function(){
 coreRenderTree();
 for(const tree of $('#projectTree').children){
  tree.querySelector('.project-children>.tree-empty')?.remove();
  const id=tree.dataset.projectId,p=navigation.projects.find(p=>p.id===id);
  const menu=button('···',async()=>{await chooseProject(id);const root=modal(p.title);root.append(button('이름 변경',()=>$('#projectButton').click(),'nav-item'),button('새 주제 대화',()=>newThread(),'nav-item'),button('문서·자료 열기',()=>{$('#modal').close();view('documents');renderTree();},'nav-item'));},'project-menu');
  menu.setAttribute('aria-label','프로젝트 메뉴 · '+p.title);menu.addEventListener('click',e=>e.preventDefault());tree.querySelector('summary').append(menu);
 }
};
const fallbackEngines=[{id:'claude-code',name:'Claude Code',enabled:true,reason:'도구 없음 · 로컬 CLI 로그인 참조'},{id:'codex',name:'Codex',enabled:false,reason:'연결 불가: tool-free 및 실제 모델 신원 확인 경계 미확립'},{id:'hermes',name:'Hermes',enabled:false,reason:'연결 불가: 안전한 JSON/실제 모델 신원 경계 미확립'}];
function engines(){return navigation.engine_catalog||fallbackEngines;}
creationForm=function(kind){
 const isProject=kind==='project',scopeId=projectId,root=modal(isProject?'새 프로젝트':'새 대화'),form=make('form',undefined,'form create-sheet');
 let selectedEngine=null;
 const nameLabel=make('label',isProject?'프로젝트 이름':'대화 이름'),name=make('input');name.name='title';name.required=true;name.maxLength=150;name.placeholder=isProject?'프로젝트 이름':'무엇을 이야기할까요?';nameLabel.append(name);
 const engineHeading=make('div','에이전트','creation-label'),grid=make('div',undefined,'engine-grid'),note=make('p','함께 대화할 에이전트를 선택하세요.','engine-note');
 const engineInput=make('input');engineInput.name='engine_id';engineInput.type='hidden';
 const modelLabel=make('label','모델'),model=make('select');model.name='model';model.required=true;
 for(const value of ['claude-sonnet-5-5','claude-opus-5-5']){const o=make('option',value);o.value=value;model.append(o);}modelLabel.append(model);
 const options=make('details',undefined,'profile-options'),summary=make('summary','프로필 · 역할 설정'),profileLabel=make('label','저장된 프로필 (선택)'),profiles=make('select');profiles.name='profile_id';
 const blank=make('option','기본 대화 동료');blank.value='';profiles.append(blank);
 const choices=isProject?(navigation.agent_choices||[]):state.agents.filter(a=>a.provider==='claude-code'&&a.model);
 for(const a of choices){const o=make('option',a.name+' · '+a.model);o.value=a.id;profiles.append(o);}profileLabel.append(profiles);options.append(summary,profileLabel);
 const unavailable=make('details',undefined,'profile-options');unavailable.append(make('summary','에이전트 연결 제한 · 상세'));
 for(const engine of engines())unavailable.append(make('p',engine.name+' · '+engine.reason,'engine-note'));
 const footer=make('div',undefined,'creation-footer'),submit=make('button',isProject?'프로젝트 만들기':'대화 시작','primary');submit.type='submit';submit.disabled=true;
 for(const engine of engines()){
  const card=button('',()=>{selectedEngine=engine.id;engineInput.value=engine.id;for(const b of grid.children)b.setAttribute('aria-pressed',String(b===card));note.textContent=engine.name+' · 선택 가능. 연결 상태와 모델 사용 여부는 보낼 때 확인합니다.';submit.disabled=false;},'engine-card');
  card.dataset.engineId=engine.id;card.disabled=!engine.enabled;card.setAttribute('aria-pressed','false');card.title=engine.enabled?'선택 가능':'미연결 · 연결 제한 상세 참고';card.append(make('strong',engine.name),make('small',engine.enabled?'선택 가능':'미연결'));grid.append(card);
 }
 profiles.onchange=()=>{const a=choices.find(a=>a.id===profiles.value);if(a){model.value=a.model;grid.querySelector('[data-engine-id="'+a.provider+'"]')?.click();}};
 // A topic inherits its current executor visibly; project creation requires a choice.
 const owner=state.agents.find(a=>a.id===state.dedicated_agent_id);
 if(!isProject&&owner){profiles.value=choices.some(a=>a.id===owner.id)?owner.id:'';model.value=owner.model||'claude-sonnet-5-5';grid.querySelector('[data-engine-id="'+owner.provider+'"]')?.click();}
 footer.append(button('취소',()=>$('#modal').close()),submit);
 form.append(nameLabel,engineHeading,engineInput,grid,note,modelLabel,options,unavailable,footer);root.append(form);
 const keys=new Map();form.onsubmit=act(async e=>{
  e.preventDefault();if(!selectedEngine)throw Error('에이전트를 선택하세요.');
  const profile=choices.find(a=>a.id===profiles.value),values={title:name.value,engine_id:selectedEngine,model:model.value,...(profile?{profile_id:profile.id,agent_scope:profile.project_id,agent_revision:profile.revision}:{})},fp=JSON.stringify(values);
  if(!keys.has(fp))keys.set(fp,crypto.randomUUID());submit.disabled=true;
  try{
   promptDrafts.set(projectId+':'+threadId,$('#prompt').value);
   const result=await api(isProject?'/api/projects':'/api/threads',{...values,request_key:keys.get(fp)},isProject?'home':scopeId);
   $('#modal').close();if(isProject)await chooseProject(result.id);else {threadId=result.id;selectedItem={kind:'threads',id:result.id};localStorage.setItem('workspace38Thread',result.id);$('#prompt').value='';await refresh();}
   view('conversation');render();status(isProject?'프로젝트를 만들었습니다. 행의 ＋로 대화를 시작하세요.':'대화를 열었습니다.');
  }finally{submit.disabled=false;}
 });name.focus();
};
function showSettings(){
 const root=modal('설정');root.append(make('h3','에이전트 실행기'));
 for(const engine of engines()){const row=make('section',undefined,'engine-row');row.append(make('strong',engine.name+' · '+(engine.enabled?'연결됨 (호출 전)':'비활성')),make('p',engine.reason));root.append(row);}
 root.append(make('h3','프로필'),make('p','프로필은 역할과 모델 설정입니다. 모델 선택은 실제 사용 가능 확인이 아닙니다.','muted'));
 for(const a of state.agents)root.append(button(a.name+' · '+engineLabel(a.provider)+' · '+(a.model||'모델 미선택'),()=>agentForm(a),'nav-item'));
 root.append(button('프로필 추가',()=>agentForm()));
}
$('#settingsButton').onclick=showSettings;$('#profilesButton').onclick=showSettings;
$('#contextInfo').onclick=()=>{const root=modal('현재 대화의 맥락');root.append(make('p',$('#scopeNotice').textContent),make('p','메시지 저장은 모델을 호출하지 않습니다. 문서 변경 제안은 비교 후 반영하며 이전 버전은 보존됩니다.','muted'));};
$('#conversationMenu').onclick=()=>{const t=state.threads.find(t=>t.id===threadId);if(!t)return;const root=modal('대화');root.append(button('이름 변경',()=>simpleForm('대화 이름',[{name:'title',label:'이름',value:t.title,max:150}],v=>api('/api/threads',{...v,id:t.id,agent_id:agentId,base_revision:t.revision})),'nav-item'),button('담당 프로필 설정',showSettings,'nav-item'),button('작업목록',()=>$('#jobsButton').click(),'nav-item'));};
$('#closeInspector').onclick=()=>{view('conversation');renderTree();};$('#inspectorNew').onclick=()=>newDoc();
$('#tabNew').onclick=()=>newThread();$('#composeOptions').onclick=()=>{$('#action').focus();$('#action').showPicker?.();};
$('#sidebarToggle').onclick=()=>{if(matchMedia('(max-width:900px)').matches)view($('.workspace').dataset.view==='navigation'?'conversation':'navigation');else $('.app').classList.toggle('sidebar-hidden');};
$('#prompt').addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key==='Enter'&&!e.isComposing){e.preventDefault();$('#send').click();}});
document.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();$('#globalSearch').click();}});
if(ready)render();
