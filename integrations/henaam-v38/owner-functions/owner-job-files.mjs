const keyPattern=/^[a-zA-Z0-9_-]{1,180}$/;
const ports=new Set(['po','drawing']);
const types={jpg:'jpeg',jpeg:'jpeg',png:'png',webp:'webp',pdf:'pdf'};
const scriptTypes=new Set(['PROGRAM','SETUP','JAWS','FINAL','DRAWING','TRIAL','VIDEO']);
const finalStates=new Set(['FINAL PROCESS COMPLETE','DISPATCH READY']);
const text=(value,max=180)=>typeof value==='string'?value.slice(0,max):'';
const number=value=>Number.isFinite(value)?value:null;
export const validJobFileKey=value=>typeof value==='string'&&keyPattern.test(value);

export function completedJob(C,id,order,batch) {
  if(!validJobFileKey(id)||!order||!batch||!validJobFileKey(order.batchId)||batch.batchId!==order.batchId||
    (order.jobMasterId&&batch.jobMasterId&&order.jobMasterId!==batch.jobMasterId)||
    order.jobCancellation||batch.jobCancellation||!finalStates.has(C.productionBatchStatus(batch)))return null;
  const saved=C.normalizeProductionBatch(batch);
  const completedAt=Math.max(0,...saved.operations.map(row=>row.completedAt));
  const date=completedAt?new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(completedAt):'';
  return {id,date,name:text(order.jobName),company:text(order.companyName),po:text(order.poNumber),drawing:text(order.drawingNo),
    part:text(order.partNo),revision:text(order.drawingRevision),quantity:number(order.quantity),
    status:C.productionBatchStatus(batch),machine:[...new Set(saved.operations.map(row=>row.machine).filter(Boolean))].join(' / '),
    operations:saved.operations.map(row=>({side:row.number,machine:row.machine,cycleMinutes:number(row.actualCycleMinutes||row.cycleMinutes),
      completedQty:number(row.completedQty),program:text(row.programNo)}))};
}
export function completedJobList(C,data){
  return Object.entries(data.workOrders||{}).flatMap(([id,order])=>{
    const value=completedJob(C,id,order,data.productionBatches?.[order?.batchId]);
    if(!value)return [];
    const {operations,...summary}=value;
    return [summary];
  }).sort((a,b)=>b.date.localeCompare(a.date)||a.name.localeCompare(b.name));
}
const plainType=name=>Object.hasOwn(types,String(name).toLowerCase().split('.').at(-1))
  ?types[String(name).toLowerCase().split('.').at(-1)]:null;
const trustedLink=value=>{
  try{
    const url=new URL(value);
    return url.protocol==='https:'&&!url.username&&!url.password&&
      (url.hostname==='drive.google.com'||url.hostname.endsWith('.sharepoint.com'))?url.href:'';
  }catch{return '';}
};
function caption(row,id,rows){
  for(const entry of rows){
    if(entry.title!=='JOB_FILE_PHOTO_NAME_V1'||entry.kind!=='TRIAL'||entry.side!==row.side||entry.machine!==row.machine||entry.createdAt<row.createdAt)continue;
    try{const item=JSON.parse(entry.change);if(item.id===id&&item.name)return text(item.name,120);}catch{}
  }
  return text(row.title);
}
function sideSheet(row){
  try{
    const value=JSON.parse(row.change);
    return {...Object.fromEntries(['receivedDate','gauge','jaw','fixture','preferred','evidence','problem','solution','programRef','programRev'].map(key=>[key,text(value[key],800)])),
      tools:Array.isArray(value.tools)?value.tools.slice(0,8).filter(Array.isArray).map(tool=>tool.slice(0,7).map(cell=>text(cell,100))):[]};
  }catch{return null;}
}
const read=async(root,path)=>(await root.child(path).get()).val();
export async function loadJobFile(root,job){
  const [archive,index]=await Promise.all([
    root.child('jobArchive').orderByChild('jobId').equalTo(job.id).get().then(s=>s.val()),
    read(root,'jobDocIndex/'+job.id)
  ]);
  const entries=Object.entries(archive||{}).filter(([id,r])=>validJobFileKey(id)&&r?.jobId===job.id&&scriptTypes.has(r.kind))
    .sort(([a,x],[b,y])=>(y.createdAt||0)-(x.createdAt||0)||b.localeCompare(a));
  const rows=entries.map(([,r])=>r);
  const sheets=new Map();
  const records=[],files=[];
  for(const [id,row] of entries){
    if(row.title==='JOB_FILE_PHOTO_NAME_V1')continue;
    if(row.title==='JOB_FILE_SIDE_V1'){
      const sheet=sideSheet(row),scope=row.side+'|'+row.machine;
      if(sheet&&!sheets.has(scope))sheets.set(scope,{side:number(row.side),machine:text(row.machine),...sheet});
      continue;
    }
    const name=text(row.fileName,150),type=plainType(name);
    records.push({side:number(row.side),machine:text(row.machine),kind:row.kind,title:text(row.title),caption:caption(row,id,rows),
      program:text(row.programNo),revision:text(row.revision),verified:row.verified===true,notes:text(row.change,1500),
      reason:text(row.reason,800),trial:text(row.trial,1200),quality:text(row.quality,600),
      cycleBefore:number(row.cycleBefore),cycleAfter:number(row.cycleAfter),link:trustedLink(row.link)});
    if(name&&(type||row.kind==='PROGRAM'))files.push({id,source:'archive',kind:row.kind,side:number(row.side),machine:text(row.machine),
      name,caption:caption(row,id,rows),type:type||'program'});
  }
  for(const kind of ports)for(const [id,row] of Object.entries(index?.[kind]||{})){
    if(!validJobFileKey(id)||!row||!Object.hasOwn(types,row.type)||plainType(row.name)!==row.type)continue;
    files.push({id,source:'document',kind,side:Number(/^jf([2-9])_/.exec(id)?.[1]||1),name:text(row.name,150),type:row.type});
  }
  return {...job,sheets:[...sheets.values()],records,files};
}
const mime={jpeg:'image/jpeg',png:'image/png',webp:'image/webp',pdf:'application/pdf',program:'application/octet-stream'};
function matchesBytes(bytes,type){
  if(type==='program')return bytes.length>0;
  if(type==='jpeg')return bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
  if(type==='png')return bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  if(type==='pdf')return bytes.toString('ascii',0,5)==='%PDF-';
  return bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP';
}
export async function loadJobFileBytes(root,job,request){
  if(!validJobFileKey(request?.id))return null;
  let row,encoded,type;
  if(request.source==='archive'){
    row=await read(root,'jobArchive/'+request.id);
    if(row?.jobId!==job.id||!scriptTypes.has(row.kind)||!row.fileName)return null;
    const file=await read(root,'jobArchiveFiles/'+request.id);
    if(file?.name!==row.fileName)return null;
    encoded=file.bytes;type=plainType(file.name)||(row.kind==='PROGRAM'?'program':null);
    row={name:file.name};
  }else if(request.source==='document'&&ports.has(request.kind)){
    const path=[job.id,request.kind,request.id].join('/');
    row=await read(root,'jobDocIndex/'+path);
    if(!row||plainType(row.name)!==row.type)return null;
    encoded=await read(root,'jobDocBytes/'+path);
    type=row.type;
  }
  if(!Object.hasOwn(mime,type)||typeof encoded!=='string'||encoded.length>2800000||!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))return null;
  const bytes=Buffer.from(encoded,'base64');
  if((row.size!=null&&row.size!==bytes.length)||!matchesBytes(bytes,type))return null;
  return {name:text(row.name,150),mime:mime[type],bytes:encoded};
}
