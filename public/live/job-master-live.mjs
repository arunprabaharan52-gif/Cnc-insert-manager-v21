import {documentPatch} from './job-documents.mjs';
const safe=s=>typeof s==='string'&&/^[a-zA-Z0-9_-]{1,180}$/.test(s);
const text=(s,n=120)=>String(s||'').trim().slice(0,n);
const must=(ok,why)=>{if(!ok)throw new Error(why);};
const exists=v=>v!==null&&v!==undefined;
function basicDetails(raw,company,uid,now,id){
  must(safe(uid)&&safe(id)&&safe(raw.companyId)&&company?.active===true,'Choose an active Customer.');
  const poNumber=text(raw.poNumber,80).toUpperCase(),drawingNo=text(raw.drawingNo,100).toUpperCase(),
    drawingRevision=text(raw.revision,30).toUpperCase(),jobName=text(raw.name)||text(raw.drawingName)||drawingNo,
    partNo=text(raw.partNo||raw.drawingNo,100).toUpperCase(),drawingName=text(raw.drawingName),quantity=Number(raw.quantity);
  must(poNumber&&drawingNo&&jobName&&partNo&&Number.isSafeInteger(quantity)&&quantity>0,
    'Customer, PO Number, Drawing Number and whole Job Quantity are required.');
  const unitRate=raw.unitRate===''||!exists(raw.unitRate)?null:Number(raw.unitRate);
  must(unitRate===null||(Number.isFinite(unitRate)&&unitRate>=0), 'Enter a valid Job Rate per piece.');
  const companyName=text(company.name);must(companyName,'Customer name is missing.');
  return {companyId:raw.companyId,companyName,drawingNo,drawingRevision,drawingName,partNo,poNumber,jobName,quantity,
    ...(unitRate===null?{}:{unitRate}),createdAt:now,createdBy:uid,jobMasterId:'',batchId:'',routingState:'PENDING'};
}
function parseRouting(core,raw){
  must(Array.isArray(raw)&&raw.length>=1&&raw.length<=10,'Choose 1 to 10 machine routes.');
  const routes=raw.map((o,i)=>{
    const number=Number(o.number??o.sideNumber??i+1);
    const machine=o.machine,cycleInputUnit=o.cycleInputUnit==='SECONDS'?'SECONDS':'MINUTES';
    const cycleInputValue=Number(o.cycleInputValue),cycleMinutes=Number(o.cycleMinutes||0),setupMinutes=Number(o.setupMinutes||0);
    const rpm=o.rpm===''||!exists(o.rpm)?null:Number(o.rpm),customerRate=Number(o.customerRate||0);
    must(Number.isInteger(number)&&number>=1&&number<=10&&core.MACHINES.some(m=>m.code===machine)&&Number.isFinite(cycleMinutes)&&cycleMinutes>=0&&
      Number.isFinite(setupMinutes)&&setupMinutes>=0&&Number.isInteger(rpm)&&rpm>=1&&rpm<=100000&&
      Number.isFinite(customerRate)&&customerRate>=0,'Route '+(i+1)+' / Side '+number+': select a Side, Machine and check any values entered.');
    return {number,name:'SIDE '+number,machine,cycleMinutes,
      cycleInputUnit,cycleInputValue:Number.isFinite(cycleInputValue)&&cycleInputValue>0?cycleInputValue:(cycleInputUnit==='SECONDS'?cycleMinutes*60:cycleMinutes),
      setupMinutes,rpm,customerRate};
  });
  routes.forEach((route,i)=>must(!routes.slice(0,i).some(other=>other.number===route.number&&other.machine===route.machine),
    'The same Side and Machine cannot be added twice.'));
  // Some jobs go directly to VMC/VTL. A missing category is valid; only the
  // selected operations participate in the sequential workflow.
  return routes;
}
function route({core,uid,now},id,base,raw){
  const operations=parseRouting(core,raw);
  const {companyId,companyName,drawingNo,drawingRevision,drawingName,partNo,poNumber,jobName,quantity}=base;
  const common={companyId,companyName,drawingNo,drawingRevision,drawingName,partNo};
  const jobMasterId='JOB_'+id,batchId='BATCH_'+id;
  const order={...base,jobMasterId,batchId,routingState:'READY',routedBy:uid,routedAt:now};
  const master={...common,jobMasterId,name:jobName,operations,operationCount:operations.length,
    totalCustomerRate:operations.reduce((n,o)=>n+o.customerRate,0),active:true,updatedBy:uid,updatedAt:now};
  const batch={...common,batchId,jobMasterId,jobName,poNumber,targetQty:quantity,active:true,assignedOperatorUid:'',machineDispatch:true,
    operations:operations.map(o=>({...o,state:'PENDING',completedQty:0})),createdAt:now,createdBy:uid};
  return {master,order,batch,patch:{['publicMaster/jobs/'+jobMasterId]:master,
    ['workOrders/'+id]:order,...core.batchAssignmentUpdates(batch)}};
}
export function prepareJobMaster(core,raw,company,uid,now,id){
  const order=basicDetails(raw,company,uid,now,id);
  return raw.operations?.length?route({core,uid,now},id,order,raw.operations):{order,batch:null,patch:{['workOrders/'+id]:order}};
}
async function admin(ctx){
  const get=async p=>(await ctx.root.child(p).get()).val();
  const user=await get('users/'+ctx.uid);
  must(user?.role==='admin'&&user.active===true,'An active Admin is required.');
  return get;
}
export async function createJobMaster(ctx,raw,files){
  const {root,uid,now,core}=ctx;
  must(safe(uid)&&safe(raw.companyId),'Select a Customer first.');
  const get=await admin(ctx),company=await get('publicMaster/companies/'+raw.companyId);
  const value=JSON.stringify([raw.companyId,text(raw.poNumber,80).toUpperCase(),text(raw.drawingNo,100).toUpperCase(),
    text(raw.revision,30).toUpperCase(),text(raw.partNo||raw.drawingNo,100).toUpperCase()]);
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
  const id=Array.from(new Uint8Array(bytes),byte=>byte.toString(16).padStart(2,'0')).join('');
  const result=prepareJobMaster(core,raw,company,uid,now,id);
  must(!await get('workOrders/'+id),'This PO and drawing revision are already saved. Open it under Saved PO / Jobs.');
  const docs=await documentPatch({root,uid,now},id,files);
  await root.update({...result.patch,...docs});
  return {id,attached:Object.keys(docs).length/2,poNumber:result.order.poNumber,batchId:result.order.batchId,
    routingState:result.order.routingState,quantity:result.order.quantity};
}
export async function updateJobDetails(ctx,id,raw,revision=0){
  must(typeof id==='string'&&/^[a-f0-9]{64}$/.test(id),'Invalid PO / Job.');
  const get=await admin(ctx),order=await get('workOrders/'+id);
  must(order&&Number(order.detailsRevision||0)===Number(revision||0),'Job details changed. Reopen Edit Job.');
  const jobName=text(raw.jobName),poNumber=text(raw.poNumber,80).toUpperCase(),drawingNo=text(raw.drawingNo,100).toUpperCase(),
    drawingRevision=text(raw.revision,30).toUpperCase(),partNo=text(raw.partNo||raw.drawingNo,100).toUpperCase(),quantity=Number(raw.quantity);
  const unitRate=raw.unitRate===''||!exists(raw.unitRate)?null:Number(raw.unitRate);
  must(jobName&&poNumber&&drawingNo&&partNo&&Number.isSafeInteger(quantity)&&quantity>0,'PO, Job, Drawing, Part and whole Quantity are required.');
  must(unitRate===null||Number.isFinite(unitRate)&&unitRate>=0,'Enter a valid Job Rate per piece.');
  const patch={jobName,poNumber,drawingNo,drawingRevision,partNo,quantity,...(unitRate===null?{unitRate:null}:{unitRate}),
    detailsRevision:Number(revision||0)+1,updatedAt:ctx.now,updatedBy:ctx.uid};
  const updates=Object.fromEntries(Object.entries(patch).map(([key,value])=>['workOrders/'+id+'/'+key,value]));
  if(order.batchId&&order.jobMasterId){
    const [batch,totals]=await Promise.all([get('productionBatches/'+order.batchId),get('reportSideTotals/'+order.batchId)]);
    must(batch&&batch.jobMasterId===order.jobMasterId,'Linked production batch was not found.');
    const completed=Math.max(0,...Object.values(totals||{}).map(Number),...Object.values(batch.operations||{}).map(o=>Number(o?.completedQty||0)));
    must(quantity>=completed,'Quantity cannot be lower than the already completed '+completed+' pieces.');
    const batchPatch={jobName,poNumber,drawingNo,drawingRevision,partNo,targetQty:quantity,updatedAt:ctx.now,detailsRevision:patch.detailsRevision};
    Object.assign(updates,ctx.core.batchAssignmentUpdates({...batch,...batchPatch},batch.assignedOperatorUid,batchPatch));
    for(const [key,value] of Object.entries({name:jobName,drawingNo,drawingRevision,partNo,updatedAt:ctx.now,updatedBy:ctx.uid}))
      updates['publicMaster/jobs/'+order.jobMasterId+'/'+key]=value;
  }
  await ctx.root.update(updates);
  return {id,detailsRevision:patch.detailsRevision};
}
export async function saveJobRouting(ctx,id,operations,revision=0){
  must(typeof id==='string'&&/^[a-f0-9]{64}$/.test(id),'Invalid PO / Job.');
  const get=await admin(ctx), base=await get('workOrders/'+id);
  must(base,'Saved job not found.');
  if(base.routingState==='PENDING'){
    const result=route(ctx,id,base,operations);
    await ctx.root.update(result.patch);
    return result.order.batchId;
  }
  const batchId='BATCH_'+id, jobId='JOB_'+id;
  must(base.batchId===batchId&&base.jobMasterId===jobId,'This job has no linked production batch.');
  const [batch,master,live,totals]=await Promise.all([
    get('productionBatches/'+batchId),get('publicMaster/jobs/'+jobId),
    get('jobStatusRows/'+batchId),get('reportSideTotals/'+batchId)]);
  const current=Object.values(batch?.operations||{}), oldMaster=Object.values(master?.operations||{});
  const desired=parseRouting(ctx.core,operations);
  must(batch?.active!==false&&batch?.dispatchReady!==true&&master&&current.length>0&&oldMaster.length===current.length,'This job cannot be edited.');
  must(Number(batch.routingRevision||0)===revision,'Routing changed. Reopen Edit Routing.');
  must(desired.length>=current.length,'Saved machine routes cannot be removed.');
  const next=current.slice(), nextMaster=oldMaster.slice();
  for(const [i,row] of desired.entries()){
    if(i>=current.length){next.push({...row,state:'PENDING',completedQty:0});nextMaster.push(row);continue;}
    const previous=oldMaster[i], changed=['number','machine','cycleMinutes','cycleInputUnit','cycleInputValue','setupMinutes','rpm','customerRate'].some(k=>(previous[k]||0)!==(row[k]||0));
    if(!changed)continue;
    must(!batch.assignedOperatorUid&&current[i].state==='PENDING'&&!current[i].startedAt&&!current[i].completedQty&&!live?.[i]&&!totals?.['side'+current[i].number],
      'Route '+(i+1)+' is assigned or already started. Its saved details cannot be overwritten.');
    const {rpm,...old}=next[i];
    next[i]={...old,...row};nextMaster[i]={...row};
  }
  const patch={machineDispatch:true,operationCount:next.length,updatedAt:ctx.now,routingRevision:revision+1,routingEditId:crypto.randomUUID(),routingEditorAssignment:batch.assignedOperatorUid||""};
  next.forEach((row,i)=>{if(row!==current[i])patch['operations/'+i]=row;});
  const candidate={...batch,...patch,operations:next};
  if(batch.assignedOperatorUid){
    const all=await get('productionBatches');
    must(ctx.core.validateOperatorMachineAssignment(all,candidate,batch.assignedOperatorUid).ok,'Operator machine limit exceeded.');
  }
  await ctx.root.update({...ctx.core.batchAssignmentUpdates(candidate,batch.assignedOperatorUid,patch),
    ['publicMaster/jobs/'+jobId+'/operations']:nextMaster,['publicMaster/jobs/'+jobId+'/operationCount']:next.length,
    ['publicMaster/jobs/'+jobId+'/totalCustomerRate']:nextMaster.reduce((n,o)=>n+Number(o.customerRate||0),0),
    ['publicMaster/jobs/'+jobId+'/updatedAt']:ctx.now,['publicMaster/jobs/'+jobId+'/updatedBy']:ctx.uid});
  return batchId;
}

// Older production batches pre-date the machine-wide Daily Report projection.
// Rebuild only that safe projection; never change quantities, reports or stock.
export async function repairMachineRoutes(ctx){
  const get=await admin(ctx);
  const [source,published]=await Promise.all([get('productionBatches'),get('machineReportBatches')]);
  const updates={};
  for(const [id,raw] of Object.entries(source||{})){
    if(!safe(id)||!raw||typeof raw!=='object')continue;
    const candidate={...raw,batchId:raw.batchId||id,machineDispatch:true};
    const view=ctx.core.machineReportBatch(candidate);
    if(!view){if(published?.[id])updates['machineReportBatches/'+id]=null;continue;}
    if(raw.machineDispatch!==true)updates['productionBatches/'+id+'/machineDispatch']=true;
    if(JSON.stringify(published?.[id]||null)!==JSON.stringify(view))updates['machineReportBatches/'+id]=view;
  }
  for(const id of Object.keys(published||{}))if(!source?.[id])updates['machineReportBatches/'+id]=null;
  if(Object.keys(updates).length)await ctx.root.update(updates);
  return {updated:Object.keys(updates).filter(path=>path.startsWith('machineReportBatches/')).length};
}

export async function assignJobOperator(ctx,batchId,operatorUid){
  must(safe(batchId)&&safe(operatorUid),'Select an active Operator.');
  const get=await admin(ctx), raw=await get('productionBatches/'+batchId);
  must(raw?.batchId===batchId&&raw.active!==false&&!raw.dispatchReady,'This Job is not available for allocation.');
  const operators=await get('publicMaster/operators');
  const operator=Object.values(operators||{}).find(row=>row?.uid===operatorUid&&row.active!==false);
  must(operator?.code&&operator?.name,'Select an active Operator.');
  const batch=ctx.core.normalizeProductionBatch(raw);
  must(batch.assignedOperatorUid===operatorUid||!batch.operations.some(op=>op.state==='RUNNING'),
    'A running Job cannot be moved to another Operator.');
  const candidate={...batch,machineDispatch:true,assignedOperatorUid:operatorUid,assignedOperatorCode:operator.code,assignedOperatorName:operator.name};
  const all=await get('productionBatches'), assignment=ctx.core.validateOperatorMachineAssignment(all,candidate,operatorUid);
  must(assignment.ok,assignment.errors.join(' '));
  const patch={machineDispatch:true,assignedOperatorUid:operatorUid,assignedOperatorCode:operator.code,assignedOperatorName:operator.name,
    assignmentMachineCount:assignment.load.machineCount,assignedMachineCodes:assignment.load.machineCodes,updatedAt:ctx.now};
  await ctx.root.update(ctx.core.batchAssignmentUpdates({...candidate,...patch},batch.assignedOperatorUid,patch));
  return {batchId,operatorUid,operatorName:operator.name,machines:assignment.load.machineCodes};
}
