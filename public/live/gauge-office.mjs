// Gauge custody is recorded by an Admin, not assumed from demo UI or a sensor.
const key=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(s);
const label=(s,n=100)=>String(s||'').trim().slice(0,n);
const must=(ok,why)=>{if(!ok)throw new Error(why);};
const get=async (root,p)=>(await root.child(p).get()).val();
const localDate=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const day=s=>typeof s==='string'&&/^\d{4}-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
async function operator({root,uid},companyId){
  must(key(uid)&&key(companyId),'Select a Customer.');
  const [profile,company]=await Promise.all([get(root,'users/'+uid),get(root,'publicMaster/companies/'+companyId)]);
  must(profile?.role==='admin'&&profile.active===true,'An active Admin is required.');
  must(company?.active===true&&label(company.name),'Active Customer required.');
  return company;
}
export const gaugeNeedsSerial=company=>/^(BHEL|BHL|BHARATHEAVYELECTRICALSLIMITED)$/.test(String(company||'').toUpperCase().replace(/[^A-Z]/g,''));
async function prepareGauge(ctx,raw){
  const {root,uid,now}=ctx;
  const c=await operator(ctx,raw.companyId);
  const serial=label(raw.serial,60).toUpperCase(), type=gaugeKind(raw.type),
    size=label(raw.size,50),location=label(raw.location,100),calibrationDue=raw.calibrationDue||'';
  const name=label(raw.name,100),receivedOn=raw.receivedOn||localDate(),plannedOutOn=raw.plannedOutOn||'';
  must(!gaugeNeedsSerial(c.name)||serial,'SR Number is required for BHEL.');
  must(name&&['PLUG','RING','OTHER'].includes(type),'Gauge Name and Type are required.');
  must(day(receivedOn)&&receivedOn<=localDate(),'Enter a valid received date, not in the future.');
  must(!plannedOutOn||(day(plannedOutOn)&&plannedOutOn>=receivedOn),'Planned OUT date must be on or after the received date.');
  must(!calibrationDue||day(calibrationDue),'Invalid calibration due date.');
  // Keep the existing stored string fields and rules contract, even when the simple form omits them.
  const digest=serial?await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw.companyId+'\0'+serial)):null;
  const id=digest?'G_'+Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join(''):ctx.makeId('G');
  must(key(id),'Could not generate a gauge ID.');
  must(!await get(root,'gauges/'+id),serial?'This gauge serial already exists for this Customer.':'Please retry saving this gauge.');
  const calibrationDate=raw.calibrationDate||'';
  must(!calibrationDate||(day(calibrationDate)&&calibrationDate<=localDate()&&(!calibrationDue||calibrationDate<=calibrationDue)),'Invalid calibration date.');
  let linked={};
  if(raw.workOrderId){
    must(key(raw.workOrderId),'Select a saved PO / Job.');
    const job=await get(root,'workOrders/'+raw.workOrderId);
    must(job?.companyId===raw.companyId,'Select a saved PO / Job for this Customer.');
    linked={workOrderId:raw.workOrderId,poNumber:job.poNumber||'',drawingRevision:job.drawingRevision||'',drawingNo:job.drawingNo||'',jobName:job.jobName||''};
  }
  const row={id,serial,gaugeNumber:label(raw.gaugeNumber,60),type,size,location,calibrationDue,calibrationDate,range:label(raw.range,60),leastCount:label(raw.leastCount,60),certificate:label(raw.certificate,100),companyId:raw.companyId,companyName:c.name,
    name,receivedOn,plannedOutOn,tolerance:label(raw.tolerance,100),drawingNo:label(raw.drawingNo,100),jobName:label(raw.jobName,100),...linked,status:'IN',revision:0,createdBy:uid,createdAt:now};
  return row;
}
const norm=s=>String(s||'').trim().toUpperCase().replace(/\s+/g,' ');
function gaugeKind(t){
 const kind=norm(t);return /^PLUG(?: ?GAUGE)?$/.test(kind)?'PLUG':/^RING(?: ?GAUGE)?$/.test(kind)?'RING':label(t,50);
}
function movementItem(g){
 return {serial:g.serial,gaugeNumber:g.gaugeNumber||'',type:g.type,size:g.size,name:g.name||g.type,
  tolerance:g.tolerance||'',drawingNo:g.drawingNo||'',drawingRevision:g.drawingRevision||'',
  jobName:g.jobName||'',workOrderId:g.workOrderId||'',poNumber:g.poNumber||'',receivedOn:g.receivedOn||'',plannedOutOn:g.plannedOutOn||'',quantity:1};
}
function movementRecord(ctx,id,companyId,companyName,reference,direction,items,date=localDate()){
 return {id,companyId,companyName,date,reference,direction,items,totalQuantity:Object.keys(items).length,
   createdBy:ctx.uid,createdAt:ctx.now};
}
function receiptPatch(ctx,row,reference){
 const id=ctx.makeId('GAUGE_IN');
 must(key(id),'Could not generate an inward reference.');
 return {['gauges/'+row.id]:{...row,lastMovement:id},['gaugeMovements/'+id]:
  movementRecord(ctx,id,row.companyId,row.companyName,label(reference)||'Direct receive','IN',{[row.id]:movementItem(row)},row.receivedOn)};
}
export async function registerGauge(ctx,raw){
 const row=await prepareGauge(ctx,raw);await ctx.root.update(receiptPatch(ctx,row,raw.reference));return row;
}
export function matchingGauges(requirement,gauges,today){
 return gauges.filter(g=>g.companyId===requirement.companyId&&gaugeKind(g.type)===gaugeKind(requirement.type)&&
  (!g.drawingNo||!requirement.drawingNo||norm(g.drawingNo)===norm(requirement.drawingNo))&&
  (!g.drawingRevision||!requirement.revision||norm(g.drawingRevision)===norm(requirement.revision))&&
  ['size','tolerance'].every(k=>norm(requirement[k])&&norm(g[k])===norm(requirement[k]))).map(g=>({...g,availability:g.status==='OUT'?'OUT':!g.calibrationDue?'PENDING VERIFICATION':g.calibrationDue<today?'OVERDUE':g.reservation?g.reservation.status:g.status==='IN'?'AVAILABLE':g.status}));
}
export function gaugeRequirementState(requirement,gauges,requests,today){
 const matches=matchingGauges(requirement,gauges,today);
 const status=matches.some(g=>g.availability==='AVAILABLE')?'AVAILABLE':
  matches.length?[...new Set(matches.map(x=>x.availability))].join(' / '):
  gauges.some(g=>g.companyId===requirement.companyId&&gaugeKind(g.type)===gaugeKind(requirement.type)&&norm(g.size)===norm(requirement.size)&&!norm(g.tolerance))?'VERIFY TOLERANCE':
  (requests||[]).some(q=>q.items?.[requirement.id]?.status==='REQUESTED')?'REQUESTED':'MISSING';
 return {status,matches};
}
export async function saveGaugeRequirement(ctx,raw){
 const c=await operator(ctx,raw.companyId);
 const job=await get(ctx.root,'workOrders/'+raw.workOrderId);
 must(key(raw.workOrderId)&&job?.companyId===raw.companyId,'Select a saved Job for this Customer.');
 const type=label(raw.type,50),size=label(raw.size,50),tolerance=label(raw.tolerance,100),name=label(raw.name,100),side=Number(raw.side);
 must(name&&['PLUG','RING','OTHER'].includes(type)&&size&&tolerance&&Number.isInteger(side)&&side>=1&&side<=10,'Gauge name, type, size, tolerance and operation required.');
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([raw.workOrderId,side,norm(name),type,norm(size),norm(tolerance)])));
 const id='GR_'+Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
 must(!await get(ctx.root,'gaugeRequirements/'+id),'Requirement already exists.');
 const row={id,companyId:raw.companyId,companyName:c.name,workOrderId:raw.workOrderId,poNumber:job.poNumber||'',jobName:job.jobName,drawingNo:job.drawingNo,revision:job.drawingRevision||'',side,name,type,size,tolerance,createdBy:ctx.uid,createdAt:ctx.now};
 await ctx.root.update({['gaugeRequirements/'+id]:row});return row;
}
export async function requestGauges(ctx,{companyId,ids}){
 const c=await operator(ctx,companyId);
 must(Array.isArray(ids)&&ids.length&&ids.length<=25&&new Set(ids).size===ids.length&&ids.every(key),'Select 1–25 requirements.');
 const requirements=await Promise.all(ids.map(id=>get(ctx.root,'gaugeRequirements/'+id)));
 const gauges=Object.values(await get(ctx.root,'gauges')||{});
 const existing=Object.values(await get(ctx.root,'gaugeRequests')||{});
 requirements.forEach(r=>{must(r?.companyId===companyId,'Select requirements from this Customer.');must(!matchingGauges(r,gauges,localDate()).some(g=>g.availability==='AVAILABLE'),'Already available: '+r.name);must(!existing.some(x=>x.items?.[r.id]?.status==='REQUESTED'),'Already requested: '+r.name);});
 const id=ctx.makeId('GREQ'),items=Object.fromEntries(requirements.map(r=>[r.id,{...r,status:'REQUESTED'}]));
 const row={id,companyId,companyName:c.name,items,createdBy:ctx.uid,createdAt:ctx.now,date:localDate()};
 await ctx.root.update({['gaugeRequests/'+id]:row});return row;
}
export async function receiveRequestedGauge(ctx,{requestId,requirementId,...raw}){
 must(key(requestId)&&key(requirementId),'Select a pending request.');
 const request=await get(ctx.root,'gaugeRequests/'+requestId),r=request?.items?.[requirementId];
 must(r?.status==='REQUESTED','Request not pending.');
 const row=await prepareGauge(ctx,{...raw,companyId:request.companyId,workOrderId:r.workOrderId,type:r.type,size:r.size,tolerance:r.tolerance,name:r.name,jobName:r.jobName,drawingNo:r.drawingNo});
 await ctx.root.update({...receiptPatch(ctx,row,raw.reference||requestId),['gaugeRequests/'+requestId+'/items/'+requirementId+'/status']:'RECEIVED',['gaugeRequests/'+requestId+'/items/'+requirementId+'/gaugeId']:row.id});
 return row;
}
export async function moveGauges(ctx,{companyId,ids,direction,reference,confirmed,returnToCustomer=false}){
  const {root,uid,now,makeId}=ctx;
  const c=await operator(ctx,companyId);
  const ref=label(reference)||(direction==='OUT'?'Customer return':'Re-entry');
  must(confirmed===true&&['OUT','IN'].includes(direction),'Confirm physical movement.');
  must(Array.isArray(ids)&&ids.length>0&&ids.length<=25&&new Set(ids).size===ids.length&&ids.every(key),'Select 1 to 25 distinct gauges.');
  const gauges=await Promise.all(ids.map(id=>get(root,'gauges/'+id)));
  const date=localDate();
  gauges.forEach((g,i)=>{
    must(g?.id===ids[i]&&g.companyId===companyId&&g.status===(direction==='OUT'?'IN':'OUT'),'Gauge unavailable for that movement or belongs to another Customer.');
    if(direction==='OUT')must(!g.reservation,'Release Gauge from Job before returning: '+(g.serial||g.name));
    if(direction==='OUT')must(!g.receivedOn||g.receivedOn<=date,'OUT cannot be before IN.');
    if(direction==='OUT'&&!returnToCustomer)must(day(g.calibrationDue)&&g.calibrationDue>=date,'Calibration expired: '+g.serial);
  });
  const id=makeId(direction==='OUT'?'DC':'GAUGE_IN');
  must(key(id),'Could not generate a movement ID.');
  const items=Object.fromEntries(gauges.map(g=>[g.id,movementItem(g)]));
  const record=movementRecord(ctx,id,companyId,c.name,ref,direction,items);
  const updates={['gaugeMovements/'+id]:record};
  if(direction==='OUT')updates['gaugeChallans/'+id]=record;
  gauges.forEach(g=>{updates['gauges/'+g.id]={...g,status:direction,revision:g.revision+1,lastMovement:id,updatedAt:now,
    updatedBy:uid,...(direction==='OUT'?{lastOutOn:date}:{receivedOn:date,plannedOutOn:''}),lastChallan:direction==='OUT'?id:g.lastChallan||''};});
  await root.update(updates);
  return record;
}

export async function updateGaugeCustody(ctx,raw){
 const {root,uid,now,makeId}=ctx;
 await operator(ctx,raw.companyId);
 must(key(raw.gaugeId),'Select one Gauge.');
 const g=await get(root,'gauges/'+raw.gaugeId);
 must(g?.companyId===raw.companyId&&g.status==='IN','Gauge is not in store.');
 const action=raw.action,date=localDate();
 let next={...g},reference=label(raw.reference,100);
 if(action==='RESERVE'){
   must(!g.reservation,'Gauge already reserved.');
   must(key(raw.requirementId),'Select a Job requirement.');
   const r=await get(root,'gaugeRequirements/'+raw.requirementId);
   must(r&&matchingGauges(r,[g],date).some(x=>x.availability==='AVAILABLE'),'Gauge does not match the requirement or calibration is not valid.');
   const machine=label(raw.machine,30),operatorCode=label(raw.operatorCode,60);
   must(/^(CNC-[1-5]|VMC-1|VTL-1)$/.test(machine),'Select Machine.');
   if(operatorCode){const op=await get(root,'publicMaster/operators/'+operatorCode);must(op?.active===true,'Select active operator.');}
   next.reservation={requirementId:r.id,workOrderId:r.workOrderId,jobName:r.jobName,drawingNo:r.drawingNo,side:r.side,machine,operatorCode,status:'RESERVED',date};
 }else if(action==='ISSUE'){
   must(g.reservation?.status==='RESERVED'&&day(g.calibrationDue)&&g.calibrationDue>=date,'Valid calibration and reservation required.');
   next.reservation={...g.reservation,status:'IN USE'};
 }else if(action==='RELEASE'){
   must(g.reservation,'Gauge has no reservation.');
   delete next.reservation;
 }else if(action==='CALIBRATE'){
   must(!g.reservation,'Release the Gauge before calibration.');
   const calibrationDate=raw.calibrationDate,calibrationDue=raw.calibrationDue,certificate=label(raw.certificate,100);
   must(day(calibrationDate)&&day(calibrationDue)&&calibrationDate<=date&&calibrationDue>=calibrationDate&&certificate,'Calibration date, due date and certificate required.');
   next={...next,calibrationDate,calibrationDue,certificate};
 }else throw Error('Invalid gauge action.');
 const id=makeId('GAUDIT');
 const record={id,gaugeId:g.id,companyId:g.companyId,serial:g.serial,action,date,reference,createdBy:uid,createdAt:now,previous:g.reservation||null,current:next.reservation||null};
 if(action==='CALIBRATE'){record.previousDue=g.calibrationDue||'';record.calibrationDate=next.calibrationDate;record.calibrationDue=next.calibrationDue;record.certificate=next.certificate;}
 next={...next,revision:g.revision+1,updatedAt:now,updatedBy:uid,lastAudit:id};
 await root.update({['gauges/'+g.id]:next,['gaugeAudit/'+id]:record});return record;
}
