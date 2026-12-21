import {mountShiftComposer,mountShiftInbox,noticeScope} from './shift-notice.mjs?v=voice-handover4';
import {readMachineQueue} from './machine-planning-queue.mjs?v=planning-running-ops10-1';
import {createReportBridge} from './firebase-report-bridge.mjs?v=emergency-pool1';
import {mountOperatorForm} from './operator-form.mjs?v=emergency-pool1';
import {writeMachineStatus,readMachineRoute} from './job-status.mjs?v=planning-running-ops10-1';
import {operatorMonth} from './operator-month.mjs?v=daily-polish1';

const status=document.getElementById('reportStatus');
const save=document.querySelector('#reportForm button[type=submit]');
save.disabled=true;
const ready=globalThis.SRU_V38_RELEASE_APPROVED === true && globalThis.SRU_V38_DAILY_CORRECTION_RELEASE === true;
if(!ready){
  status.textContent='Live release is not enabled. No company records can be written from this copy.';
}else{
  const load=src=>new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src=src;script.onload=resolve;script.onerror=reject;document.head.append(script);
  });
  try {
    for(const file of ['app','auth','database']) await load('https://www.gstatic.com/firebasejs/12.18.0/firebase-'+file+'-compat.js');
    for(const file of ['live/spark-compatible-core.js','access-control.js'])
      await load(new URL('../'+file+(file.includes('spark-compatible-core')?'?v=planning-running-ops10-1':''),import.meta.url).href);
  } catch {
    status.textContent='Firebase login could not load. No records have been sent.';
  }
  const core=globalThis.CNCV37;
  if(!core||!globalThis.CNCAuth)status.textContent='ERP login is not connected.';
  else CNCAuth.requireRole('operator',async ({user,db})=>{
    document.getElementById('globalStatus').textContent='Your assigned jobs and personal reports';
    document.getElementById('appLoading')?.remove();
    const root=db.ref('cncManager');
    const connector={
      get:async p=>(await root.child(p).get()).val(),
      set:(p,data)=>root.child(p).set(data),
      update:data=>root.update(data),
      transact:async (p,update)=>{
        const result=await root.child(p).transaction(update,undefined,false);
        return {committed:result.committed,value:result.snapshot.val()};
      },
      reviewRoot:root
    };
    const bridge=createReportBridge({db:connector,core,sessionUid:user.uid,timestamp:firebase.database.ServerValue.TIMESTAMP,makeId:()=>core.newId('V38R')});
    const logout=document.getElementById('employeeLogout');
    logout.hidden=false; logout.onclick=()=>CNCAuth.logout();
    const month=document.getElementById('myPerformanceMonth'), out=document.getElementById('myPerformanceResult');
    if(month&&out){
      document.getElementById('employeePerformance').hidden=false;
      month.value=core.today().slice(0,7);
      let approved,requests;
      const update=()=>{
        if(approved===undefined||requests===undefined||!month.value)return;
        const x=operatorMonth(month.value,approved,requests,core.reportTotals);
        const rate=x.percent==null?'—':x.percent.toFixed(1)+'%';
        out.textContent='Performance '+rate+' · Approved reports '+x.reports+' · Actual / Target '+x.actual+' / '+x.target+' pcs · Reject '+x.rejected+' pcs · ≤90% reports '+x.needsImprovement+' · Pending '+x.pending+' · Returned '+x.returned;
      };
      const missing=()=>{out.textContent='Unable to load your performance records.';};
      root.child('operatorReportViews/'+user.uid).on('value',s=>{approved=s.val();update();},missing);
      root.child('reportRequests/'+user.uid).on('value',s=>{requests=s.val();update();},missing);
      month.addEventListener('change',update);
    }
    const machineStatus={
      choose:(machine,assignments,exclude)=>readMachineQueue(connector,machine,assignments,Date.now(),exclude),
      read:async(batch,side,machine)=>{
        const {index,authorized}=await readMachineRoute(connector,user.uid,batch,side,machine);
        if(!authorized)throw Error('This Job / Side has no Operator route.');
        if(index<0)return null;
        const row=await connector.get('jobStatusRows/'+batch+'/'+index);
        if(!row||row.stage!=='RUNNING')return row;
        const slot=await connector.get('jobStatusSlots/'+machine);
        return slot?.batch===batch&&slot?.index===index&&slot?.uid===row.uid?row:{...row,stage:'PAUSED'};
      },
      save:entry=>writeMachineStatus({db:connector,uid:user.uid,timestamp:firebase.database.ServerValue.TIMESTAMP},entry)
    };
    const shifts={
      inbox:(host,shift)=>mountShiftInbox({host,shift,fetchVoice:connector.get,subscribe:(path,recv,fail)=>{
        const ref=root.child(path).orderByKey().limitToLast(6),fn=snap=>recv(snap.val());
        ref.on('value',fn,fail);return ()=>ref.off('value',fn);
      }}),
      compose:(host,scopeFor)=>mountShiftComposer({host,role:'operator',scopeFor:()=>noticeScope({role:'operator',...scopeFor()}),
        uid:user.uid,timestamp:firebase.database.ServerValue.TIMESTAMP,makeId:()=>root.child('shiftMachineNotices').push().key,write:connector.update})
    };
    await mountOperatorForm({document,bridge,today:core.today,machineStatus,shifts,watch:(p,cb)=>
      root.child(p).on('value',s=>cb(s.val()),()=>{
        save.disabled=true;status.textContent='Unable to load report updates. Contact your administrator.';
      })});
  }).catch(()=>{save.disabled=true;status.textContent='Login or database connection failed.';});
}
