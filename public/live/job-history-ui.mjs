import {kinds,matchesHistory,mediaLink} from './job-history.mjs';
const labels={PROGRAM:'CNC Program',JAWS:'Jaw / Clamping Photo',SETUP:'Setup Photo',FINAL:'Finished Part Photo',DRAWING:'Drawing',VIDEO:'Setup Video',TRIAL:'Trial / Profit Improvement'};
const istd=new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'});
const mins=s=>s?Math.floor(s/60)+':'+String(s%60).padStart(2,'0'):'—';
const rs=n=>n==null?'—':Number(n).toLocaleString('en-IN',{style:'currency',currency:'INR'});
export function showJobHistory({app,model,api,sec,esc,table}){
  let container=app.querySelector('#jh');
  if(!container){
    app.innerHTML=sec('Job History & Program Archive',`<div id=jh><form id=jh-search><label>Job, Drawing Number or PO<input name=q maxlength=160 placeholder="Hub, 4120, EX 212…"></label><button type=submit>Find History</button></form><div id=jh-matches></div><div id=jh-job></div><details><summary>Approved Production History</summary><div id=jh-runs></div></details></div>`);
    container=app.querySelector('#jh');
  }
  const field=sel=>container.querySelector(sel), search=field('#jh-search'), list=field('#jh-matches'), runs=field('#jh-runs'), detail=field('#jh-job');
  function render(){
    const q=search.elements.q.value;
    const jobs=model.workOrders.filter(j=>matchesHistory(q,j.jobName,j.drawingNo,j.poNumber,j.companyName,j.revision)).slice(0,50);
    const rows=model.jobHistory.filter(j=>matchesHistory(q,j.name,j.drawingNo,j.partNo,j.machine,j.poNumber)).slice(0,100);
    list.innerHTML=jobs.length?'<p>Saved jobs · select a PO to open its archive</p>'+jobs.map(j=>`<p><button type="button" data-id="${esc(j.id)}">Open</button> <b>${esc(j.jobName)}</b> · Drawing ${esc(j.drawingNo)} · Rev ${esc(j.revision||'—')} · PO ${esc(j.poNumber)} · ${esc(j.companyName)}</p>`).join(''):'<p>No matching PO in Job Master.</p>';
    for(const b of list.querySelectorAll('button'))b.onclick=()=>open(jobs.find(j=>j.id===b.dataset.id));
    runs.innerHTML=rows.length?table(['Date / PO','Job / Drawing','Machine / Side','Good / Reject','Run / Setup','Reported cycle','Machine margin estimate'],rows.map(r=>[
      [r.date,r.poNumber].filter(Boolean).join(' · '),[r.name,r.drawingNo||r.partNo].filter(Boolean).join(' · '),
      [r.machine,...r.sides.map(s=>'Side '+s.number+(s.program?' · '+s.program:''))].join(' · '),
      r.good+' / '+r.rejected,r.runMinutes+' / '+r.setupMinutes+' min',mins(r.cycleSeconds),rs(r.balance)
    ].map(esc)))+'<p><small>Machine margin is not net profit. It excludes costs not included in the report.</small></p>':'<p>No approved production history found.</p>';
    if(q.trim()) runs.parentElement.open=true;
  }
  search.onsubmit=e=>{e.preventDefault();render();};
  render();
  async function open(job){
    if(!job||!api)return;
    const machines=model.machines.map(m=>m.machine);
    detail.innerHTML=`<section><h3>${esc(job.jobName)} · Drawing ${esc(job.drawingNo)} · Rev ${esc(job.revision||'—')} · PO ${esc(job.poNumber)}</h3>
      <div class=grid><label>Filter Machine<select id=jh-machine><option value="">All machines</option>${machines.map(m=>'<option>'+esc(m)+'</option>').join('')}</select></label>
      <label>Filter Operation<select id=jh-side><option value="">All operations</option>${Array.from({length:10},(_,i)=>i+1).map(n=>'<option value='+n+'>Operation '+n+'</option>').join('')}</select></label></div>
      <div id=jh-files aria-live=polite>Loading archive…</div>
      <details><summary>Add Program, Photo or Trial</summary>
      <form class=jh-form><div class=grid>
      <label>Category<select name=kind>${kinds.map(v=>'<option value='+v+'>'+labels[v]+'</option>').join('')}</select></label>
      <label>Machine<select name=machine required><option value="">Select Machine</option>${machines.map(m=>'<option>'+esc(m)+'</option>').join('')}</select></label>
      <label>Operation<select name=side required><option value="">Select Operation</option>${Array.from({length:10},(_,i)=>i+1).map(n=>'<option value='+n+'>Operation '+n+'</option>').join('')}</select></label>
      <label>Title<input name=title required maxlength=120></label>
      <label>Program No.<input name=programNo maxlength=60></label>
      <label>Program Revision<input name=revision maxlength=80></label>
      <label>Before Cycle (min:sec)<input name=cycleBefore placeholder="5:00" maxlength=6></label>
      <label>After Cycle (min:sec)<input name=cycleAfter placeholder="3:30" maxlength=6></label></div>
      <label>What changed / Setup instructions<textarea name=change required maxlength=1500 rows=3></textarea></label>
      <label>Problem / Reason<textarea name=reason maxlength=800 rows=2></textarea></label>
      <label>Trial result / Tool changes / Profit or Loss notes<textarea name=trial maxlength=1200 rows=2></textarea></label>
      <label>First-piece / QC evidence<textarea name=quality maxlength=600 rows=2></textarea></label>
      <label><input name=verified type=checkbox> Admin verified this program for this machine, side and drawing revision</label>
      <label>Select file from device<input name=file type=file accept=".nc,.cnc,.tap,.txt,.min,.mpf,.spf,.eia,.jpg,.jpeg,.png,.webp,.pdf"></label>
      <label>Restricted company file link<input name=link type=url maxlength=1500></label>
      <label><input name=restricted type=checkbox> Company login is required to open this link</label>
      <p><small>Direct file: CNC ≤256 KB; photo or drawing ≤384 KB. Supported phone photos are resized when needed. For videos or large files, use a restricted company Drive or SharePoint link. This archive does not send files to the CNC controller.</small></p>
      <button type=submit>Save History Entry</button><p role=status></p>
      </form></details></section>`;
    const panel=detail.firstElementChild, form=panel.querySelector('form'), status=form.querySelector('[role=status]'), files=panel.querySelector('#jh-files');
    const machine=panel.querySelector('#jh-machine'), side=panel.querySelector('#jh-side');
    let records=[];
    function renderFiles(){
      const filtered=records.filter(r=>(!machine.value||r.machine===machine.value)&&(!side.value||String(r.side)===side.value));
      const shown=new Set();
      files.innerHTML=filtered.length?filtered.map(r=>{
        const key=[r.machine,r.side,r.programNo.toUpperCase()].join('|');
        const newest=r.kind==='PROGRAM'&&r.verified&&!shown.has(key);
        if(newest)shown.add(key);
        let link='';try{link=mediaLink(r.link);}catch{}
        return `<article><h4>${esc(r.title)} · ${esc(labels[r.kind]||r.kind)}</h4>
        <p>${esc(r.machine)} · Side ${esc(r.side)} · ${esc(r.createdAt>0?istd.format(r.createdAt):'')}
        ${r.kind==='PROGRAM'?' · '+esc(r.programNo)+' · Rev '+esc(r.revision)+' · <b>'+(r.verified?(newest?'Latest verified for this program':'Earlier verified revision'):'Draft / review only')+'</b>':''}</p>
        <p>${esc(r.change)}</p>${r.reason?'<p>Reason: '+esc(r.reason)+'</p>':''}${r.trial?'<p>Trial: '+esc(r.trial)+'</p>':''}
        ${r.quality?'<p>QC: '+esc(r.quality)+'</p>':''}${r.cycleBefore||r.cycleAfter?'<p>Cycle: '+mins(r.cycleBefore)+' → '+mins(r.cycleAfter)+'</p>':''}
        ${r.fileName?'<button type="button" data-file="'+esc(r.id)+'">Download</button> '+esc(r.fileName):''}
        ${link?'<a target="_blank" rel="noopener noreferrer" href="'+esc(link)+'">Open restricted file ↗</a>':''}
        ${/\.(jpe?g|png|webp)$/i.test(r.fileName)?'<button type="button" data-preview="'+esc(r.id)+'">View Photo</button><div class=jh-image></div>':''}
        <p class=jh-error role=status></p></article>`;
      }).join(''):'<p>No archive entries for this selection.</p>';
      for(const b of files.querySelectorAll('button[data-preview]'))b.onclick=async()=>{
        const article=b.closest('article'), box=article.querySelector('.jh-image');
        if(box.firstChild){box.replaceChildren();b.textContent='View Photo';return;}
        b.disabled=true;
        try{
          const url=await api.preview(records.find(r=>r.id===b.dataset.preview));
          const img=document.createElement('img');img.alt='Archived job photo';
          img.onload=()=>URL.revokeObjectURL(url);
          img.onerror=()=>{URL.revokeObjectURL(url);box.replaceChildren();b.textContent='View Photo';article.querySelector('.jh-error').textContent='Could not display this image.';};
          box.append(img);img.src=url;b.textContent='Hide Photo';
        }catch(e){article.querySelector('.jh-error').textContent=e.message;}
        finally{b.disabled=false;}
      };
      for(const b of files.querySelectorAll('button[data-file]'))b.onclick=async()=>{
        b.disabled=true;try{await api.download(records.find(r=>r.id===b.dataset.file));}
        catch(e){b.closest('article').querySelector('.jh-error').textContent=e.message;}
        finally{b.disabled=false;}
      };
    }
    const refresh=async()=>{records=await api.list(job.id);renderFiles();};
    machine.onchange=side.onchange=renderFiles;
    form.onsubmit=async e=>{
      e.preventDefault();const b=form.querySelector('button');if(b.disabled)return;
      b.disabled=true;status.textContent='Saving…';
      try{await api.add(Object.fromEntries(new FormData(form)),job,machines,form.elements.file.files[0]);}
      catch(err){status.textContent='Not saved: '+err.message;b.disabled=false;return;}
      form.reset();status.textContent='Saved. Earlier entries are unchanged.';b.disabled=false;
      try{await refresh();}catch{files.textContent='Saved, but could not refresh the list. Reopen the job to retry.';}
    };
    try{await refresh();}catch{files.textContent='Could not load the archive. Check your connection and reopen the job.';}
  }
}
