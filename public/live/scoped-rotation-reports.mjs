// A completed edge's lifetime is independent of this shift's reported output.
export function rotationReceiptsFor(C,job,report,issues,rotations){
  const parts=C.asArray(job.parts),part=parts.length===1?parts[0]:null;
  if(!report.ownerUid||!C.validIsoDate(report.date)||!job.batchId||!part||part.machine!==job.workMachine||
    !Number.isInteger(part.number)||part.number<1||part.number>10)return [];
  const start=C.parse12HourTime(job.inTime,job.inPeriod),end=C.parse12HourTime(job.outTime,job.outPeriod);
  if(start==null||end==null||start===end)return [];
  const base=Date.parse(report.date+'T00:00:00+05:30');
  const from=base+start*60000, to=base+(end+(end<start?1440:0))*60000;
  const submitted=[report.submittedAt,report.requestedAt,report.processedAt].find(v=>Number.isSafeInteger(v)&&v>0);
  const cutoff=submitted??to;
  // A rotation can be entered after the operator's Out time. Recover it only
  // if it was saved before report submission and the exact scope has one line.
  const matchingJobs=C.asArray(report.jobs).filter(j=>j.batchId===job.batchId&&j.workMachine===job.workMachine&&
    C.asArray(j.parts).length===1&&C.asArray(j.parts)[0]?.number===part.number);
  const allowLate=Boolean(submitted&&matchingJobs.length===1);
  const latest=allowLate?Math.max(to,Math.min(cutoff,base+(end<start?2880:1440)*60000)):to;
  return Object.entries(issues||{}).flatMap(([id,issue])=>{
    if(!issue||issue.machine!==job.workMachine||issue.quantity!==1||
      issue.status==='VOID'||issue.verificationMethod!=='ADMIN_MANUAL')return [];
    return Object.entries(rotations?.[id]||{}).flatMap(([key,e])=>{
      const at=e?.createdAt,edge=e?.edgeFrom,a=e?.edgeStartCount,b=e?.edgeEndCount;
      const explicit=e?.reportBatch===job.batchId&&e.reportRoute===part.number-1&&e.reportDate===report.date;
      const untagged=e?.reportBatch==null&&e?.reportRoute==null&&e?.reportDate==null;
      const exactMount=untagged&&matchingJobs.length===1&&issue.reportBatch===job.batchId&&issue.reportSide===part.number;
      if((e?.recordedByUid||issue.ownerUid)!==report.ownerUid||!(explicit||exactMount)||
        !Number.isSafeInteger(at)||at<from||at>latest||at>cutoff||
        !Number.isSafeInteger(edge)||edge<1||edge>=issue.edgesPerInsert||String(edge)!==key||
        !Number.isSafeInteger(a)||!Number.isSafeInteger(b)||a<0||b<=a)return [];
      return [{issueId:id,name:String(issue.insertName||issue.sku||'Insert').slice(0,120),brand:String(issue.brand||'').slice(0,80),
        position:String(issue.toolPosition||'').slice(0,40),edge,start:a,end:b,pieces:b-a,createdAt:at}];
    });
  }).sort((a,b)=>a.createdAt-b.createdAt||a.edge-b.edge);
}

// Display-only evidence for a legacy untagged rotation. This is a dated
// machine counter receipt, not an Insert usage or piece credit for any Job.
export function machineRotationReceiptsFor(C,job,report,issues,rotations,seen=[]){
  if(!report?.ownerUid||!C.validIsoDate(report.date)||!job.workMachine)return [];
  const reportJobs=C.asArray(report.jobs);
  if(reportJobs.filter(j=>j.workMachine===job.workMachine).length!==1)return [];
  const base=Date.parse(report.date+'T00:00:00+05:30'), out=C.parse12HourTime(job.outTime,job.outPeriod), start=C.parse12HourTime(job.inTime,job.inPeriod);
  const cutoff=[report.submittedAt,report.requestedAt,report.processedAt].find(v=>Number.isSafeInteger(v)&&v>0);
  if(!cutoff||start==null||out==null||start===out)return [];
  const last=Math.min(cutoff,base+(out<start?172800000:86400000));
  const occupied=new Set(seen.map(e=>e.issueId+'/'+e.edge));
  return Object.entries(issues||{}).flatMap(([id,i])=>{
    if(i?.machine!==job.workMachine||i.quantity!==1||i.status==='VOID'||i.verificationMethod!=='ADMIN_MANUAL')return [];
    return Object.entries(rotations?.[id]||{}).flatMap(([key,e])=>{
      if(e?.reportBatch!=null||e?.reportRoute!=null||e?.reportDate!=null||(e?.recordedByUid||i.ownerUid)!==report.ownerUid||
        occupied.has(id+'/'+e?.edgeFrom)||!Number.isSafeInteger(e?.createdAt)||e.createdAt<base||e.createdAt>last||
        !Number.isInteger(e.edgeFrom)||e.edgeFrom<1||e.edgeFrom>=i.edgesPerInsert||key!==String(e.edgeFrom)||
        !Number.isSafeInteger(e.edgeStartCount)||!Number.isSafeInteger(e.edgeEndCount)||e.edgeStartCount<0||e.edgeEndCount<=e.edgeStartCount)return [];
      return [{issueId:id,edge:e.edgeFrom,start:e.edgeStartCount,end:e.edgeEndCount,pieces:e.edgeEndCount-e.edgeStartCount,
        name:String(i.insertName||i.sku||'Insert').slice(0,120),brand:String(i.brand||'').slice(0,80),position:String(i.toolPosition||'').slice(0,40),createdAt:e.createdAt}];
    });
  }).sort((a,b)=>a.createdAt-b.createdAt||a.edge-b.edge);
}
