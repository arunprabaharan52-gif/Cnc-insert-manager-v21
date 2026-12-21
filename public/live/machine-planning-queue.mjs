export const queueKey='SRU_MACHINE_QUEUE_V38__0';
export const machineOrder=['CNC-1','CNC-2','CNC-3','CNC-4','CNC-5','VMC-1','VTL-1'];
export const routeKey=(batch,index)=>batch+'__'+index;
export function queueSlots(saved){
  return [0,1,2].map(i=>{
    const item=saved?.slots?.[i];
    return typeof item==='string'&&/^[A-Za-z0-9_-]{1,180}__(?:[0-9])$/.test(item)&&item!==queueKey?item:'';
  });
}
export function queueEditorData(rows,machine){
  return rows.filter(x=>x.machine===machine);
}
export function ordinal(n){return ['First','Next','After Next'][n]||'';}
export function queueReady(operation,batch){
  const ops=Object.values(batch?.operations||{}).filter(Boolean);
  return !!operation&&batch.active!==false&&!batch.hold&&operation.state!=='COMPLETE'&&operation.remainingQty!==0&&
    Number(operation.completedQty||0)<Number(batch.targetQty)&&ops.filter(prev=>prev.number<operation.number).every(prev=>prev.state==='COMPLETE');
}
export async function readMachineQueue(db,machine,assignments,now=Date.now(),exclude=null){
  if(!machineOrder.includes(machine))return null;
  const date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(now));
  const [slot,queue]=await Promise.all([db.get('jobStatusSlots/'+machine),db.get('settings/planningOverrides/'+machine+'/'+queueKey)]);
  const list=queueSlots(queue);
  const resolve=(id,index)=>{
    const item=assignments.find(row=>row.batchId===id),operation=item?.operations?.[index];
    return operation?.machine===machine&&queueReady(operation,item)?{batchId:id,index,side:Number(operation.number),jobName:item.jobName,machine,seconds:Math.round(60*(operation.lastReportedCycle||operation.actualCycleMinutes||operation.cycleMinutes||0))}:null;
  };
  const matches=(row,x)=>row&&x&&row.batchId===x.batchId&&row.index===x.index;
  const current=slot?resolve(slot.batch,slot.index):null;
  const ready=assignments.flatMap(item=>Object.keys(item.operations||{}).map(Number).map(index=>resolve(item.batchId,index)))
    .filter(candidate=>candidate&&!matches(candidate,current)&&!matches(candidate,exclude));
  let accessError=null;
  const planned=await Promise.all(ready.map(async candidate=>{
    const key=routeKey(candidate.batchId,candidate.index);
    try{
      const override=await db.get('settings/planningOverrides/'+machine+'/'+key);
      return override?.plannedDate>date?null:{...candidate,key,priority:Number(override?.priority)||50,plannedDate:override?.plannedDate||''};
    }catch(error){accessError=error;return null;}
  }));
  const sorted=planned.filter(Boolean).sort((a,b)=>{
    const rank=row=>{const n=list.indexOf(row.key);return n<0?50:n;};
    return rank(a)-rank(b)||a.priority-b.priority||a.plannedDate.localeCompare(b.plannedDate)||a.jobName.localeCompare(b.jobName);
  });
  let next=null;
  for(const candidate of sorted){
    try{
      const status=await db.get('jobStatusRows/'+candidate.batchId+'/'+candidate.index);
      if(status?.stage==='REVIEW')continue;
      next={batchId:candidate.batchId,index:candidate.index,side:candidate.side,jobName:candidate.jobName,machine:candidate.machine,seconds:candidate.seconds};break;
    }catch(error){accessError=error;}
  }
  return {current,next,canAutoStart:(!slot&&!!next)||Boolean(current),
    block:current||next?null:accessError?'Job status could not be read. Use Set Running to see the reason.':slot?'A different Job is still active on this machine.':'No ready Job for this machine.'};
}
