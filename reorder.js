/* Reorder projects: drag a project card by its grip (or focus the grip and press the arrow keys) to move it.
   Storage: Todoist's own section order, so Todoist shows the same order. Each move sends one Sync API
   section_reorder command with every open section of the dashboard project numbered 1..n.
   When: only in the unfiltered "Custom order" view (sort = order, filter = All, no search) and never read-only or in
   backup mode. index.html's canReorder() decides, and card() only draws the grip then.
   Hidden sections keep their places: Done projects whose sections are still open, Leads, Project ideas and the
   "$ …" idea sections. Only the slots of the cards on screen are reshuffled among themselves. Archived sections
   aren't sent at all.
   The move shows at once. If Todoist rejects it, the cards go back to the last order Todoist accepted and a toast
   says so. While a card is being dragged or an order is saving, index.html holds back refreshes (pdApi.dragging,
   pdApi.saving) so a poll can't put the cards back in an older order; one refresh runs when the saves are done.
   Grip markup and CSS (.rh) are in index.html next to the card. */
(()=>{
const api=window.pdApi; if(!api)return;
const $=s=>document.querySelector(s);
const uid=()=>(window.crypto&&crypto.randomUUID)?crypto.randomUUID():'pd-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
let drag=null, chain=Promise.resolve(), saving=0, gen=0, confirmed=null;

/* screen-reader note for keyboard moves */
const live=document.createElement('div');live.className='vh';live.setAttribute('role','status');live.id='rmsg';document.body.append(live);
const say=t=>{live.textContent='';setTimeout(()=>{live.textContent=t},30)};

/* open sections of the dashboard project, in Todoist order (raw, as Todoist sent them) */
function rawOpen(){
  const d=api.last;if(!d)return [];
  const pid=String(d.projectId);
  return (d.sections||[]).filter(s=>s&&s.id&&!s.is_deleted&&!s.is_archived&&String(s.project_id||pid)===pid)
    .map((s,i)=>({s,i})).sort((a,b)=>(Number(a.s.section_order)||0)-(Number(b.s.section_order)||0)||a.i-b.i).map(x=>x.s);
}
/* the new order of the shown cards -> the full section order, with every other section left in its slot */
function fullOrder(shownIds){
  const shown=new Set(shownIds);let k=0;
  return rawOpen().map(s=>String(s.id)).map(id=>shown.has(id)?shownIds[k++]:id);
}
const orderMap=()=>new Map(rawOpen().map((s,i)=>[String(s.id),Number(s.section_order)||i+1]));
function apply(m){ // m: section id -> section_order
  for(const s of (api.last&&api.last.sections)||[])if(s&&m.has(String(s.id)))s.section_order=m.get(String(s.id));
  api.setOrder(m);
}
async function send(ids){
  const uuid=uid();
  const body=new URLSearchParams({commands:JSON.stringify([{type:'section_reorder',uuid,args:{sections:ids.map((id,i)=>({id,section_order:i+1}))}}])});
  const r=await api.T('/sync',{method:'POST',body});
  const st=r&&r.sync_status&&r.sync_status[uuid];
  if(st!=='ok')throw {message:(st&&st.error)||'Todoist didn’t save the new order.'};
}
function commit(shownIds){
  if(!api.canReorder())return;
  const before=orderMap();
  if(!saving)confirmed=before; // nothing in flight: what's on screen is what Todoist has
  const ids=fullOrder(shownIds),m=new Map(ids.map((id,i)=>[id,i+1]));
  apply(m);
  saving++;api.saving=saving;const g=gen;
  chain=chain.then(()=>g!==gen?null:send(ids).then(()=>{if(g===gen)confirmed=m}))
    .catch(e=>{
      if(g!==gen)return;
      gen++; // drop the moves queued after this one: they were built on the order Todoist just refused
      apply(confirmed||before);
      const t='Couldn’t save the new order, so the projects are back as they were. '+((e&&e.message)||'Please try again.');
      api.toast(t);say(t);
    })
    .then(()=>{if(--saving)return;api.saving=0;api.refresh()});
}

/* ---------- drag (pointer events: mouse, pen and touch) ---------- */
const grid=()=>$('#grid');
const cards=()=>[...grid().querySelectorAll('.card[data-open]')];
const ids=()=>cards().map(c=>c.dataset.open);
document.addEventListener('pointerdown',e=>{
  const h=e.target.closest('.rh');if(!h||e.button>0||!api.canReorder())return;
  e.preventDefault();
  try{h.setPointerCapture(e.pointerId)}catch(err){}
  const el=h.closest('.card');el.classList.add('drag');grid().classList.add('rdrag');
  drag={el,before:ids().join()};api.dragging=true;
});
document.addEventListener('pointermove',e=>{
  if(!drag)return;e.preventDefault();
  const x=e.clientX,y=e.clientY,all=cards();
  const over=all.find(c=>{if(c===drag.el)return false;const b=c.getBoundingClientRect();return x>=b.left&&x<=b.right&&y>=b.top&&y<=b.bottom});
  if(over){if(all.indexOf(drag.el)<all.indexOf(over))over.after(drag.el);else over.before(drag.el)} // works across grid rows and columns
  if(y<50)scrollBy(0,-12);else if(y>innerHeight-50)scrollBy(0,12);
},{passive:false});
function drop(){
  if(!drag)return;
  const {el,before}=drag;drag=null;api.dragging=false;
  el.classList.remove('drag');grid().classList.remove('rdrag');
  const after=ids();
  if(after.join()!==before)commit(after);else api.setOrder(new Map()); // redraw anything held back while dragging
}
document.addEventListener('pointerup',drop);document.addEventListener('pointercancel',drop);

/* ---------- keyboard: arrows move the focused card one place earlier or later ---------- */
document.addEventListener('keydown',e=>{
  const h=e.target.closest&&e.target.closest('.rh');if(!h||drag)return;
  const d={ArrowUp:-1,ArrowLeft:-1,ArrowDown:1,ArrowRight:1}[e.key];if(!d)return;
  e.preventDefault();if(!api.canReorder())return;
  const list=ids(),id=h.dataset.reorder,i=list.indexOf(id),to=i+d;
  if(i<0||to<0||to>=list.length)return;
  list.splice(i,1);list.splice(to,0,id);
  commit(list); // index.html's render() puts focus back on this grip
  const name=(cards().find(c=>c.dataset.open===id)||{}).ariaLabel||'Project';
  say(`${name}: moved to position ${to+1} of ${list.length}.`);
});
})();
