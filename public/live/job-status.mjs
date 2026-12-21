export const speeds=[100,95,85];
export const machines=['CNC-1','CNC-2','CNC-3','CNC-4','CNC-5','VMC-1','VTL-1'];
export const rows=o=>Object.values(o||{}).filter(Boolean);
export function remaining(target,good){
  return Math.max(0,Number(target)-Number(good||0));
}
export function eta({quantity,seconds,setup=0,at,windows=[]}){
  if(!Number.isFinite(at)||!Number.isFinite(seconds)||seconds<=0||quantity<1)return [];
  const sched=[...windows].filter(w=>Number.isFinite(w?.start)&&Number.isFinite(w?.end)&&w.end>w.start).sort((a,b)=>a.start-b.start);
  return speeds.map(rate=>{
    const minutes=Math.ceil(quantity*seconds/60*100/rate)+setup;
    let time=at+minutes*60000;
    if(sched.length){
      let needed=minutes*60000,cursor=at;
      time=null;
      for(const w of sched){
        const start=Math.max(cursor,w.start);
        if(start>=w.end)continue;
        if(w.end-start>=needed){time=start+needed;break;}
        needed-=w.end-start;cursor=w.end;
      }
    }
    return {rate,minutes,time,scheduled:!!sched.length};
  });
}
export function earlierComplete(batch,index){
  const ops=rows(batch.operations), current=ops[index];
  return !!current&&ops.filter(op=>op.number<current.number).every(op=>op.state==='COMPLETE');
}
export function findMachineRoute(batch,side,machine){
  return rows(batch?.operations).findIndex(op=>Number(op.number)===side&&(!machine||op.machine===machine));
}
export async function readMachineRoute(db,uid,batchId,side,machine){
  const [personal,published]=await Promise.all([
    db.get('operatorAssignments/'+uid+'/'+batchId),
    db.get('machineReportBatches/'+batchId)
  ]);
  const publishedIndex=findMachineRoute(published,side,machine);
  if(published?.active===true&&published?.machineDispatch===true&&publishedIndex>=0)return {batch:published,index:publishedIndex,authorized:true};
  return {batch:personal,index:findMachineRoute(personal,side,machine),authorized:personal?.assignedOperatorUid===uid};
}
const inIndia=now=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(now));
export function currentState({batch,index,record,slot}){
  const op=batch.operations?.[index];
  if(op?.state==='COMPLETE')return 'Complete';
  if(!op||batch.hold||!earlierComplete(batch,index))return batch.hold?'On Hold':'Waiting for Previous Side';
  if(record?.stage==='REVIEW')return 'Awaiting Admin Verification';
  if(record?.stage==='RUNNING'&&slot?.batch===batch.batchId&&Number(slot?.index)===Number(index)&&slot?.uid===record.uid)return 'Running';
  if(record)return 'Pending · Paused';
  return 'Pending';
}
export const windowText=new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',hour:'numeric',minute:'2-digit',hour12:true});
export const nextPrompt=({state,estimate,now,hasNext})=>state==='Running'&&estimate?.time!=null&&estimate.time-now<=3600000&&!hasNext;
export function validWindows(value){
  const w=rows(value);
  return w.length<=2&&w.every((a,i)=>Number.isSafeInteger(a.start)&&Number.isSafeInteger(a.end)&&a.end>a.start&&
    (!i||a.start>=w[i-1].end));
}

export async function writeMachineStatus({db,uid,timestamp},{batchId,side,machine,action,good,seconds,setup=0,ifIdleOrSame=false,cycleHint=0}){
  if(!/^[\w-]{1,180}$/.test(batchId)||!Number.isInteger(side)||side<1||side>10)throw Error('Select your assigned Job and Operation.');
  if(!['SELECT','RUN','PAUSE','REVIEW'].includes(action))throw Error('Select a valid machine action.');
  const {batch,index,authorized}=await readMachineRoute(db,uid,batchId,side,machine);
  const op=batch?.operations?.[index];
  const path='jobStatusRows/'+batchId+'/'+index;
  if(!batch?.active||!authorized||batch.batchId!==batchId||batch.dispatchReady||!op||op.number!==side||op.state==='COMPLETE'||!machines.includes(op.machine))
    throw Error('This job or side is not available to you.');
  let prior;
  try{prior=await db.get(path);}catch(e){
    if(/permission.denied/i.test((e.code||'')+' '+(e.message||'')))throw Error('This job is running under another operator or is unavailable.');
    throw e;
  }
  if(!earlierComplete(batch,index))throw Error('The earlier Side must be verified complete first.');
  let slot;
  try{slot=await db.get('jobStatusSlots/'+op.machine);}catch{throw Error('This machine is in use or unavailable. Ask Admin to check its status.');}
  const same=slot?.uid===uid&&slot?.batch===batchId&&slot?.index===index;
  const selecting=action==='SELECT';
  const running=selecting||action==='RUN';
  const sameRoute=slot?.batch===batchId&&slot?.index===index;
  if(selecting&&slot&&!sameRoute&&slot.uid!==uid)throw Error('Another operator is Running a Job on this machine.');
  if(selecting&&same&&prior?.stage==='RUNNING')return prior;
  if(selecting&&!machine)throw Error('Select the exact Machine and Side.');
  if(running&&!sameRoute){
    const plan=await db.get('settings/planningOverrides/'+op.machine+'/'+batchId+'__'+index);
    if(plan?.plannedDate>inIndia(Date.now()))throw Error('Postponed until '+plan.plannedDate+'.');
  }
  if(selecting){
    good=Math.max(prior?.goodDone||0,op.completedQty||0);
    seconds=prior?.seconds||(Number.isSafeInteger(cycleHint)&&cycleHint>0&&cycleHint<=59999?cycleHint:0)||Math.round(60*(op.actualCycleMinutes||op.cycleMinutes||0));
    setup=prior?.setup||Math.ceil(op.setupMinutes||0);
  }
  if(batch.hold&&running)throw Error('This Job is on hold.');
  if(running&&slot&&!same&&!selecting)throw Error('This machine is already running a Job. Pause it first.');
  if(!running&&!same)throw Error('Start or resume this Job before recording a pause or end.');
  if(prior?.stage==='REVIEW')throw Error('This side is waiting for Admin verification.');
  if(!Number.isSafeInteger(good)||good<Math.max(prior?.goodDone||0,op.completedQty||0)||good>batch.targetQty)
    throw Error('Enter cumulative good pieces for this Side: at least the saved count, up to the PO quantity.');
  if(!Number.isInteger(seconds)||seconds<(selecting||!running?0:1)||seconds>59999||!Number.isInteger(setup)||setup<0||setup>1440)
    throw Error('Enter measured cycle time and a valid remaining setup duration.');
  if(action!=='REVIEW'&&good===batch.targetQty)throw Error('PO quantity is reached. Choose Finish Side.');
  if(action==='REVIEW'&&good!==batch.targetQty)throw Error('PO quantity is not reached. Pause this Side instead.');
  const row={index,machine:op.machine,goodDone:good,seconds,setup,
    stage:running?'RUNNING':action==='REVIEW'?'REVIEW':'PAUSED',uid,updatedAt:timestamp,startedAt:prior?.startedAt&&sameRoute?prior.startedAt:timestamp,version:(prior?.version||0)+1};
  const update={[path]:row,['jobStatusSlots/'+op.machine]:running?(machine?{batch:batchId,index,uid,token:crypto.randomUUID(),previous:slot?.token||'-'}:{batch:batchId,index,uid}):null};
  // Selecting another planned Job on the same machine is the operator's
  // physical changeover confirmation. Pause only that operator's prior run;
  // never steal a machine from somebody else.
  if(selecting&&slot&&!sameRoute&&slot.uid===uid&&/^[\w-]{1,180}$/.test(String(slot.batch||''))&&Number.isInteger(Number(slot.index))){
    const oldPath='jobStatusRows/'+slot.batch+'/'+Number(slot.index);
    const old=await db.get(oldPath).catch(()=>null);
    if(old?.uid===uid&&old.stage==='RUNNING')update[oldPath]={...old,stage:'PAUSED',updatedAt:timestamp,version:(old.version||0)+1};
  }
  try{await db.update(update);}
  catch(e){
    if(!/permission.denied/i.test((e.code||'')+' '+(e.message||'')))throw e;
    if(running){
      const active=await Promise.all(machines.map(async m=>{try{return (await db.get('jobStatusSlots/'+m))?.uid===uid?m:null;}catch{return null;}}));
      const other=active.filter(m=>m&&m!==op.machine);
      if(other.length>=2)throw Error('Already Running: '+other.join(', ')+'. உண்மையில் நிறுத்திய Machine-க்கு Pause Side கொடுத்து மீண்டும் முயற்சி செய்யுங்கள்.');
    }
    throw Error('Running பதிவு சேமிக்கவில்லை. இந்த Job / Side நிலை அல்லது பழைய operator assignment-ஐ Admin சரிபார்க்க வேண்டும்.');
  }
  return row;
}


export async function verifyMachineSide({root,core,timestamp},{batchId,index,expectedVersion}){
  const [batchSnap,rowSnap]=await Promise.all([root.child('productionBatches/'+batchId).get(),root.child('jobStatusRows/'+batchId+'/'+index).get()]);
  const batch=batchSnap.val(),record=rowSnap.val(),op=batch?.operations?.[index];
  if(!batch||batch.active===false||batch.hold||!op||op.state==='COMPLETE'||!earlierComplete(batch,index)||
    record?.stage!=='REVIEW'||record.version!==expectedVersion||record.goodDone!==batch.targetQty)
    throw Error('The Side changed since this screen loaded. Refresh and verify it again.');
  const next={...batch,operations:{...batch.operations,[index]:{...op,state:'COMPLETE',completedAt:timestamp}}};
  // Update the Side state only. Daily Report quantities and stock are separate.
  const patch={['operations/'+index]:next.operations[index],updatedAt:timestamp,status:core.productionBatchStatus(next)};
  await root.update(core.batchAssignmentUpdates(next,'',patch));
}
