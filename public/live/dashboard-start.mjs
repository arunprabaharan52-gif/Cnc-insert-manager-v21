import {productionRows,renderProductionFollowUp,followUpChange,todayIST} from './production-follow-up.mjs?v=job-flow1';
import {queueKey,queueSlots,machineOrder} from './machine-planning-queue.mjs?v=planning-running-ops10-1';
import {mountERPAssistant} from './erp-assistant.mjs?v=voice-assistant2';
import {gaugeDcDocument,printGaugeNode} from './gauge-job-register.mjs';
import {renderFinalDashboard} from './dashboard-final-ui.mjs?v=shift-output1';
import {renderApprovedCards} from './approved-report-cards.mjs?v=insert-review-edge1';
import {mountPoImport} from './po-import-ui.mjs';
import {quickAddCompany} from './company-quick-add.mjs';
import {parsePoText} from './po-import.mjs';
import {extractPoPdf} from './po-pdf.mjs';
import {jobDocumentActions,canAttachJobDoc} from './job-documents.mjs?v=job-save-pdf1';
import {archiveActions} from './job-history.mjs?v=job-save-pdf1';
import {showJobFile} from './job-file-ui.mjs?v=job-save-pdf1';
import {saveQualityEntry} from './quality-register.mjs';
import {registerGauge,moveGauges,saveGaugeRequirement,requestGauges,receiveRequestedGauge,matchingGauges,gaugeRequirementState,updateGaugeCustody} from './gauge-office.mjs';
import {createJobMaster,updateJobDetails,repairMachineRoutes,saveJobRouting} from './job-master-live.mjs?v=job-edit-ops10';
import {dashboardData,jobIntakeData} from './dashboard-data.mjs?v=machine-queue1';
import {attachDashboardJobGlance} from './dashboard-job-glance.mjs?v=machine-planning1';
import {jobPlanningRows,planningOverrideKey} from './job-planning.mjs?v=planning-running-ops10-1';
const status=document.querySelector('main > .notice');
const load=src=>new Promise((resolve,reject)=>{
  const script=document.createElement('script');
  script.src=src;script.onload=resolve;script.onerror=reject;document.head.append(script);
});
if(globalThis.SRU_V38_RELEASE_APPROVED === true){
  // Remove sample content before the document accepts any input.
  const showData=globalThis.SRU_V38_DASHBOARD.render;
  try {
    const sdk=file=>load('https://www.gstatic.com/firebasejs/12.18.0/firebase-'+file+'-compat.js');
    await sdk('app');
    await Promise.all([sdk('auth'),sdk('database')]);
    for(const file of ['live/spark-compatible-core.js','access-control.js']) await load(new URL('../'+file+(file.includes('spark-compatible-core')?'?v=planning-running-ops10-1':''),import.meta.url).href);
    await CNCAuth.requireRole('admin',async ({db,user})=>{
      const C=globalThis.CNCV37, root=db.ref('cncManager'), state={};
      const ctx={root,uid:user.uid,now:firebase.database.ServerValue.TIMESTAMP,core:C,makeId:prefix=>C.safeKey(C.newId(prefix))};
      const dashboardJobs=()=>{
        const now=Date.now(),planning=jobPlanningRows(C,state,now);
        return Object.fromEntries(C.MACHINES.map(({code})=>{
          const current=planning.find(row=>row.machine===code&&row.liveRun);
          const next=planning.find(row=>row.machine===code&&row.dashboardNext);
          const queue=planning.filter(row=>row.machine===code&&!row.deferred&&!row.liveRun&&
            !['COMPLETE','QUANTITY RECORDED · VERIFY PENDING'].includes(row.automaticStatus)).map(row=>({
              company:row.companyName,job:row.jobName,side:row.side,status:row.status,minutes:row.totalMinutes
            }));
          return [code,{job:current?.jobName||'',state:current?'RUNNING':'',uncertain:false,next:next?.jobName||'',queue,
            currentSide:current?.side,nextSide:next?.side, minutes:current?.totalMinutes??null, shifts:current?.shifts??null,
            runningFor:current?Math.max(0,Math.floor((now-current.liveRun.startedAt)/60000)):null,
            finishAt:current?.expectedAt??null,remainingQty:current?.remainingQty??null}];
        }));
      };
      const renderProductionDashboard=(container,value)=>{
        renderFinalDashboard(container,value,{saveDailyTarget:value=>root.child('settings/dailyTargets/'+date()).set(value)});
        attachDashboardJobGlance(container,dashboardJobs());
      };
      const planningRow=raw=>{
        const batch=state.productionBatches?.[raw.batchId], operation=batch?.operations?.[raw.routeIndex]??batch?.operations?.[String(raw.routeIndex)];
        if(!batch||batch.active===false||operation?.machine!==raw.machine||Number(operation?.number)!==Number(raw.side))throw Error('Planning Job changed. Refresh and try again.');
        return {key:planningOverrideKey(raw.batchId,raw.routeIndex)};
      };
      const savePlanningOverride=async(raw,value)=>{
        const {key}=planningRow(raw),priority=value.priority==null?null:Number(value.priority),plannedDate=String(value.plannedDate||'');
        if(priority!==null&&![1,2,3].includes(priority))throw Error('Select Auto or Priority 1, 2, 3.');
        if(plannedDate&&!C.validIsoDate(plannedDate))throw Error('Select a valid Planned Date.');
        if(priority===null&&!plannedDate)return root.child('settings/planningOverrides/'+raw.machine+'/'+key).remove();
        return root.child('settings/planningOverrides/'+raw.machine+'/'+key).set({batch:raw.batchId,index:Number(raw.routeIndex),priority:priority??3,plannedDate,...(plannedDate?{plannedFrom:Date.parse(plannedDate+'T00:00:00+05:30')}:{}),adminUid:user.uid,updatedAt:firebase.database.ServerValue.TIMESTAMP});
      };
      const setNextJob=async(raw)=>{
        planningRow(raw);
        const eligible=jobPlanningRows(C,state).find(row=>row.machine===raw.machine&&row.batchId===raw.batchId&&row.routeIndex===raw.routeIndex&&row.eligibleNext);
        if(!eligible)throw Error('Only ready jobs can be set as Next.');
        return root.child('jobNextPlans/'+raw.machine).set({batch:raw.batchId,index:raw.routeIndex,ready:true,adminUid:user.uid,updatedAt:firebase.database.ServerValue.TIMESTAMP});
      };
      const saveMachineQueue=async(machine,items)=>{
        if(!machineOrder.includes(machine)||items.length!==3)throw Error('Select a machine.');
        const order=jobPlanningRows(C,state).filter(row=>row.machine===machine&&!['COMPLETE','QUANTITY RECORDED · VERIFY PENDING'].includes(row.automaticStatus));
        const picked=items.filter(Boolean);
        if(new Set(picked).size!==picked.length)throw Error('Choose a different Job / Side for each slot.');
        for(const key of picked){
          const chosen=order.find(row=>row.planningKey===key);
          if(!chosen)throw Error('A Job no longer belongs to this machine.');
          planningRow(chosen);
        }
        const ref=root.child('settings/planningOverrides/'+machine+'/'+queueKey);
        return picked.length?ref.set({slots:Object.fromEntries(items.map((value,index)=>[index,value]).filter(([,value])=>value)),
          updatedAt:firebase.database.ServerValue.TIMESTAMP,adminUid:user.uid}):ref.remove();
      };
      const clearPlanningOverride=raw=>{
        const {key}=planningRow(raw);
        return root.child('settings/planningOverrides/'+raw.machine+'/'+key).remove();
      };
      let followStoreReady=false;
      const followModel=()=>{
        const planning=jobPlanningRows(C,state);
        return productionRows(C,state,planning);
      };
      const followApi={
        get:()=>({rows:done.has('productionBatches')&&done.has('workOrders')?followModel():null,
          storeReady:followStoreReady,today:date()}),
        render:renderProductionFollowUp,
        save:async (view,action)=>{
          if(!followStoreReady||globalThis.CNCAuth?.currentRole()!=='admin'||firebase.auth().currentUser?.uid!==user.uid)
            throw Error('Active Admin access required.');
          const row=followModel().find(r=>r.id===view.id&&r.revision===view.revision);
          if(!row||(row.record?.version||0)!==(view.record?.version||0))throw Error('This Job changed. Check its latest stage and retry.');
          const next=followUpChange(row,action,user.uid,firebase.database.ServerValue.TIMESTAMP,date());
          const result=await root.child('productionFollowUp/'+row.id+'/'+row.revision)
            .transaction(current=>(current?.version||0)===(row.record?.version||0)?next:undefined,undefined,false);
          if(!result.committed)throw Error('This Job changed. Refresh and retry.');
        }
      };
      globalThis.SRU_V38_DASHBOARD.connect({productionFollowUp:followApi,mountAssistant:(host,actions)=>mountERPAssistant(document,host,{...actions,allowed:()=>globalThis.CNCAuth?.currentRole()==='admin'&&firebase.auth().currentUser?.uid===user.uid,planning:()=>jobPlanningRows(C,state,Date.now())}),renderFinalDashboard:renderProductionDashboard,renderApprovedCards,jobHistory:args=>showJobFile({...args,api:archiveActions(ctx),documents:jobDocumentActions(ctx),uid:user.uid}),jobDocuments:jobDocumentActions(ctx),canAttachJobDoc,addCompany:raw=>quickAddCompany(ctx,raw),parsePoText,extractPoPdf,mountPoImport,saveJob:(raw,files)=>createJobMaster(ctx,raw,files),saveRouting:(id,operations,revision)=>saveJobRouting(ctx,id,operations,revision),
        savePlanningOverride,clearPlanningOverride,setNextJob,saveMachineQueue,getMachineQueue:machine=>queueSlots(state.settings?.planningOverrides?.[machine]?.[queueKey]),
        matchingGauges,gaugeRequirementState,gaugeDcDocument:row=>gaugeDcDocument(document,row),printGaugeDc:row=>printGaugeNode(document,gaugeDcDocument(document,row)),updateGaugeCustody:raw=>updateGaugeCustody(ctx,raw),saveGaugeRequirement:raw=>saveGaugeRequirement(ctx,raw),requestGauges:raw=>requestGauges(ctx,raw),receiveRequestedGauge:raw=>receiveRequestedGauge(ctx,raw),registerGauge:raw=>registerGauge(ctx,raw),moveGauges:raw=>moveGauges(ctx,raw),saveQuality:raw=>saveQualityEntry(ctx,raw),updateJobDetails:(id,raw,revision)=>updateJobDetails(ctx,id,raw,revision)});
      let scheduled=false,jobScheduled=false,machineRepairStarted=false;
      const date=todayIST;
      const paths=['operatorData','publicMaster','inventory','stockLedger','issues','settings','productionBatches','reportSideTotals','workOrders','jobStatusRows','jobStatusSlots','jobNextPlans'];
      paths.push('gauges','gaugeChallans','gaugeRequirements','gaugeRequests','gaugeAudit','gaugeMovements');
      if(globalThis.SRU_V38_RELEASE_PROFILE!=='factory-core')paths.push('qualityRecords');
      const done=new Set();
      root.child('productionFollowUp').on('value',snapshot=>{
        state.productionFollowUp=snapshot.val();followStoreReady=true;
        globalThis.SRU_V38_DASHBOARD.refreshFollowUp();
      },()=>{
        delete state.productionFollowUp;followStoreReady=false;
        globalThis.SRU_V38_DASHBOARD.refreshFollowUp();
      });
      for(const path of ['operatorRotations']){
        root.child(path).on('value',snapshot=>{
          state[path]=snapshot.val();
          if(done.size===paths.length)refreshDashboard();
        },()=>{
          delete state[path];
          if(done.size===paths.length)refreshDashboard();
        });
      }
      function refreshDashboard(){
        if(scheduled)return;scheduled=true;
        requestAnimationFrame(()=>{
          scheduled=false;if(done.size<paths.length)return;
          try{showData(dashboardData(C,state,date(),{compactEdges:true}));status.textContent='உறுதி செய்யப்பட்ட பதிவுகள் · '+date();}
          catch{showData(null);status.textContent='கணக்கைக் காட்ட முடியவில்லை. மாதிரி எண்கள் காட்டப்படவில்லை.';}
        });
      }
      let renderedDay=date();
      const rollDay=()=>{const today=date();if(renderedDay!==today){renderedDay=today;refreshDashboard();}};
      const rearmDay=()=>{
        const midnight=Date.parse(date()+'T00:00:00+05:30')+86400000;
        setTimeout(()=>{rollDay();rearmDay();},Math.max(500,midnight-Date.now()+100));
      };
      rearmDay();
      document.addEventListener('visibilitychange',rollDay);
      root.child('reportRequests').on('value',snapshot=>{
        state.reportRequests=snapshot.val();
        if(done.size===paths.length)showData(dashboardData(C,state,date(),{compactEdges:true}));
      },()=>{
        delete state.reportRequests;
        if(done.size===paths.length)showData(dashboardData(C,state,date(),{compactEdges:true}));
      });
      for(const name of paths){
        root.child(name).on('value',snapshot=>{
          done.add(name);state[name]=snapshot.val();
          if(name==='productionBatches'&&!machineRepairStarted&&!location.hostname.startsWith('sru-erp-v38--')){
            machineRepairStarted=true;
            repairMachineRoutes(ctx).then(result=>{
              if(result.updated)status.textContent='Machine-wise Daily Report இணைப்பு புதுப்பிக்கப்பட்டது · '+result.updated+' Job';
            }).catch(error=>{status.textContent='Machine Job இணைப்பு புதுப்பிக்கவில்லை: '+error.message;});
          }
          if(['publicMaster','workOrders','productionBatches'].includes(name)&&done.has('publicMaster')&&done.has('workOrders')&&!jobScheduled){
            jobScheduled=true;
            requestAnimationFrame(()=>{
              jobScheduled=false;if(done.has('publicMaster')&&done.has('workOrders'))globalThis.SRU_V38_DASHBOARD.renderIntake(jobIntakeData(C,state));
            });
          }
          if(done.size<paths.length)return;
          refreshDashboard();
        },()=>{
          done.delete(name);if(['publicMaster','workOrders','productionBatches'].includes(name))globalThis.SRU_V38_DASHBOARD.renderIntake(null);showData(null);
          status.textContent='Dashboard பதிவுகளைப் படிக்க அனுமதி இல்லை.';
        });
      }
    });
  }catch{
    showData(null);
    status.textContent='Dashboard இணைப்பு தோல்வி. மாதிரி எண்கள் காட்டப்படவில்லை.';
  }
}
