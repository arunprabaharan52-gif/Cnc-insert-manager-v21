import {scopedJobInsert,isBoxReturn,isEdgeCarry} from './job-insert-scope.mjs?v=continue-edge1';
import {approvalIssueSnapshot,approvedCostSnapshot} from './approved-report-cards.mjs?v=profit-cycle-edge2';
import {previousShiftPath,priorShiftText,priorShiftPerformanceText} from './previous-shift.mjs?v=shift-perf2';
import {fixedCycle} from './operator-quick-entry.mjs';
import {namedPosition,TOOL_POSITIONS,issueSlotKey} from './insert-positions.mjs';
// Connects the approved V38 form to the existing Spark report paths. A
// browser uses the authenticated user's session, never admin credentials.
import {normalizeOperatorReport} from './operator-report.mjs?v=emergency-pool1';
const asRecords = node=>Object.values(node || {}).filter(value=>value && typeof value==='object');
const pathKey=value=>typeof value==='string'&&/^[^.#$\[\]/\x00-\x1f\x7f]{1,180}$/.test(value);
const need=(ok,message)=>{if(!ok) throw new Error(message);};
const profileAt=async (db,uid,role)=>{
  need(pathKey(uid),'Valid signed-in account required.');
  const profile=await db.get('users/'+uid);
  need(profile?.active===true&&profile.role===role,'Account does not have the required access.');
  return {...profile,uid};
};
const LIVE_MOUNT_FIELDS='sku insertName brand grade machine toolPosition reportBatch reportSide quantity status verificationMethod edgesPerInsert usedEdges currentEdgeNumber currentEdgeStartCount expectedPartsPerEdge lifeEvents'.split(' ');
const routeFor=machine=>machine.startsWith('VMC')?'VMC':machine.startsWith('VTL')?'VTL':'CNC';
import {rotationReceiptsFor,machineRotationReceiptsFor} from './scoped-rotation-reports.mjs?v=insert-review-edge1';
export function createReportBridge({db,core,sessionUid,timestamp,makeId,stageSave=null}){
  const overlay=issues=>Promise.all(issues.map(async issue=>
    issue.status==='OPEN'&&issue.verificationMethod==='ADMIN_MANUAL'?
      core.applyOperatorRotations(issue,await db.get('operatorRotations/'+issue.issueId)):issue));
  async function mountHeader(id){
    const tuple=await Promise.all(LIVE_MOUNT_FIELDS.map(k=>db.get('issues/'+id+'/'+k)));
    return {issueId:id,machineSharedMount:true,...Object.fromEntries(LIVE_MOUNT_FIELDS.map((k,i)=>[k,tuple[i]]).filter(([,v])=>v!=null))};
  }
  return {
    overlayIssues:overlay,
    async mountedMachineEdges({batchId,side,machine}){
      need(/^[A-Za-z0-9_-]{1,180}$/.test(batchId)&&Number.isInteger(side)&&side>=1&&side<=10&&/^(CNC-[1-5]|VMC-1|VTL-1)$/.test(machine),'Select Job / Machine / Operation first.');
      const slots=await Promise.all(['',...Object.keys(TOOL_POSITIONS)].map(async pos=>[pos,await db.get('manualIssueSlots/'+issueSlotKey(machine,pos))]));
      const mounts=await Promise.all(slots.filter(([,id])=>pathKey(id)).map(async ([pos,id])=>{
        try{
          const issue=await mountHeader(id);
          if(issue.machine!==machine||(issue.toolPosition||'')!==pos||issue.status!=='OPEN'||issue.reportBatch!==batchId||issue.reportSide!==side)return null;
          return core.applyOperatorRotations(issue,await db.get('operatorRotations/'+id));
        }catch(e){
          if(/permission.denied/i.test([e.code,e.message].join(' ')))return null;
          throw e;
        }
      }));
      return mounts.filter(Boolean);
    },
    async drawingDocument(batchId){
      const match=/^BATCH_([a-f0-9]{64})$/.exec(String(batchId||''));
      if(!match)return null;
      const rows=await db.get('jobDocIndex/'+match[1]+'/drawing');
      const latest=Object.entries(rows||{}).map(([id,row])=>({...row,id})).sort((a,b)=>Number(b.createdAt||0)-Number(a.createdAt||0))[0];
      if(!latest)return null;
      const bytes=await db.get('jobDocBytes/'+match[1]+'/drawing/'+latest.id);
      need(typeof bytes==='string'&&bytes.length>=8,'Drawing file was not found.');
      return {...latest,bytes};
    },
    async previousShiftText({batch,side,machine,date,shift,targetQty,approvedQty}){
      const prior=previousShiftPath(batch,side,machine,date,shift);
      if(!prior)return '';
      try{
        const [quantity, details]=await Promise.all([
          db.get(prior.path), db.get(prior.path.replace(/^shiftMachineTotals\//,'shiftPerformanceV2/')).catch(()=>null)
        ]);
        return priorShiftPerformanceText(prior,quantity,details,{targetQty,approvedQty,operator:true});
      }
      catch{return priorShiftText(prior,null,true);}
    },
    async operatorContext(reportDate,{includeInserts=true}={}){
      const profile=await profileAt(db,sessionUid,'operator');
      let machineRoutesDenied=false;
      const [assigned,previous,rawIssues,insertMaster,machineBatches,publicInventory,ownRequests]=await Promise.all([
        db.get('operatorAssignments/'+sessionUid),
        core.validIsoDate(reportDate)?db.get('operatorReportViews/'+sessionUid+'/'+reportDate):null,
        includeInserts?db.get('operatorData/'+sessionUid+'/issues'):null,
        includeInserts?db.get('publicMaster/inserts'):null,
        db.get('machineReportBatches').catch(e=>{if(/permission.denied/i.test([e.code,e.message].join(' '))){machineRoutesDenied=true;return null;}throw e;}),
        includeInserts?db.get('publicInventory'):null,
        db.get('reportRequests/'+sessionUid)
      ]);
      const eligible=b=>pathKey(b.batchId)&&b.active===true&&!b.dispatchReady;
      const byId=new Map(asRecords(assigned).filter(eligible).map(b=>[b.batchId,b]));
      for(const b of asRecords(machineBatches).filter(eligible)){
        const personal=byId.get(b.batchId);
        byId.set(b.batchId,{...b,personalStatusAccess:personal?.assignedOperatorUid===sessionUid});
      }
      const rows=[...byId.values()];
      const priorBySide=new Map();
      for(const job of core.asArray(previous?.jobs))for(const part of core.asArray(job.parts)){
        const key=job.batchId+'/side'+part.number;
        priorBySide.set(key,(priorBySide.get(key)||0)+Number(job.actual||0));
      }
      const pendingBySide=new Map(), latestCycleBySide=new Map();
      for(const report of asRecords(ownRequests)){
        const provisional=['PENDING','PROCESSING'].includes(report.status);
        const reusableCycle=['PENDING','PROCESSING','PROCESSED'].includes(report.status)&&report.date<reportDate;
        for(const rawJob of core.asArray(report.jobs))for(const part of core.asArray(rawJob.parts)){
          const key=rawJob.batchId+'/side'+part.number;
          if(provisional&&report.date!==reportDate)pendingBySide.set(key,(pendingBySide.get(key)||0)+Math.max(0,Number(rawJob.actual)||0));
          const cycleMachine=String(part.machine||rawJob.machine||'').trim().toUpperCase().replace(/ /g,'-');
          const scope=key+'/'+cycleMachine;
          const cycle=Number(part.cycleMinutes||rawJob.cycleMinutes||0), prior=latestCycleBySide.get(scope);
          if(reusableCycle&&cycleMachine&&cycle>0&&(!prior||String(report.date)>prior.date))latestCycleBySide.set(scope,{date:String(report.date),minutes:cycle});
        }
      }
      const assignments=await Promise.all(rows.map(async batch=>{
        const [totals,baselines]=await Promise.all([db.get('reportSideTotals/'+batch.batchId),db.get('cycleBaselines/'+batch.batchId)]);
        return {...batch,operations:core.asArray(batch.operations).map(o=>{
          const side='side'+o.number, confirmed=Number(totals?.[side]||0);
          const existingCredit=priorBySide.get(batch.batchId+'/'+side)||0;
          const row=baselines?.[side],fixed=row?.machine===o.machine?row:null;
          const approvedQty=Math.max(Number(o.completedQty||0),confirmed);
          const key=batch.batchId+'/'+side, priorCycle=latestCycleBySide.get(key+'/'+o.machine);
          return {...o, approvedQty, fixedCycleSeconds:fixed?.seconds||0,
            fixedCycleEffectiveDate:fixed?.effectiveDate||'', baselineCycle:fixed?.machine===o.machine&&fixed.effectiveDate<=reportDate?fixed.seconds/60:0, baselineEffectiveDate:fixed?.effectiveDate||'', remainingQty:Math.max(0,Number(batch.targetQty)-
            Math.max(Number(o.completedQty||0),confirmed-existingCredit)-(pendingBySide.get(key)||0)),
            lastReportedCycle:priorCycle?.minutes||0,lastReportedCycleDate:priorCycle?.date||''};
        })};
      }));
      const issues=Object.entries(rawIssues||{}).filter(([id,i])=>pathKey(id)&&i?.sku&&(i.status==='OPEN'||(i.status==='CLOSED'&&
          core.validIsoDate(reportDate)&&core.validIsoDate(i.issuedDate)&&core.validIsoDate(i.closedDate)&&
          i.issuedDate<=reportDate&&reportDate<=i.closedDate)))
        .map(([id,i])=>({...i,issueId:id}));
      const available=new Map(asRecords(publicInventory).filter(r=>Number.isSafeInteger(r.available)&&r.available>=0).map(r=>[r.sku,r.available]));
      const catalog=asRecords(insertMaster).filter(r=>r.active===true&&r.rackId&&!String(r.rackId).startsWith('UNASSIGNED'))
        .map(r=>{const {unitValue,...visible}=r;return {...visible,available:available.get(r.sku)??null};});
      return {profile,assignments,issues:await overlay(issues),catalog,machines:core.MACHINES.map(m=>m.code),machineRoutesDenied};
    },
    async requestNewInsert({date,batchId,side,machine,sku,edgeStartCount,toolPosition}){
      const {profile,assignments,issues,catalog}=await this.operatorContext(date);
      const batch=assignments.find(b=>b.batchId===batchId),op=core.asArray(batch?.operations).find(o=>o.number===side&&o.machine===machine);
      need(op,'Select an assigned Job and Side first.');
      const item=catalog.find(i=>i.sku===sku);
      const requested=asRecords(await db.get('issueRequests/'+sessionUid));
      const position=namedPosition(toolPosition);
      need(!toolPosition||position,'Select a valid tool position.');
      const samePosition=r=>r.machine===op.machine&&namedPosition(r.toolPosition)===position;
      const pendingBox=new Set(asRecords(await db.get('returnRequests/'+sessionUid))
        .filter(r=>r.status==='PENDING'&&isBoxReturn(r)&&r.physicalReturnConfirmed===true).map(r=>r.issueId));
      need(!requested.some(r=>samePosition(r)&&r.status==='PENDING'),'This tool position already has a pending Insert request.');
      const requestId=makeId();
      need(!Number.isSafeInteger(item?.available)||item.available>0,'This Insert has no available stock.');
      const exactMaster=asRecords(await db.get('publicMaster/inserts')).find(row=>row.sku===sku);
      const checked=core.validateIssueRequest({requestId,job:batch.jobName,partNo:batch.partNo,machine:op.machine,sku,quantity:1,...(edgeStartCount!=null?{edgeStartCount}:{})},exactMaster,
        {hasOpenIssue:issues.some(r=>r.status==='OPEN'&&samePosition(r)&&!pendingBox.has(r.issueId)),...(Number.isSafeInteger(item?.available)?{available:item.available}:{})});
      need(checked.ok,checked.errors.join(' '));
      await db.set('issueRequests/'+sessionUid+'/'+requestId,{...checked.value,reportBatch:batch.batchId,reportSide:op.number,...(position?{toolPosition:position}:{}),ownerUid:sessionUid,operatorCode:profile.operatorCode,status:'PENDING',requestedAt:timestamp,clientVersion:core.VERSION});
      return {requestId};
    },
    async requestContinueEdge({date,batchId,side,issueId,count,keepMounted}){
      need(keepMounted===true&&pathKey(issueId),'Confirm the same Insert and Edge are still mounted.');
      const {profile,assignments,issues}=await this.operatorContext(date);
      const batch=assignments.find(x=>x.batchId===batchId),op=core.asArray(batch?.operations).find(x=>x.number===side);
      const issue=issues.find(x=>x.issueId===issueId);
      need(op&&issue?.status==='OPEN'&&issue.machine===op.machine&&issue.ownerUid===sessionUid&&issue.quantity===1&&
        issue.verificationMethod==='ADMIN_MANUAL'&&!issue.machineLifeManagedV1&&namedPosition(issue.toolPosition),
        'Select your verified, mounted Insert on the same machine.');
      need(issue.reportBatch&&issue.reportSide&&!scopedJobInsert(issue,batch,op,assignments),'Choose a different Job / Side. The old Insert must have a recorded Job link.');
      const raw=String(count??'').trim(),end=Number(raw),edge=issue.currentEdgeNumber,start=issue.currentEdgeStartCount;
      need(/^\d+$/.test(raw)&&Number.isSafeInteger(end)&&Number.isSafeInteger(start)&&end>=start&&end<=2147483647&&
        Number.isInteger(edge)&&edge>0&&edge<=issue.edgesPerInsert,'Enter the actual machine counter at the Job change.');
      const existing=asRecords(await db.get('returnRequests/'+sessionUid)).filter(r=>r.issueId===issueId);
      const pending=existing.find(r=>r.status==='PENDING');
      if(isEdgeCarry(pending)&&pending.nextBatch===batchId&&pending.nextSide===side&&pending.observedEndCount===end)return {requestId:pending.requestId};
      need(!pending,'This Insert already has a request awaiting Admin verification.');
      const requestId='KEEP_'+makeId();
      need(/^[A-Za-z0-9_-]{1,175}$/.test(requestId),'Invalid Continue Edge record.');
      await db.set('returnRequests/'+sessionUid+'/'+requestId,{requestId,issueId,action:'PART_USED_RETURN',physicalReturnConfirmed:false,
        unusedQty:0,edgesUsed:1,goodParts:0,rejectedParts:0,cuttingMinutes:0,continueEdgeV1:true,expectedEdge:edge,
        expectedStartCount:start,observedEndCount:end,nextBatch:batchId,nextSide:side,sourceBatch:issue.reportBatch,sourceSide:issue.reportSide,
        ownerUid:sessionUid,operatorCode:profile.operatorCode,status:'PENDING',requestedAt:timestamp,clientVersion:core.VERSION});
      return {requestId};
    },
    async requestBoxReturn({date,batchId,side,issueId,physical,observedEndCount,remainingNote}){
      need(physical===true&&pathKey(issueId),'Confirm the insert was removed and placed in a separate box.');
      const {profile,assignments,issues}=await this.operatorContext(date);
      const batch=assignments.find(x=>x.batchId===batchId),op=core.asArray(batch?.operations).find(x=>x.number===side);
      const issue=issues.find(x=>x.issueId===issueId);
      need(op&&issue?.status==='OPEN'&&issue.machine===op.machine&&issue.ownerUid===sessionUid&&issue.quantity===1&&
        issue.verificationMethod==='ADMIN_MANUAL'&&!issue.machineLifeManagedV1,'Select your previous, open Insert on the same machine.');
      need(!scopedJobInsert(issue,batch,op,assignments),'This Insert belongs to the selected Job. Select the new Job before filing a box return.');
      const currentEdge=issue.currentEdgeNumber;
      need(Number.isInteger(currentEdge)&&currentEdge>=1&&currentEdge<=issue.edgesPerInsert,'Insert edge is not verified.');
      const optional=String(observedEndCount??'').trim();
      const end=optional===''?null:Number(optional);
      need(end==null||/^\d+$/.test(optional)&&Number.isSafeInteger(end)&&end>=Number(issue.currentEdgeStartCount||0)&&end<=2147483647,'Check the actual End Count.');
      const existing=asRecords(await db.get('returnRequests/'+sessionUid)).filter(r=>r.issueId===issueId);
      const open=existing.find(r=>r.status==='PENDING');
      if(isBoxReturn(open))return {requestId:open.requestId};
      need(!open,'This Insert already has a return or rotation awaiting Admin approval.');
      const requestId='BOX_'+issueId+'_'+existing.filter(isBoxReturn).length;
      need(/^[A-Za-z0-9_-]{1,180}$/.test(requestId),'Invalid Insert return record.');
      const raw={requestId,issueId,action:'PART_USED_RETURN',physicalReturnConfirmed:true,unusedQty:0,edgesUsed:1,goodParts:0,rejectedParts:0,cuttingMinutes:0};
      const checked=core.validateReturnRequest(raw,issue);need(checked.ok,checked.errors.join(' '));
      const remaining=String(remainingNote??'').trim().slice(0,100);
      await db.set('returnRequests/'+sessionUid+'/'+requestId,{...checked.value,boxReturnV1:true,expectedEdge:currentEdge,
        ...(end==null?{}:{observedEndCount:end}),...(remaining?{remainingNote:remaining}:{}),
        ownerUid:sessionUid,operatorCode:profile.operatorCode,status:'PENDING',requestedAt:timestamp,clientVersion:core.VERSION});
      return {requestId};
    },
    async recordEdgeRotation(raw){
      need(pathKey(raw.issueId),'Select an Insert.');
      const profile=await profileAt(db,sessionUid,'operator');
      need(profile.operatorCode,'An operator code is required.');
      let base;
      try{base=await db.get('issues/'+raw.issueId);}
      catch(e){
        if(!raw.reportScope||!/permission.denied/i.test([e.code,e.message].join(' ')))throw e;
        base=await mountHeader(raw.issueId);
      }
      const issue=core.applyOperatorRotations(base,await db.get('operatorRotations/'+raw.issueId));
      need((issue?.ownerUid===sessionUid||issue?.machineSharedMount===true)&&issue.machineLifeManagedV1!==true&&issue.status==='OPEN'&&issue.verificationMethod==='ADMIN_MANUAL'&&issue.quantity===1,
        'Select the Insert currently mounted on this machine.');
      if(issue.machineSharedMount){
        need(issue.reportBatch===raw.reportScope?.batchId&&issue.reportSide===raw.reportScope?.side&&
          await db.get('manualIssueSlots/'+issueSlotKey(issue.machine,issue.toolPosition))===issue.issueId,'The mounted Insert changed. Refresh Insert Status.');
      }
      const edge=Number(issue.currentEdgeNumber);
      need(raw.expectedEdge===edge,'This edge has already changed. Select Refresh Insert Status.');
      need(!asRecords(await db.get('returnRequests/'+sessionUid)).some(r=>r.issueId===issue.issueId&&r.status==='PENDING'&&(isBoxReturn(r)||isEdgeCarry(r))),
        'This Insert is waiting for Admin to verify Box Return or Continue Edge.');
      need(edge>=1&&edge<issue.edgesPerInsert,'This is the final edge. Contact Admin for return or replacement.');
      const readRequired=k=>{need(String(raw[k]??'').trim()!=='','Enter '+k);return Number(raw[k]);};
      const edgeStartCount=readRequired('edgeStartCount'),edgeEndCount=readRequired('edgeEndCount');
      need(Number.isSafeInteger(edgeStartCount)&&edgeStartCount>=0&&Number.isSafeInteger(edgeEndCount)&&edgeEndCount>edgeStartCount&&edgeEndCount<=2147483647,'Check Start and End Count.');
      need(issue.currentEdgeStartCount==null||edgeStartCount===issue.currentEdgeStartCount,'Start Count changed. Refresh.');
      const total=edgeEndCount-edgeStartCount;
      const rejectedParts=String(raw.rejectedParts??'').trim()===''?null:Number(raw.rejectedParts);
      const cuttingMinutes=String(raw.cuttingMinutes??'').trim()===''?null:Number(raw.cuttingMinutes);
      need(rejectedParts==null||Number.isSafeInteger(rejectedParts)&&rejectedParts>=0&&rejectedParts<=total,'Check Reject Pieces.');
      need(cuttingMinutes==null||Number.isFinite(cuttingMinutes)&&cuttingMinutes>=0&&cuttingMinutes<=1000000,'Check Cutting Time.');
      const edgeChangeReason=String(raw.edgeChangeReason??'').trim().slice(0,200);
      need((rejectedParts==null?total:total-rejectedParts)>=Number(issue.expectedPartsPerEdge||0)||edgeChangeReason,'Enter why the edge was changed early.');
      const event={edgeFrom:edge,edgeStartCount,edgeEndCount,edgeChangeReason,createdAt:timestamp,...(issue.machineSharedMount?{recordedByUid:sessionUid}:{}),...(rejectedParts==null?{}:{goodParts:total-rejectedParts,rejectedParts}),...(cuttingMinutes==null?{}:{cuttingMinutes})};
      let reportLinked=false;
      if(raw.reportScope){
        const {batchId,side,date,machine}=raw.reportScope;
        need(pathKey(batchId)&&core.validIsoDate(date)&&Number.isInteger(side)&&side>=1&&side<=10,'Select the exact Job and Operation to link this Rotation.');
        const key=m=>String(m??'').trim().toUpperCase().replace(/\s*-?\s*(\d+)$/,'-$1');
        if(machine)need(key(issue.machine)===key(machine),'This Insert belongs to a different machine. Refresh Insert Status.');
        // Report linkage is optional for the issue owner. A stale routing
        // projection must never overwrite or block the physical Edge ledger.
        const sameReport=issue.reportBatch==null&&issue.reportSide==null||issue.reportBatch===batchId&&issue.reportSide===side;
        const [assigned,batches]=await Promise.all([
          db.get('operatorAssignments/'+sessionUid+'/'+batchId).catch(()=>null),
          db.get('machineReportBatches').catch(()=>null)
        ]);
        const exact=row=>row?.active===true&&!row.dispatchReady&&row.operations?.[side-1]?.number===side&&row.operations[side-1].machine===issue.machine;
        const published=batches?.[batchId];
        reportLinked=sameReport&&(exact(published)||!published&&exact(assigned));
        if(issue.machineSharedMount)need(reportLinked,'Mounted Insert Job / Side link is not confirmed. Ask Admin to check the machine allocation.');
        if(reportLinked)Object.assign(event,{reportBatch:batchId,reportRoute:side-1,reportDate:date});
      }
      await db.set('operatorRotations/'+raw.issueId+'/'+edge,event);
      return {edge,issue:core.applyOperatorRotations(issue,{[edge]:event}),reportLinked};
    },
    async requestEdgeRotation(raw){
      const {profile,assignments,issues}=await this.operatorContext(raw.date);
      const batch=assignments.find(b=>b.batchId===raw.batchId),op=core.asArray(batch?.operations).find(o=>o.number===raw.side);
      const issue=issues.find(i=>i.issueId===raw.issueId&&i.machineLifeManagedV1!==true&&i.status==='OPEN'&&i.machine===op?.machine);
      need(issue,'இந்த Job மிஷினுக்கு ஓடிக்கொண்டிருக்கும் Insert-ஐ தேர்வு செய்யுங்க.');
      const edge=Number(issue.currentEdgeNumber);
      need(edge>0&&edge<Number(issue.edgesPerInsert),'இந்த Insert-க்கு அடுத்த Edge இல்லை; Admin-ஐ அணுகுங்கள்.');
      need(['goodParts','rejectedParts','cuttingMinutes'].every(k=>String(raw[k]??'').trim()!==''),'Edge எண்ணிக்கையும் Cutting நிமிடமும் தேவை.');
      const previous=asRecords(await db.get('returnRequests/'+sessionUid));
      need(!previous.some(r=>r.issueId===issue.issueId&&r.status==='PENDING'),'இந்த Insert-க்கு ஏற்கெனவே Rotation/Return நிலுவையில் இருக்கு.');
      const requestId=makeId();
      const checked=core.validateReturnRequest({...raw,requestId,action:'INDEX',fromEdge:edge,physicalReturnConfirmed:false,unusedQty:0,edgesUsed:1},issue);
      need(checked.ok,checked.errors.join(' '));
      await db.set('returnRequests/'+sessionUid+'/'+requestId,{...checked.value,ownerUid:sessionUid,operatorCode:profile.operatorCode,status:'PENDING',requestedAt:timestamp,clientVersion:core.VERSION});
      return {requestId,edge};
    },
    async submit(raw){
      const {profile,assignments}=await this.operatorContext(raw.date,{includeInserts:false});
      if(!profile.operatorCode) throw new Error('Admin must assign your operator code.');
      const mapped=assignments.map(batch=>({id:batch.batchId,ownerUid:sessionUid,active:batch.active,sides:core.asArray(batch.operations).map(o=>({
        number:o.number,machine:o.machine,baselineCycle:o.baselineCycle,remainingQty:o.remainingQty
      }))}));
      // The normalizer reads only editable current production lines. Reference
      // data returned by previousShiftText is not a source of write fields.
      const normalized=normalizeOperatorReport({date:raw.date,machinePlan:raw.machinePlan,note:raw.note,jobs:raw.jobs},
        {profile,assignments:mapped,scoreStandard:true});
      const jobs=normalized.jobs.map((entry,i)=>{
        const input=raw.jobs[i], batch=assignments.find(x=>x.batchId===entry.jobId);
        const operation=core.asArray(batch.operations).find(x=>x.number===entry.side&&
          (x.machine===entry.machine||entry.emergency===true&&x.machine===entry.plannedMachine));
        need(operation,'Selected Side is not allocated to this Machine. Refresh and select the Job again.');
        const rpm=Number(operation.actualRpm||operation.rpm)||0;
        return {
          number:i+1,batchId:batch.batchId,name:batch.jobName,partNo:batch.partNo,workMachine:entry.machine,
          inTime:input.inTime,inPeriod:input.inPeriod,outTime:input.outTime,outPeriod:input.outPeriod,
          entryClosed:entry.entryClosed,recordedBreakMinutes:entry.breakMinutes,setupMinutes:entry.setupMinutes,scrapMinutes:entry.scrapMinutes,scrapReason:entry.scrapReason,
          actual:entry.produced,good:entry.good,rejected:entry.rejected,cycleMinutes:entry.actualCycle,coolantCount:0,oilCount:0,
          downtimeMinutes:entry.downtimeMinutes,downtimeReason:entry.downtimeMinutes?entry.downtimeReason:'',cycleObservedV1:true,standardGoodScoreV2:true,targetPolicyV3:true,netRunScoreV1:true,jobPlanMinutes:entry.jobPlanMinutes,timeGapReason:entry.timeGapReason,setupDelayReason:entry.setupDelayReason,
          performanceReason:input.performanceReason||'',correctiveAction:input.correctiveAction||'',
          exceptionNotesV1:true,
          // Daily Report keeps the legacy four process-route flags for old
          // reports/rules. The exact 1–10 operation is stored in parts[0].number.
          side1Route:routeFor(entry.machine),
          parts:[{number:entry.side,partNo:batch.partNo,machine:entry.machine,side:'SIDE-'+entry.side,cycleMinutes:entry.actualCycle,estimatedCycleMinutes:entry.baselineCycle,rpm,
            ...(entry.emergency?{emergency:true,plannedMachine:entry.plannedMachine,emergencyReason:entry.emergencyReason}: {})}],
          insertUsed:Boolean(input.insertUsages?.length),insertUsages:Array.isArray(input.insertUsages)?input.insertUsages:[]
        };
      });
      const base={date:normalized.date,operatorCode:profile.operatorCode,machine:jobs[0].workMachine,shift:profile.shift,dailySalary:profile.dailySalary||0,note:normalized.notes};
      const production=jobs.map(j=>({...j,insertUsed:false,insertUsages:[]}));
      let checked=core.validateDailyReport({...base,jobs:production});
      need(checked.ok,checked.errors.join(' '));
      // Lifetime counter history is stored by recordEdgeRotation, never
      // reconciled against shift production. Attach only the verified-shape
      // per-report portions. Defer a whole disputed physical Insert group,
      // never trim or relabel a piece count to make it pass.
      const unlinkedInsertGroups=[];
      for(const [idx,job] of jobs.entries()){
        const groups=new Map();
        for(const link of job.insertUsages){
          const id=link?.issueId||'';
          if(!groups.has(id))groups.set(id,[]);
          groups.get(id).push(link);
        }
        for(const group of groups.values()){
          const prior=production[idx], inserts=[...prior.insertUsages,...group];
          production[idx]={...prior,insertUsed:true,insertUsages:inserts};
          const candidate=core.validateDailyReport({...base,jobs:production});
          if(candidate.ok)checked=candidate;
          else{
            production[idx]=prior;
            unlinkedInsertGroups.push('Job '+(idx+1)+' · Slot '+group.map(x=>x?.slot||'?').join('/'));
          }
        }
      }
      const requestId=raw.requestId;
      need(pathKey(requestId)&&(stageSave!==null?typeof stageSave==='function':typeof db.transact==='function'),'A verified report transaction is required.');
      const path='reportRequests/'+sessionUid+'/'+normalized.date;
      const writing={...checked.value,requestId,ownerUid:sessionUid,operatorName:profile.displayName||'',status:'PENDING',requestedAt:timestamp};
      const comparable=x=>JSON.stringify({machine:x.machine,shift:x.shift,note:x.note,jobs:core.asArray(x.jobs).map(j=>({
        batchId:j.batchId,workMachine:j.workMachine,inTime:j.inTime,outTime:j.outTime,inPeriod:j.inPeriod,outPeriod:j.outPeriod,
        good:j.good,rejected:j.rejected,actual:j.actual,cycleMinutes:j.cycleMinutes,parts:core.asArray(j.parts).map(p=>p.number),
        recordedBreakMinutes:j.recordedBreakMinutes,setupMinutes:j.setupMinutes,downtimeMinutes:j.downtimeMinutes,
        insertUsages:core.asArray(j.insertUsages)
      }))});
      const previous=await db.get(path);
      const same=current=>current?.requestId===requestId&&comparable(current)===comparable(writing);
      let stored=previous;
      if(!same(previous)){
        need(!previous||previous.status==='REJECTED','A Daily Report already exists for this shift.');
        if(stageSave!==null){
          // The isolated harness supplies an atomic Save boundary. Failure never
          // switches to the legacy transaction or fabricates a success receipt.
          await stageSave({writing, draft:raw});
          stored=await db.get(path);
          need(same(stored),'The test database did not confirm this exact Daily Report.');
        }else{
          const outcome=await db.transact(path,current=>{
            if(current&&current.status!=='REJECTED')return undefined;
            return writing;
          });
          stored=outcome.value;
          need(outcome.committed||same(stored),'The Daily Report changed. Refresh before trying again.');
        }
      }
      need(stored?.requestId===requestId,'No saved Daily Report was confirmed.');
      return {requestId,date:normalized.date,status:stored.status,report:stored,unlinkedInsertGroups,currentShift:{
        date:normalized.date,shift:profile.shift,operatorName:profile.displayName||profile.operatorCode,
        jobs:normalized.jobs.map((entry,i)=>{
          const b=assignments.find(x=>x.batchId===entry.jobId), op=core.asArray(b.operations).find(x=>x.number===entry.side&&x.machine===entry.machine);
          return {machine:entry.machine,name:b.jobName,company:b.companyName,po:b.poNumber||'',drawing:b.drawingNo||'',
            side:entry.side,netSeconds:entry.targetMinutes*60,actualRunSeconds:Math.max(0,entry.runMinutes-entry.downtimeMinutes)*60,
            standardSeconds:fixedCycle(op,normalized.date)||null,actualSeconds:entry.actualCycleSeconds,good:entry.good,rejected:entry.rejected};
        })
      }};
    },
    // Read existing evidence under the signed-in operator only. No stock, report or rule writes.
    async ownReportEdges(reports){
      const valid=reports.filter(r=>r?.ownerUid===sessionUid&&core.validIsoDate(r.date));
      if(!valid.length)return reports;
      const raw=await db.get('operatorData/'+sessionUid+'/issues');
      const eligible=Object.entries(raw||{}).filter(([id,i])=>pathKey(id)&&i?.ownerUid===sessionUid&&
        i.verificationMethod==='ADMIN_MANUAL'&&i.quantity===1&&i.status!=='VOID'&&valid.some(r=>
          (!i.issuedDate||i.issuedDate<=r.date)&&(!i.closedDate||r.date<=i.closedDate)&&
          core.asArray(r.jobs).some(j=>j.workMachine===i.machine)));
      const results=await Promise.all(eligible.map(async ([id,i])=>{
        try{return {id,i,events:await db.get('operatorRotations/'+id)};}
        catch{return {id,i,failed:true};}
      }));
      const issues=Object.fromEntries(eligible), rotations=Object.fromEntries(results.filter(x=>!x.failed).map(x=>[x.id,x.events]));
      return reports.map(r=>!valid.includes(r)?r:{...r,
        operatorEdgeReadPartial:results.some(x=>x.failed&&(!x.i.issuedDate||x.i.issuedDate<=r.date)&&
          (!x.i.closedDate||r.date<=x.i.closedDate)&&core.asArray(r.jobs).some(j=>j.workMachine===x.i.machine)),
        jobs:core.asArray(r.jobs).map(job=>{
          const saved=core.asArray(job.rotationReceipts);
          const receipts=saved.length?saved:rotationReceiptsFor(core,job,r,issues,rotations);
          const refs=new Map(core.asArray(job.insertUsages).map(u=>[u.issueId,u.sku]));
          for(const receipt of receipts)if(!refs.has(receipt.issueId))refs.set(receipt.issueId,null);
          const labels=Object.fromEntries([...refs].flatMap(([id,sku])=>{
            const i=raw?.[id];return i?.ownerUid===sessionUid&&i.machine===job.workMachine&&(!sku||i.sku===sku)?
              [[id,{name:String(i.insertName||i.sku).slice(0,120),brand:String(i.brand||'').slice(0,80),
                grade:String(i.grade||'').slice(0,80),position:String(i.toolPosition||'').slice(0,40),
                edgesPerInsert:i.edgesPerInsert}]]:[];
          }));
          return {...job,operatorInsertLabels:labels,rotationReceipts:receipts,machineRotations:machineRotationReceiptsFor(core,job,r,issues,rotations,receipts)};
        })});

    },
    async ownHistory(){
      await profileAt(db,sessionUid,'operator');
      return await db.get('operatorReportViews/'+sessionUid);
    },
    async pending(){
      await profileAt(db,sessionUid,'admin');
      const rows=await db.get('reportRequests');
      return Object.entries(rows||{}).flatMap(([uid,dates])=>Object.entries(dates||{}).flatMap(([date,value])=>
        value?.status==='PENDING'?[{uid,date,requestId:value.requestId}]:[]));
    },
    async review({uid,date,requestId,action,reason,reviewNote}){
      await profileAt(db,sessionUid,'admin');
      let evidence;
      const captureRotations=async(job,report)=>{
        evidence??=(async()=>{
          const reportMachines=new Set(core.asArray(report.jobs).map(j=>j.workMachine));
          const raw=await db.get('issues');
          const candidates=Object.entries(raw||{}).filter(([,issue])=>issue?.verificationMethod==='ADMIN_MANUAL'&&reportMachines.has(issue.machine)&&
            (!issue.issuedDate||issue.issuedDate<=date)&&(!issue.closedDate||issue.closedDate>=date));
          const pairs=await Promise.all(candidates.map(async([id])=>[id,await db.get('operatorRotations/'+id)]));
          return {issues:Object.fromEntries(candidates),rotations:Object.fromEntries(pairs)};
        })();
        const {issues,rotations}=await evidence;
        return rotationReceiptsFor(core,job,report,issues,rotations);
      };
      await core.submitReportReview(db.reviewRoot,{uid,date,requestId,reviewer:sessionUid,action,reason,reviewNote,timestamp,captureIssue:approvalIssueSnapshot,captureRotations,
        costSummary:(job,machine)=>approvedCostSnapshot(core,job,machine)});
    }
  };
}
