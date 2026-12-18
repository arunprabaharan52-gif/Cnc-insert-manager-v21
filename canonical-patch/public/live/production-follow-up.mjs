const SAFE=/^[A-Za-z0-9_-]{1,180}$/;
const dpattern=/^\d{4}-\d{2}-\d{2}$/;
export const dayOK=s=>typeof s==='string'&&dpattern.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
export const todayIST=(now=Date.now())=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
const shiftDay=(s,n)=>new Date(Date.parse(s+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
export function qcWeek(day,offset=0){
  if(!dayOK(day))throw Error('Invalid week date.');
  const weekday=new Date(day+'T00:00:00Z').getUTCDay();
  const monday=shiftDay(day,-((weekday+6)%7)+7*offset);
  return {start:monday,end:shiftDay(monday,6),slots:[['Tuesday',1],['Wednesday',2],['Saturday',5]].map(([label,n])=>({label,day:shiftDay(monday,n)}))};
}
const dateText=s=>dayOK(s)?new Date(s+'T12:00:00Z').toLocaleDateString('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'short'}):'';
export const labels={vmc:'VMC',clean:'Cleaning',punch:'Punching',engrave:'Engraving',qc:'QC Inspection',oil:'Oiling',packing:'Packing'};
const optional=['vmc','punch','engrave'];
const finishOrder=['vmc','clean','punch','engrave','qc','oil','packing'];
const machines=['CNC-1','CNC-2','CNC-3','CNC-4','CNC-5','VMC-1','VTL-1'];
const isoTime=n=>Number.isFinite(n)?new Date(n).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',hour:'numeric',minute:'2-digit'}):'';
export function productionRows(C,state,planning=[]){
  const byBatch=new Map();
  const machineQueue=new Map();
  for(const row of planning){
    if(!byBatch.has(row.batchId)) byBatch.set(row.batchId,new Map());
    byBatch.get(row.batchId).set(row.routeIndex,row);
    if(row.machine&&!row.liveRun&&!row.deferred&&!['COMPLETE','QUANTITY RECORDED · VERIFY PENDING'].includes(row.automaticStatus)){
      const count=(machineQueue.get(row.machine)||0)+1;machineQueue.set(row.machine,count);row.followUpQueue=count;
    }
  }
  const rows=[],linked=new Set();
  // Production Follow-up is a Job Control view. Old/demo productionBatches may
  // still exist in Firebase after the canonical work order was recreated.
  // Show only batches linked by the current workOrders so a stale batch cannot
  // appear as a second live Job or be updated accidentally.
  const canonicalBatches=new Set(Object.values(state.workOrders||{}).map(order=>order?.batchId).filter(Boolean));
  for(const [id,raw] of Object.entries(state.productionBatches||{})){
    if(!SAFE.test(id)||!raw||raw.active===false)continue;
    if(canonicalBatches.size&&!canonicalBatches.has(id))continue;
    const b=C.normalizeProductionBatch({...raw,batchId:id});
    if(b.targetQty<=0)continue;
    linked.add(id);
    const revision=Number.isSafeInteger(raw.routingRevision)&&raw.routingRevision>=0?raw.routingRevision:0;
    const record=state.productionFollowUp?.[id]?.[revision]||{};
    const stages=(C.asArray(raw.operations).length?b.operations:[]).map((op,i)=>{
      const p=byBatch.get(id)?.get(i);
      const complete=op.state==='COMPLETE';
      const queue=p?.dashboardNext||p?.followUpQueue===1?'Next Job':p?.followUpQueue>1?'Queue '+p.followUpQueue:'';
      return { label:'Side '+op.number+' · '+(op.machine||'Machine not allocated'),machine:op.machine,
        side:op.number,complete,status:complete?'Done':p?.liveRun?'Running':queue||p?.status||'Pending',planning:p,queuePosition:p?.followUpQueue||0};
    }).sort((a,b)=>a.side-b.side);
    const allMachining=stages.length>0&&stages.every(x=>x.complete);
    const running=stages.filter(x=>x.status==='Running');
    const open=stages.filter(x=>!x.complete).slice(0,1);
    const vmcRoute=stages.some(x=>x.machine?.startsWith('VMC'));
    const activeOptions=optional.filter(k=>record[k]===true&&(k!=='vmc'||!vmcRoute));
    const finishKeys=finishOrder.filter(k=>!optional.includes(k)||activeOptions.includes(k));
    const extras=finishKeys.map(key=>({key,label:labels[key],
      complete:allMachining&&Boolean(record.done?.[key]),at:record.done?.[key]?.at}));
    const legacyReady=b.dispatchReady&&allMachining&&b.inspectionComplete&&b.oilingComplete&&b.packingComplete;
    const routeSet=record.configured===true;
    const next=allMachining&&routeSet?extras.find(x=>!x.complete):null;
    const ready=legacyReady||Boolean(allMachining&&routeSet&&!next);
    const readyQC=(!b.hold&&allMachining&&routeSet&&next?.key==='qc');
    const display=ready?'Dispatch Ready':b.hold?'On Hold':!allMachining?(stages.length?(running.length?'Running':'Pending Machining'):'Allocation Pending'):!routeSet?'Set finishing route':next?.label;
    const owners=running.length?running:open;
    rows.push({id,revision,name:b.jobName,company:b.companyName,po:b.poNumber,qty:b.targetQty,hold:b.hold,stages,extras,
      legacyReady,record,routeSet,vmcRoute,activeOptions,allMachining,ready,readyQC,next,display,running,machines:[...new Set(stages.map(x=>x.machine).filter(Boolean))],
      current:owners.map(x=>x.label).join(' / '),eta:running.length===1?isoTime(running[0].planning?.expectedAt):'',
      qcDate:dayOK(record.qcDate)?record.qcDate:'',editable:!legacyReady});
  }
  for(const [id,order] of Object.entries(state.workOrders||{})){
    if(!order||order.routingState!=='PENDING'||linked.has(order.batchId))continue;
    rows.push({id:'unallocated-'+id,name:String(order.jobName||''),company:String(order.companyName||''),po:String(order.poNumber||''),
      qty:order.quantity,display:'Allocation Pending',stages:[],extras:[],machines:[],running:[],editable:false});
  }
  return rows.sort((a,b)=>Number(b.readyQC)-Number(a.readyQC)||Number(b.running.length>0)-Number(a.running.length>0)||
    Number(a.ready)-Number(b.ready)||a.name.localeCompare(b.name)||a.id.localeCompare(b.id));
}

export function jobFlow(row){
  const flow=[{key:'entry',short:'JOB',label:'Job Entry',state:'done'}];
  const allocated=Array.isArray(row?.stages)&&row.stages.length>0;
  flow.push({key:'planning',short:'PLAN',label:allocated?'Planning':'Plan / Allocate',state:allocated?'done':'active'});
  for(const step of row?.stages||[]){
    const active=!step.complete&&(step.status==='Running'||step.status==='Next Job'||/^Queue /.test(step.status));
    flow.push({key:'side-'+step.side,short:'S'+step.side,label:step.label,state:step.complete?'done':active?'active':'waiting',detail:step.status});
  }
  for(const step of row?.extras||[]){
    const short={vmc:'VMC',clean:'CLN',punch:'PNC',engrave:'ENG',qc:'QC',oil:'OIL',packing:'PACK'}[step.key]||step.key.toUpperCase();
    flow.push({key:step.key,short,label:step.label,state:step.complete?'done':row.next?.key===step.key?'active':'waiting',detail:step.complete?'Done':row.next?.key===step.key?'Now':'Waiting'});
  }
  flow.push({key:'dispatch',short:'DSP',label:'Dispatch Ready',state:row?.ready?'done':'waiting'});
  return flow;
}

export function followUpChange(row,action,uid,timestamp,today){
  if(!row?.editable||!SAFE.test(row.id)||!SAFE.test(uid))throw Error('This Job is not available to update.');
  const prior=row.record||{};
  const result={version:(prior.version||0)+1,updatedAt:timestamp,updatedBy:uid,
    configured:prior.configured===true,vmc:prior.vmc===true,punch:prior.punch===true,engrave:prior.engrave===true,qcDate:row.qcDate||''};
  if(prior.done)result.done={...prior.done};
  if(action.kind==='route'){
    if(row.ready||Object.keys(prior.done||{}).length)throw Error('Finishing steps have already started.');
    result.configured=true;
    for(const k of optional)result[k]=action[k]===true&&(k!=='vmc'||!row.vmcRoute);
  } else if(action.kind==='date'){
    if(prior.done?.qc||row.ready)throw Error('QC is already complete.');
    const d=action.date;
    if(d!==''&&(!dayOK(d)||d<today))throw Error('Choose today or a future QC date.');
    result.qcDate=d;
  } else if(action.kind==='done'){
    if(row.hold||!row.allMachining||!row.routeSet||row.next?.key!==action.step||!Object.hasOwn(labels,action.step))throw Error('Only the next verified stage can be completed.');
    result.done={...result.done,[action.step]:{at:timestamp,by:uid}};
  } else throw Error('Invalid update.');
  return result;
}

export function renderProductionFollowUp(host,{rows,state,storeReady,save,openJobControl,today=todayIST()}){
  const d=host.ownerDocument;
  const el=(tag,text,cls)=>{const n=d.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
  const button=(label,fn)=>{const n=el('button',label);n.type='button';n.onclick=fn;return n;};
  const refresh=()=>renderProductionFollowUp(host,{rows,state,storeReady,save,openJobControl,today});
  const wrap=el('section',null,'sru-follow-up');
  const h=el('h2','Production Follow-up');wrap.append(h);
  if(!Array.isArray(rows)){wrap.append(el('p','Production records loading…'));host.replaceChildren(wrap);return;}
  const top=el('div',null,'sru-follow-tabs');
  for(const [key,name] of [['jobs','Job Stages'],['qc','Weekly QC Plan']]){
    const b=button(name,()=>{state.tab=key;refresh();});b.setAttribute('aria-pressed',String((state.tab||'jobs')===key));top.append(b);
  }
  wrap.append(top);
  if(!storeReady)wrap.append(el('p','Stage updates are not connected. Existing machining records are read-only.','sru-follow-note'));
  const feedback=el('p',state.feedback||'','sru-follow-feedback');feedback.setAttribute('role','status');wrap.append(feedback);
  const run=async(row,action)=>{
    if(state.busy||!storeReady)return;
    state.busy=true;feedback.textContent='Saving…';
    try{await save(row,action);state.feedback='Saved.';}
    catch(e){state.feedback=e.message||'Could not save.';}
    finally{state.busy=false;if(host.contains(wrap))refresh();else if(host.querySelector('.sru-follow-feedback'))host.querySelector('.sru-follow-feedback').textContent=state.feedback;}
  };
  const statusBadge=(str,ready=false)=>el('span',str,'sru-follow-status'+(ready?' is-ready':''));
  const flowView=row=>{
    const box=el('div',null,'sru-job-flow');box.setAttribute('aria-label','Job flow for '+(row.name||'Job'));
    for(const step of jobFlow(row)){
      const node=el('div',null,'sru-flow-step is-'+step.state);node.setAttribute('data-stage',step.key);
      const dot=el('span',step.state==='done'?'✓':step.short,'sru-flow-dot');
      node.append(dot,el('strong',step.label),el('small',step.detail||(step.state==='done'?'Done':step.state==='active'?'Current':'Waiting')));box.append(node);
    }
    return box;
  };
  const weekend=qcWeek(today,state.week||0);
  function datePicker(row,box){
    if(!row.editable||row.ready||row.record?.done?.qc||!storeReady)return;
    const form=el('form',null,'sru-follow-date');
    const quick=el('div',null,'sru-follow-quick-days');
    const dt=el('input');dt.type='date';dt.min=today;dt.value=row.qcDate||'';dt.setAttribute('aria-label','QC plan date for '+row.name);
    for(const {day,label} of weekend.slots)if(day>=today)quick.append(button(label.slice(0,3)+' '+dateText(day),()=>{dt.value=day;}));
    const submit=el('button','Save QC Date');submit.type='submit';
    form.onsubmit=e=>{e.preventDefault();run(row,{kind:'date',date:dt.value});};
    form.append(quick,dt,submit);box.append(form);
  }
  const go=button('Open Job Control',()=>openJobControl());
  function card(row,weekView=false){
    const a=el('article',null,'sru-follow-job');
    a.append(el('h3',row.name||'Job'),el('p',[row.company,'PO '+(row.po||'—'),row.qty?row.qty+' pcs':''].filter(Boolean).join(' · '),'sru-follow-meta'),
      statusBadge(row.display,row.ready||row.readyQC),flowView(row));
    if(row.current&&!row.allMachining)a.append(el('p',(row.running.length?'Now: ':'Next: ')+row.current,'sru-follow-meta'));
    if(row.eta)a.append(el('p','Current stage estimate: '+row.eta,'sru-follow-meta'));
    if(row.qcDate)a.append(el('p','QC plan: '+dateText(row.qcDate)+(row.record?.done?.qc?' · completed':row.readyQC?' · ready':' · not ready'),'sru-follow-meta'));
    if(weekView&&!row.readyQC&&!row.record?.done?.qc&&!row.ready)a.append(el('p','Before QC: '+row.display,'sru-follow-note'));
    const details=el('details');
    details.open=!weekView&&state.open===row.id;
    details.ontoggle=()=>{if(!wrap.isConnected)return;if(details.open)state.open=row.id;else if(state.open===row.id)state.open='';};
    details.append(el('summary',weekView?'Plan QC date':'Stages & QC date'));
    if(!weekView){
      const items=el('ol',null,'sru-follow-stages');
      for(const step of row.stages)items.append(el('li',step.label+' · '+step.status,step.complete?'is-done':''));
      for(const step of row.extras)items.append(el('li',step.label+' · '+(step.complete?'Done'+(step.at?' · '+isoTime(step.at):''):row.next?.key===step.key?'Pending':'Waiting'),step.complete?'is-done':''));
      if(row.legacyReady)items.append(el('li','Dispatch ready · verified in existing ERP','is-done'));
      if(items.children.length)details.append(items);
      if(row.stages.some(x=>/VERIF/.test(x.status))){
        const link=el('a','Open Side Verification','sru-follow-verify');link.href='./admin.html?workspace=assignment';link.target='_top';details.append(link);
      }
      if(!row.editable&&!row.ready){const jump=button('Allocate in Job Control',()=>openJobControl());details.append(jump);}
      if(storeReady&&row.editable&&!row.ready&&(!row.routeSet||!Object.keys(row.record?.done||{}).length)){
        const config=el('fieldset');config.append(el('legend','Finishing stages for this job'));
        const fields={};
        for(const k of optional.filter(k=>k!=='vmc'||!row.vmcRoute)){
          const input=el('input');input.type='checkbox';input.checked=row.record?.[k]===true;fields[k]=input;
          const label=el('label');label.append(input,d.createTextNode(' '+labels[k]));config.append(label);
        }
        config.append(el('small','Cleaning, QC, Oiling and Packing are included.'));
        config.append(button('Save finishing route',()=>run(row,{kind:'route',...Object.fromEntries(Object.entries(fields).map(([k,input])=>[k,input.checked]))})));
        details.append(config);
      }
      if(storeReady&&row.next&&!row.hold)details.append(button('Confirm '+row.next.label+' Done',()=>{
        if(d.defaultView.confirm('Confirm '+row.next.label+' is complete for '+row.name+'?'))run(row,{kind:'done',step:row.next.key});
      }));
    }
    datePicker(row,details);
    if(!weekView||details.children.length>1)a.append(details);
    return a;
  }
  if((state.tab||'jobs')==='qc'){
    const nav=el('div',null,'sru-follow-week-nav');
    nav.append(button('← Week',()=>{state.week=(state.week||0)-1;refresh();}),el('strong',dateText(weekend.start)+' – '+dateText(weekend.end)),
      button('Week →',()=>{state.week=(state.week||0)+1;refresh();}));wrap.append(nav);
    const grid=el('div',null,'sru-follow-week');
    for(const slot of weekend.slots){
      const col=el('section',null,'sru-follow-slot');col.append(el('h3',slot.label+' · '+dateText(slot.day)));
      const items=rows.filter(r=>r.qcDate===slot.day);
      if(!items.length)col.append(el('p','No jobs planned.'));
      for(const row of items)col.append(card(row,true));
      grid.append(col);
    }
    const other=rows.filter(r=>r.qcDate>=weekend.start&&r.qcDate<=weekend.end&&!weekend.slots.some(x=>x.day===r.qcDate));
    if(other.length){const col=el('section',null,'sru-follow-slot');col.append(el('h3','Other dates'));for(const r of other)col.append(card(r,true));grid.append(col);}
    wrap.append(grid);
    for(const [name,set] of [['Ready for QC · No date',rows.filter(r=>r.readyQC&&!r.qcDate)],
      ['Not ready · Check blockers before planning',rows.filter(r=>r.editable&&!r.ready&&!r.readyQC&&!r.qcDate&&!r.record?.done?.qc)]]){
      const group=el('details',null,'sru-follow-candidates');group.open=name.startsWith('Ready');group.append(el('summary',name+' ('+set.length+')'));
      if(!set.length)group.append(el('p','No jobs.'));
      for(const r of set)group.append(card(r,true));wrap.append(group);
    }
  }else{
    const controls=el('div',null,'sru-follow-filter');
    const q=el('input');q.type='search';q.placeholder='Search Job / PO';q.setAttribute('aria-label','Search Job or PO');q.value=state.search||'';
    const machine=el('select');machine.setAttribute('aria-label','Follow-up machine');
    for(const k of ['',...machines]){const o=el('option',k?k.replace('-',' '):'All Machines');o.value=k;machine.append(o);}
    machine.value=state.machine||'';
    const status=el('select');status.setAttribute('aria-label','Follow-up status');
    for(const [k,label] of [['','All Stages'],['running','Running'],['QC','Ready for QC'],['dispatch','Dispatch Ready']]){const o=el('option',label);o.value=k;status.append(o);}
    status.value=state.status||'';
    controls.append(q,machine,status);wrap.append(controls);
    const list=el('div',null,'sru-follow-jobs');wrap.append(list);
    const search=()=>{
      state.search=q.value;state.machine=machine.value;state.status=status.value;
      const term=q.value.trim().toLowerCase();
      const found=rows.filter(r=>(!term||[r.name,r.po,r.company].join(' ').toLowerCase().includes(term))&&
        (!machine.value||r.machines.includes(machine.value))&&(!status.value||(status.value==='running'?r.running.length:status.value==='QC'?r.readyQC:r.ready)));
      list.replaceChildren(...(found.length?found.map(r=>card(r)):[el('p','No matching jobs.')]));
    };
    q.oninput=search;machine.onchange=search;status.onchange=search;search();
  }
  const actionRow=el('div',null,'sru-follow-tabs');
  const verify=el('a','Side Verification','sru-follow-verify');verify.href='./admin.html?workspace=assignment';verify.target='_top';
  actionRow.append(go,verify);wrap.append(actionRow);host.replaceChildren(wrap);
}
