/* Project ideas panel: things you've thought of doing but haven't started, in one list you rank by hand.
   Storage (all in the dashboard's Todoist project, Side Projects by default):
     - each idea is an open top-level task of the section "Project ideas"
     - its money tier is a label: "$$$", "$$" or "$" (or none)
     - its rank is its Todoist order in that section (child_order), which matches what Todoist shows.
       Drag the handle (or focus it and press the up and down arrows) to reorder; the new order is sent with the
       Sync API's item_reorder command.
   The older "$$$ …", "$$ …" and "$ …" idea sections are read too, ranked by tier, until you merge them. The merge
   moves their ideas into "Project ideas", adds the tier label, then archives the empty sections. It only runs after
   you've seen the full list on the page and pressed "Merge".
   Start turns an idea into a dashboard project: it adds an Active section, using index.html's writeMeta(), moves the
   idea's open subtasks into it, then closes the idea task. Dismiss closes the task, with Undo.
   This file loads no data itself. index.html's take() hands it the same raw sections and tasks it uses for the
   projects (live, or from a backup file in Todoist's sync format) through the pd:data event, so the first-load
   preloader needs nothing extra and backup files work read-only.
   All Todoist text is untrusted: it's escaped with esc(), and only http:// and https:// links are made. */
(()=>{
const api=window.pdApi; if(!api)return;
const MAIN='Project ideas', TIERS=['$$$','$$','$'], LIKES=['👍👍👍','👍👍','👍'], PRESETS=[...TIERS,...LIKES], SHOW=8;
const SORTS=['rank','tier','like'], SORT_KEY='pd-ideas-sort';
const LIKE_LABEL={'👍👍👍':'Interest: high (3/3)','👍👍':'Interest: medium (2/3)','👍':'Interest: low (1/3)'};
const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const M=()=>window.pdMd||{html:(s,o)=>esc(s),text:s=>String(s??'')}; // markdown helper from index.html
const webUrl=u=>/^https?:\/\/[^\s"'<>]+$/i.test(u||'')?u:'';
const post=api.post;
const uid=()=>(window.crypto&&crypto.randomUUID)?crypto.randomUUID():'pd-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
const tierOfName=n=>{const m=String(n||'').trim().match(/^\$+/);return m?TIERS[3-Math.min(3,m[0].length)]:''};
const tierRank=t=>TIERS.includes(t)?3-TIERS.indexOf(t):0; // $$$ 3, $$ 2, $ 1, none 0
const likeRank=t=>LIKES.includes(t)?3-LIKES.indexOf(t):0; // 👍👍👍 3, 👍👍 2, 👍 1, none 0
const tagClass=(tag,base)=>TIERS.includes(tag)?`${base} tier t${tierRank(tag)}`:LIKES.includes(tag)?`${base} tier like t${likeRank(tag)}`:base;
const THUMB_SVG='<svg class="thumb" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 10v12"/><path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z"/></svg>';
const tagHtml=tag=>LIKES.includes(tag)?THUMB_SVG.repeat(likeRank(tag)):esc(tag);
function allTags(x){
  const raw=[...(x.labels||[]),...(x.legacy&&x.tier?[x.tier]:[])];
  const tiers=[],likes=[],rest=[],seen=new Set();
  for(const s of raw){
    const t=String(s||'').trim();if(!t)continue;
    const k=t.toLowerCase();if(seen.has(k))continue;seen.add(k);
    if(TIERS.includes(t))tiers.push(t);
    else if(LIKES.includes(t))likes.push(t);
    else rest.push(t);
  }
  tiers.sort((a,b)=>TIERS.indexOf(a)-TIERS.indexOf(b));
  likes.sort((a,b)=>LIKES.indexOf(a)-LIKES.indexOf(b));
  return [...tiers,...likes,...rest];
}
function parseTags(str){
  const out=[],seen=new Set();
  for(const s of String(str||'').split(',')){
    const t=s.trim();if(!t)continue;
    const k=t.toLowerCase();if(seen.has(k))continue;seen.add(k);
    out.push(t);
  }
  return out;
}

let raw=null, pid='', ro=true, main=null, legacy=[], ideas=[], subsOf=new Map();
let all=false, query='', sortBy='rank', plan=false, working=false, drag=null, held=null, chain=Promise.resolve(), saving=0, editId=null;
try{const s=localStorage.getItem(SORT_KEY);if(SORTS.includes(s))sortBy=s}catch(e){}
const sortEl=$('#idsort');if(sortEl)sortEl.value=sortBy;
const isSearching=()=>!!query.trim();
const isSorted=()=>sortBy!=='rank';
const ideaTierRank=x=>{const t=allTags(x).find(t=>TIERS.includes(t));return t?tierRank(t):0};
const ideaLikeRank=x=>{const t=allTags(x).find(t=>LIKES.includes(t));return t?likeRank(t):0};
function sortedList(list){
  if(!isSorted())return list;
  const rankOf=new Map(ideas.map((x,i)=>[x.id,i]));
  return [...list].sort((a,b)=>(sortBy==='tier'
    ?ideaTierRank(b)-ideaTierRank(a)||ideaLikeRank(b)-ideaLikeRank(a)
    :ideaLikeRank(b)-ideaLikeRank(a)||ideaTierRank(b)-ideaTierRank(a))||rankOf.get(a.id)-rankOf.get(b.id));
}
const iddlg=$('#iddlg'), idform=$('#idform');

/* raw Todoist sections and tasks (REST v1 or backup sync format) -> ideas */
function take(d){
  raw=d;
  if(!d){ideas=[];main=null;legacy=[];all=false;query='';const q=$('#idq');if(q)q.value='';draw();return}
  pid=String(d.projectId);ro=!!d.readOnly;
  const secs=(d.sections||[]).filter(s=>s&&s.id&&!s.is_deleted&&!s.is_archived&&String(s.project_id||pid)===pid);
  const m=secs.find(s=>api.ideaKind(s.name)==='main');
  main=m?{id:String(m.id),name:String(m.name)}:null;
  legacy=secs.filter(s=>api.ideaKind(s.name)==='legacy').map(s=>({id:String(s.id),name:String(s.name),tier:tierOfName(s.name),order:Number(s.section_order)||0}));
  const where=new Map(legacy.map(s=>[s.id,s]));if(main)where.set(main.id,null);
  const open=(d.tasks||[]).filter(t=>t&&t.id&&!t.checked&&!t.is_deleted&&String(t.project_id||pid)===pid);
  subsOf=new Map();
  for(const t of open)if(t.parent_id){const p=String(t.parent_id);if(!subsOf.has(p))subsOf.set(p,[]);subsOf.get(p).push(String(t.id))}
  ideas=open.filter(t=>!t.parent_id&&t.section_id&&where.has(String(t.section_id))).map((t,i)=>{
    const sid=String(t.section_id),lg=where.get(sid)||null,labels=(t.labels||[]).map(String);
    return {id:String(t.id),content:String(t.content||''),desc:String(t.description||'').replace(/\r/g,'').trim(),labels,
      tier:TIERS.find(x=>labels.includes(x))||(lg?lg.tier:''),sectionId:sid,legacy:lg,order:Number(t.child_order)||i};
  }).sort((a,b)=>(!!a.legacy-!!b.legacy)||(a.legacy?tierRank(b.tier)-tierRank(a.tier)||a.legacy.order-b.legacy.order:0)||a.order-b.order);
  if(!legacy.length)plan=false;
  draw();
}
/* while dragging, saving an order or running a change, hold new data back so the list doesn't jump to stale order */
document.addEventListener('pd:data',e=>{if(drag||working||saving){held={d:e.detail};return}take(e.detail)});
function flushHeld(){if(held&&!drag&&!working&&!saving){const h=held;held=null;take(h.d)}}

/* ---------- render ---------- */
const title=c=>{const m=c.match(/^\[(.*)\]\((\S+)\)$/s);return m?{text:m[1],url:webUrl(m[2])}:{text:c,url:''}};
const plain=c=>M().text(title(c).text);
const pill=(t,tip)=>`<span class="tier t${tierRank(t)}"${tip?` title="${tip}"`:''}>${esc(t)}</span>`; // $$$ filled, $$ outlined, $ quiet
function activeTag(){
  const ql=query.trim().toLowerCase();
  if(!ql)return '';
  if(PRESETS.includes(ql))return ql;
  if(ql.startsWith('#'))return ql.slice(1).trim();
  if(ql.startsWith('tag:'))return ql.slice(4).trim();
  return '';
}
const isTagFilter=tag=>{const a=activeTag();return !!a&&a===tag.toLowerCase()};
function row(x){
  const rk=ideas.indexOf(x)+1;
  const t=title(x.content),subs=(subsOf.get(x.id)||[]).length;
  const meta=[x.legacy&&'in “'+x.legacy.name+'”',subs&&subs+' subtask'+(subs===1?'':'s')].filter(Boolean).map(esc).join(' · ');
  const canDrag=!ro&&!legacy.length&&!isSearching()&&!isSorted();
  const tags=allTags(x);
  return `<li class="idi" data-idea="${esc(x.id)}">
    <button type="button" class="idh" data-idea-drag="${esc(x.id)}"${canDrag?'':' disabled'} aria-label="Rank ${rk}: ${esc(plain(x.content))}${canDrag?'. Drag, or press the up and down arrow keys, to move it':''}"><span class="grip" aria-hidden="true"></span><span class="rk">${rk}</span></button>
    <div class="idb"><b>${t.url?`<a href="${esc(t.url)}" target="_blank" rel="noopener">${M().html(t.text,{links:false})} ↗</a>`:M().html(t.text)}</b>
      ${meta?`<small>${meta}</small>`:''}
      ${x.desc?`<p class="ldp">${M().html(x.desc.length>200?x.desc.slice(0,200)+'…':x.desc)}</p>`:''}
      ${tags.length?`<div class="idtags">${tags.map(tag=>{const tip=LIKE_LABEL[tag];const attrs=tip?`aria-label="Filter by ${esc(tip)}" title="Filter by ${esc(tip)}"`:`title="Filter by tag: ${esc(tag)}"`;return `<button type="button" class="${tagClass(tag,'idtag')}" data-idea-tag="${esc(tag)}" aria-pressed="${isTagFilter(tag)}" ${attrs}>${tagHtml(tag)}</button>`;}).join('')}</div>`:''}</div>
    ${ro?'':`<div class="ida"><button type="button" class="ghost ided" data-idea-edit="${esc(x.id)}" aria-label="Edit ${esc(plain(x.content))}" title="Edit"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg></button><button type="button" class="ghost" data-idea-start="${esc(x.id)}">Start</button><button type="button" class="ldx" data-idea-x="${esc(x.id)}">Dismiss</button></div>`}
  </li>`;
}
function drawMerge(){
  const box=$('#idmig');
  if(!legacy.length){box.innerHTML='';box.className='';return}
  box.className='idmig';
  const lg=ideas.filter(x=>x.legacy), names=legacy.map(s=>'“'+s.name+'”').join(', ');
  if(ro){box.innerHTML=`<p>Your ideas are still in ${esc(names)}. Merge them from live Todoist.</p>`;return}
  if(!plan){
    box.innerHTML=`<p>Your ideas are split over ${esc(names)}. Merge them into one “${MAIN}” list to rank them by dragging. The $ tier becomes a label.</p>
      <div class="row"><button type="button" class="ghost" data-idea-plan>Preview the merge</button></div>`;return;
  }
  box.innerHTML=`<p><b>Merge preview: nothing has changed yet.</b> ${main?'':`A “${MAIN}” section will be added. `}These ${lg.length} idea${lg.length===1?'':'s'} will move into “${MAIN}” in this order, after any already there, and get their tier as a label. Descriptions, subtasks, comments and dates stay as they are.</p>
    <ol>${lg.map(x=>`<li>${esc(plain(x.content))}${x.tier?` ${pill(x.tier)}`:''} <small>from “${esc(x.legacy.name)}”${x.tier&&!x.labels.includes(x.tier)?' · adds label '+esc(x.tier):''}</small></li>`).join('')}</ol>
    <p>Then ${legacy.length===1?'this section is':'these sections are'} archived (you can unarchive in Todoist): ${esc(names)}.</p>
    <div class="row"><button type="button" class="btn" data-idea-merge${working?' disabled':''}>Merge ${lg.length} idea${lg.length===1?'':'s'}</button><button type="button" class="quiet" data-idea-plan>Cancel</button></div>`;
}
function matches(x,ql){
  const tags=allTags(x).map(t=>t.toLowerCase());
  if(PRESETS.includes(ql))return tags.includes(ql);
  if(ql.startsWith('#')||ql.startsWith('tag:')){
    const needle=(ql.startsWith('#')?ql.slice(1):ql.slice(4)).trim();
    if(!needle)return true;
    if(PRESETS.includes(needle))return tags.includes(needle);
    return tags.some(t=>t.includes(needle));
  }
  return [plain(x.content),x.desc,...allTags(x),x.legacy?x.legacy.name:''].join(' ').toLowerCase().includes(ql);
}
function draw(){
  const box=$('#ideas');if(!box)return;
  box.hidden=!raw;if(box.hidden)return;
  if(!ideas.length&&query){query='';const inp=$('#idq');if(inp)inp.value=''}
  const q=query.trim(),ql=q.toLowerCase(),searching=!!q;
  const qw=$('#idqw');if(qw)qw.hidden=!ideas.length;
  const sortEl=$('#idsort');if(sortEl)sortEl.value=sortBy;
  const filtered=searching?ideas.filter(x=>matches(x,ql)):ideas;
  const ordered=sortedList(filtered);
  $('#idn').textContent=ideas.length?(searching?`${filtered.length} of ${ideas.length}`:`${ideas.length}`)+' idea'+(ideas.length===1?'':'s'):'';
  $('#idtd').href='https://app.todoist.com/app/project/'+encodeURIComponent(pid);
  drawMerge();
  const list=all?ordered:ordered.slice(0,SHOW);
  const fh=document.activeElement&&document.activeElement.closest&&document.activeElement.closest('#idlist .idh'); // keep keyboard focus on the handle across redraws
  const fe=document.activeElement&&document.activeElement.closest&&document.activeElement.closest('#idlist [data-idea-edit]');
  $('#idlist').innerHTML=!ideas.length?`<li class="lde">No ideas yet.${ro?'':' Press Add above.'}</li>`:list.length?list.map(row).join(''):`<li class="lde">No ideas match “${esc(q)}”.</li>`;
  if(fh){const f=document.querySelector(`.idh[data-idea-drag="${CSS.escape(fh.dataset.ideaDrag)}"]`);if(f&&!f.disabled)f.focus()}
  if(fe){const f=document.querySelector(`[data-idea-edit="${CSS.escape(fe.dataset.ideaEdit)}"]`);if(f)f.focus()}
  const more=$('#idmore');more.hidden=filtered.length<=SHOW;more.textContent=all?'Show fewer':`Show all ${filtered.length}`;
  const addBtn=$('#idnew');
  if(addBtn)addBtn.hidden=ro;
  box.classList.toggle('can-add',!ro);
  if(ro&&iddlg&&iddlg.open)iddlg.close();
}
function msg(t,err){const m=$('#idmsg');if(!m)return;m.textContent=t||'';m.className='stat'+(err?' err':'')}
const fail=(what,e)=>{msg('Couldn’t '+what+'. '+((e&&e.message)||''),true);api.refresh()};

/* ---------- Todoist writes ---------- */
async function ensureMain(){
  if(main)return main.id;
  const s=await post('/sections',{name:MAIN,project_id:pid});
  if(!s||!s.id)throw {message:'Todoist didn’t add the “'+MAIN+'” section.'};
  main={id:String(s.id),name:MAIN};return main.id;
}
async function reorder(ids){
  const uuid=uid();
  const body=new URLSearchParams({commands:JSON.stringify([{type:'item_reorder',uuid,args:{items:ids.map((id,i)=>({id,child_order:i+1}))}}])});
  const r=await api.T('/sync',{method:'POST',body});
  const st=r&&r.sync_status&&r.sync_status[uuid];
  if(st!=='ok')throw {message:(st&&st.error)||'Todoist didn’t save the new order.'};
}
function saveOrder(){ // ideas[] is already in the new order
  const ids=ideas.filter(x=>!x.legacy).map(x=>x.id);
  ideas.forEach((x,i)=>x.order=i);saving++;
  chain=chain.then(()=>reorder(ids)).catch(e=>fail('save the new order',e))
    .then(()=>{if(--saving)return;held=null;api.refresh()});
}
function move(id,to){ // to: new index in ideas[]
  const i=ideas.findIndex(x=>x.id===id);if(i<0||to<0||to>=ideas.length||to===i)return false;
  const [x]=ideas.splice(i,1);ideas.splice(to,0,x);return true;
}

function projectFrom(x){
  const t=title(x.content);
  return {status:'active',touched:Date.now(),blurb:'',tags:allTags(x),
    links:t.url?[{label:'Link',url:t.url}]:[],notes:x.desc};
}
async function start(id){
  const x=ideas.find(y=>y.id===id);if(!x||working)return;
  const lim=api.activeLimitError&&api.activeLimitError();
  if(lim){msg(lim,true);return}
  working=true;busy(id,true);msg('Starting “'+plain(x.content)+'”…');
  try{
    const name=plain(x.content).replace(/\s+/g,' ').trim().slice(0,120)||'New project';
    const s=await post('/sections',{name,project_id:pid,description:api.writeMeta(projectFrom(x))});
    if(!s||!s.id)throw {message:'Todoist didn’t add the project.'};
    for(const sub of subsOf.get(id)||[])await post('/tasks/'+encodeURIComponent(sub)+'/move',{section_id:String(s.id)}); // its subtasks become the project's tasks
    await post('/tasks/'+encodeURIComponent(id)+'/close');
    ideas=ideas.filter(y=>y.id!==id);
    msg('');api.toast('Started “'+name+'”. It’s in your projects as Active.');
  }catch(e){working=false;busy(id,false);fail('start that idea',e);return}
  working=false;held=null;draw();api.refresh();
}
async function dismiss(id){
  const x=ideas.find(y=>y.id===id);if(!x)return;
  busy(id,true);
  try{
    await post('/tasks/'+encodeURIComponent(id)+'/close');
    ideas=ideas.filter(y=>y.id!==id);draw();msg('');
    api.toast('Dismissed “'+plain(x.content)+'”.',async()=>{
      try{await post('/tasks/'+encodeURIComponent(id)+'/reopen')}catch(e){fail('bring that idea back',e);return}
      api.refresh();
    });
    api.refresh();
  }catch(e){busy(id,false);fail('dismiss that idea',e)}
}
function busy(id,on){document.querySelectorAll(`.idi[data-idea="${CSS.escape(id)}"] .ida :is(button,select)`).forEach(b=>b.disabled=on)}

function fdmsg(t,err){const m=$('#idfdmsg');if(!m)return;m.textContent=t||'';m.className='stat'+(err?' err':'')}
function setFormBusy(on){if(!idform)return;for(const el of idform.querySelectorAll('input,select,textarea,button'))el.disabled=on}
function customTagSuggestions(){
  const counts=new Map();
  for(const x of ideas){
    for(const t of allTags(x)){
      if(PRESETS.includes(t))continue;
      const k=t.toLowerCase();
      const cur=counts.get(k);
      if(cur)cur.count++;else counts.set(k,{tag:t,count:1});
    }
  }
  return [...counts.values()].sort((a,b)=>b.count-a.count||a.tag.localeCompare(b.tag)).slice(0,12).map(v=>v.tag);
}
function syncPicks(){
  const box=$('#idpicks');if(!box)return;
  const cur=parseTags($('#idtags').value).map(t=>t.toLowerCase());
  box.querySelectorAll('[data-id-pick]').forEach(b=>b.setAttribute('aria-pressed',String(cur.includes(b.dataset.idPick.toLowerCase()))));
}
function renderPicks(){
  const box=$('#idpicks');if(!box)return;
  const custom=customTagSuggestions();
  const chip=tag=>{
    const tip=LIKE_LABEL[tag];
    const attrs=tip?` aria-label="${esc(tip)}" title="${esc(tip)}"`:'';
    return `<button type="button" class="${tagClass(tag,'idpick')}" data-id-pick="${esc(tag)}" aria-pressed="false"${attrs}>${tagHtml(tag)}</button>`;
  };
  const sep='<span class="idsep" aria-hidden="true"></span>';
  box.innerHTML=TIERS.map(chip).join('')+sep+LIKES.map(chip).join('')+(custom.length?sep+custom.map(chip).join(''):'');
  syncPicks();
}
function togglePick(tag){
  const cur=parseTags($('#idtags').value);
  let tiers=cur.filter(t=>TIERS.includes(t));
  let likes=cur.filter(t=>LIKES.includes(t));
  const rest=cur.filter(t=>!PRESETS.includes(t));
  if(TIERS.includes(tag)){
    tiers=tiers.includes(tag)?[]:[tag];
  }else if(LIKES.includes(tag)){
    likes=likes.includes(tag)?[]:[tag];
  }else{
    const idx=rest.findIndex(t=>t.toLowerCase()===tag.toLowerCase());
    if(idx>=0)rest.splice(idx,1);else rest.push(tag);
  }
  $('#idtags').value=[...tiers,...likes,...rest].join(', ');
  syncPicks();
}
function openAdd(){
  if(ro||working||!iddlg||!idform)return;
  editId=null;
  $('#idtitle').textContent='New idea';
  $('#idsave').textContent='Add idea';
  idform.reset();
  $('#idrankwrap').hidden=true;
  iddlg.classList.remove('can-rank');
  renderPicks();
  fdmsg('');setFormBusy(false);iddlg.showModal();$('#idname').focus();
}
function openEdit(id){
  if(ro||working||!iddlg||!idform)return;
  const x=ideas.find(y=>y.id===id);if(!x)return;
  editId=x.id;
  $('#idtitle').textContent='Edit idea';
  $('#idsave').textContent='Save';
  const t=title(x.content);
  $('#idname').value=t.text;
  $('#idurl').value=t.url;
  $('#idtags').value=(!x.legacy?allTags(x):x.labels).join(', ');
  $('#iddesc').value=x.desc||'';
  const canRank=!legacy.length&&!x.legacy&&ideas.length>1;
  $('#idrankwrap').hidden=!canRank;
  iddlg.classList.toggle('can-rank',canRank);
  if(canRank){
    $('#idrank').max=String(ideas.length);
    $('#idrank').value=String(ideas.indexOf(x)+1);
    $('#idrankmax').textContent='(1–'+ideas.length+')';
  }
  renderPicks();
  fdmsg('');setFormBusy(false);
  iddlg.showModal();$('#idname').focus();
}

async function submitForm(e){
  e.preventDefault();
  if(ro||working)return;
  const rawName=$('#idname').value.trim();
  if(!rawName){fdmsg('Give the idea a name first.',true);$('#idname').focus();return}
  const cleanName=rawName.replace(/\s+/g,' ');
  const parsedTags=parseTags($('#idtags').value);
  const rawUrl=$('#idurl').value.trim();
  let url='';
  if(rawUrl){
    const candidate=/^[a-z][a-z0-9+.-]*:(?:\/\/|(?!\d+(?:[/?#]|$)))/i.test(rawUrl)?rawUrl:'https://'+rawUrl;
    try{const u=new URL(candidate);if(u.protocol==='https:'||u.protocol==='http:')url=webUrl(candidate)}catch(err){}
    if(!url){fdmsg('Link must be an http:// or https:// address with no spaces.',true);$('#idurl').focus();return}
  }
  const desc=$('#iddesc').value.replace(/\r/g,'').trim();
  const content=url?`[${cleanName.replace(/\]\(/g,'] (')}](${url})`:cleanName;
  if(editId!==null){
    const x=ideas.find(y=>y.id===editId);
    if(!x){fdmsg('That idea is no longer in the list.',true);return}
    const canRank=!$('#idrankwrap').hidden;
    const oldIdx=ideas.indexOf(x);
    let newIdx=oldIdx,rankNum=oldIdx+1;
    if(canRank){
      const rawRank=$('#idrank').value.trim();
      rankNum=Number(rawRank);
      if(!/^\d+$/.test(rawRank)||!Number.isInteger(rankNum)||rankNum<1||rankNum>ideas.length){
        fdmsg(`Rank must be a whole number from 1 to ${ideas.length}.`,true);$('#idrank').focus();return;
      }
      newIdx=rankNum-1;
    }
    working=true;setFormBusy(true);fdmsg('Saving to Todoist…');
    try{
      await post('/tasks/'+encodeURIComponent(editId),{content,description:desc,labels:parsedTags});
      x.content=content;x.desc=desc;x.labels=parsedTags;
      x.tier=TIERS.find(t=>parsedTags.includes(t))||(x.legacy?x.legacy.tier:'');
    }catch(err){
      working=false;setFormBusy(false);
      fdmsg('Couldn’t save that idea. '+((err&&err.message)||''),true);
      flushHeld();return;
    }
    let moved=false;
    if(canRank&&newIdx!==oldIdx){
      const newIds=ideas.filter(y=>!y.legacy).map(y=>y.id);
      const from=newIds.indexOf(editId);
      if(from>=0){const [id]=newIds.splice(from,1);newIds.splice(newIdx,0,id)}
      try{
        await reorder(newIds);
        move(editId,newIdx);
        ideas.forEach((y,i)=>y.order=i);
        moved=true;
      }catch(err){
        working=false;setFormBusy(false);
        fdmsg('Saved the idea, but couldn’t move it to rank '+rankNum+'. '+((err&&err.message)||''),true);
        held=null;draw();
        return;
      }
    }
    working=false;setFormBusy(false);iddlg.close();msg('');
    api.toast('Saved “'+cleanName+'”'+(moved?' (moved to #'+rankNum+')':'')+'.');
    held=null;draw();api.refresh();
    return;
  }
  const tier=TIERS.find(t=>parsedTags.includes(t))||'';
  working=true;setFormBusy(true);fdmsg('Saving to Todoist…');
  try{
    const sid=await ensureMain();
    const body={content,project_id:pid,section_id:sid};
    if(desc)body.description=desc;
    if(parsedTags.length)body.labels=parsedTags;
    const created=await post('/tasks',body); // new ideas go to the bottom; drag them up
    if(created&&created.id){
      const item={id:String(created.id),content,desc,labels:parsedTags,tier,sectionId:sid,legacy:null,
        order:ideas.length?Math.max(...ideas.map(x=>x.order))+1:0};
      const idx=ideas.findIndex(x=>x.legacy);
      if(idx<0)ideas.push(item);else ideas.splice(idx,0,item);
    }
    working=false;setFormBusy(false);iddlg.close();msg('');
    api.toast('Added “'+cleanName+'” to Project ideas.');
    held=null;draw();api.refresh();
  }catch(err){
    working=false;setFormBusy(false);
    fdmsg('Couldn’t add that idea. '+((err&&err.message)||''),true);
    flushHeld();
  }
}

async function merge(){
  if(working||ro||!legacy.length)return;
  const lg=ideas.filter(x=>x.legacy),keep=ideas.filter(x=>!x.legacy).map(x=>x.id),secs=legacy.slice();
  working=true;drawMerge();
  try{
    const sid=await ensureMain();let n=0;
    for(const x of lg){
      msg(`Merging ${++n} of ${lg.length}: “${plain(x.content)}”…`);
      await post('/tasks/'+encodeURIComponent(x.id)+'/move',{section_id:sid}); // subtasks move with it
      if(x.tier&&!x.labels.includes(x.tier))await post('/tasks/'+encodeURIComponent(x.id),{labels:[...x.labels.filter(l=>!TIERS.includes(l)),x.tier]});
    }
    msg('Saving the order…');
    await reorder([...keep,...lg.map(x=>x.id)]);
    for(const s of secs)await post('/sections/'+encodeURIComponent(s.id)+'/archive');
    plan=false;msg(`Merged ${lg.length} idea${lg.length===1?'':'s'} into “${MAIN}”.`);
  }catch(e){msg('The merge stopped part-way. '+((e&&e.message)||'')+' Nothing was deleted: reload, check the list, and press Merge again to finish.',true)}
  working=false;held=null;api.refresh();
}

/* ---------- drag to reorder (pointer events work for mouse, pen and touch) ---------- */
const listEl=()=>$('#idlist');
/* on a laptop the list sits in index.html's side column, which scrolls on its own: auto-scroll that while dragging */
const scroller=()=>{const s=listEl().closest('.side');return s&&s.scrollHeight>s.clientHeight&&/auto|scroll/.test(getComputedStyle(s).overflowY)?s:null};
const rowsNow=()=>[...listEl().querySelectorAll('.idi')];
document.addEventListener('pointerdown',e=>{
  const h=e.target.closest('.idh');if(!h||h.disabled||e.button>0||ro||legacy.length||isSearching()||isSorted())return;
  e.preventDefault();
  try{h.setPointerCapture(e.pointerId)}catch(err){}
  const li=h.closest('.idi');li.classList.add('drag');
  drag={li,h,before:rowsNow().map(r=>r.dataset.idea)};
});
document.addEventListener('pointermove',e=>{
  if(!drag)return;e.preventDefault();
  const y=e.clientY,list=listEl();
  const next=rowsNow().filter(r=>r!==drag.li).find(r=>{const b=r.getBoundingClientRect();return y<b.top+b.height/2});
  if(next){if(drag.li.nextElementSibling!==next)list.insertBefore(drag.li,next)}
  else{const last=rowsNow().pop();if(last!==drag.li)last.after(drag.li)}
  const sc=scroller(),top=sc?sc.getBoundingClientRect().top:0,bot=sc?sc.getBoundingClientRect().bottom:innerHeight;
  if(y<top+50)(sc||window).scrollBy(0,-12);else if(y>bot-50)(sc||window).scrollBy(0,12);
},{passive:false});
function drop(){
  if(!drag)return;
  const {li,before}=drag;drag=null;li.classList.remove('drag');
  const after=rowsNow().map(r=>r.dataset.idea);
  if(after.join()!==before.join()){
    const shown=new Set(after);ideas=[...after.map(id=>ideas.find(x=>x.id===id)),...ideas.filter(x=>!shown.has(x.id))];
    saveOrder();
  }
  draw();if(!saving)flushHeld();
}
document.addEventListener('pointerup',drop);document.addEventListener('pointercancel',drop);
document.addEventListener('keydown',e=>{
  const h=e.target.closest&&e.target.closest('.idh');if(!h||h.disabled||ro||legacy.length||isSearching()||isSorted()||(e.key!=='ArrowUp'&&e.key!=='ArrowDown'))return;
  e.preventDefault();
  const id=h.dataset.ideaDrag,i=ideas.findIndex(x=>x.id===id);
  if(!move(id,i+(e.key==='ArrowUp'?-1:1)))return;
  if(ideas.findIndex(x=>x.id===id)>=SHOW)all=true;
  draw();saveOrder();
  const f=document.querySelector(`.idh[data-idea-drag="${CSS.escape(id)}"]`);if(f)f.focus();
  msg('Moved to rank '+(ideas.findIndex(x=>x.id===id)+1)+'.');
});

/* ---------- events ---------- */
$('#idq')?.addEventListener('input',e=>{query=e.target.value;draw()});
$('#idsort')?.addEventListener('change',e=>{if(!SORTS.includes(e.target.value))return;sortBy=e.target.value;try{localStorage.setItem(SORT_KEY,sortBy)}catch(err){}draw()});
$('#idtags')?.addEventListener('input',syncPicks);
document.addEventListener('click',e=>{
  if(e.target.closest('#idmore')){all=!all;draw();return}
  const tg=e.target.closest('[data-idea-tag]');
  if(tg){
    const tag=tg.dataset.ideaTag;
    query=isTagFilter(tag)?'':(PRESETS.includes(tag)?tag:'#'+tag);
    const inp=$('#idq');if(inp)inp.value=query;
    draw();return;
  }
  const pk=e.target.closest('[data-id-pick]');
  if(pk&&!ro){togglePick(pk.dataset.idPick);return}
  if(ro)return;
  if(e.target.closest('#idnew')){openAdd();return}
  const ed=e.target.closest('[data-idea-edit]');if(ed){openEdit(ed.dataset.ideaEdit);return}
  const s=e.target.closest('[data-idea-start]');if(s){start(s.dataset.ideaStart);return}
  const x=e.target.closest('[data-idea-x]');if(x){dismiss(x.dataset.ideaX);return}
  if(e.target.closest('[data-idea-plan]')){plan=!plan;drawMerge();return}
  if(e.target.closest('[data-idea-merge]')){merge();return}
  const idb=e.target.closest('.idb');
  if(idb&&!e.target.closest('a,[data-idea-tag]')){
    const sel=window.getSelection&&window.getSelection();
    if(!sel||!String(sel)){
      const li=idb.closest('.idi');
      if(li&&li.dataset.idea)openEdit(li.dataset.idea);
    }
  }
});
if(idform)idform.addEventListener('submit',submitForm);
if($('#idcancel'))$('#idcancel').addEventListener('click',()=>{if(!working&&iddlg)iddlg.close()});
if(iddlg){
  iddlg.addEventListener('click',e=>{if(e.target===iddlg&&!working)iddlg.close()});
  iddlg.addEventListener('cancel',e=>{if(working)e.preventDefault()});
  iddlg.addEventListener('close',()=>{
    const target=editId&&document.querySelector(`[data-idea-edit="${CSS.escape(editId)}"]`);
    editId=null;
    const b=target||$('#idnew');
    if(b&&!b.hidden)b.focus();
  });
}

take(api.last);
})();
