import {rotationReceiptsFor,machineRotationReceiptsFor} from './scoped-rotation-reports.mjs?v=insert-review-edge1';
import {finalDashboardData} from './dashboard-final-data.mjs?v=shift-output1';
import {approvedCardModel,approvedJobCardFigures,recoverApprovedInsertUsage,recoverApprovedEdgeSnapshot} from './approved-report-cards.mjs?v=linked-edge1';
import {approvedMachineMargin,approvedProductionSummary,machineMarginLabel} from './approved-machine-margin.mjs?v=profit-cycle-edge2';
import {jobPlanningRows} from './job-planning.mjs?v=planning-running-ops10-1';
// All inputs are snapshots of the *independent* V38 database. No demo fallback.
// Only approved reports in operatorData feed production totals; turnover comes
// from explicitly confirmed invoice totals, never from the production estimate.
export function dashboardData(C, data, date, {compactEdges=false}={}) {
  if (!C.validIsoDate(date)) throw new Error('Invalid business date');
  const rec = value => C.objectValues(value || {}).filter(x => x && typeof x === 'object');
  const before = new Date(date+'T00:00:00Z');
  before.setUTCDate(before.getUTCDate()-1);
  const yesterday = before.toISOString().slice(0,10);
  const rates=data.settings?.machineRates || {};
  const reports=rec(data.operatorData).flatMap(profile=>rec(profile.reports))
    .filter(r=>C.validIsoDate(r.date) && C.asArray(r.jobs).length)
    .map(row=>({...row,machineRates:row.machineRates||rates}));
  const approvalsLoaded=Object.hasOwn(data,'reportRequests');
  const requests=rec(data.reportRequests).flatMap(rec);
  const pendingReports=requests.filter(r=>['PENDING','PROCESSING'].includes(r.status)&&C.validIsoDate(r.date)&&C.asArray(r.jobs).length)
    .map(row=>({...row,verificationStatus:'VERIFY PENDING',machineRates:row.machineRates||rates}));
  const operationalReports=[...reports.map(row=>({...row,verificationStatus:'APPROVED'})),...pendingReports];
  const todayReports=operationalReports.filter(r=>r.date===date);
  const pendingSideQty=new Map();
  for(const request of requests){
    if(!['PENDING','PROCESSING'].includes(request.status))continue;
    for(const raw of C.asArray(request.jobs))for(const part of C.asArray(raw.parts)){
      const qty=Number(raw.actual), key=String(raw.batchId||'')+'/side'+Number(part.number);
      if(raw.batchId&&Number.isSafeInteger(qty)&&qty>=0)pendingSideQty.set(key,(pendingSideQty.get(key)||0)+qty);
    }
  }
  const approvalCounts=approvalsLoaded?{
    pending:requests.filter(r=>r.status==='PENDING').length,
    returned:requests.filter(r=>r.status==='REJECTED').length,
    approved:requests.filter(r=>r.status==='PROCESSED').length
  }:null;
  // History is separate from today's KPIs, including when last night's
  // report is approved today but is filed against yesterday's business date.
  const orderedApproved=reports.slice().sort((a,b)=>Number(b.processedAt||0)-Number(a.processedAt||0)||b.date.localeCompare(a.date))
    .slice(0,10);
  const latestApproved=orderedApproved.flatMap(report=>C.asArray(report.jobs).map(raw=>{
      const job=C.normalizeJob(raw);
      return {date:report.date,operator:report.operatorName||report.operatorCode,shift:report.shift,
        machine:job.workMachine||report.machine,name:job.name,sides:job.parts.map(p=>p.number),actual:job.actual,good:job.good,
        rejected:job.rejected};
    }));
  const operators=data.publicMaster?.operators||{};
  // Aggregate stock and usage once per snapshot, not once per SKU.
  const key=value=>String(value??'').trim().slice(0,80).toUpperCase();
  const ledgerBySku=new Map(), usedBySku=new Map();
  for(const row of rec(data.stockLedger)){
    if(row.status==='VOID')continue;
    const effectiveDate=String(row.effectiveDate||row.date||String(row.createdAt||'').slice(0,10)).trim().slice(0,10);
    if(!effectiveDate||effectiveDate>date)continue;
    const sku=key(row.sku), value=ledgerBySku.get(sku)||{opening:0,remaining:0}, delta=C.number(row.delta);
    value.remaining+=delta;if(effectiveDate<=yesterday)value.opening+=delta;
    ledgerBySku.set(sku,value);
  }
  for(const row of rec(data.issues)){
    if(row.status==='VOID'||C.issueBusinessDate(row)!==date)continue;
    usedBySku.set(row.sku,(usedBySku.get(row.sku)||0)+C.consumedIssueQuantity(row));
  }
  const stock=rec(data.publicMaster?.inserts).map(item=>{
    const {opening=0,remaining=0}=ledgerBySku.get(key(item.sku))||{};
    return {sku:item.sku,brand:item.brand,grade:item.grade,size:item.size,opening,remaining,used:usedBySku.get(item.sku)||0,
      unit:Math.max(0,C.number(item.unitValue)),min:Math.max(0,C.number(item.reorderLevel))};
  });
  const metrics=C.dashboardBusinessMetrics({date,reports:operationalReports,operators});
  const month=C.monthlyBusinessPerformance(reports,data.settings?.monthlyTurnover||{},date.slice(0,7),1,
    data.settings?.companyProfile?.monthlyTargetRevenue).current;
  const amounts=Object.fromEntries(['opening','used','remaining'].map(key=>[key,{
    quantity:stock.reduce((s,r)=>s+r[key],0),value:stock.reduce((s,r)=>s+r[key]*r.unit,0)
  }]));
  const machines=C.MACHINES.map(row=>({machine:row.code,actual:0,comparableActual:0,target:0,reports:0}));
  const downtime=new Map();
  const jobs=todayReports.flatMap(report=>C.asArray(report.jobs).map(raw=>{
    const job=C.normalizeJob(raw);
    const machine=job.workMachine||report.machine;
    const r=machines.find(x=>x.machine===machine);
    const p=C.jobPerformance(job,machine), v=approvedJobCardFigures(C,raw,job,machine);
    if(r){r.target+=v.target??0;r.actual+=job.actual;if(v.target>0)r.comparableActual+=job.good;r.reports++;}

    const reason=job.downtimeReason||job.timeGapReason||job.setupDelayReason||job.scrapReason||job.performanceReason;
    if(job.downtimeMinutes>0||job.timeGapMinutes>0||p.needsAction){
      const key=JSON.stringify([machine,reason||'பதிவு இல்லை']);
      const item=downtime.get(key)||{machine,reason:reason||'பதிவு இல்லை',minutes:0,count:0,action:''};
      item.minutes+=(job.downtimeMinutes||0)+(job.timeGapMinutes||0); item.count++;
      if(job.correctiveAction)item.action=job.correctiveAction;
      downtime.set(key,item);
    }
    const margin=approvedMachineMargin(C,raw,report.machine,{reference:true});
    return {name:job.name,machine,shift:report.shift,sides:job.parts.map(p=>p.number),margin,marginLabel:machineMarginLabel(C,margin)};
  }));
  const dayTarget=Math.max(0,C.number(data.settings?.dailyTargets?.[date]));
  const buckets=new Map();
  for(const report of reports){
    if(report.date>date)continue;
    const totals=C.reportTotals(report);
    const margins=C.asArray(report.jobs).map(job=>approvedMachineMargin(C,job,report.machine,{reference:true}));
    for(const key of [report.date,report.date.slice(0,7)]){
      const b=buckets.get(key)||{target:0,output:0,knownValue:0,missingRates:0,reportedJobs:0};
      b.target+=totals.target;b.output+=totals.actual;
      for(const r of margins){b.reportedJobs++;if(r.value==null)b.missingRates++;else b.knownValue+=r.value;}
      buckets.set(key,b);
    }
  }
  const point=key=>{
    const b=buckets.get(key);
    return {date:key,percent:b?.target>0?b.output/b.target*100:null,
      value:b?.reportedJobs&&!b.missingRates?Math.round(b.knownValue*100)/100:null,
      producedQty:b?.reportedJobs?b.output:null,productionTargetQty:b?.reportedJobs?b.target:null,
      hasReports:Boolean(b?.reportedJobs),partial:Boolean(b?.missingRates)};
  };
  const history=Array.from({length:7},(_,idx)=>{
    const d=new Date(date+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+idx-6);
    return point(d.toISOString().slice(0,10));
  });
  const monthlyHistory=Array.from({length:6},(_,idx)=>{
    const d=new Date(date.slice(0,7)+'-01T00:00:00Z');d.setUTCMonth(d.getUTCMonth()+idx-5);
    return point(d.toISOString().slice(0,7));
  });
  const quality=todayReports.reduce((acc,report)=>{
    for(const row of C.asArray(report.jobs)){
      const j=C.normalizeJob(row);
      acc.produced+=j.actual;acc.good+=j.good;acc.rejected+=j.rejected;
    }
    return acc;
  },{produced:0,good:0,rejected:0});
  const confirmedBatches=rec(data.productionBatches).map(raw=>{
    const batch=C.normalizeProductionBatch(raw), totals=data.reportSideTotals?.[batch.batchId]||{};
    return {...batch,operations:batch.operations.map(o=>{
      const verified=Math.max(0,C.number(totals['side'+o.number]));
      const verificationPendingQty=Math.max(0,C.number(pendingSideQty.get(batch.batchId+'/side'+o.number)));
      const completedQty=Math.max(o.completedQty,verified+verificationPendingQty);
      return {...o,completedQty,verificationPendingQty,state:batch.targetQty>0&&completedQty>=batch.targetQty?'COMPLETE':o.state};
    })};
  });
  const ordersByBatch=new Map(Object.entries(data.workOrders||{}).filter(([,o])=>o?.batchId).map(([id,o])=>[o.batchId,{...o,id}]));
  const batchesById=new Map(confirmedBatches.map(b=>[b.batchId,b]));
  const shop=C.shopFloorSummary(confirmedBatches).map(group=>({...group,batches:group.batches.map(row=>{
    const batch=batchesById.get(row.id), operation=batch.operations.find(o=>o.number===row.side);
    return {...row,status:row.status==='PENDING'&&operation.completedQty>0?'IN PROGRESS':row.status};
  })}));
  const production=approvedProductionSummary(jobs.map(j=>j.margin));
  let historyRows,assistantApproved;
  const findInsertUsages=(raw,report)=>recoverApprovedInsertUsage(C,raw,report,data.reportRequests?.[report.ownerUid]?.[report.date],data.issues);
  const findPhysicalInsert=(id,raw,report)=>{
    const issue=data.issues?.[id];
    if(issue?.ownerUid!==report.ownerUid||!issue?.ownerUid||issue.machine!==raw.workMachine||issue.quantity!==1||issue.status==='VOID')return null;
    return {...(issue.toolPosition?{position:issue.toolPosition}:{}),edgesPerInsert:issue.edgesPerInsert,
      snapshot:recoverApprovedEdgeSnapshot(C,{issueId:id,sku:issue.sku},raw,report,data.issues,data.operatorRotations)};
  };
  const base={date,amounts,stock,latestApproved,approvedCards:orderedApproved.map(r=>approvedCardModel(C,r,{compactEdges,findPhysicalInsert:compactEdges?findPhysicalInsert:null,findInsertUsages,findRotations:(raw,report)=>rotationReceiptsFor(C,raw,report,data.issues,data.operatorRotations),findMachineRotations:(raw,report,seen)=>machineRotationReceiptsFor(C,raw,report,data.issues,data.operatorRotations,seen),findEdgeSnapshot:(usage,raw,report)=>recoverApprovedEdgeSnapshot(C,usage,raw,report,data.issues,data.operatorRotations)})),approvalCounts,approvedToday:todayReports.length,
    productionValue:production.total,productionValueKnown:production.knownValue,productionValueMissingRows:production.missingRows,dayTarget,invoiceTurnover:month?.confirmedTurnover??null,
    monthTarget:month?.target??0,operators:metrics.operatorPerformance,shifts:metrics.shiftPerformance,combinedShift:metrics.combinedShiftPerformance,history,monthlyHistory,quality,
    downtime:[...downtime.values()].sort((a,b)=>b.minutes-a.minutes),jobs,
    ...jobIntakeData(C,data),jobPlanning:jobPlanningRows(C,data),machines:machines.map(r=>({...r,percent:r.target>0?r.comparableActual/r.target*100:null})),
    qualityRecords:rec(data.qualityRecords).sort((a,b)=>(b.createdAt||0)-(a.createdAt||0)),
    gaugeAudit:rec(data.gaugeAudit),gaugeRequirements:rec(data.gaugeRequirements),gaugeRequests:rec(data.gaugeRequests),gauges:rec(data.gauges).map(g=>({reservation:g.reservation,name:g.name,tolerance:g.tolerance,drawingNo:g.drawingNo,jobName:g.jobName,id:g.id,serial:g.serial,gaugeNumber:g.gaugeNumber,workOrderId:g.workOrderId,poNumber:g.poNumber,drawingRevision:g.drawingRevision,type:g.type,size:g.size,status:g.status,
      receivedOn:g.receivedOn,plannedOutOn:g.plannedOutOn,lastOutOn:g.lastOutOn,companyId:g.companyId,location:g.location,range:g.range,leastCount:g.leastCount,certificate:g.certificate,calibrationDate:g.calibrationDate,calibrationDue:g.calibrationDue})),
    challans:rec(data.gaugeChallans).sort((a,b)=>(b.createdAt||0)-(a.createdAt||0)),
    gaugeMovements:rec(data.gaugeMovements).sort((a,b)=>(b.createdAt||0)-(a.createdAt||0)),
    get assistantApproved(){return assistantApproved??=reports.map(r=>({
      date:r.date,shift:r.shift,name:r.operatorName||r.operatorCode,pending:['PENDING','PROCESSING','REJECTED'].includes(r.status),
      jobs:C.asArray(r.jobs).map(raw=>{
        const j=C.normalizeJob(raw),safe=n=>Number.isSafeInteger(n)&&n>=0?n:null;
        const job=ordersByBatch.get(j.batchId);
        const machine=j.workMachine||r.machine, performance=C.jobPerformance(j,machine);
        return {name:j.name,machine:j.workMachine||r.machine,actual:safe(raw.actual),good:safe(raw.good),rejected:safe(raw.rejected),
          target:Number.isFinite(performance.target)&&performance.target>0?Math.floor(performance.target):null,
          percent:Number.isFinite(performance.goodPercent)?performance.goodPercent:Number.isFinite(performance.percent)?performance.percent:null,
          workOrderId:job?.id||'',companyId:job?.companyId||''};
      })
    }));},
    get jobHistory(){return historyRows??=reports.flatMap(report=>C.asArray(report.jobs).map(raw=>{
      const job=C.normalizeJob(raw);
      return {date:report.date,machine:job.workMachine||report.machine,name:job.name,partNo:job.partNo,
        drawingNo:raw.drawingNo||ordersByBatch.get(job.batchId)?.drawingNo,
        poNumber:ordersByBatch.get(job.batchId)?.poNumber,
        rejected:job.rejected,cycleSeconds:Math.round(job.cycleMinutes*60),
        balance:approvedMachineMargin(C,raw,report.machine,{reference:true}).profitMin,good:job.good,runMinutes:job.runMinutes,setupMinutes:job.setupMinutes,
        sides:job.parts.map(p=>({number:p.number,program:p.programNo||p.programNumber||''}))};
    })).sort((a,b)=>b.date.localeCompare(a.date));},
    finished:confirmedBatches.filter(row=>row.targetQty>0&&row.operations.length&&row.operations.every(o=>o.state==='COMPLETE'))
      .map(row=>({job:row.jobName,po:row.poNumber,quantity:row.targetQty})),
    shop};
  base.finalDashboard=finalDashboardData(C,data,base,operationalReports,confirmedBatches);
  return base;
}

// Job Master needs only these two snapshots, not operator/stock histories.
export function jobIntakeData(C,data){
  return {
    machines:C.MACHINES.map(row=>({machine:row.code})),
    operators:Object.values(data.publicMaster?.operators||{}).filter(row=>row?.active!==false&&row.uid)
      .map(row=>({uid:row.uid,code:row.code,name:row.name,shift:row.shift})).sort((a,b)=>String(a.name||a.code).localeCompare(String(b.name||b.code))),
    customers:Object.entries(data.publicMaster?.companies||{}).filter(([,row])=>row?.active===true&&row.name)
      .map(([id,row])=>({id,name:row.name,code:row.code})),
    workOrders:Object.entries(data.workOrders||{}).sort((a,b)=>C.number(b[1]?.createdAt)-C.number(a[1]?.createdAt)).map(([id,r])=>({id,companyId:r.companyId,companyName:r.companyName,poNumber:r.poNumber,jobName:r.jobName,drawingNo:r.drawingNo,
      operations:Object.values(data.publicMaster?.jobs?.[r.jobMasterId]?.operations||{}),
      routingRevision:Number(data.productionBatches?.[r.batchId]?.routingRevision||0),
      operatorUid:data.productionBatches?.[r.batchId]?.assignedOperatorUid||'',
      operatorName:data.productionBatches?.[r.batchId]?.assignedOperatorName||'',
      assigned:!!data.productionBatches?.[r.batchId]?.assignedOperatorUid,
      revision:r.drawingRevision,partNo:r.partNo,quantity:r.quantity,createdAt:r.createdAt,batchId:r.batchId,unitRate:r.unitRate,
      detailsRevision:Number(r.detailsRevision||0),routingState:r.routingState}))
  };
}
