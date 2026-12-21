import {compactEdgeStrip} from './compact-edge-strip.mjs';
import {approvedMachineMargin} from './approved-machine-margin.mjs?v=profit-cycle-edge2';
import {edgeDisplayRows} from './insert-edge-display.mjs?v=edge-receipt1';
const values=v=>Object.values(v||{}).filter(x=>x&&typeof x==='object');
const count=v=>Number.isSafeInteger(v)&&v>=0?v:null;
const finite=v=>typeof v==='number'&&Number.isFinite(v)?v:null;
const clean=(v,n=120)=>String(v??'').trim().slice(0,n);
const money=new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',minimumFractionDigits:0,maximumFractionDigits:2});
const fmt=new Intl.NumberFormat('en-IN',{maximumFractionDigits:1});
const rupee=v=>finite(v)===null?'Not recorded':money.format(v);
const range=(a,b,format)=>finite(a)===null||finite(b)===null?'Not recorded':a===b?format(a):format(a)+' to '+format(b);
const pct=v=>finite(v)===null?'Not recorded':fmt.format(v)+'%';
const marginPct=v=>new Intl.NumberFormat('en-IN',{maximumFractionDigits:2}).format(v)+'%';
const time=v=>count(v)===null?'Not recorded':v>=60?Math.floor(v/60)+'h '+(v%60)+'m':v+' min';
const cycle=(v)=>count(v)===null||v<=0?'Not recorded':Math.floor(v/60)+':'+String(v%60).padStart(2,'0')+' / pc';

export function approvalIssueSnapshot(issue, usage) {
  const rows=edgeDisplayRows(issue).map(({edge,state,total,start,end})=>{
    const row={edge,state};
    if(count(total)!==null)row.lifePieces=total;
    if(count(start)!==null)row.startCount=start;
    if(count(end)!==null)row.endCount=end;
    return row;
  });
  return {key:usage.issueId,name:clean(issue.insertName||issue.sku||usage.insertName||usage.sku),
    brand:clean(issue.brand||usage.brand),grade:clean(issue.grade||usage.grade),position:clean(issue.toolPosition),
    quantity:count(issue.quantity)??0,edges:rows};
}
export function approvedCostSnapshot(C,job,machine) {
  const margin=approvedMachineMargin(C,job,machine);
  return Object.fromEntries(['value','costMin','costMax','contributionMin','contributionMax','marginMin','marginMax']
    .filter(k=>finite(margin[k])!==null).map(k=>[k,margin[k]]));
}
// Legacy recovery uses only the exact APPROVED submission and physical
// issue identities; never guess by machine, drawing, stock quantity or timestamps.
export function recoverApprovedInsertUsage(C,job,report,ticket,issues){
  if(!report.ownerUid||!report.requestId||ticket?.status!=='PROCESSED'||
    ticket.ownerUid!==report.ownerUid||ticket.requestId!==report.requestId||(ticket.reviewedRequestId&&ticket.reviewedRequestId!==report.requestId)||
    ticket.date!==report.date||ticket.shift!==report.shift||!job.batchId)return [];
  const sameParts=(a,b)=>{
    const x=C.asArray(a?.parts),y=C.asArray(b?.parts);
    return x.length===1&&y.length===1&&x[0].number===y[0].number&&x[0].machine===y[0].machine;
  };
  const candidates=values(ticket.jobs).filter(r=>r.number===job.number&&r.batchId===job.batchId&&r.workMachine===job.workMachine&&
    r.actual===job.actual&&r.good===job.good&&r.inTime===job.inTime&&r.inPeriod===job.inPeriod&&
    r.outTime===job.outTime&&r.outPeriod===job.outPeriod&&sameParts(job,r));
  if(candidates.length!==1)return [];
  return values(candidates[0].insertUsages).flatMap(row=>{
    const issue=Object.hasOwn(issues||{},row.issueId)?issues[row.issueId]:null;
    if(!issue||issue.status==='VOID'||issue.quantity!==1||issue.ownerUid!==report.ownerUid||
      issue.sku!==row.sku||issue.machine!==job.workMachine||count(row.edgeNumber)<1||
      row.edgeNumber>issue.edgesPerInsert||count(row.edgeStartCount)===null||count(row.edgeEndCount)===null||
      row.edgeEndCount-row.edgeStartCount!==count(row.edgeQuantity)||row.edgeQuantity>job.actual)return [];
    return [{...row,insertName:issue.insertName,brand:issue.brand,grade:issue.grade,quantity:1}];
  });
}
// Restore missing status only for a physical issue already linked to this
// report. Use audit events no later than approval; never use today's state.
export function recoverApprovedEdgeSnapshot(C,usage,raw,report,issues,rotations){
  const id=usage.issueId, cutoff=report.processedAt;
  if(!id||typeof cutoff!=='number'||!Number.isFinite(cutoff)||!Object.hasOwn(issues||{},id))return null;
  const base=issues[id];
  if(!report.ownerUid||base.ownerUid!==report.ownerUid||base.machine!==raw.workMachine||base.sku!==usage.sku||
    !['OPEN','CLOSED'].includes(base.status)||base.quantity!==1||!Number.isSafeInteger(base.issuedAt)||base.issuedAt>cutoff)return null;
  const issue=C.applyOperatorRotations(base,rotations?.[id]);
  const events=values(issue.lifeEvents);
  if(events.some(e=>!Number.isSafeInteger(e.createdAt)||e.createdAt<base.issuedAt))return null;
  const closed=issue.status==='CLOSED';
  if(closed&&!Number.isSafeInteger(issue.closedAt))return null;
  const asOf=events.filter(e=>e.createdAt<=cutoff);
  const isClosed=closed&&issue.closedAt<=cutoff;
  const completed=new Set();
  for(const e of asOf){
    if(!Number.isSafeInteger(e.edgeFrom)||!Number.isSafeInteger(e.edgeTo??e.edgeFrom)||
       e.edgeFrom<1||(e.edgeTo??e.edgeFrom)>24)return null;
    for(let n=e.edgeFrom;n<=(e.edgeTo??e.edgeFrom);n++)completed.add(n);
  }
  const used=completed.size;
  if([...completed].some(e=>e>used)||(issue.usedEdges||0)>Math.max(0,...events.map(e=>e.edgeTo??e.edgeFrom)))return null;
  const latest=asOf.sort((a,b)=>b.createdAt-a.createdAt)[0];
  const start=used===0&&Number(issue.currentEdgeNumber)===1?issue.currentEdgeStartCount:latest?.nextEdgeStartCount??latest?.edgeEndCount;
  const state={...issue,status:isClosed?'CLOSED':'OPEN',usedEdges:used,lifeEvents:asOf,currentEdgeNumber:used+1,currentEdgeStartCount:start};
  return approvalIssueSnapshot(state,usage);
}
function insertSections(raw,recovered=[],recoverSnapshot){
  const snaps=new Map(values(raw.approvedInsertSnapshots).filter(x=>x.key).map(x=>[x.key,x]));
  const seen=new Map();
  const saved=values(raw.insertUsages);
  for(const row of saved.length?saved:recovered){
    if(!row.issueId&&!row.sku)continue;
    const key=row.issueId||'legacy-slot-'+(row.slot??seen.size);
    if(!seen.has(key))seen.set(key,{key,name:clean(row.insertName||row.sku)||'Insert',brand:clean(row.brand),grade:clean(row.grade),physical:Boolean(row.issueId),events:[]});
    const e=seen.get(key);
    const edge=count(row.edgeNumber);
    const a=count(row.edgeStartCount),b=count(row.edgeEndCount);
    const qty=count(row.edgeQuantity);
    const pieces=qty!==null&&qty<=count(raw.actual)&&((a===null&&b===null)||(a!==null&&b!==null&&b>=a&&b-a===qty))?qty:null;
    const event={edge,start:a,end:b,pieces,kind:({NEW:'New insert',ROTATE:'Rotated',CONTINUE:'Continued'})[row.useMode]||'Used'};
    if(!e.events.some(x=>x.edge===event.edge&&x.start===event.start&&x.end===event.end&&x.pieces===event.pieces&&x.kind===event.kind))e.events.push(event);
  }
  for(const [key,snap] of snaps)if(!seen.has(key))seen.set(key,{key,name:clean(snap.name)||'Insert',brand:clean(snap.brand),grade:clean(snap.grade),physical:true,events:[]});
  return [...seen.values()].map(row=>{
    const usage=(saved.length?saved:recovered).find(r=>r.issueId===row.key);
    const snap=snaps.get(row.key)??(usage&&recoverSnapshot?.(usage));
    const entries=new Map();
    for(const event of row.events)if(event.edge){
      const group=entries.get(event.edge)||[];group.push(event);entries.set(event.edge,group);
    }
    const reportPieces=new Map([...entries].map(([edge,group])=>[edge,group.length===1?group[0].pieces:null]));
    const edges=values(snap?.edges).filter(e=>count(e.edge)>0&&['Running','Completed','Upcoming'].includes(e.state))
      .sort((a,b)=>a.edge-b.edge).map(e=>({...e,reportPieces:reportPieces.get(e.edge)??null}));
    for(const [edge,group] of entries)if(!edges.some(x=>x.edge===edge))
      edges.push({edge,state:'Recorded',reportPieces:reportPieces.get(edge),startCount:group.length===1?group[0].start:null,endCount:group.length===1?group[0].end:null});
    edges.sort((a,b)=>a.edge-b.edge);
    const relevant=edges;
    const used=row.events.some(e=>e.pieces>0);
    const newInsert=used&&row.events.some(e=>e.kind==='New insert'&&e.edge===1&&e.pieces>0);
    return {...row,used,newInsert,name:snap?.name||row.name,position:snap?.position||'',edges:relevant};
  });
}
// Keep lifetime and this Job's measured pieces separate. Do not add an
// overlapping segment or carry a count from another insert/side.
function compactInsertSections(raw,inserts,rotations,metaFor){
  const rows=new Map(inserts.map(ins=>[ins.key,{...ins,...raw.operatorInsertLabels?.[ins.key],...metaFor?.(ins.key),
    edges:ins.edges.map(e=>({...e}))}]));
  for(const r of rotations){
    const edge=count(r.edge),pieces=count(r.pieces),start=count(r.start),end=count(r.end);
    if(!r.issueId||!edge||!pieces||start==null||end==null||end-start!==pieces)continue;
    if(!rows.has(r.issueId))rows.set(r.issueId,{key:r.issueId,name:clean(r.name)||'Insert',brand:clean(r.brand),
      position:clean(r.position),physical:true,events:[],edges:[],...raw.operatorInsertLabels?.[r.issueId],...metaFor?.(r.issueId)});
    const ins=rows.get(r.issueId);
    const history=ins.snapshot;
    for(const saved of values(history?.edges))
      if(count(saved.edge)>0&&!ins.edges.some(e=>e.edge===saved.edge))
        ins.edges.push({...saved,reportPieces:null});
    const old=ins.edges.find(e=>e.edge===edge);
    const complete={...old,edge,state:'Completed',lifePieces:pieces,startCount:start,endCount:end,completedHere:true};
    if(old)Object.assign(old,complete);else ins.edges.push(complete);
    if(edge<24){
      const following=ins.edges.find(e=>e.edge===edge+1);
      if(!following)ins.edges.push({edge:edge+1,state:'Recorded',startCount:end,startedHere:true,reportPieces:null});
      else if(following.state==='Recorded'||following.state==='Upcoming'){
        following.startedHere=true;following.state='Recorded';
        if(count(following.startCount)===null)following.startCount=end;
      }
    }
  }
  return [...rows.values()].map(ins=>{
    for(const edge of ins.edges)if(ins.events.filter(e=>e.edge===edge.edge).length>1){
      const segments=ins.events.filter(e=>e.edge===edge.edge&&e.pieces!=null&&e.start!=null&&e.end!=null&&e.end-e.start===e.pieces)
        .sort((a,b)=>a.start-b.start);
      if(segments.length===ins.events.filter(e=>e.edge===edge.edge).length&&segments.every((e,i)=>i===0||e.start>=segments[i-1].end)){
        const n=segments.reduce((sum,e)=>sum+e.pieces,0);
        if(n<=count(raw.actual)&&(edge.lifePieces==null||n<=edge.lifePieces))edge.reportPieces=n;
      }
    }
    for(const edge of ins.edges)if(edge.lifePieces!=null&&edge.reportPieces>edge.lifePieces)edge.reportPieces=null;
    const lastFinished=Math.max(0,...ins.edges.filter(e=>e.state==='Completed').map(e=>e.edge));
    for(const stale of ins.edges)if(stale.state==='Running'&&stale.edge<=lastFinished)stale.state='Recorded';
    const active=ins.edges.find(e=>e.edge===lastFinished+1&&e.startedHere&&e.state==='Recorded');
    if(active&&!ins.edges.some(e=>e.state==='Running'))active.state='Running';
    const running=ins.edges.find(e=>e.state==='Running');
    if(running&&count(ins.edgesPerInsert)>0&&ins.edgesPerInsert<=24)
      for(let n=1;n<=ins.edgesPerInsert;n++)if(!ins.edges.some(e=>e.edge===n))
        ins.edges.push({edge:n,state:n>running.edge?'Upcoming':'Recorded'});
    ins.edges.sort((a,b)=>a.edge-b.edge);
    return {...ins,used:ins.edges.some(e=>e.completedHere||e.reportPieces>0),usedEdges:ins.edges.filter(e=>e.completedHere||e.reportPieces>0).length};
  });
}
// Read-only on approved records. A default reference is never backfilled as a saved rate.
export function approvedJobCardFigures(C, raw, job, machine) {
  const p=C.jobPerformance(job,machine);
  const parts=C.asArray(raw.parts), part=parts.length===1?parts[0]:null;
  const shared=part && C.MACHINES.some(m=>m.code===machine) && part.machine===machine &&
    Number.isInteger(part.number) && part.number>=1 && part.number<=10 && part.side==='SIDE-'+part.number;
  const actualCycle=shared && finite(part.cycleMinutes)>0?part.cycleMinutes:null;
  const standard=shared && finite(part.estimatedCycleMinutes)>0?part.estimatedCycleMinutes:null;
  const hasTime=finite(job.activeMinutes)>0;
  const historicalTarget=hasTime&&p.target>0?Math.floor(p.target):null;
  const targetMinutes=job.netRunScoreV1?job.runMinutes:job.standardGoodScoreV2?job.targetMinutes:job.plannedRunMinutes;
  const targetEstimated=!standard && !!actualCycle && hasTime;
  const cycleMinutes=standard??actualCycle;
  const target=cycleMinutes && hasTime ? Math.floor(targetMinutes/cycleMinutes+1e-9) : historicalTarget;
  const good=count(raw.good);
  return {target,targetEstimated,performance:target>0&&good!==null?100*good/target:null};
}

export function approvedJobCardMoney(C,raw,job,machine){
  const f=approvedMachineMargin(C,raw,machine);
  const part=C.asArray(raw.parts).length===1?C.asArray(raw.parts)[0]:null;
  const scoped=f.side!==null&&f.unitRate!==null;
  const noSavedRates=part?.machineRateMin==null&&part?.machineRateMax==null;
  const ref=scoped&&f.rateBasis==null&&noSavedRates?C.DEFAULT_MACHINE_RATES?.[machine]:null;
  const low=f.minRate??ref?.minPerMinute??null, high=f.maxRate??ref?.maxPerMinute??null;
  const rateBasis=f.rateBasis?'Saved machine rate':ref?'Standard 7½-hour cost rate (estimate)':'Machine rate not recorded';
  const cycle=f.actualCycle;
  const elapsed=finite(job.activeMinutes)>0&&finite(job.runMinutes)>=0?job.runMinutes:null;
  const costPerPieceMin=cycle!=null&&low>0?cycle*low:null;
  const costPerPieceMax=cycle!=null&&high>0?cycle*high:null;
  const costMin=scoped&&elapsed!==null&&low>0?Math.round(elapsed*low*100)/100:null;
  const costMax=scoped&&elapsed!==null&&high>0?Math.round(elapsed*high*100)/100:null;
  const diff=(v,c)=>Math.round((v-c)*100)/100;
  const profitMin=f.value!=null&&costMax!=null?diff(f.value,costMax):null;
  const profitMax=f.value!=null&&costMin!=null?diff(f.value,costMin):null;
  const profitStatus=profitMin==null?'NOT AVAILABLE':profitMin>0?'PROFIT':profitMax<0?'LOSS':
    profitMin===0&&profitMax===0?'BREAK-EVEN':'BORDERLINE';
  return {...f,minRate:low,maxRate:high,rateBasis,costPerPieceMin,costPerPieceMax,costMin,costMax,profitMin,profitMax,profitStatus,
    profitPerPieceMin:costPerPieceMax===null?null:f.unitRate-costPerPieceMax,
    profitPerPieceMax:costPerPieceMin===null?null:f.unitRate-costPerPieceMin,
    profitMarginMin:f.value>0&&profitMin!==null?100*profitMin/f.value:null,
    profitMarginMax:f.value>0&&profitMax!==null?100*profitMax/f.value:null,
    profitCycleLimit:high>0?f.unitRate/high:null,lossCycleLimit:low>0?f.unitRate/low:null,
    cycleRateStatus:costPerPieceMax===null?'NOT AVAILABLE':low===high&&Math.abs(f.unitRate-costPerPieceMax)<1e-8?'BREAK-EVEN':f.unitRate>costPerPieceMax?'PROFIT':f.unitRate<costPerPieceMin?'LOSS':'BORDERLINE'};
}
export function approvedCardModel(C,report,{operator=false,compactEdges=operator,findInsertUsages,findEdgeSnapshot,findRotations,findMachineRotations,findPhysicalInsert}={}){
  const source=values(report?.jobs);
  const jobs=source.map(raw=>{
    const j=C.normalizeJob(raw), machine=j.workMachine||report.machine||'';
    const p=approvedJobCardFigures(C,raw,j,machine),side=j.parts.map(row=>row.number).filter(n=>n>=1&&n<=4);
    const margin=operator?null:approvedJobCardMoney(C,raw,j,machine);
    const linkedInserts=insertSections(raw,operator?[]:findInsertUsages?.(raw,report)||[],operator?null:usage=>findEdgeSnapshot?.(usage,raw,report));
    const rotations=values(raw.rotationReceipts).length?values(raw.rotationReceipts):findRotations?.(raw,report)||[];
    const machineRotations=values(raw.machineRotations).length?values(raw.machineRotations):findMachineRotations?.(raw,report,rotations)||[];
    const inserts=compactEdges?compactInsertSections(raw,linkedInserts,rotations,id=>findPhysicalInsert?.(id,raw,report)):linkedInserts;
    const operations=j.parts.map(part=>({side:part.number,machine:part.machine,cycleSeconds:part.cycleMinutes>0?Math.round(part.cycleMinutes*60):null,
      referenceSeconds:part.estimatedCycleMinutes>0?Math.round(part.estimatedCycleMinutes*60):null,rpm:count(part.rpm)}));
    return {name:j.name||'Job not recorded',machine,side,operations,actual:count(raw.actual),good:count(raw.good),rejected:count(raw.rejected),
      cycleSeconds:j.cycleMinutes>0?Math.round(j.cycleMinutes*60):null,
      runMinutes:j.runMinutes>=0&&j.activeMinutes>0?Math.round(j.runMinutes):null,
      setupMinutes:j.activeMinutes>0?Math.round(j.setupMinutes):null,
      target:p.target,targetEstimated:p.targetEstimated,performance:p.performance,margin,inserts,rotations,machineRotations,operator,compactEdges,edgeReadPartial:report.operatorEdgeReadPartial===true};
  });
  const target=jobs.length>0&&jobs.every(j=>finite(j.target)>0&&count(j.good)!==null)?jobs.reduce((s,j)=>s+j.target,0):null;
  const good=target?jobs.reduce((s,j)=>s+j.good,0):null;
  return {date:report.date,name:clean(report.operatorName||report.operatorCode)||'Operator not recorded',shift:report.shift,
    performance:target?100*good/target:null,jobs,pending:report.status==='PENDING'||report.status==='PROCESSING'};
}
const el=(d,tag,value,cls)=>{const e=d.createElement(tag);if(value!=null)e.textContent=String(value);if(cls)e.className=cls;return e;};
function metric(d, label, value, tone){
  const box=el(d,'div',null,'approval-metric'+(tone?' '+tone:''));
  box.append(el(d,'dt',label),el(d,'dd',value));return box;
}
function badge(d,label,state){const b=el(d,'span',label,'approval-edge-bubble');b.dataset.state=state.toLowerCase();return b;}
function title(d,value){return el(d,'h5',value,'approval-section-title');}
function edgeStateLabel(state){return state==='Completed'?'Completed / முடிந்தது':state==='Running'?'Running / ஓடுகிறது':state==='Recorded'?'Recorded / பதிவு செய்தது':'Unused / பயன்படுத்தவில்லை';}
export function renderApprovedCards(container,models,{limit=10,collapseOlder=false}={}){
  if(!container)return;
  const d=container.ownerDocument;
  if(!models?.length){container.replaceChildren(el(d,'p','No approved Daily Reports yet.'));return;}
  const cards=models.slice(0,limit).map((report,i)=>{
    const wrap=el(d,'details',null,'approved-report-card');
    wrap.open=!collapseOlder||i===0;
    const bar=el(d,'summary');
    bar.append(el(d,'strong',report.name+' · Shift '+(report.shift||'—')),
      el(d,'span',report.date+' · '+report.jobs.length+' job'+(report.jobs.length===1?'':'s')+(report.pending?' · Admin approval pending':''),'approval-card-meta'),
      el(d,'b','Overall '+pct(report.performance),'approval-report-score'));
    wrap.append(bar);
    for(const job of report.jobs){
      const block=el(d,'article',null,'approval-job-card');
      const f=job.margin||{}, jobHead=el(d,'div',null,'approval-job-head');
      const headText=el(d,'div');headText.append(el(d,'h4',job.name),el(d,'div',[job.machine,...job.side.map(n=>'Side '+n)].filter(Boolean).join(' · '),'approval-card-meta'));
      const profitState=f.profitStatus||'NOT AVAILABLE', profitChip=el(d,'span',profitState,'approval-profit-chip');profitChip.dataset.state=profitState.toLowerCase().replaceAll(' ','-');
      jobHead.append(headText);if(!job.operator)jobHead.append(profitChip);block.append(jobHead,title(d,'Production Result / உற்பத்தி முடிவு'));
      const production=el(d,'dl',null,'approval-metrics');
      const a=finite(f.profitMin),b=finite(f.profitMax);
      const estimate=a===null||b===null?'Machine P/L estimate':a>0?'Estimated Machine Profit':b<0?'Estimated Machine Loss':a===b?'Break-even':'Profit / Loss range';
      const surplus=a===null||b===null?'':a>=0&&b>0?'approval-plus':b<=0&&a<0?'approval-minus':'';
      production.append(metric(d,job.targetEstimated?'Target (estimated)':'Target',job.target!==null?fmt.format(job.target)+' pcs':'Not recorded'),
        metric(d,'Produced',job.actual===null?'Not recorded':job.actual+' pcs'),
        metric(d,'Good pieces',job.good===null?'Not recorded':job.good+' pcs'),
        metric(d,'Reject',job.rejected===null?'Not recorded':job.rejected+' pcs'),
        metric(d,'Achievement',pct(job.performance),finite(job.performance)!==null&&job.performance<80?'approval-minus':finite(job.performance)!==null&&job.performance>90?'approval-plus':''));
      block.append(production,title(d,'Time & Cycle / நேரம் மற்றும் சைக்கிள்'));
      const timing=el(d,'dl',null,'approval-metrics');
      timing.append(
        metric(d,'Measured cycle',cycle(job.cycleSeconds)),metric(d,'Run time',time(job.runMinutes)),
        metric(d,'Setup time',time(job.setupMinutes)));
      block.append(timing);
      if(job.operations.length){
        const routes=el(d,'div',null,'approval-side-list');
        for(const op of job.operations){const row=el(d,'div',null,'approval-side-row');row.append(el(d,'b','Side '+op.side+' · '+(op.machine||'Machine not recorded')),
          el(d,'span','Measured '+cycle(op.cycleSeconds)+' · Confirmed / reference '+cycle(op.referenceSeconds)+' · RPM '+(op.rpm??'Not recorded')));routes.append(row);}
        block.append(routes);
      }
      if(job.machineRotations?.length){
        const history=el(d,'section',null,'approval-insert');
        history.append(el(d,'strong','மெஷின் Edge வரலாறு · '+job.machineRotations.length+' Rotate'),
          el(d,'small','இந்த Job Report-க்கு இணைக்கப்படவில்லை. Shift Production அல்ல.','approval-card-meta'));
        for(const r of job.machineRotations){
          history.append(el(d,'p',[r.position,r.name,r.brand,'E'+r.edge,r.start+' → '+r.end,r.pieces+' pcs','E'+(r.edge+1)+' Start '+r.end].filter(Boolean).join(' · ')));
        }
        block.append(history);
      }
      if(!job.operator){
        block.append(title(d,'Profit / Loss / லாபம்–நட்டம்'));
        const financial=el(d,'dl',null,'approval-metrics approval-financial');
        financial.append(metric(d,'Job rate / pc',rupee(f.unitRate)),metric(d,'Production Value',rupee(f.value)),
        metric(d,'Machine rate / min',range(f.minRate,f.maxRate,rupee)),metric(d,'Machine rate / hour',f.minRate==null?'Not recorded':range(f.minRate*60,f.maxRate*60,rupee)),metric(d,'Cycle cost / pc',range(f.costPerPieceMin,f.costPerPieceMax,rupee)),
        metric(d,'P/L / pc',range(f.profitPerPieceMin,f.profitPerPieceMax,rupee),surplus),metric(d,'Total machine cost',range(f.costMin,f.costMax,rupee)),
        metric(d,estimate,range(a,b,rupee),surplus),
        metric(d,'Margin after machine rate',range(f.profitMarginMin,f.profitMarginMax,marginPct),surplus));
        block.append(financial,el(d,'small',f.rateBasis+'. Total cost uses recorded running minutes. Salary, insert and coolant are not deducted again.','approval-card-meta'));
      }
      if(!job.operator)block.append(el(d,'small','Cycle guide: Profit at/below '+(finite(f.profitCycleLimit)===null?'Not recorded':fmt.format(f.profitCycleLimit)+' min')+
        ' · Loss above '+(finite(f.lossCycleLimit)===null?'Not recorded':fmt.format(f.lossCycleLimit)+' min')+' · '+(f.cycleRateStatus||'Not available')+
        '. Per-piece guide uses measured cycle × machine rate.','approval-card-meta'));
      if(job.compactEdges){
        const detail=el(d,'details',null,'approval-insert-details operator-edge-compact');
        detail.open=true;detail.append(el(d,'summary','Insert / Edge'+(job.inserts.length?' · '+job.inserts.length:'')));
        if(!job.inserts.length||job.edgeReadPartial)detail.append(el(d,'small',job.edgeReadPartial?'Refresh':'—','approval-card-meta'));
        for(const ins of job.inserts){
          const section=el(d,'section',null,'approval-insert');
          section.append(el(d,'strong',[ins.position,ins.name,ins.brand,ins.grade].filter(Boolean).join(' · ')),
            compactEdgeStrip(d,ins.edges));
          detail.append(section);
        }
        block.append(detail);wrap.append(block);continue;
      }
      const inserts=el(d,'details',null,'approval-insert-details');inserts.open=true;
      const used=job.inserts.filter(ins=>ins.physical&&ins.used);
      const linkedCompleted=job.inserts.reduce((n,ins)=>n+ins.edges.filter(e=>e.state==='Completed').length,0);
      const unknownState=job.inserts.some(ins=>!ins.edges.length||ins.edges.some(e=>e.state==='Recorded'));
      inserts.append(el(d,'summary','Insert / Edge கணக்கு · '+(used.length?used.length+' Inserts used / ஓடிய Insert':job.inserts.length?'ஓடிய பீஸ் உறுதியாகப் பதிவில்லை':job.rotations?.length?'Rotate பதிவு உள்ளது':'Daily Report-ல் பயன்பாடு பதிவில்லை')));
      if(used.length)inserts.append(el(d,'p','புதிதாக எடுத்த Insert: '+used.filter(ins=>ins.newInsert).length+
        ' (பதிவு செய்தது)'));
      if(job.inserts.length)inserts.append(el(d,'p',linkedCompleted||!unknownState?'முடிந்த Edge: '+linkedCompleted+' (இந்த Insert-ன் மொத்தம்)':'முடிந்த Edge நிலை உறுதியாகப் பதிவில்லை.'));
      const legend=el(d,'div',null,'approval-edge-legend');
      for(const [state,label] of [['Completed','Completed / முடிந்தது'],['Running','Running / ஓடுகிறது'],['Upcoming','Unused / பயன்படுத்தவில்லை']])legend.append(badge(d,'E',state),el(d,'span',label));
      inserts.append(legend);
      if(!job.operator&&job.rotations?.length){
        const box=el(d,'section',null,'approval-insert');
        box.append(el(d,'strong','இந்த Job-ல் Rotate செய்த Edge: '+job.rotations.length),
          el(d,'small','காட்டுவது முடிந்த Edge-ன் மொத்த பீஸ். Shift production-ல் மீண்டும் சேர்க்கப்படாது.','approval-card-meta'));
        for(const r of job.rotations)box.append(el(d,'p',[r.name,r.brand,r.position,'E'+r.edge,'முடிந்தது: '+r.pieces+' pcs','E'+(r.edge+1)+' Start: '+r.end].filter(Boolean).join(' · ')));
        inserts.append(box);
      }
      if(job.edgeReadPartial)inserts.append(el(d,'p','சில Edge பதிவுகளைப் படிக்க முடியவில்லை. Refresh செய்து பார்க்கவும்.'));
      if(!job.inserts.length&&!job.rotations?.length&&!job.edgeReadPartial)inserts.append(el(d,'p','இந்த Job / Side-க்கு Daily Report-ல் Insert பதிவு இல்லை.'));
      const renderInsert=(ins,parent)=>{
        const section=el(d,'section',null,'approval-insert');
        section.append(el(d,'strong',[ins.name,ins.brand,ins.grade,ins.position,ins.newInsert?'புதிய Insert':null].filter(Boolean).join(' · ')));
        if(job.operator)section.append(el(d,'small','பதிவு உறுதியான ஓடிய Edge: '+(ins.usedEdges||0)+' · இந்த Job-ல் Rotate பதிவு: '+ins.edges.filter(e=>e.completedHere).length,'approval-card-meta'));
        if(ins.edges.length){
          const list=el(d,'ul',null,'approval-edge-list');
          for(const e of ins.edges){
            const item=el(d,'li');
            item.dataset.state=e.state.toLowerCase();
            item.append(badge(d,'E'+e.edge,e.state),el(d,'small',edgeStateLabel(e.state)));
            const total=count(e.lifePieces), entry=count(e.reportPieces);
            const start=count(e.startCount),end=count(e.endCount);
            const complete=e.state==='Completed';
            if(complete){
              item.append(el(d,'strong',total!==null?'முடிந்தது: '+total+' pcs':'முடிந்த பீஸ் எண்ணிக்கை பதிவில்லை'));
              if(entry!==null)item.append(el(d,'small','இந்த Report: '+entry+' pcs'));
              else if(job.operator)item.append(el(d,'small','இந்த Report-க்கான தனி பீஸ் பதிவு இல்லை'));
              if(start!==null&&end!==null)item.append(el(d,'small','Count '+start+' → '+end));
            }else if(e.state==='Running'){
              item.append(el(d,'strong',entry!==null?'இந்த Report: '+entry+' pcs':'ஓடிய பீஸ் எண்ணிக்கை பதிவில்லை'));
              if(start!==null)item.append(el(d,'small','Start Count: '+start));
            }else if(e.state!=='Upcoming'){
              item.append(el(d,'strong',entry!==null?'இந்த Report: '+entry+' pcs':'ஓடிய பீஸ் எண்ணிக்கை பதிவில்லை'));
              if(e.startedHere&&start!==null)item.append(el(d,'small','இந்த Edge தொடங்கிய Count: '+start));
            }
            list.append(item);
          }
          section.append(list);
        }else section.append(el(d,'small','Edge status was not captured at approval.','approval-card-meta'));
        if(ins.events.length)section.append(el(d,'div',ins.events.map(event=>[event.kind,event.edge?'E'+event.edge:null,
          event.start!==null&&event.end!==null?'Start '+event.start+' → End '+event.end:null,
          event.pieces===null?null:event.pieces+' pcs in this report'].filter(Boolean).join(' · ')).join(' / '),'approval-card-meta'));
        parent.append(section);
      };
      for(const ins of job.inserts)renderInsert(ins,inserts);
      block.append(inserts);
      wrap.append(block);
    }
    return wrap;
  });
  const operator=models.every(r=>r.jobs.every(j=>j.operator));
  container.replaceChildren(...cards);
  if(!operator)container.append(el(d,'small','Production value is not invoiced turnover. Machine P/L is an estimate, not verified net profit. Linked insert status is as recorded at approval.','approval-card-meta'));
}
