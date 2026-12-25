export const sections = Object.freeze(['targets','reports','inserts','operators','history']);

export function validateScopes(value) {
  if (!Array.isArray(value) || value.some(key=>!sections.includes(key))) throw Error('Invalid sections');
  return [...new Set(value)];
}

export function canReadOwner(profile, grant) {
  return profile?.active !== true && grant?.enabled === true &&
    Array.isArray(grant.scopes) && grant.scopes.some(key=>sections.includes(key));
}

const safe = value=>Number.isFinite(value)?value:null;
const txt = value=>typeof value==='string'?value:'';
const rows = value=>Array.isArray(value)?value:[];
const target = row=>({
  target:safe(row.target),achieved:row.hasReports&&!row.rateMissing?safe(row.achieved):null,
  balance:row.hasReports&&!row.rateMissing?safe(row.balance):null,
  percentage:row.hasReports&&!row.rateMissing?safe(row.achievement):null,
  piecesTarget:safe(row.productionTargetQty),pieces:safe(row.producedQty)
});

// Only fields named here can leave the server. In particular no UID, customer
// contact, salaries, approved notes, document URLs or BOQ amounts are exported.
function weekDates(date) {
  const start=new Date(date+'T00:00:00Z');
  start.setUTCDate(start.getUTCDate()-((start.getUTCDay()+6)%7));
  return Array.from({length:7},(_,index)=>{
    const day=new Date(start);
    day.setUTCDate(day.getUTCDate()+index);
    return day.toISOString().slice(0,10);
  });
}
function weeklyTarget(date,daily,dailyTargets) {
  const days=weekDates(date);
  const targets=days.map(day=>safe(dailyTargets[day])).filter(value=>value>0);
  const reported=rows(daily).filter(row=>days.includes(row.date)&&row.date<=date&&row.hasReports);
  const achieved=reported.length&&reported.every(row=>!row.rateMissing&&safe(row.achieved)!==null)
    ?reported.reduce((sum,row)=>sum+row.achieved,0):null;
  const total=targets.length?targets.reduce((sum,value)=>sum+value,0):null;
  return {from:days[0],to:days[6],plannedDays:targets.length,target:total,achieved,
    balance:total===null||achieved===null?null:Math.max(0,total-achieved),
    percentage:total>0&&achieved!==null?100*achieved/total:null};
}

export function ownerData(model, granted, asOf, {running={},dailyTargets={}}={}) {
  const scope=new Set(validateScopes(granted));
  const live=model.finalDashboard;
  if(!live)throw Error('V38 dashboard projection unavailable');
  const output={date:model.date,asOf};
  if(scope.has('targets')) {
    const day=rows(live.daily).find(row=>row.date===model.date);
    const month=rows(live.monthly).find(row=>row.date===model.date.slice(0,7));
    output.targets={
      daily:day?target(day):null,
      monthly:month?target(month):null,
      weekly:weeklyTarget(model.date,live.daily,dailyTargets),
      trend:{
        daily:rows(live.daily).slice(-7).map(row=>({date:txt(row.date),...target(row)})),
        monthly:rows(live.monthly).slice(-6).map(row=>({date:txt(row.date),...target(row)}))
      },
      status:{running:safe(live.counts?.running),pending:safe(live.counts?.pending),held:safe(live.counts?.held),review:safe(live.counts?.review)},
      machines:rows(live.machines).map(row=>{
        const plan=running[row.machine];
        const verified=plan&&!plan.uncertain;
        const isRunning=verified&&plan.state==='RUNNING';
        const isPlanned=verified&&plan.state==='PLANNED';
        return {machine:txt(row.machine),target:safe(row.target),achieved:safe(row.comparableActual),balance:safe(row.balance),percentage:safe(row.percent),
          running:isRunning?txt(plan.job):'',currentJob:isRunning||isPlanned?txt(plan.job):'',
          side:isRunning||isPlanned?safe(plan.currentSide):null,
          state:plan?.uncertain?'CHECK':isRunning?'RUNNING':isPlanned?'PLANNED':'NO RUN VERIFIED',
          nextJob:verified?txt(plan.next):'',nextSide:verified?safe(plan.nextSide):null,
          finishAt:isRunning?safe(plan.finishAt):null,remainingQty:isRunning?safe(plan.remainingQty):null,
          planChanged:isRunning&&Boolean(plan.planChanged||plan.emergencyPending),
          previousSideReview:isRunning&&Boolean(plan.previousSideReview)};
      })
    };
  }
  if(scope.has('reports')){
    const shifts=live.todayShiftOutput;
    const counts=model.todayApprovalCounts;
    output.reportSummary={
      pending:safe(counts?.pending),approved:safe(model.approvedToday),returned:safe(counts?.returned),
      shifts:Object.fromEntries(['A','B','combined'].map(key=>[key,Object.fromEntries(
        ['percentage','target','produced','good','reject'].map(field=>[field,safe(shifts?.[key]?.[field])])
      )]))
    };
    output.reportSummary.incidents=rows(live.incidents).slice(0,40).map(row=>({
      machine:txt(row.machine),reason:txt(row.reason),action:txt(row.action),minutes:safe(row.minutes),count:safe(row.count)
    }));
    output.reports=rows(model.assistantApproved)
    .filter(report=>!report.pending&&report.date===model.date)
    .flatMap(report=>rows(report.jobs).map(job=>({
      shift:txt(report.shift),machine:txt(job.machine),job:txt(job.name),side:safe(job.side),
      target:safe(job.target),actual:safe(job.actual),good:safe(job.good),rejected:safe(job.rejected),
      percentage:safe(job.percent),...(scope.has('operators')?{operator:txt(report.name)}:{})
    }))).slice(0,250);
  }
  if(scope.has('inserts')) {
    const amounts = Object.fromEntries(['opening','used','remaining'].map(key=>[key,{
      quantity:safe(live.amounts?.[key]?.quantity), value:safe(live.amounts?.[key]?.value)
    }]));
    output.inserts={amounts,alerts:rows(live.stockAlerts).map(a=>({name:txt(a.name||a.sku),state:txt(a.state),remaining:safe(a.remaining),threshold:safe(a.threshold)})),
      edgeAlerts:rows(live.edgeAlerts).slice(0,40).map(a=>({name:txt(a.name),machine:txt(a.machine),job:txt(a.job),edge:safe(a.edge),actual:safe(a.actual),expected:safe(a.expected)})),
      taken:safe(live.insertToday?.taken),running:safe(live.insertToday?.running),
      completedEdges:safe(live.insertToday?.completed),rejected:safe(live.insertToday?.rejected),list:rows(live.inserts).slice(0,200).map(item=>({
      name:txt(item.name),sku:txt(item.sku),brand:txt(item.brand),grade:txt(item.grade),remaining:safe(item.remaining),
      todayUsed:safe(item.used),
      todayTaken:rows(model.assistantIssues).filter(issue=>issue.date===model.date&&issue.sku===item.sku).reduce((sum,issue)=>sum+(safe(issue.quantity)??0),0),
      stockState:txt(item.stockState),
      issues:rows(item.history).slice(0,30).map(issue=>({
        date:txt(issue.date),machine:txt(issue.machine),job:txt(issue.job),
        status:txt(issue.status),pieces:safe(issue.lifeCount),
        edges:rows(issue.parts).filter(edge=>['Completed','Running','Unused'].includes(edge.state)).map(edge=>({
          edge:safe(edge.edge),state:edge.state,pieces:safe(edge.total),start:safe(edge.start),end:safe(edge.end)
        }))
      }))
    }))};
  }
  if(scope.has('operators')){
    const people=rows(live.operators);
    const counts=new Map();
    for(const person of people)counts.set(person.code,(counts.get(person.code)||0)+1);
    output.operators=people.map(person=>({
      name:txt(person.name||person.displayName||person.code),code:txt(person.code),shift:txt(person.shift),
      percentage:safe(person.percentage),A:safe(person.shiftPercentage?.A),B:safe(person.shiftPercentage?.B),
      historyAvailable:Boolean(person.code)&&counts.get(person.code)===1
    })).slice(0,250);
  }
  if(scope.has('history'))output.history=rows(model.jobHistory).slice(0,300).map(job=>({
    date:txt(job.date),machine:txt(job.machine),name:txt(job.name),part:txt(job.partNo),
    drawing:txt(job.drawingNo),po:txt(job.poNumber),good:safe(job.good),rejected:safe(job.rejected),
    cycleSeconds:safe(job.cycleSeconds),setupMinutes:safe(job.setupMinutes),runMinutes:safe(job.runMinutes)
  }));
  return output;
}

export function operatorHistory(model,code) {
  if(!code||typeof model.individualReportCards!=='function')return null;
  const people=rows(model.individuals?.choices).filter(person=>person.code===code);
  if(people.length!==1)return null;
  const operator=people[0],profile=model.individuals.profile(operator.id);
  const from=new Date(model.date+'T00:00:00Z');
  from.setUTCDate(from.getUTCDate()-30);
  const start=from.toISOString().slice(0,10);
  const allowedDates=new Set(rows(model.assistantApproved).filter(report=>!report.pending&&report.operatorCode===code)
    .map(report=>report.date+'|'+report.shift));
  const reportRows=model.individualReportCards(start,model.date,operator.id)
    .filter(card=>!card.pending&&allowedDates.has(card.date+'|'+card.shift)&&!card.name?.endsWith(' · Returned for correction'))
    .flatMap(card=>rows(card.jobs).map(job=>({date:card.date,shift:card.shift,job:job.name,machine:job.machine,
      target:safe(job.target),good:safe(job.good),rejected:safe(job.rejected),percentage:safe(job.performance)}))).slice(0,200);
  return {name:txt(operator.name),from:start,to:model.date,week:safe(profile?.week?.percentage),month:safe(profile?.month?.percentage),reports:reportRows};
}

const fmt=value=>Number.isFinite(value)?new Intl.NumberFormat('en-IN',{maximumFractionDigits:1}).format(value):'பதிவு இல்லை';
const norm=value=>String(value??'').normalize('NFKC').toLowerCase()
  .replace(/[௦-௯]/g,c=>String(c.codePointAt(0)-0x0BE6))
  .replace(/சிஎன்சி/g,'cnc').replace(/ஷிஃப்ட்|ஷிப்ட்/g,'shift');
const denied='இந்தப் பகுதியைப் பார்க்க Admin அனுமதி தேவை.';
const empty='இந்தத் தேர்வுக்கு ERP பதிவு கிடைக்கவில்லை.';

export function answerOwner(question, data) {
  const q=norm(question);
  const cnc=q.match(/\bcnc\s*-?\s*([1-5])(?=$|[^\d])/)?.[1];
  const other=q.match(/\b(vmc|vtl)(?:\s*-?\s*1)?\b/)?.[1]?.toUpperCase();
  const machine=cnc?'CNC-'+cnc:other;
  const shift=(q.match(/\b([ab])\s*(?:shift\b|ஷிப்ட்)|\bshift\s*([ab])\b/)?.slice(1).find(Boolean)||'').toUpperCase();
  const filter=row=>(!machine||(row.machine?.toUpperCase().replace(/\s+/g,'-')===machine||row.machine?.toUpperCase()===machine+'-1'))&&(!shift||row.shift===shift);
  if(/\b(?:save|delete|approve|update|create)\b|அழி|சேமி|அப்ரூவ்|மாற்றிவிடு/.test(q))
    return 'ஓனர் பார்வையில் ERP பதிவுகளை மாற்ற Admin அனுமதி தேவை.';
  if(!q.trim())return 'உங்கள் கேள்வியை எழுதுங்கள்.';
  if(/^(?:(?:ஹலோ|hello|hi)\s+)?(?:ஹேனாம்|henaam)[.! ]*$/u.test(q))
    return 'வணக்கம். உற்பத்தி, இன்சர்ட் இருப்பு, ஆபரேட்டர் அல்லது Job History பற்றிக் கேளுங்கள்.';
  if(/நேற்று|நேத்து|yesterday|\d{4}-\d\d-\d\d/.test(q)&&!/history|ஹிஸ்ட்ரி|வரலாறு/.test(q))
    return 'இன்றைய அல்லது இந்த மாத ERP கணக்கைக் கேளுங்கள். பழைய ஜாப் விவரங்களுக்கு Job History பார்க்கவும்.';
  if(/insert|இன்சர்ட்|இன்செர்ட்|இன்செட்|ஸ்டாக்|கையிருப்பு/.test(q)) {
    if(!data.inserts)return denied;
    const named=data.inserts.list.filter(item=>[item.name,item.sku].some(value=>value?.length>=3&&q.includes(norm(value))));
    const matching=named.length?named:data.inserts.list;
    if(/எடுத்த|issue|taken/.test(q)&&!machine)
      return named.length?matching.map(item=>item.name+' · இன்று எடுத்தது '+fmt(item.todayTaken)+' பீஸ்').join('\n'):'இன்று எடுத்த மொத்தம் '+fmt(data.inserts.taken)+' இன்சர்ட்';
    if(machine||/edge|எட்ஜ்|எஜ்|ஓடிய|ஓடியிருக்|பீஸ் ஓட/.test(q)) {
      const issues=matching.flatMap(item=>item.issues.filter(issue=>issue.status==='OPEN'&&filter(issue))
        .map(issue=>[item.name,issue.machine,issue.edges.map(e=>'E'+e.edge+' '+({Running:'ஓடுகிறது',Completed:'முடிந்தது',Unused:'பயன்படுத்தவில்லை'})[e.state]+(e.pieces===null?'':' '+fmt(e.pieces)+' பீஸ்')).join(', ')].join(' · ')));
      return issues.length?issues.slice(0,15).join('\n'):empty;
    }
    if(/stock value|மொத்த|தொடக்க|opening|today used|பயன்படுத்திய|செலவான/.test(q)&&!named.length){
      const {opening,used,remaining}=data.inserts.amounts;
      return 'மொத்த இன்சர்ட் இருப்பு '+fmt(opening.quantity)+' பீஸ் · ₹'+fmt(opening.value)+
        '\nஇன்று பயன்படுத்தியது '+fmt(used.quantity)+' பீஸ் · ₹'+fmt(used.value)+
        '\nமீதம் '+fmt(remaining.quantity)+' பீஸ் · ₹'+fmt(remaining.value);
    }
    if(named.length)return matching.map(item=>item.name+' · மீதி '+fmt(item.remaining)+' பீஸ் · இன்று பயன்படுத்தியது '+fmt(item.todayUsed)+' பீஸ்').join('\n');
    return 'மீதமுள்ள இன்சர்ட் '+fmt(data.inserts.amounts.remaining.quantity)+' பீஸ் · மதிப்பு ₹'+fmt(data.inserts.amounts.remaining.value)+
      '\nஇன்று பயன்படுத்தியது '+fmt(data.inserts.amounts.used.quantity)+' பீஸ்';
  }
  if(/operator|ஆபரேட்ட|ஆப்பரேட்ட|பெர்ஃபார்மன்ஸ்/.test(q)){
    if(!data.operators)return denied;
    const matched=data.operators.filter(row=>row.name&&q.includes(norm(row.name))||row.code&&q.includes(norm(row.code)));
    const people=matched.length?matched:data.operators;
    return people.length?people.slice(0,25).map(row=>row.name+' · '+fmt(shift?row[shift]:row.percentage)+'%').join('\n'):empty;
  }
  if(/history|ஹிஸ்ட்ரி|வரலாறு/.test(q)){
    if(!data.history)return denied;
    const matched=data.history.filter(row=>filter(row)&&(row.name&&q.includes(norm(row.name))||row.po&&q.includes(norm(row.po))));
    const jobs=matched.length?matched:data.history.filter(filter);
    return jobs.length?jobs.slice(0,15).map(row=>[row.date,row.machine,row.name,row.po&&'PO '+row.po,fmt(row.good)+' நல்ல பீஸ்'].filter(Boolean).join(' · ')).join('\n'):empty;
  }
  const asksNext=/next job|அடுத்த.*ஜாப்/.test(q);
  const asksRun=/running|current job|which.*machine|இப்ப.*ஓட|என்ன.*ஓடுது|எந்த.*ஓட|தற்போது.*ஓட|finish|முடியும்/.test(q);
  if(asksNext||asksRun){
    if(!data.targets)return denied;
    const machines=data.targets.machines.filter(filter);
    return machines.map(row=>{
      if(asksNext)return row.machine+' · '+(row.nextJob?row.nextJob+(row.nextSide==null?'':' · Side '+row.nextSide):'அடுத்த ஜாப் பதிவு இல்லை');
      if(row.state==='CHECK')return row.machine+' · மெஷின் நிலையை உறுதிசெய்ய வேண்டும்';
      if(row.state==='PLANNED')return row.machine+' · '+row.currentJob+' · திட்டமிடப்பட்டது, தொடங்கவில்லை';
      if(!row.running)return row.machine+' · Running பதிவு உறுதி இல்லை';
      const finish=Number.isFinite(row.finishAt)?new Date(row.finishAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',hour:'numeric',minute:'2-digit'}):'';
      return row.machine+' · '+row.running+(row.side==null?'':' · Side '+row.side)+(finish?' · எதிர்பார்க்கும் முடிவு '+finish:'');
    }).join('\n')||empty;
  }
  if(/target|டார்கெட்|மாதம்|monthly|வார|weekly|இலக்கு/.test(q)&&(!machine||!shift)) {
    if(!data.targets)return denied;
    const period=machine?data.targets.machines.find(row=>filter(row)):/மாதம்|monthly|month/.test(q)?data.targets.monthly:/வார|weekly|week/.test(q)?data.targets.weekly:data.targets.daily;
    if(!period)return empty;
    const unit=machine?'':'₹';
    return 'இலக்கு '+unit+fmt(period.target)+' · சாதித்தது '+unit+fmt(period.achieved)+' · மீதி '+unit+fmt(period.balance)+' · சாதனை '+fmt(period.percentage)+'%'+
      (!machine&&period.pieces!==null?' · உற்பத்தி '+fmt(period.pieces)+' பீஸ்':'');
  }
  if(machine||/production|ப்ரொடக்ஷன்|புரொடக்ஷன்|உற்பத்தி|ரிப்போர்ட்|report|ஓடியது/.test(q)){
    if(!data.reports)return denied;
    const reports=data.reports.filter(filter);
    return reports.length?reports.slice(0,20).map(row=>[row.machine,'Shift '+row.shift,row.job,'மொத்தம் '+fmt(row.actual),'நல்லது '+fmt(row.good),'ரிஜெக்ட் '+fmt(row.rejected)].join(' · ')).join('\n'):empty;
  }
  return 'Daily Report, Target, Insert, Operator Percentage அல்லது Job History பற்றி தமிழில் கேளுங்கள்.';
}
