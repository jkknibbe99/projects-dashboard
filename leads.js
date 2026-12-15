/* Leads panel: shows the open tasks of the "Leads" section of the dashboard's Todoist project, which Lead Finder
   (C:\Users\jkkni\LeadFinder\scanner.py, daily at 7 AM) fills with CAD / 3D print / CNC job requests.
   Each lead task: content "[Title](https://post)", description
     **Lead Finder** · Score: 11
     Source: Freelancer.com
     Where: $250-750 USD fixed | 12 bids
     Why: cad: cad, stl | mentions pay
     URL: https://...
     Posted: 2026-12-12T07:00-05:00
     (blank line, then a snippet of the post)
   Dismiss closes the task. Make project adds a section to the dashboard's Todoist project, then closes the task.
   Maybe adds the Todoist label "maybe" to the task. The task stays in the Leads section, so Lead Finder (which dedupes
   only against its own seen.json) is unaffected. Those leads show in a collapsed "Maybe" group; Back to new removes the label.
   Maybe, Back to new and Dismiss offer Undo through index.html's toast (window.pdToast).
   While index.html shows a backup file (its "Back to live Todoist" button, #blive, is visible) the panel is hidden.
   Uses the token and project saved by index.html; the panel stays hidden without a token or a "Leads" section.
   index.html's take() leaves that section out of the project cards.
   All Todoist text is untrusted: escaped with esc(), and only https:// links are made. */
(()=>{
const API='https://api.todoist.com/api/v1', LEADS='Leads', MAYBE='maybe', DEFAULT_PROJECT='6RCV9m895gmfwxxr', POLL=5*60000, SHOW=6;
const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const get=k=>{try{return localStorage.getItem(k)||''}catch(e){return ''}};
const token=()=>get('pd-todoist-token'), dashProject=()=>get('pd-todoist-project')||DEFAULT_PROJECT;
const M=()=>window.pdMd||{html:(s,o)=>esc(s),text:s=>String(s??'')}; // markdown helper from index.html
const https=u=>/^https:\/\/[^\s"'<>]+$/i.test(u||'')?u:'';
let leads=[], leadsSection=null, all=false, busy=false;
const openSum=new Set(); // ids of leads whose summary is expanded ("more"), kept across redraws
const isMaybe=l=>l.labels.some(x=>x.toLowerCase()===MAYBE);
const inBackup=()=>{const b=document.getElementById('blive');return !!b&&!b.hidden};
function isLeadsEnabled(){
  if(window.pdApi&&typeof window.pdApi.getSettings==='function')return window.pdApi.getSettings().leadsEnabled!==false;
  try{const raw=get('pd-settings');if(raw){const j=JSON.parse(raw);if(j&&typeof j.leadsEnabled==='boolean')return j.leadsEnabled}}catch(e){}
  return true;
}
const toast=(m,undo)=>{if(typeof window.pdToast==='function')window.pdToast(m,undo);else msg(m)};

async function T(path,opts={}){
  const r=await fetch(API+path,{...opts,headers:{Authorization:'Bearer '+token(),...(opts.body?{'Content-Type':'application/json'}:{})}});
  if(!r.ok)throw new Error('Todoist answered '+r.status+'.');
  return r.status===204?null:r.json().catch(()=>null);
}
async function pages(path){
  const out=[];let cursor=null;
  for(let i=0;i<10;i++){
    const j=await T(path+(path.includes('?')?'&':'?')+'limit=200'+(cursor?'&cursor='+encodeURIComponent(cursor):''));
    out.push(...((j&&j.results)||[]));cursor=j&&j.next_cursor;if(!cursor)break;
  }
  return out;
}
const post=(path,body)=>T(path,{method:'POST',body:JSON.stringify(body||{})});

/* Todoist task -> lead */
function parse(t){
  const c=String(t.content||''), d=String(t.description||'').replace(/\r/g,'');
  const m=c.match(/^\[(.*)\]\((\S+)\)$/s);
  const f=k=>{const x=d.match(new RegExp('^'+k+':[ \\t]*(.*)$','im'));return x?x[1].trim():''};
  const head=d.split('\n')[0], sc=head.match(/Score:\s*(\d+)/i);
  const blank=d.indexOf('\n\n');
  return {id:String(t.id), title:m?m[1]:c, url:https(m?m[2]:f('URL'))||https(f('URL')),
    score:sc?+sc[1]:0, source:f('Source'), where:f('Where'), why:f('Why'), posted:Date.parse(f('Posted'))||0,
    added:Date.parse(t.added_at||'')||0, snippet:blank>=0?d.slice(blank+2).trim():'', fromFinder:head.includes('**Lead Finder**'),
    labels:Array.isArray(t.labels)?t.labels.map(String):[]};
}
/* The summary under a lead's title: its snippet without the parts the card already shows or that say nothing.
   Freelancer snippets start "Budget: … . Skills: … ." (the budget is on the meta line); Craigslist bodies can hold
   "QR Code Link to This Post" / "show contact info"; some posts repeat their title first. */
function summary(l){
  let s=String(l.snippet||'').replace(/\s+/g,' ').trim()
    .replace(/^Budget:.*?\.(?:\s+|$)(?:Skills:.*?\.(?:\s+|$))?/i,'')
    .replace(/QR Code Link to This Post|show contact info|do NOT contact me with unsolicited services or offers\.?/gi,' ')
    .replace(/\s+/g,' ').trim();
  const t=String(l.title||'').replace(/\s+/g,' ').trim();
  if(t&&s.toLowerCase().startsWith(t.toLowerCase()))s=s.slice(t.length).replace(/^[\s.:,;!\-–—|]+/,'');
  return s;
}
/* The one place the summary's HTML is made: index.html's safe markdown subset (escapes for us) */
const sumHtml=s=>M().html(s);
const ago=t=>{if(!t)return '';const d=Math.round((Date.now()-t)/864e5);return d<=0?'today':d===1?'yesterday':d+' days ago'};

async function load(){
  if(!isLeadsEnabled()){draw();document.dispatchEvent(new Event('pd:leads-loaded'));return}
  if(busy||!token())return;busy=true;
  try{
    const ss=await pages('/sections?project_id='+encodeURIComponent(dashProject()));
    leadsSection=ss.find(s=>String(s.name||'').trim().toLowerCase()===LEADS.toLowerCase()&&!s.is_archived&&!s.is_deleted)||null;
    if(leadsSection){
      const ts=await pages('/tasks?section_id='+encodeURIComponent(leadsSection.id));
      leads=ts.filter(t=>t&&!t.checked&&!t.is_deleted&&!t.parent_id).map(parse)
        .sort((a,b)=>b.score-a.score||(b.posted||b.added)-(a.posted||a.added));
      msg('');
    }
  }catch(e){msg('Couldn’t load leads from Todoist. '+(e.message||''),true)}
  busy=false;draw();
  document.dispatchEvent(new Event('pd:leads-loaded')); // index.html keeps its first-load preloader up until this
}

function card(l){
  const meta=[l.source,l.where].filter(Boolean).map(esc).join(' · ');
  const when=l.posted?'posted '+ago(l.posted):l.added?'found '+ago(l.added):'';
  const sum=summary(l), open=openSum.has(l.id);
  return `<li class="ld">
    <div class="ldt"><span class="lds" title="Fit score">${l.score||'–'}</span>
      <b>${l.url?`<a href="${esc(l.url)}" target="_blank" rel="noopener">${M().html(l.title,{links:false})} ↗</a>`:M().html(l.title)}</b></div>
    ${sum?`<div class="ldsum"><p${open?' class="open"':''}>${sumHtml(sum)}</p>${sum.length>80?`<button type="button" class="quiet ldmo" data-lead-more="${esc(l.id)}" aria-expanded="${open}">${open?'less':'more'}</button>`:''}</div>`:''}
    ${meta?`<small>${meta}${when?' · '+esc(when):''}</small>`:when?`<small>${esc(when)}</small>`:''}
    ${l.why?`<div class="tags">${l.why.split('|').map(s=>s.trim()).filter(Boolean).map(s=>`<span>${esc(s)}</span>`).join('')}</div>`:''}
    <div class="lda"><button type="button" class="ghost" data-lead-proj="${esc(l.id)}">Make project</button>${isMaybe(l)
      ?`<button type="button" class="ghost" data-lead-new="${esc(l.id)}">Back to new</button>`
      :`<button type="button" class="ghost" data-lead-maybe="${esc(l.id)}">Maybe</button>`}<button type="button" class="ldx" data-lead-x="${esc(l.id)}">Dismiss</button></div>
  </li>`;
}
function draw(){
  const box=$('#leads');if(!box)return;
  box.hidden=!isLeadsEnabled()||!token()||!leadsSection||inBackup();
  if(box.hidden)return;
  const fresh=leads.filter(l=>!isMaybe(l)), maybe=leads.filter(isMaybe);
  $('#ldn').textContent=[fresh.length&&fresh.length+' new',maybe.length&&maybe.length+' maybe'].filter(Boolean).join(' · ');
  $('#ldtd').href='https://app.todoist.com/app/project/'+encodeURIComponent(dashProject());
  const list=all?fresh:fresh.slice(0,SHOW);
  $('#ldlist').innerHTML=fresh.length?list.map(card).join(''):`<li class="lde">No ${maybe.length?'new':'open'} leads. Lead Finder checks Craigslist and Freelancer every morning at 7.</li>`;
  const more=$('#ldmore');more.hidden=fresh.length<=SHOW;more.textContent=all?'Show fewer':`Show all ${fresh.length}`;
  const mb=$('#ldmaybe');
  if(mb){mb.hidden=!maybe.length;$('#ldmn').textContent=maybe.length?'('+maybe.length+')':'';$('#ldmlist').innerHTML=maybe.map(card).join('')}
  fit();
}
/* "more" shows only where the clamped summary is actually cut off (measured; skipped while its group is closed) */
function fit(){
  document.querySelectorAll('#leads .ldsum').forEach(d=>{
    const p=d.firstElementChild, b=d.querySelector('.ldmo');
    if(!b||p.classList.contains('open')||!p.clientHeight)return;
    b.hidden=p.scrollHeight-p.clientHeight<10; // a few px is glyph overhang, a cut-off line is ~25px
  });
}
function msg(t,err){const m=$('#ldmsg');if(!m)return;m.textContent=t||'';m.className='stat'+(err?' err':'')}

/* a dashboard project from a lead, in the format index.html's parseMeta() reads */
function projectDescription(l){
  const out=[`**Projects Dashboard** · Status: Idea · Touched: ${new Date().toISOString().slice(0,16)}Z`];
  const sum=[l.source,l.where].filter(Boolean).join(' · ').replace(/\n/g,' ');
  if(sum)out.push('Summary: Lead from '+sum);
  out.push('Tags: lead');
  if(l.url)out.push('Links:','- Post: '+l.url);
  const notes=[l.why&&'Lead Finder: '+l.why,l.snippet].filter(Boolean).join('\n\n');
  if(notes)out.push('Notes:',notes);
  return out.join('\n');
}

const btnsFor=id=>[...document.querySelectorAll(['x','proj','maybe','new'].map(k=>`[data-lead-${k}="${CSS.escape(id)}"]`).join(','))];
async function act(id,make){
  const l=leads.find(x=>x.id===id);if(!l||inBackup())return;
  const btns=btnsFor(id);
  btns.forEach(b=>b.disabled=true);
  try{
    if(make)await post('/sections',{name:l.title.slice(0,120),project_id:dashProject(),description:projectDescription(l)});
    await post('/tasks/'+encodeURIComponent(id)+'/close');
    leads=leads.filter(x=>x.id!==id);draw();
    if(make){msg('Added “'+M().text(l.title)+'” to your projects as Planning.');window.dispatchEvent(new Event('pd:refresh'))}
    else toast('Dismissed “'+M().text(l.title)+'”.',()=>undismiss(l));
  }catch(e){msg('Couldn’t update that lead. '+(e.message||''),true);btns.forEach(b=>b.disabled=false)}
}
async function undismiss(l){
  try{
    await post('/tasks/'+encodeURIComponent(l.id)+'/reopen');
    if(!leads.some(x=>x.id===l.id)){leads.push(l);leads.sort((a,b)=>b.score-a.score||(b.posted||b.added)-(a.posted||a.added))}
    msg('');draw();
  }catch(e){msg('Couldn’t bring that lead back. '+(e.message||''),true)}
}
/* Maybe = the Todoist label "maybe" on the lead's task; any other labels are kept */
async function setMaybe(id,on,undoing){
  const l=leads.find(x=>x.id===id);if(!l||inBackup()||isMaybe(l)===on)return;
  const btns=btnsFor(id);btns.forEach(b=>b.disabled=true);
  const labels=on?[...l.labels,MAYBE]:l.labels.filter(x=>x.toLowerCase()!==MAYBE);
  try{
    await post('/tasks/'+encodeURIComponent(id),{labels});
    l.labels=labels;msg('');draw();
    if(!undoing)toast((on?'Saved as Maybe: “':'Back to new: “')+M().text(l.title)+'”.',()=>setMaybe(id,!on,true));
  }catch(e){msg('Couldn’t update that lead. '+(e.message||''),true);btns.forEach(b=>b.disabled=false)}
}

document.addEventListener('click',e=>{
  const x=e.target.closest('[data-lead-x]');if(x){act(x.dataset.leadX,false);return}
  const p=e.target.closest('[data-lead-proj]');if(p){act(p.dataset.leadProj,true);return}
  const m=e.target.closest('[data-lead-maybe]');if(m){setMaybe(m.dataset.leadMaybe,true);return}
  const n=e.target.closest('[data-lead-new]');if(n){setMaybe(n.dataset.leadNew,false);return}
  const o=e.target.closest('[data-lead-more]');
  if(o){const id=o.dataset.leadMore,on=!openSum.has(id);on?openSum.add(id):openSum.delete(id);
    o.previousElementSibling.classList.toggle('open',on);o.textContent=on?'less':'more';o.setAttribute('aria-expanded',on);return}
  if(e.target.closest('#ldmore')){all=!all;draw()}
});
document.getElementById('ldmaybe')?.addEventListener('toggle',fit);
document.addEventListener('pd:panel',fit); // index.html opened or closed a side panel
{let r=0;window.addEventListener('resize',()=>{cancelAnimationFrame(r);r=requestAnimationFrame(fit)})}
function onSettingsChange(){
  if(!isLeadsEnabled()){draw();document.dispatchEvent(new Event('pd:leads-loaded'));return}
  const wasHidden=$('#leads')?.hidden;
  draw();
  if(!leadsSection||wasHidden)load();
}
document.addEventListener('pd:settings',onSettingsChange);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)load()});
window.addEventListener('storage',e=>{if(e.key==='pd-todoist-token')load();if(e.key==='pd-settings')onSettingsChange()});
document.addEventListener('submit',e=>{if(e.target.id==='sform')setTimeout(load,0)});
{const b=document.getElementById('blive');if(b)new MutationObserver(()=>draw()).observe(b,{attributes:true,attributeFilter:['hidden']})} // backup viewer on/off
draw();load();setInterval(load,POLL);
})();
