import {rotationReceiptsFor,machineRotationReceiptsFor} from './scoped-rotation-reports.mjs?v=insert-review-edge1';
import {finalDashboardData} from './dashboard-final-data.mjs?v=shift-output1';
import {approvedCardModel,approvedJobCardFigures,recoverApprovedInsertUsage,recoverApprovedEdgeSnapshot} from './approved-report-cards.mjs?v=linked-edge1';
import {approvedMachineMargin,approvedProductionSummary,machineMarginLabel} from './approved-machine-margin.mjs?v=profit-cycle-edge2';
import {jobPlanningRows} from './job-planning.mjs?v=machine-queue1';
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
      const key=JSON.stringify([machine,reason||'à®ªà®¤à®¿à®µà¯ à®‡à®²à¯à®²à¯ˆ']);
      const item=downtime.get(key)||{machine,reason:reason||'à®ªà®¤à®¿à®µà¯ à®‡à®²à¯à®²à¯ˆ',minutes:0,count:0,action:''};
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
    const batch=C.normalizeProductionBatch(raw), totals=data.reportSideTotals?.[batch.bmyó}m¢G§²ÚîÆ­yÖÇs°¢6öç7B6†–gDFWF–ÃÖFö7VÖVçBæ7&VFTVÆVÖVçB‚vF—br“°¢6†–gDFWF–Âç7G–ÆRçv†—FU76SÒw&RÖÆ–æRs°¢6†–gDFWF–Ç2æ†–FFVã×G'VS°¢6†–gDFWF–Ç2æVæB‡6†–gEFövvÆRÇ6†–gDFWF–Â“²6†–gEF÷FÇ2ægFW"‡6†–gDFWF–Ç2“°¢6öç7B6Æö6´f–VÆG3Ö6&CÓç°¢6öç7BcÖ&–Óç2†6&BÂu¶&–ÖÆ&VÃÒ"r¶&–²r%Òr’çfÇVS°¢&WGW&â¶–åF–ÖS§b‚t–âF–ÖRr’Æ–åW&–öC§b‚t–âW&–öBr’Æ÷WEF–ÖS§b‚t÷WBF–ÖRr’Æ÷WEW&–öC§b‚t÷WBW&–öBr’À¢'&V´Ö–çWFW3¦f–VÆB†6&BÂt'&V²Ö–çWFW2r’çfÇVRÇ6WGWÖ–çWFW3¦f–VÆB†6&BÂu6WGWÖ–çWFW2r’çfÇVRÇ67&Ö–çWFW3§2†6&BÂu¶FF×67&ÖÖ–çWFW5Òr’çfÇVWÓ°¢Ó°¢6öç7B†ÓÖÖ–çWFW3ÓäÖF‚æfÆö÷"†Ö–çWFW2óc’²v‚rµ7G&–ær†Ö–çWFW2Sc’çE7F'Bƒ"Âsr’²vÒs°¢gVæ7F–öâæ÷&ÖÆ—¦T7–6ÆTf–VÆB†VÂ—°¢6öç7B6V6öæG3×'6T7–6ÆU6V6öæG2†VÂçfÇVR“°¢–b„çVÖ&W"æ—4f–æ—FR‡6V6öæG2’–VÂçfÇVSÖ7–6ÆT–çWB‡6V6öæG2“°¢Ğ¢gVæ7F–öâ&Vg&W6…F–Ö–ær‚—°¢6öç7B&÷w3ÕµÓ°¢ÆWBF&vWCÓÂ&öGV6VCÓÂ6ö×&&ÆSÓ°¢f÷"†6öç7B6&Böb6†VF—F÷'2Âs§66÷Râ6V7F–öâr’—°¢–b†6&Bæ†–FFVâ–6öçF–çVS°¢6öç7B#ÖÆÆ÷vVBæf–æB‡ƒÓç‚æ&F6„–CÓÓÖf–VÆB†6&BÂt¦ö"òG&v–ærr’çfÇVR“°¢6öç7B÷Ö6&Bç6VÆV7FVD÷W&F–öãòâ‚—ÇÇfÇVW2†#òæ÷W&F–öç2’æf–æB†óÓæòæçVÖ&W#ÓÓÔçVÖ&W"†f–VÆB†6&BÂtÖ6†–æRò6–FRr’çfÇVR’“°¢6öç7B6VÆÇ3×6†6&BÂrç7VÖÖ'’×7G&—"r“°¢f÷"†6öç7B6VÆÂöb6VÆÇ2–6VÆÂçFW‡D6öçFVçCÒ~(	Bs°¢6öç7Bf÷&×VÆ×2†6&BÂu¶FF×F&vWBÖf÷&×VÆÒr“°¢–b‚÷—¶FVÆWFR6&BæFF6WBçW&f÷&Öæ6UW&6VçC¶–b†f÷&×VÆ–f÷&×VÆçFW‡D6öçFVçCÒuF&vWB
é^
ê>
é^
øŞ
é^
ø¢¦ö"ò6–FR
êN
ø~
ë
øŞ
ë^
ø
é®
øn
êş
øŞ
êN
êN
ø
êî
øÒ
é^
ëî
ê>
øŞ
ê®
ëş
é^
øŞ
é^
ê®
øŞ
ê®
éş
ø
êî
øÒâs¶6&BçWFFTFVÆ•FööÇ3òâ‡·Ò“¶6öçF–çVS·Ğ¢6öç7B6Æö6³Ö6Æö6´f–VÆG2†6&B“°¢G'—°¢6öç7BF–Ö–æsÖVçG'”Ö–çWFW2†6Æö6²“°¢6öç7B7F÷VCÔçVÖ&W"‡2†6&BÂu¶FF×7F÷ÖÖ–çWFW5Òr’çfÇVR—ÇÃ°¢6öç7B7GVÄf–VÆCÖf–VÆB†6&BÂt7GVÂ7–6ÆR†Ö–ã§6V2’r’Â†–çCÖ7GVÄf–VÆBç&VçDVÆVÖVçBçVW'•6VÆV7F÷"‚w6ÖÆÂr“°¢6öç7B7–6ÆU6V6öæG3×'6T7–6ÆU6V6öæG2†7GVÄf–VÆBçfÇVR’Â7–6ÆSÖ7–6ÆU6V6öæG2óc°¢6öç7B7FæF&CÖf—†VD7–6ÆR†÷ÆFFRçfÇVR“°¢6öç7B&VfW&Væ6S×7FæF&GÇÂ†7–6ÆU6V6öæG3ãö7–6ÆU6V6öæG3£“°¢7GVÄf–VÆBç6WDGG&–'WFR‚v&–Ö–çfÆ–BrÅ7G&–ær‚7GVÄf–VÆBçfÇVRçG&–Ò‚’bbçVÖ&W"æ—4f–æ—FR†7–6ÆU6V6öæG2’’“°¢6öç7BæWDÖ–çWFW3×F–Ö–ærçF&vWE'Vã°¢6öç7B&÷uF&vWC×F&vWDf÷%7FæF&B†æWDÖ–çWFW2£cÇ&VfW&Væ6R“°¢–b†f÷&×VÆ–f÷&×VÆçFW‡D6öçFVçC×&VfW&Væ6Sãğ¢uF&vWB
é^
ê>
é^
øŞ
é^
ø¢r·F–Ö–æræVÆ6VB²rÖ–â(‰"'&V²r·F–Ö–ærçF&vWD'&V²²‡F–Ö–ærç&V6÷&FVD'&V³ãcòrƒcÖ–â6’s¢rr’°¢r(‰"6WGWr·F–Ö–ærç6WGW²r(‰"67&r·F–Ö–ærçF&vWE67&²‡F–Ö–ærç67&ãSòrƒRÖ–â6’s¢rr’°¢rÒF&vWBF–ÖRr¶æWDÖ–çWFW2²rÖ–â;r7–6ÆRr¶7–6ÆT–çWB‡&VfW&Væ6R’²‡7FæF&Còr…7FæF&B’s¢r„W7F–ÖFR’r’²rÒr·&÷uF&vWB²r72âÖ6†–æR7F÷F&vWBŞ
ë.
øÒ
é^
ëN
ëş
é^
øŞ
é^
ê®
øŞ
ê®
éş
ëî
êN
øâs ¢uF&vWB
é^
ê>
é^
øŞ
é^
ø¢7–6ÆRF–ÖR
ê®
êN
ëş
ë^
ø
é®
øn
êş
øŞ
êN
êN
ø
êî
øÒWFòF&vWB
é^
ê>
é^
øŞ
é^
ëş
éş
ê®
øŞ
ê®
éş
ø
êî
øÒâs°¢–b‡&÷uF&vWCÓÓÖçVÆÂ–6VÆÇ5³ÒçFW‡D6öçFVçCÒtVçFW"7–6ÆRF–ÖRs°¢6öç7BÆãÔçVÖ&W"‡2†6&BÂu¶FF×ÆâÖÖ–çWFW5Òr’çfÇVR—ÇÇF–Ö–æræVÆ6VB×F–Ö–ærç&V6÷&FVD'&V³°¢6öç7BvÔÖF‚æÖ‚ƒÇÆâÒ‡F–Ö–æræVÆ6VB×F–Ö–ærç&V6÷&FVD'&V²’“°¢6öç7Bæ÷F–6S×2†6&BÂu¶FF×F–ÖR×VW7F–öåÒr“°¢6öç7BVW7F–öç3ÕµÓ°¢–b†vã—VW7F–öç2çW6‚‚~
êN
ëş
éş
øŞ
éò
ê
ø~
ë
êN
øŞ
êN
ëş
ë.
ëş
ë
ø
ê
øŞ
êN
ør¶v²r
ê
ëş
êî
ëş
éş
êî
øÒ
é^
ø
ë
ø
ë^
øâ
èş
ê
øÓòr“°¢–b‡7F÷VCã—VW7F–öç2çW6‚‚t¦ö"
é>
éş
øŞ
éş
êN
øŞ
êN
ëş
ê
øÒ
ê®
ø¾
êN
ør·7F÷VB²r
ê
ëş
êî
ëş
éş
êî
øÒ
êî
ëş
ë~
ëş
ê
øÒ
èş
ê
øÒ
ê
ëş
ê
øŞ
ë
êN
øòr“°¢–b‡F–Ö–ærç6WGWã“—VW7F–öç2çW6‚‚u6WGW“
ê
ëş
êî
ëş
éş
êN
øŞ
êN
ø
é^
øŞ
é^
ø
êî
ø~
ë.
øÒâ
èş
ê
øÓòr“°¢ ¢–b‡F–Ö–ærç67&ãR—VW7F–öç2çW6‚‚u67&†æFÆ–ærR
ê
ëş
êî
ëş
éş
êN
øŞ
êN
ø
é^
øŞ
é^
ø
êî
ø~
ë.
øÒâ
èş
ê
øÓòr“°¢æ÷F–6RçFW‡D6öçFVçC×VW7F–öç2æÆVæwFƒ÷VW7F–öç2æ¦ö–â‚rr’²r÷W&F÷"6fR
êN
éş
ø
é^
øŞ
é^
ê®
øŞ
ê®
éş
ëî
êN
ø²FÖ–â&Wf–WrŞ
ë.
øÒ
é^
ëî
ë
ê>
êî
øÒ
ê®
êN
ëş
ë^
ø
é®
øn
êş
øŞ
êş
ê®
øŞ
ê®
éş
ø
êî
øÒâs¢rs°¢–b††–çB–†–çBçFW‡D6öçFVçCÖ7–6ÆU6V6öæG3ãò‚~
ê®
êN
ëş
êş
ø
êî
øÒ7–6ÆS¢r´ÖF‚æfÆö÷"†7–6ÆU6V6öæG2óc’²r
ê
ëş
êî
ëş
éş
êî
øÒr²†7–6ÆU6V6öæG2Sc’²r
ë^
ëş
ê
ëî
éş
ëò+r
èş
ë
øŞ
ë
ëò
è~
ë
é^
øŞ
é^
ø
êî
øÒ
ê
ø~
ë
êî
øÒ
è
éş
øŞ
ê®
éòâr“ ¢5”4ÄUô”åUEô„TÅ²r
èş
ë
øŞ
ë
ëò
è~
ë
é^
øŞ
é^
ø
êî
øÒ
ê
ø~
ë
êî
ø
êî
øÒ
é®
ø~
ë
øŞ
êN
øŞ
êN
ø
è^
ë>
é^
øŞ
é^
ë^
ø
êî
øÒâs°¢6öç7B&s×2†6&BÂu¶&–ÖÆ&VÃÒ%&öGV6VBVçF—G’%Òr’çfÇVS°¢6öç7B7GVÃ×&sÓÓÒrsöçVÆÃ¤çVÖ&W"‡&r“°¢6öç7B&V¦V7EfÇVSÔçVÖ&W"‡2†6&BÂu¶&–ÖÆ&VÃÒ%&V¦V7BVçF—G’%Òr’çfÇVR“°¢6öç7BÆ÷t÷WGWCÔçVÖ&W"æ—56fT–çFVvW"†7GVÂ’bf7GVÃãÓb`¢çVÖ&W"æ—56fT–çFVvW"‡&V¦V7EfÇVR’bg&V¦V7EfÇVSãÓbg&V¦V7EfÇVSÃÖ7GVÂbg&÷uF&vWCãbf7GVÂ×&V¦V7EfÇVSÇ&÷uF&vWC°¢6öç7BFöÆW&æ6S×7FæF&Cãbf7–6ÆSãövÆö&ÅF†—2ä4ä5c3sòæ7–6ÆUW&f÷&Öæ6Sòâ‡7FæF&BócÆ7–6ÆR“òç7FGW3¦çVÆÃ°¢6öç7B7–6ÆTFVÆ“×FöÆW&æ6SÓÓÒutD4‚wÇÇFöÆW&æ6SÓÓÒt”Õ$õdTÔTåB$UT•$TBs°¢6öç7BfÆw3×·&V6öã§7F÷VCãÇÆÆ÷t÷WGWGÇÆ7–6ÆTFVÆ’Æ'&V¶F÷vã§7F÷VCãÇ6†÷'FvS¦Æ÷t÷WGWBÆ7–6ÆS¦7–6ÆTFVÆ’À¢F–ÖTv¦vãÇ6WGW§F–Ö–ærç6WGWã“Ç67&§F–Ö–ærç67&ãWÓ°¢6&BçWFFTFVÆ•FööÇ3òâ‡²ââæfÆw2Æ7F–öã¤ö&¦V7BçfÇVW2†fÆw2’ç6öÖR„&ööÆVâ—Ò“°¢6VÆÇ5³ÒçFW‡D6öçFVçCÖ†Ò„ÖF‚æÖ‚ƒÇF–Ö–ærç'Vâ×7F÷VB’“°¢–b„çVÖ&W"æ—4f–æ—FR‡&÷uF&vWB’—·F&vWB³×&÷uF&vWC¶6VÆÇ5³ÒçFW‡D6öçFVçC×&÷uF&vWB²r72s·Ğ¢–b†7GVÂÖçVÆÂbdçVÖ&W"æ—56fT–çFVvW"†7GVÂ’bf7GVÃãÓ—°¢&öGV6VB³Ö7GVÃ¶6VÆÇ5³%ÒçFW‡D6öçFVçCÖ7GVÂ²r72s°¢–b‡&÷uF&vWCã—°¢6öç7B&V¦V7E&s×2†6&BÂu¶&–ÖÆ&VÃÒ%&V¦V7BVçF—G’%Òr’çfÇVS°¢6öç7B&V£ÔçVÖ&W"‡&V¦V7E&r“°¢–b„çVÖ&W"æ—4–çFVvW"‡&V¢’bg&V£ãÓbg&V£ÃÖ7GVÂ—¶6öç7BW&6VçCÒ†7GVÂ×&V¢’÷&÷uF&vWB£¶6ö×&&ÆR³Ö7GVÂ×&V£¶6VÆÇ5³5ÒçFW‡D6öçFVçC×W&6VçBçFôf—†VBƒ’²rRs¶6&BæFF6WBçW&f÷&Öæ6UW&6VçCÕ7G&–ær‡W&6VçB“·Ğ¢ÖVÇ6R6VÆÇ5³5ÒçFW‡D6öçFVçC×&÷uF&vWCÓÓÖçVÆÃò~(	Bs¢tæò6ö×&&ÆRF&vWBs°¢Ğ¢&÷w2çW6‚‡²ââæ6Æö6²ÆÖ6†–æS¦÷æÖ6†–æRÆF÷vçF–ÖTÖ–çWFW3§7F÷VGÒ“°¢Ö6F6‡¶FVÆWFR6&BæFF6WBçW&f÷&Öæ6UW&6VçC¶6&BçWFFTFVÆ•FööÇ3òâ‡·Ò“·Ğ¢Ğ¢6öç7BÆÃÖÖ6†–æU6†–gDÖ–çWFW2‡&÷w2Ç&öf–ÆRç6†–gB“°¢6öç7B6VÆÇ3×6‡6†–gEF÷FÇ2Âv"r“°¢6VÆÇ5³ÒçFW‡D6öçFVçC×&öf–ÆRç6†–gC°¢6VÆÇ5³ÒçFW‡D6öçFVçCÖÆÂæÖ‡&÷sÓæÖ6†–æTÆ&VÂ‡&÷ræÖ6†–æR’’æ¦ö–â‚r²r—ÇÂ~(	Bs°¢6VÆÇ5³%ÒçFW‡D6öçFVçC×F&vWC÷F&vWBçFôf—†VBƒ“¢~(	Bs°¢6VÆÇ5³5ÒçFW‡D6öçFVçC×&÷w2æÆVæwFƒõ7G&–ær‡&öGV6VB“¢~(	Bs°¢6VÆÇ5³EÒçFW‡D6öçFVçC×F&vWCò†6ö×&&ÆR÷F&vWB£’çFôf—†VBƒ’²rRs¢tæòF&vWBs°¢6†–gDFWF–Ç2æ†–FFVãÒÆÂæÆVæwFƒ°¢6†–gDFWF–ÂçFW‡D6öçFVçCÖÆÂæÖ‡#Óç"æ÷fW&ÆöÖ6†–æTÆ&VÂ‡"æÖ6†–æR’²r+r¦ö"F–ÖW2÷fW&Æâs ¢Ö6†–æTÆ&VÂ‡"æÖ6†–æR’²r+rr·"æ¦ö$6÷VçB²r¦ö"+r'Vâr¶†Ò‡"ç'VäÖ–çWFW2’°¢r+rF÷vçF–ÖRr¶†Ò‡"æF÷vçF–ÖTÖ–çWFW2’²r+r6WGWr¶†Ò‡"ç6WGWÖ–çWFW2’²r+r&V6÷&FVB'&V²r¶†Ò‡"æ'&V´Ö–çWFW2’²r+r¦ö"vr¶†Ò‡"ævÖ–çWFW2’’æ¦ö–â‚uÆâr“°¢Ğ¢gVæ7F–öâ6öæf–wW&R†6&BÆ–æFW‚—°¢ÆWB6†&VDÖ÷VçG3ÕµÒÆÖ÷VçE&VCÓ°¢6öç7Bf—6–&ÆT—77VW3Ò‚“Óå²ââæ—77VW2Âââç6†&VDÖ÷VçG2æf–ÇFW"†ÓÓâ—77VW2ç6öÖR†“Óæ’æ—77VT–CÓÓÖÒæ—77VT–B’•Ó°¢7–æ2gVæ7F–öâ&Vg&W6„Ö÷VçFVDVFvW2†f÷&6SÖfÇ6R—°¢6öç7B6WÒ²¶Ö÷VçE&VC°¢6öç7B#×6VÆV7FVB‚’Æ÷×6VÆV7FVD÷W&F–öâ‚“°¢–b‚f÷&6R—6†&VDÖ÷VçG3ÕµÓ°¢–b‚'ÇÂ÷ÇÂ'&–FvRæÖ÷VçFVDÖ6†–æTVFvW7ÇÇW6–ætÖævVB‚—ÇÆ6&Bæ†–FFVâ—&WGW&ã°¢6öç7B66÷S×&W÷'D–ç6W'E66÷S°¢G'—°¢6öç7BÖ÷VçG3Öv—B'&–FvRæÖ÷VçFVDÖ6†–æTVFvW2‡¶&F6„–C¦"æ&F6„–BÇ6–FS¦÷æçVÖ&W"ÆÖ6†–æS¦÷æÖ6†–æWÒ“°¢–b‡6WÓÖÖ÷VçE&VGÇÇ66÷RÓ×&W÷'D–ç6W'E66÷R—&WGW&ã°¢6†&VDÖ÷VçG3ÖÖ÷VçG3°¢òò&Vg&W6‚G'VR÷væW"f–WrFöòÂv—F†÷WB&WÆ6–ærÖ÷VçG2÷"÷væW"FFà¢—77VW3Ö—77VW2æÖ†—77VSÓç°¢6öç7Bg&W6ƒÖÖ÷VçG2æf–æB†ÓÓæÒæ—77VT–CÓÓÖ—77VRæ—77VT–BbfÒæ7W'&VçDVFvTçVÖ&W#ãÖ—77VRæ7W'&VçDVFvTçVÖ&W"“°¢–b‚g&W6‚—&WGW&â—77VS°¢6öç7B¶Ö6†–æU6†&VDÖ÷VçBÂââçV&Æ–4f–VÆG7ÓÖg&W6ƒ°¢&WGW&â²ââæ—77VRÂââçV&Æ–4f–VÆG7Ó°¢Ò“°¢6†6&BÂu¶FFÖ–ç6W'B×6Æ÷EÒr’æf÷$V6‚‡&÷sÓç&÷rç&Vg&W6„–ç6W'DÆ—7B‚’“°¢Ö6F6‚†R—°¢–b‡6WÓÖÖ÷VçE&VGÇÇ66÷RÓ×&W÷'D–ç6W'E66÷R—&WGW&ã°¢–b†f÷&6R—F‡&÷rS°¢VFvT7F–öå7FGW2æ†–FFVãÖfÇ6S¶VFvT7F–öå7FGW2çFW‡D6öçFVçCÒ~
êî
øn
ë~
ëş
ê
øÒVFvR
ê
ëş
ë.
ø
êş
ø
ê®
øÒ
ê®
éş
ëş
é^
øŞ
éR
êî
ø
éş
ëş
êş
ë^
ëş
ë.
øŞ
ë.
ø‚â&Vg&W6‚–ç6W'B7FGW2
ê®
êş
ê
øŞ
ê®
éş
ø
êN
øŞ
êN
ø
é
øŞ
éRâs°¢Ğ¢Ğ¢6öç7B¦ö#Öf–VÆB†6&BÂt¦ö"òG&v–ærr’Â6–FSÖf–VÆB†6&BÂtÖ6†–æRò6–FRr“°¢6öç7B†VF–æs×2†6&BÂvƒ2r’ÂFW67&—F–öã×2†6&BÂrçvR×F—FÆRæ×WFVBr’Â&FvS×2†6&BÂrçvR×F—FÆRç–ÆÂr“°¢6öç7BG&v–æt'WGFöãÖFö7VÖVçBæ7&VFTVÆVÖVçB‚v'WGFöâr“¶G&v–æt'WGFöâçG—SÒv'WGFöâs¶G&v–æt'WGFöâçFW‡D6öçFVçCÒ	ù8Bf–WrG&v–ærs¶G&v–æt'WGFöâæ†–FFVã×G'VS°¢FW67&—F–öâægFW"†G&v–æt'WGFöâ“°¢G&v–æt'WGFöâæöæ6Æ–6³Ö7–æ2‚“Óç°¢6öç7B6VÆV7FVD&F6ƒ×6VÆV7FVB‚“¶–b‚6VÆV7FVD&F6‚—&WGW&ã°¢6öç7B÷WÖFö7VÖVçBæFVfVÇEf–Wræ÷Vâ‚rrÂuö&Ææ²r“¶G&v–æt'WGFöâæF—6&ÆVC×G'VS°¢G'—°¢6öç7Bf–ÆSÖv—B'&–FvRæG&v–ætFö7VÖVçCòâ‡6VÆV7FVD&F6‚æ&F6„–B“°¢–b‚f–ÆR—F‡&÷rW'&÷"‚~
è~
ê
øŞ
êB¦ö"Ş
é^
øŞ
é^
øG&v–ærGF6‚
é®
øn
êş
øŞ
êş
ê®
øŞ
ê®
éş
ë^
ëş
ë.
øŞ
ë.
ø‚âFÖ–âŞ
é
êN
ø®
éş
ë
øŞ
ê®
ø
é^
ø®
ë>
øŞ
ë>
ë^
ø
êî
øÒâr“°¢6öç7B&sÖFö"†f–ÆRæ'—FW2’Æ'—FW3ÕV–çC„'&’æg&öÒ‡&rÆ3Óæ2æ6†$6öFTBƒ’“°¢6öç7BÖ–ÖS×·Fc¢vÆ–6F–öâ÷FbrÆ§Vs¢v–ÖvRö§VrrÇæs¢v–ÖvR÷ærrÇvV'¢v–ÖvR÷vV'wÕ¶f–ÆRçG—U×ÇÂvÆ–6F–öâöö7FWB×7G&VÒs°¢6öç7BW&ÃÕU$Âæ7&VFTö&¦V7EU$Â†æWr&Æö"…¶'—FW5ÒÇ·G—S¦Ö–ÖWÒ’“°¢–b‡÷W—÷WæÆö6F–öâæ‡&Vc×W&Ã¶VÇ6RÆö6F–öâæ‡&Vc×W&Ã°¢6WEF–ÖV÷WB‚‚“ÓåU$Âç&Wfö¶Tö&¦V7EU$Â‡W&Â’Ã#“°¢Ö6F6‚†W'&÷"—·÷Wòæ6Æ÷6R‚“¶FW67&—F–öâçFW‡D6öçFVçCÖW'&÷"æÖW76vWÇÂtG&v–ær÷Vâf–ÆVBâs·Öf–æÆÇ—¶G&v–æt'WGFöâæF—6&ÆVCÖfÇ6S·Ğ¢Ó°¢6öç7Bô&Ææ6S×2†6&BÂu¶FF×òÖ&Ææ6UÒr“°¢6öç7B†æF÷fW$6&CÖFö7VÖVçBæ7&VFTVÆVÖVçB‚w6V7F–öâr’Æ†æF÷fW$†VF–æsÖFö7VÖVçBæ7&VFTVÆVÖVçB‚w7G&öærr“°¢†æF÷fW$6&Bæ6Æ74æÖSÒvf–VÆBÖæ÷FR&Wf–÷W2×6†–gBÖ6&Bs°¢†æF÷fW$†VF–ærçFW‡D6öçFVçCÒu&Wf–÷W26†–gB(	2&VfW&Væ6RöæÇ’s°¢6öç7B†æF÷fW#ÖFö7VÖVçBæ7&VFTVÆVÖVçB‚wr“°¢†æF÷fW"ç7G–ÆRçv†—FU76SÒw&RÖÆ–æRs°¢6öç7B†æF÷fW$7F–öç3ÖFö7VÖVçBæ7&VFTVÆVÖVçB‚vF—br“¶†æF÷fW$7F–öç2æ6Æ74æÖSÒv7F–öç2s°¢6öç7BÆ—7FVä†æF÷fW#ÖFö7VÖVçBæ7&VFTVÆVÖVçB‚v'WGFöâr“¶Æ—7FVä†æF÷fW"çG—SÒv'WGFöâs¶Æ—7FVä†æF÷fW"çFW‡D6öçFVçCÒ	ùH¢Æ—7FVâò
é^
ø~
ë>
øÒs°¢6öç7B†æF÷fW$6³ÖFö7VÖVçBæ7&VFTVÆVÖVçB‚vÆ&VÂr’Æ†æF÷fW$6†V6³ÖFö7VÖVçBæ7&VFTVÆVÖVçB‚v–çWBr“¶†æF÷fW$6†V6²çG—SÒv6†V6¶&÷‚s°¢†æF÷fW$6²æVæB††æF÷fW$6†V6²Âr
ê®
éş
ëş
êN
øŞ
êN
ø~
ê
øÒò
é^
ø~
éş
øŞ
éş
ø~
ê
øÒr“¶†æF÷fW$7F–öç2æVæB†Æ—7FVä†æF÷fW"Æ†æF÷fW$6²“°¢†æF÷fW$6&BæVæB††æF÷fW$†VF–ærÆ†æF÷fW"Æ†æF÷fW$7F–öç2“¶6&Bæ†æF÷fW$6†V6³Ö†æF÷fW$6†V6³°¢6öç7BVçG'”†VF–æsÖFö7VÖVçBæ7&VFTVÆVÖVçB‚vƒBr“°¢VçG'”†VF–ærçFW‡D6öçFVçCÒt7W'&VçB6†–gB&öGV7F–öâVçG'’s°¢†æF÷fW"ç6WDGG&–'WFR‚v&–ÖÆ—fRrÂwöÆ—FRr“°¢†æF÷fW$6&Bæ†–FFVã×G'VS°¢ô&Ææ6RægFW"††æF÷fW$6&BÆVçG'”†VF–ær“°¢ÆWB†æF÷fW%fW'6–öãÓ°¢Æ—7FVä†æF÷fW"æöæ6Æ–6³Ò‚“Óç¶–b‚†æF÷fW"çFW‡D6öçFVçB—&WGW&ã¶Fö7VÖVçBæFVfVÇEf–Wrç7VV6…7–çF†W6—3òæ6æ6VÂ‚“¶6öç7B7VV6ƒÖæWrFö7VÖVçBæFVfVÇEf–Wrå7VV6…7–çF†W6—5WGFW&æ6R††æF÷fW"çFW‡D6öçFVçB“·7VV6‚æÆæsÒwFÔ”âs·7VV6‚æöæVæCÒ‚“Óç¶†æF÷fW$6†V6²æ6†V6¶VC×G'VS·Ó¶Fö7VÖVçBæFVfVÇEf–Wrç7VV6…7–çF†W6—3òç7V²‡7VV6‚“·Ó°¢6öç7BÆ—fSÖFö7VÖVçBæ7&VFTVÆVÖVçB‚vFWF–Ç2r“°¢Æ—fRæ6Æ74æÖSÒw&W÷'BÖ†VÇÆ—fR×&öw&W72s¶Æ—fRæ†–FFVã×G'VS¶Æ—fRæ÷VãÖfÇ6S¶Æ—fRæFF6WBæÆ—fU7FGW4FWF–Ç3Òrs°¢6öç7BÆ—fUF—FÆSÖFö7VÖVçBæ7&VFTVÆVÖVçB‚w7VÖÖ'’r“¶Æ—fUF—FÆRçFW‡D6öçFVçCÒtÆ—fR7FGW2+r
êN
ø~
ë^
ø
ê®
øŞ
ê®
éş
øŞ
éş
ëî
ë.
øÒ
êî
éş
øŞ
éş
ø
êî
øÒs¶Æ—fRæVæB†Æ—fUF—FÆR“°¢ÆWB&Vg&W6„Æ—fSÒ‚“Óç·Ó°¢–b†Ö6†–æU7FGW2—°¢6öç7B†–çCÖFö7VÖVçBæ7&VFTVÆVÖVçB‚w6ÖÆÂr“¶†–çBæÆæsÒwFs¶†–çBçFW‡D6öçFVçCÒ~
è~
ê
øŞ
êB6–FRŞ
ë.
øÒ
è~
êN
ø
ë^
ë
ø‚
é>
éş
ëş
êò
ê
ë.
øŞ
ë"
ê®
ø
ë
øŞ
é^
ë>
ëş
ê
øÒ
êî
ø®
êN
øŞ
êB
èî
ê>
øŞ
ê>
ø‚
é^
ø®
éş
ø
é^
øŞ
é^
ë^
ø
êî
øÒâ
è~
êN
ø7FGW2
êî
éş
øŞ
éş
ø
êî
øÓ²F–Ç’&W÷'B
êN
ê
ëş
êş
ëî
éR6fR
é®
øn
êş
øŞ
êş
ë^
ø
êî
øÒâs°¢Æ—fRæVæB††–çB“°¢6öç7B–çWCÒ‡F—FÆRÇG—SÒvçVÖ&W"r“Óç°¢6öç7BÃÖFö7VÖVçBæ7&VFTVÆVÖVçB‚vÆ&VÂr’ÆãÖFö7VÖVçBæ7&VFTVÆVÖVçB‚v–çWBr“°¢ÂçFW‡D6öçFVçC×F—FÆS¶âçG—S×G—S¶–b‡G—SÓÓÒvçVÖ&W"r—¶âæÖ–ãÒss¶âç7FWÒss¶âæ–çWDÖöFSÒvçVÖW&–2s·Ğ¢ÂæVæB†â“¶Æ—fRæVæB†Â“·&WGW&âã°¢Ó°¢6öç7B7–6ÆSÖ–çWB‚tÖV7W&VB7–6ÆR†Ö–ã§6V2’rÂwFW‡Br’ÆvööCÖ–çWB‚t7V×VÆF—fRvööB–V6W2r’Ç6WGWÖ–çWB‚u&VÖ–æ–ær6WGW†Ö–â’r“°¢7–6ÆRçÆ6V†öÆFW#ÒsC÷"C£#s¶7–6ÆRçF—FÆSÔ5”4ÄUô”åUEô„TÅ¶7–6ÆRæ–çWDÖöFSÒwFW‡Bs·6WGWçfÇVSÒss°¢ÆWB7–6ÆTVF—FVCÖfÇ6S°¢7–6ÆRæFDWfVçDÆ—7FVæW"‚v–çWBrÂ‚“Óç¶7–6ÆTVF—FVC×G'VS·Ò“°¢7–6ÆRæFDWfVçDÆ—7FVæW"‚v&ÇW"rÂ‚“Óææ÷&ÖÆ—¦T7–6ÆTf–VÆB†7–6ÆR’“°¢6öç7B'WGFöç3ÖFö7VÖVçBæ7&VFTVÆVÖVçB‚vF—br“¶'WGFöç2æ6Æ74æÖSÒv7F–öç2s¶Æ—fRæVæB†'WGFöç2“°¢6öç7B6öçG&öÃÖFö7VÖVçBæ7&VFTVÆVÖVçB‚vF—br’Ç7FGW3ÖFö7VÖVçBæ7&VFTVÆVÖVçB‚wr“°¢6öçG&öÂç7G–ÆRæw&–D6öÇVÖãÒsòÓs¶6öçG&öÂæ6Æ74æÖSÒvf–VÆBÖæ÷FRs¶6öçG&öÂæ†–FFVã×G'VS°¢6öçG&öÂæFF6WBæÖ6†–æU'Vä6öçG&öÃÒrs·7FGW2ç6WDGG&–'WFR‚w&öÆRrÂw7FGW2r“¶6öçG&öÂæVæB‡7FGW2ÆÆ—fR“°¢6–FRç&VçDVÆVÖVçBægFW"†6öçG&öÂ“°¢6&BæÖ6†–æU'Väæ÷FSÖÖW76vSÓç¶–b‚6öçG&öÂæ†–FFVâ—7FGW2çFW‡D6öçFVçCÖÖW76vS·Ó°¢ÆWB6WÓÆ'W7“ÖfÇ6RÆÆ7D¶W“Òrs°¢6öç7B6VÆV7FVD¶W“Ò‚“Óæ¦ö"çfÇVR²ròr·6–FRçfÇVR²ròr²‡6VÆV7FVD÷W&F–öâ‚“òæÖ6†–æWÇÂrr“°¢&Vg&W6„Æ—fSÖ7–æ2‚“Óç°¢6öç7B¶W“×6VÆV7FVD¶W’‚“°¢–b†¶W“ÓÓÖÆ7D¶W’—&WGW&ã¶Æ7D¶W“Ö¶W“°¢6öç7B÷&FW#Ò²·6W°¢Æ—fRæ†–FFVãÒ¦ö"çfÇVWÇÂ6–FRçfÇVS¶6öçG&öÂæ†–FFVãÖÆ—fRæ†–FFVã°¢–b†Æ—fRæ†–FFVâ—&WGW&ã°¢7FGW2çFW‡D6öçFVçCÒtÆöF–ærÆFW7B7FGW>(
bs¶vööBçfÇVSÒrs¶7–6ÆRçfÇVSÒrs¶7–6ÆTVF—FVCÖfÇ6S·6WGWçfÇVSÒss°¢G'—°¢6öç7B&÷sÖv—BÖ6†–æU7FGW2ç&VB†¦ö"çfÇVRÄçVÖ&W"‡6–FRçfÇVR’Ç6VÆV7FVD÷W&F–öâ‚“òæÖ6†–æR“°¢–b†÷&FW"Ó×6W—&WGW&ã°¢6öç7B÷×6VÆV7FVD÷W&F–öâ‚“°¢vööBçfÇVSÕ7G&–ær„ÖF‚æÖ‚‡&÷sòævööDFöæWÇÃÆ÷òæ6ö×ÆWFVEG—ÇÃ’“°¢6öç7BÖV7W&VC×&÷sòç6V6öæG7ÇÇ'6T7–6ÆU6V6öæG2†f–VÆB†6&BÂt7GVÂ7–6ÆR†Ö–ã§6V2’r’çfÇVR—ÇÄÖF‚ç&÷VæB‚†÷òæÆ7E&W÷'FVD7–6ÆWÇÆ÷òæ7GVÄ7–6ÆTÖ–çWFW7ÇÆ÷òæ7–6ÆTÖ–çWFW7ÇÃ’£c“°¢–b†ÖV7W&VBbb7–6ÆTVF—FVB–7–6ÆRçfÇVSÖ7–6ÆT–çWB†ÖV7W&VB“°¢6WGWçfÇVSÕ7G&–ær‡&÷sòç6WGWÇÃ“°¢7FGW2çFW‡D6öçFVçC×&÷sòç7FvSÓÓÒu$Ud”Ursòtv—F–ærFÖ–âfW&–f–6F–öââs§&÷sò‡&÷rç7FvSÓÓÒu%Tää”ärsòu'Vææ–ær+rs¢uW6VB+rr’·&÷rævööDFöæR²rvööB72âs¢t¦ö"6VÆV7FVBâ
ë^
ø~
ë.
ø‚
èn
ë
êî
øŞ
ê®
ëş
êN
øŞ
êN
ëî
ë.
øÒ6WB'Vææ–ær
è^
ëN
ø
êN
øŞ
êN
ø
é
øŞ
éRâs°¢Ö6F6‚†W'&÷"—¶–b†÷&FW#ÓÓ×6W—7FGW2çFW‡D6öçFVçCÖW'&÷#òæÖW76vWÇÂu'Vææ–ær
ê
ëş
ë.
ø
êş
ø
ê®
øÒ
ê®
éş
ëş
é^
øŞ
éR
êî
ø
éş
ëş
êş
ë^
ëş
ë.
øŞ
ë.
ø‚âs·Ğ¢Ó°¢6öç7BæW‡D†–çCÖFö7VÖVçBæ7&VFTVÆVÖVçB‚vF—br“¶Æ—fRæVæB†æW‡D†–çB“°¢6öç7B6†÷tæW‡CÖ7–æ2†VçG'’Æ¶W’“Óç°¢æW‡D†–çBç&WÆ6T6†–ÆG&Vâ‚“°¢–b‚Ö6†–æU7FGW2æ6†ö÷6WÇÂVçG'’æÖ6†–æR—&WGW&ã°¢6öç7B&F6ƒÖÆÆ÷vVBæf–æB‡ƒÓç‚æ&F6„–CÓÓÖVçG'’æ&F6„–B“°¢6öç7B&÷WFSÖ&F6ƒòæ÷W&F–öç3òæf–æD–æFW‚‡ƒÓçƒòæÖ6†–æSÓÓÖVçG'’æÖ6†–æRbdçVÖ&W"‡‚æçVÖ&W"“ÓÓÖVçG'’ç6–FR“°¢G'—°¢6öç7B&W7VÇCÖv—BÖ6†–æU7FGW2æ6†ö÷6R†VçG'’æÖ6†–æRÆÆÆ÷vVBÇ¶&F6„–C¦VçG'’æ&F6„–BÆ–æFWƒ§&÷WFWÒ“°¢–b‡6VÆV7FVD¶W’‚’ÓÖ¶W—ÇÂ&W7VÇCòææW‡GÇÇ&W7VÇBæ7W'&VçB—&WGW&ã°¢6öç7BæW‡C×&W7VÇBææW‡BÆ'WGFöãÖFö7VÖVçBæ7&VFTVÆVÖVçB‚v'WGFöâr“°¢'WGFöâçG—SÒv'WGFöâs¶'WGFöâçFW‡D6öçFVçCÒu7F'BæW‡B+rr¶æW‡Bæ¦ö$æÖR²r+r2r¶æW‡Bç6–FS°¢æW‡D†–çBæVæB†'WGFöâ“°¢'WGFöâæöæ6Æ–6³Ò‚“Óç°¢6öç7BFC×6†6&BÂv'WGFöâr’æf–æB†#Óæ"çFW‡D6öçFVçBæ–æ6ÇVFW2‚tFB¦ö"r’“°¢–b‚FGÇÆFBæF—6&ÆVB—¶æW‡D†–çBçFW‡D6öçFVçCÒtæW‡C¢r¶æW‡Bæ¦ö$æÖR²r+r6fRF†—2F–Ç’&W÷'B&Vf÷&RFF–æræ÷F†W"¦ö"âs·&WGW&ã·Ğ¢6öç7BãÖVF—F÷'2æ6†–ÆG&VâæÆVæwFƒ°¢FBæ6Æ–6²‚“°¢6öç7Bg&W6ƒÖVF—F÷'2æÆ7DVÆVÖVçD6†–ÆC°¢–b†VF—F÷'2æ6†–ÆG&VâæÆVæwFƒæâbfg&W6ƒòæÇ•Æææ–æt6†ö–6R—°¢g&W6‚æFF6WBçVWVTÖ6†–æSÖæW‡BæÖ6†–æS°¢g&W6‚ç7–æ5Æææ–æu&÷WFW3òâ‚“°¢fö–Bg&W6‚æÇ•Æææ–æt6†ö–6R†æW‡BÇG'VR“°¢g&W6‚ç67&öÆÄ–çFõf–Wsòâ‡¶&Æö6³¢w7F'BwÒ“°¢Ğ¢Ó°¢Ö6F6‡²ò¢Æ—fR'Vâ7F–ÆÂ6fW2–bF†R÷F–öæÂVWVR6ææ÷B&R&VBâ¢÷Ğ¢Ó°¢f÷"†6öç7B·F—FÆRÆ7F–öåÒöbµ²u6WB'Vææ–ærrÂu4TÄT5BuÒÅ²u7F'B'Vææ–æròWFFRrÂu%TâuÒÅ²uW6R6–FRrÂuU4RuÒÅ²tf–æ—6‚6–FRrÂu$Ud”UruÕÒ—°¢6öç7B'WGFöãÖFö7VÖVçBæ7&VFTVÆVÖVçB‚v'WGFöâr“¶'WGFöâçG—SÒv'WGFöâs¶'WGFöâçFW‡D6öçFVçC×F—FÆS¶–b†7F–öãÓÓÒu%Târ–'WGFöâæ6Æ74æÖSÒvVFvR×&–Ö'’Ö7F–öâs¶–b†7F–öãÓÓÒu4TÄT5Br–Æ—fRæ&Vf÷&R†'WGFöâ“¶VÇ6R'WGFöç2æVæB†'WGFöâ“°¢'WGFöâæöæ6Æ–6³Ö7–æ2‚“Óç°¢–b†7F–öãÓÓÒu4TÄT5Br—¶v—B6&Bæ7F—fFU6VÆV7FVE'Vãòâ‚“·&WGW&ã·Ğ¢–b†'W7’—&WGW&ã°¢–b†FFRçfÇVRÓ×FöF’‚’—·7FGW2çFW‡D6öçFVçCÒtÆ—fRÖ6†–æR6VÆV7F–öâ—2öæÇ’f÷"FöF’âs·&WGW&ã·Ğ¢6öç7B¶W“×6VÆV7FVD¶W’‚“°¢'W7“×G'VS·6†'WGFöç2Âv'WGFöâr’æf÷$V6‚‡ƒÓç‚æF—6&ÆVC×G'VR“°¢7FGW2çFW‡D6öçFVçCÒu6f–ær7FGW>(
bs°¢G'—°¢6öç7B7GVÃÖf–VÆB†6&BÂt7GVÂ7–6ÆR†Ö–ã§6V2’r’çfÇVRçG&–Ò‚“°¢6öç7B6V6öæG3×'6T7–6ÆU6V6öæG2‚†7–6ÆTVF—FVBbf7–6ÆRçfÇVRçG&–Ò‚’—ÇÂ‚7–6ÆTVF—FVBbf7GVÂ—ÇÆ7–6ÆRçfÇVWÇÆ7GVÂ“°¢–b†7F–öãÓÓÒu%TârbbçVÖ&W"æ—4f–æ—FR‡6V6öæG2’—F‡&÷rW'&÷"‚tÖV7W&VB7–6ÆS¢r´5”4ÄUô”åUEô„TÅ“°¢6öç7BVçG'“×¶&F6„–C¦¦ö"çfÇVRÇ6–FS¤çVÖ&W"‡6–FRçfÇVR’ÆÖ6†–æS§6VÆV7FVD÷W&F–öâ‚“òæÖ6†–æRÆ7F–öâÆvööC¦vööBçfÇVSÓÓÒrsôæã¤çVÖ&W"†vööBçfÇVR’À¢6V6öæG3¤çVÖ&W"æ—4f–æ—FR‡6V6öæG2“÷6V6öæG3£Ç6WGW¤çVÖ&W"‡6WGWçfÇVWÇÃ—Ó°¢6öç7B6fVCÖv—BÖ6†–æU7FGW2ç6fR†VçG'’“°¢–b‡6VÆV7FVD¶W’‚“ÓÓÖ¶W’—°¢æW‡D†–çBç&WÆ6T6†–ÆG&Vâ‚“°¢7FGW2çFW‡D6öçFVçCÒ‡6fVBç7FvSÓÓÒu%Tää”ärsòu'Vææ–ærs§6fVBç7FvSÓÓÒuU4TBsòuW6VBs¢tv—F–ærFÖ–âfW&–f–6F–öâr’²r+rr·6fVBævööDFöæR²rvööB72âs°¢–b‡6fVBç7FvRÓÒu%Tää”ärr—fö–B6†÷tæW‡B†VçG'’Æ¶W’“°¢Ğ¢Ö6F6‚†R—¶–b‡6VÆV7FVD¶W’‚“ÓÓÖ¶W’—7FGW2çFW‡D6öçFVçCÒöÇ&VG’'Vææ–ær¦ö"òçFW7B†RæÖW76vWÇÂrr“ò~
ë^
ø~
ë
ø¦ö"
è~
ê
øŞ
êB
êî
ëş
ë~
ëş
ê
ëş
ë.
øÒ'Vææ–ærâ
êî
ø
êN
ë.
ëş
ë.
øÒ
è^
ê
øŞ
êB¦ö"Ş
éW6R
ê®
ê>
øŞ
ê>
ø
é
øŞ
éRâF–Ç’&W÷'BŞ
é
è~
ê®
øŞ
ê®
ë^
ør6fR
é®
øn
êş
øŞ
êş
ë.
ëî
êî
øÒâs¦RæÖW76vWÇÂu7FGW26÷VÆBæ÷B&R6fVBâs·Ğ¢f–æÆÇ—¶'W7“ÖfÇ6S·6†'WGFöç2Âv'WGFöâr’æf÷$V6‚‡ƒÓç‚æF—6&ÆVCÖfÇ6R“·Ğ¢Ó°¢Ğ¢ÆWB6VÆV7F–öå&WVW7CÓÂ6VÆV7F–öåVWVSÕ&öÖ—6Rç&W6öÇfR‚“°¢6&Bæ7F—fFU6VÆV7FVE'VãÖ7–æ2†÷F–öç3×·Ò“Óç°¢–b†FFRçfÇVRÓ×FöF’‚—ÇÇW6–ætÖævVB‚—ÇÂ6VÆV7FVD÷W&F–öâ‚’—&WGW&ã°¢6öç7B¶W“×6VÆV7FVD¶W’‚’Ç&WVW7CÒ²·6VÆV7F–öå&WVW7C°¢²·6W°¢6öç7B7GVÃÖf–VÆB†6&BÂt7GVÂ7–6ÆR†Ö–ã§6V2’r’çfÇVRçG&–Ò‚“°¢6öç7B†–çE6V6öæG3×'6T7–6ÆU6V6öæG2‚†7–6ÆTVF—FVBbf7–6ÆRçfÇVRçG&–Ò‚’—ÇÆ7GVÇÇÆ7–6ÆRçfÇVR“°¢6öç7BVçG'“×¶&F6„–C¦¦ö"çfÇVRÇ6–FS¤çVÖ&W"‡6–FRçfÇVR’ÆÖ6†–æS§6VÆV7FVD÷W&F–öâ‚’æÖ6†–æRÆ7F–öã¢u4TÄT5BrÂââæ÷F–öç2À¢âââ„çVÖ&W"æ—4f–æ—FR††–çE6V6öæG2“÷¶7–6ÆT†–çC¦†–çE6V6öæG7Ó§·Ò—Ó°¢æW‡D†–çBç&WÆ6T6†–ÆG&Vâ‚“·7FGW2çFW‡D6öçFVçCÒu6f–ær6VÆV7FVB¦ö.(
bs°¢G'—°¢6öç7BæW‡C×6VÆV7F–öåVWVRçF†Vâ‚‚“Óç&WVW7CÓÓ×6VÆV7F–öå&WVW7Bbg6VÆV7FVD¶W’‚“ÓÓÖ¶W“öÖ6†–æU7FGW2ç6fR†VçG'’“¦çVÆÂ“°¢6VÆV7F–öåVWVSÖæW‡Bæ6F6‚‚‚“ÓæçVÆÂ“°¢6öç7B6fVCÖv—BæW‡C°¢–b‡6fVBbg&WVW7CÓÓ×6VÆV7F–öå&WVW7Bbg6VÆV7FVD¶W’‚“ÓÓÖ¶W’—¶vööBçfÇVSÕ7G&–ær‡6fVBævööDFöæR“¶–b‚7–6ÆTVF—FVBbg6fVBç6V6öæG2–7–6ÆRçfÇVSÖ7–6ÆT–çWB‡6fVBç6V6öæG2“·7FGW2çFW‡D6öçFVçCÒu'Vææ–ær+rr·6fVBævööDFöæR²rvööB72âs·Ğ¢Ö6F6‚†R—¶–b‡&WVW7CÓÓ×6VÆV7F–öå&WVW7Bbg6VÆV7FVD¶W’‚“ÓÓÖ¶W’—7FGW2çFW‡D6öçFVçCÖRæÖW76vWÇÂtÖ6†–æR7FGW2æ÷B6fVBâs·Ğ¢Ó°¢Ğ¢6öç7BÖævVE'VãÖFö7VÖVçBæ7&VFTVÆVÖVçB‚vF—br’ÂÖævVEFW‡CÖFö7VÖVçBæ7&VFTVÆVÖVçB‚wr“°¢ÖævVE'Vâæ6Æ74æÖSÒv7F–öç2s¶ÖævVE'Vâæ†–FFVã×G'VS°¢ÖævVEFW‡Bç6WDGG&–'WFR‚w&öÆRrÂw7FGW2r“¶ÖævVE'VâæVæB†ÖævVEFW‡B“°¢2†6&BÂræf÷&ÒÖw&–Br’ægFW"†ÖævVE'Vâ“°¢gVæ7F–öâ&VæFW$ÖævVE'Vâ†÷—°¢ÖævVE'Vâæ†–FFVãÒW6–ætÖævVB‚—ÇÇG—Vöb'&–FvRç&V6÷&DÖ6†–æT7F–öâÓÒvgVæ7F–öâwÇÂ÷°¢–b†ÖævVE'Vâæ†–FFVâ—&WGW&ã°¢Æ—fRæ†–FFVã×G'VS°¢6öç7B7FFSÖ÷ç7FFS°¢6öç7BG&ç6—F–öç3×7FFSÓÓÒuTUTTBsõµ²u4UEUrÂu7F'B6WGWuÕÓ ¢7FFSÓÓÒu4UEUsõµ²u5D%BrÂu7F'B'Vææ–æruÕÓ ¢7FFSÓÓÒu%Tää”ärsõµ²t%$T²rÂu&V6÷&B'&V²uÒÅ²u5DõrÂu7F÷Ö6†–æRuÕÓ ¢²t%$T²rÂu5DõTBrÂuU4TBuÒæ–æ6ÇVFW2‡7FFR“õµ²u$U5TÔRrÂu&W7VÖR'VâuÕÓ¥µÓ°¢ÖævVEFW‡BçFW‡D6öçFVçCÒtÖ6†–æR7FGW3¢r·7FFS°¢f÷"†6öç7B"öb6†ÖævVE'VâÂv'WGFöâr’–"ç&VÖ÷fR‚“°¢f÷"†6öç7B¶7F–öâÆÆ&VÅÒöbG&ç6—F–öç2—°¢6öç7B'WGFöãÖFö7VÖVçBæ7&VFTVÆVÖVçB‚v'WGFöâr“¶'WGFöâçG—SÒv'WGFöâs¶'WGFöâçFW‡D6öçFVçCÖÆ&VÃ¶ÖævVE'VâæVæB†'WGFöâ“°¢'WGFöâæöæ6Æ–6³Ö7–æ2‚“Óç°¢6öç7B6VÆV7FVD–CÖ¦ö"çfÇVS²6†ÖævVE'VâÂv'WGFöâr’æf÷$V6‚†ãÓæâæF—6&ÆVC×G'VR“°¢6öç7B7FFTf÷#×µ4UEU¢u4UEUrÅ5D%C¢u%Tää”ärrÅ$U5TÔS¢u%Tää”ärrÄ%$T³¢t%$T²rÅ5Dõ¢u5DõTBwÓ°¢G'—°¢v—B'&–FvRç&V6÷&DÖ6†–æT7F–öâ†FFRçfÇVRÇ6VÆV7FVD–BÆ7F–öâ“°¢–b†¦ö"çfÇVSÓÓ×6VÆV7FVD–B—¶÷ç7FFS×7FFTf÷%¶7F–öåÓ·&VæFW$ÖævVE'Vâ†÷“·Ğ¢Ö6F6‚†R—¶ÖævVEFW‡BçFW‡D6öçFVçCÖSòæÖW76vWÇÂtÖ6†–æRWFFRæ÷B6öæf—&ÖVBâs·6†ÖævVE'VâÂv'WGFöâr’æf÷$V6‚†ãÓæâæF—6&ÆVCÖfÇ6R“·Ğ¢Ó°¢Ğ¢Ğ¢6öç7B&W6WD6÷VçFW'3Õ²t'&V²Ö–çWFW2rÂu6WGWÖ–çWFW2rÂt7GVÂ7–6ÆR†Ö–ã§6V2’uÓ°¢f÷"†6öç7BÆ&VÂöb&W6WD6÷VçFW'2–f–VÆB†6&BÆÆ&VÂ’çfÇVSÒrs°¢f÷"†6öç7B&–öb²t–âF–ÖRrÂt÷WBF–ÖRrÂu&öGV6VBVçF—G’rÂu&V¦V7BVçF—G’uÒ—2†6&BÂv–çWE¶&–ÖÆ&VÃÒ"r¶&–²r%Òr’çfÇVSÒrs°¢f÷"†6öç7B—FVÒöb6†6&BÂrç7VÖÖ'’×7G&—"r’–—FVÒçFW‡D6öçFVçCÒ~(	Bs°¢6öç7BF&vWDFWF–Ç3ÖFö7VÖVçBæ7&VFTVÆVÖVçB‚vFWF–Ç2r“°¢F&vWDFWF–Ç2æ6Æ74æÖSÒw&W÷'BÖ†VÇs°¢6öç7BF&vWE7VÖÖ'“ÖFö7VÖVçBæ7&VFTVÆVÖVçB‚w7VÖÖ'’r“°¢F&vWE7VÖÖ'’çFW‡D6öçFVçCÒuF&vWB
é^
ê>
é^
øŞ
é^
øs°¢6öç7BF&vWDf÷&×VÆÖFö7VÖVçBæ7&VFTVÆVÖVçB‚wr“°¢F&vWDf÷&×VÆæ6Æ74æÖSÒvf–VÆBÖæ÷FRF&vWBÖf÷&×VÆs°¢F&vWDf÷&×VÆæFF6WBçF&vWDf÷&×VÆÒrs°¢F&vWDf÷&×VÆçFW‡D6öçFVçCÒt¦ö"ò6–FR
êN
ø~
ë
øŞ
ë^
ø
é®
øn
êş
øŞ
êN
êN
ø
êî
øÒ
é^
ê>
é^
øŞ
é^
ø
ë^
ë
ø
êî
øÒâs°¢F&vWDFWF–Ç2æVæB‡F&vWE7VÖÖ'’ÇF&vWDf÷&×VÆ“°¢2†6&BÂrç7VÖÖ'’×7G&—r’ægFW"‡F&vWDFWF–Ç2“°¢†VF–ærçFW‡D6öçFVçCÒt¦ö"r¶–æFWƒ²FW67&—F–öâçFW‡D6öçFVçCÒrs°¢&FvRçFW‡D6öçFVçCÒtäõB4TÄT5DTBs°¢6öç7B&6SÖf–VÆB†6&BÂt–ç6W'Bò'&æBòw&FRr’æ6Æ÷6W7B‚vF—bæ6&Br“°¢6öç7B6ÆVãÖ&6Ræ6ÆöæTæöFR‡G'VR“°¢6öç7B–ç6W'Dw&÷WÖFö7VÖVçBæ7&VFTVÆVÖVçB‚vFWF–Ç2r’Æ–ç6W'E7VÖÖ'“ÖFö7VÖVçBæ7&VFTVÆVÖVçB‚w7VÖÖ'’r“°¢–ç6W'Dw&÷Wæ6Æ74æÖSÒw&W÷'BÖ†VÇs°¢–ç6W'E7VÖÖ'’çFW‡D6öçFVçCÒt–ç6W'BòVFvRs¶–ç6W'Dw&÷WæVæB†–ç6W'E7VÖÖ'’“°¢6öç7BVFvT÷fW'f–WsÖFö7VÖVçBæ7&VFTVÆVÖVçB‚w6V7F–öâr“°¢VFvT÷fW'f–Wræ6Æ74æÖSÒvÖ6†–æRÖVFvRÖ÷fW'f–Wrs¶VFvT÷fW'f–Wræ†–FFVã×G'VS°¢VFvT÷fW'f–Wrç6WDGG&–'WFR‚v&–ÖÆ&VÂrÂt7W'&VçBÖ6†–æR–ç6W'BVFvW2r“°¢6öç7BöÆD–ç6W'D&÷ƒÖFö7VÖVçBæ7&VFTVÆVÖVçB‚vFWF–Ç2r“°¢öÆD–ç6W'D&÷‚æ6Æ74æÖSÒw&W÷'BÖ†VÇs¶öÆD–ç6W'D&÷‚æ†–FFVã×G'VS°¢öÆD–ç6W'D&÷‚ç6WDGG&–'WFR‚v&–ÖÆ&VÂrÂu&Wf–÷W2¦ö"–ç6W'G2òVæF–ær&WGW&âr“°¢&6Ræ&Vf÷&R†VFvT÷fW'f–WrÆöÆD–ç6W'D&÷‚Æ–ç6W'Dw&÷W“¶–ç6W'Dw&÷WæVæB†&6R“°¢òòVæ&ÆRF†RæWræVÂöæÇ’v†VâF†RWF†VçF–6FVBG&ç67F–öâ'&–FvP¢òò&÷f–FW2&VG2Â&WVW7G2Â&÷FF–öç2æBFöÖ–2&W÷'B–çFVw&F–öâà¢6öç7BÖævVCÖ'&–FvRæÖ6†–æT–ç6W'G3°¢6öç7BW6–ætÖævVCÒ‚“ÓæÖævVCòæFöÖ–5&W÷'CÓÓ×G'VRbb†ÖævVBç7W÷'G4&F6ƒòâ†¦ö"çfÇVR“ó÷G'VR“°¢6öç7BÖ6†–æT–ç6W'D†÷7CÖFö7VÖVçBæ7&VFTVÆVÖVçB‚w6V7F–öâr“°¢ÆWBæVÃ°¢–b†ÖævVCòæFöÖ–5&W÷'CÓÓ×G'VR—°¢Ö6†–æT–ç6W'D†÷7Bç6WDGG&–'WFR‚v&–ÖÆ&VÂrÂtÖ6†–æR–ç6W'B÷6—F–öç2r“°¢–ç6W'Dw&÷Wæ&Vf÷&R†Ö6†–æT–ç6W'D†÷7B“°¢æVÃÖÖ÷VçDÖ6†–æT–ç6W'EæVÂ†Ö6†–æT–ç6W'D†÷7BÇ·6W'f–6S¦ÖævVBÇ66÷S¢‚“Óç°¢6öç7B#×6VÆV7FVB‚’Æó×6VÆV7FVD÷W&F–öâ‚“°¢&WGW&âW6–ætÖævVB‚’bf"bfó÷¶Ö6†–æS¦òæÖ6†–æRÆ&F6„–C¦"æ&F6„–BÇ6–FS¦òæçVÖ&W"ÆFFS¦FFRçfÇVWÓ¦çVÆÃ°¢×Ò“°¢6&BæÖævVD–ç6W'E6VÆV7FVC×W6–ætÖævVC°¢6&Bç&VDÖ6†–æT6÷VçFW'3Ò‚“ÓçW6–ætÖævVB‚“÷æVÂç&W÷'D6÷VçFW'2‚“§·Ó°¢Ö6†–æT–ç6W'D†÷7Bæ†–FFVã×G'VS°¢Ğ¢6öç7B&VG&tÖ6†–æTVFvW3Ò‚“Óç°¢6öç7B–G3Ö6&DÖ6†–æW2‚’Æ÷×6VÆV7FVD÷W&F–öâ‚’Æ&F6ƒ×6VÆV7FVB‚“°¢6öç7BÖ6†–æSÖ÷òæÖ6†–æWÇÂ†–G2æÆVæwFƒÓÓÓö–G5³Ó¦çVÆÂ“°¢6öç7B÷VãÖ÷bfÖ6†–æS÷f—6–&ÆT—77VW2‚’æf–ÇFW"†“Óæ’ç7FGW3ÓÓÒtõTârbg6ÖTÖ6†–æR†’æÖ6†–æRÆÖ6†–æR’“¥µÓ°¢6öç7B&÷…VæF–æsÖ–CÓçfÇVW2‡&WGW&åF–6¶WG2’æf–æB‡CÓçBæ—77VT–CÓÓÖ–BbgBç7FGW3ÓÓÒuTäD”ärrbf—4&÷…&WGW&â‡B’“°¢6öç7B6''•VæF–æsÖ–CÓçfÇVW2‡&WGW&åF–6¶WG2’æf–æB‡CÓçBæ—77VT–CÓÓÖ–BbgBç7FGW3ÓÓÒuTäD”ärrbf—4VFvT6''’‡B’“°¢6öç7B7F—fSÖ÷Vâæf–ÇFW"†“Óç66÷VD¦ö$–ç6W'B†’Æ&F6‚Æ÷ÆÆÆ÷vVB’bb&÷…VæF–ær†’æ—77VT–B’bb6''•VæF–ær†’æ—77VT–B’“°¢6öç7B7v—F6†VCÖ÷Vâæf–ÇFW"†“Óâ66÷VD¦ö$–ç6W'B†’Æ&F6‚Æ÷ÆÆÆ÷vVB—ÇÆ&÷…VæF–ær†’æ—77VT–B—ÇÆ6''•VæF–ær†’æ—77VT–B’“°¢öÆD–ç6W'D&÷‚æ†–FFVãÒ7v—F6†VBæÆVæwFƒ¶öÆD–ç6W'D&÷‚ç&WÆ6T6†–ÆG&Vâ‚“°¢–b‡7v—F6†VBæÆVæwF‚—°¢6öç7B7VÖÖ'“ÖFö7VÖVçBæ7&VFTVÆVÖVçB‚w7VÖÖ'’r“°¢6öç7Bv—F–æs×7v—F6†VBæf–ÇFW"†“Óæ&÷…VæF–ær†’æ—77VT–B’’æÆVæwFƒ°¢7VÖÖ'’çFW‡D6öçFVçCÒu&Wf–÷W2òVæÆ–æ¶VB–ç6W'G2+rr·7v—F6†VBæÆVæwF‚²r+rVæF–ær&WGW&âr·v—F–æs°¢öÆD–ç6W'D&÷‚æVæB‡7VÖÖ'’“°¢f÷"†6öç7B—77VRöb7v—F6†VB—°¢6öç7B&÷sÖFö7VÖVçBæ7&VFTVÆVÖVçB‚wr’Æ6''“Ö6''•VæF–ær†—77VRæ—77VT–B’ÇF–6¶WCÖ&÷…VæF–ær†—77VRæ—77VT–B“°¢6öç7B&VÖ–æ–æsÔçVÖ&W"æ—4–çFVvW"†—77VRæVFvW5W$–ç6W'B’bdçVÖ&W"æ—4–çFVvW"†—77VRæ7W'&VçDVFvTçVÖ&W"“ğ¢ÖF‚æÖ‚ƒÆ—77VRæVFvW5W$–ç6W'BÖ—77VRæ7W'&VçDVFvTçVÖ&W"“¦çVÆÃ°¢&÷rçFW‡D6öçFVçCÕ¶—77VRæ¦ö'ÇÂt¦ö"Æ–æ²æ÷B&V6÷&FVBrÆ—77VRæ–ç6W'DæÖWÇÆ—77VRç6·RÇ÷6—F–öäÆ&VÂ†—77VRçFööÅ÷6—F–öâ’À¢&VÖ–æ–ærÖçVÆÃ÷&VÖ–æ–ær²rVçW6VBVFvW2s¦çVÆÂÆ6''“òt6öçF–çVRVFvR+rVæF–ærFÖ–âs§F–6¶WCòuVæF–ærFÖ–â&WGW&âs¦çVÆÅÒæf–ÇFW"„&ööÆVâ’æ¦ö–â‚r+rr“°¢öÆD–ç6W'D&÷‚æVæB‡&÷r“°¢–b‡F–6¶WGÇÆ6''—ÇÇ66÷VD¦ö$–ç6W'B†—77VRÆ&F6‚Æ÷ÆÆÆ÷vVB—ÇÇG—Vöb'&–FvRç&WVW7D&÷…&WGW&âÓÒvgVæ7F–öâwÇÀ¢—77VRçfW&–f–6F–öäÖWF†öBÓÒtDÔ”åôÔåTÂwÇÆ—77VRæ÷væW%V–BÓ×&öf–ÆRçV–GÇÆ—77VRçVçF—G’ÓÓÇÆ—77VRæÖ6†–æTÆ–fTÖævVEc–6öçF–çVS°¢6öç7B7F–öãÖFö7VÖVçBæ7&VFTVÆVÖVçB‚v'WGFöâr“¶7F–öâçG—SÒv'WGFöâs¶7F–öâçFW‡D6öçFVçCÒ~
êN
ê
ëò
ê®
ëî
é^
øŞ
ë
ëş
ë.
øÒ
ë^
ø
êN
øŞ
êN
ø~
ê
øÒ+r&WGW&â
é^
ø~
éş
øŞ
é^
ë^
ø
êî
øÒs°¢7F–öâæöæ6Æ–6³Ö7–æ2‚“Óç°¢–b‚Fö7VÖVçBæFVfVÇEf–Wræ6öæf—&Ò‚~
è~
ê
øŞ
êB–ç6W'BŞ
é
êî
ëş
ë~
ëş
ê
ëş
ë.
ëş
ë
ø
ê
øŞ
êN
ø
é^
ëN
ë
øŞ
ë
ëòÂ
ê®
ëN
ø
êò¦ö"
ê®
øn
êş
ë
ø
éş
ê
øÒ
êN
ê
ëò
ê®
ëî
é^
øŞ
ë
ëş
ë.
øÒ
ë^
ø
êN
øŞ
êN
ø
é
øŞ
é^
ë>
ëãòr’—&WGW&ã°¢6öç7BVæCÖFö7VÖVçBæFVfVÇEf–Wrç&ö×B‚~
é^
ëN
éş
øŞ
éş
ø
êî
øŞ
ê®
ø¾
êN
ø
êî
ëş
ë~
ëş
ê
ëş
ë.
øÒ
è~
ë
ø
ê
øŞ
êBVæB6÷VçB
êN
øn
ë
ëş
êş
ëî
ë^
ëş
éş
øŞ
éş
ëî
ë.
øÒ
é^
ëî
ë.
ëş
êş
ëî
éR
ë^
ëş
éş
ø
é
øŞ
éR“¢rÂrr“°¢–b†VæCÓÓÖçVÆÂ—&WGW&ã°¢6öç7Bæ÷FSÖFö7VÖVçBæFVfVÇEf–Wrç&ö×B‚~
êî
ø
êN
ëò
è^
ë>
ë^
ø
é^
ø
ë
ëş
ê®
øŞ
ê®
ø
è
êN
ëã¢2–æ6ƒ²
ë^
ëş
ë
ø
ê®
øŞ
ê®
êî
øÒ“¢rÂrr“°¢–b†æ÷FSÓÓÖçVÆÂ—&WGW&ã°¢–b‡6VÆV7FVB‚“òæ&F6„–BÓÖ&F6‚æ&F6„–GÇÇ6VÆV7FVD÷W&F–öâ‚“òæçVÖ&W"ÓÖ÷æçVÖ&W"—&WGW&ã°¢7F–öâæF—6&ÆVC×G'VS°¢G'—°¢6öç7B6fVCÖv—B'&–FvRç&WVW7D&÷…&WGW&â‡¶FFS¦FFRçfÇVRÆ&F6„–C¦&F6‚æ&F6„–BÇ6–FS¦÷æçVÖ&W"Æ—77VT–C¦—77VRæ—77VT–BÇ‡—6–6Ã§G'VRÆö'6W'fVDVæD6÷VçC¦VæBÇ&VÖ–æ–ætæ÷FS¦æ÷FWÒ“°¢&WGW&åF–6¶WG5·6fVBç&WVW7D–EÓ×·&WVW7D–C§6fVBç&WVW7D–BÆ—77VT–C¦—77VRæ—77VT–BÇ7FGW3¢uTäD”ärrÆ&÷…&WGW&åc§G'VRÆ7F–öã¢u%EõU4TEõ$UEU$âwÓ°¢6†6&BÂu¶FFÖ–ç6W'B×6Æ÷EÒr’æf÷$V6‚‡6Æ÷CÓç6Æ÷Bç&Vg&W6„–ç6W'DÆ—7Còâ‚’“°¢&VG&tÖ6†–æTVFvW2‚“°¢Ö6F6‚†W'&÷"—·&÷rçFW‡D6öçFVçCÖW'&÷"æÖW76vS¶7F–öâæF—6&ÆVCÖfÇ6S·Ğ¢Ó°¢–b†—77VRç&W÷'D&F6‚bf—77VRç&W÷'E6–FRbfæÖVE÷6—F–öâ†—77VRçFööÅ÷6—F–öâ’bgG—Vöb'&–FvRç&WVW7D6öçF–çVTVFvSÓÓÒvgVæ7F–öâr—°¢6öç7B¶VWÖFö7VÖVçBæ7&VFTVÆVÖVçB‚v'WGFöâr“¶¶VWçG—SÒv'WGFöâs¶¶VWçFW‡D6öçFVçCÒt6öçF–çVRVFvRr¶—77VRæ7W'&VçDVFvTçVÖ&W#°¢¶VWæöæ6Æ–6³Ö7–æ2‚“Óç°¢6öç7B6÷VçCÖFö7VÖVçBæFVfVÇEf–Wrç&ö×B‚~
è^
êN
ør–ç6W'BòVFvR
ê®
ø®
ë
ø
êN
øŞ
êN
ëş
êş
ëş
ë
ø
ê
øŞ
êN
ëî
ë.
øÒÂ¦ö"
êî
ëî
ë
ø
êî
øŞ
ê®
ø¾
êN
ø
êî
øn
ë~
ëş
ê
ëş
ë.
øÒ
è
ë>
øŞ
ë26÷VçB
êî
éş
øŞ
éş
ø
êî
øÒ
é^
ø®
éş
ø
é
øŞ
éS¢rÂrr“°¢–b†6÷VçCÓÓÖçVÆÇÇÇ6VÆV7FVB‚“òæ&F6„–BÓÖ&F6‚æ&F6„–GÇÇ6VÆV7FVD÷W&F–öâ‚“òæçVÖ&W"ÓÖ÷æçVÖ&W"—&WGW&ã°¢¶VWæF—6&ÆVC×G'VS¶7F–öâæF—6&ÆVC×G'VS°¢G'—°¢6öç7B6fVCÖv—B'&–FvRç&WVW7D6öçF–çVTVFvR‡¶FFS¦FFRçfÇVRÆ&F6„–C¦&F6‚æ&F6„–BÇ6–FS¦÷æçVÖ&W"Æ—77VT–C¦—77VRæ—77VT–BÆ6÷VçBÆ¶VWÖ÷VçFVC§G'VWÒ“°¢&WGW&åF–6¶WG5·6fVBç&WVW7D–EÓ×·&WVW7D–C§6fVBç&WVW7D–BÆ—77VT–C¦—77VRæ—77VT–BÇ7FGW3¢uTäD”ärrÆ6öçF–çVTVFvUc§G'VRÆ7F–öã¢u%EõU4TEõ$UEU$âwÓ°¢&VG&tÖ6†–æTVFvW2‚“°¢Ö6F6‚†W'&÷"—·&÷rçFW‡D6öçFVçCÖW'&÷"æÖW76vS¶¶VWæF—6&ÆVCÖfÇ6S¶7F–öâæF—6&ÆVCÖfÇ6S·Ğ¢Ó°¢öÆD–ç6W'D&÷‚æVæB†¶VW“°¢Ğ¢öÆD–ç6W'D&÷‚æVæB†7F–öâ“°¢Ğ¢Ğ¢VFvT÷fW'f–Wræ†–FFVãÒ÷ÇÂÖ6†–æS¶VFvT÷fW'f–Wrç&WÆ6T6†–ÆG&Vâ‚“°¢–b‚VFvT÷fW'f–Wræ†–FFVâ—°¢6öç7BVæF–æs×fÇVW2†—77VUF–6¶WG2’æf–ÇFW"‡CÓçBç7FGW3ÓÓÒuTäD”ärrbg66÷VD¦ö$–ç6W'B‡BÆ&F6‚Æ÷ÆÆÆ÷vVB’“°¢–b‡VæF–æræÆVæwF‚—°¢6öç7B†–çCÖFö7VÖVçBæ7&VFTVÆVÖVçB‚wr“¶†–çBçFW‡D6öçFVçC×VæF–æræÆVæwF‚²r
ê®
ø
êN
ëş
êò–ç6W'B
é^
ø¾
ë
ëş
é^
øŞ
é^
ø‚+r7Fö6²—77VR
è
ë
ø
êN
ëò
ê
ëş
ë.
ø
ë^
ø‚s¶VFvT÷fW'f–WræVæB††–çB“°¢Ğ¢6öç7B&WVW7CÖFö7VÖVçBæ7&VFTVÆVÖVçB‚v'WGFöâr“·&WVW7BçG—SÒv'WGFöâs·&WVW7Bæ6Æ74æÖSÒvVFvRÖæWrÖ7F–öâs°¢&WVW7BçFW‡D6öçFVçCÒ~
ê®
ø
êN
ëş
êò–ç6W'B
é^
ø~
éş
øŞ
é^
ë^
ø
êî
øÒs°¢&WVW7Bæöæ6Æ–6³Ò‚“Óç°¢6öç7B6Æ÷G3×6†6&BÂu¶FFÖ–ç6W'B×6Æ÷EÒr“°¢ÆWBF&vWC×6Æ÷G2æf–æB‡ƒÓâf–VÆB‡‚Ât–ç6W'Bò'&æBòw&FRr’çfÇVRbg‚æFF6WBæ—77VUVæF–ærÓÒwG'VRr“°¢–b‚F&vWBbg6Æ÷G2æÆVæwFƒÃb—¶FD–ç6W'Bæ6Æ–6²‚“·F&vWC×6†6&BÂu¶FFÖ–ç6W'B×6Æ÷EÒr’æB‚Ó“·Ğ¢–ç6W'Dw&÷Wæ÷Vã×G'VS°¢–b‡F&vWB—F&vWBæ÷VäæWt–ç6W'B‚“°¢VÇ6W¶VFvT7F–öå7FGW2æ†–FFVãÖfÇ6S¶VFvT7F–öå7FGW2çFW‡D6öçFVçCÒ~
è~
ê
øŞ
êB¦ö"Ş
ë.
øÒ
èn
ë
ø–ç6W'B&÷w2
ê
ëş
ë
êî
øŞ
ê®
ëş
êş
ëş
ë
ø
é^
øŞ
é^
øâs·Ğ¢Ó°¢–b‡7v—F6†VBç6öÖR†“Óâ66÷VD¦ö$–ç6W'B†’Æ&F6‚Æ÷ÆÆÆ÷vVB’bf’ç&W÷'D&F6‚bf’ç&W÷'E6–FRb`¢’çfW&–f–6F–öäÖWF†öCÓÓÒtDÔ”åôÔåTÂrbf’æ÷væW%V–CÓÓ×&öf–ÆRçV–Bbf’çVçF—G“ÓÓÓbfæÖVE÷6—F–öâ†’çFööÅ÷6—F–öâ’b`¢’æÖ6†–æTÆ–fTÖævVEc’bgG—Vöb'&–FvRç&WVW7D6öçF–çVTVFvSÓÓÒvgVæ7F–öâr—°¢6öç7B¶VWÖFö7VÖVçBæ7&VFTVÆVÖVçB‚v'WGFöâr“¶¶VWçG—SÒv'WGFöâs¶¶VWæ6Æ74æÖSÒvVFvRÖæWrÖ7F–öâs¶¶VWçFW‡D6öçFVçCÒt6öçF–çVRVFvRs°¢¶VWæöæ6Æ–6³Ò‚“Óç¶öÆD–ç6W'D&÷‚æ÷Vã×G'VS¶öÆD–ç6W'D&÷‚çVW'•6VÆV7F÷"‚w7VÖÖ'’r“òæfö7W2‚“¶öÆD–ç6W'D&÷‚ç67&öÆÄ–çFõf–Wsòâ‡¶&Æö6³¢væV&W7BwÒ“·Ó°¢VFvT÷fW'f–WræVæB†¶VW“°¢Ğ¢VFvT÷fW'f–WræVæB‡&WVW7B“°¢Ğ¢–b†VFvT÷fW'f–Wræ†–FFVâ—&WGW&ã°¢6öç7B†VF–æsÖFö7VÖVçBæ7&VFTVÆVÖVçB‚w7G&öærr“¶†VF–ærçFW‡D6öçFVçCÖÖ6†–æTÆ&VÂ†Ö6†–æR’²r+r
è~
ê
øŞ
êB¦ö"–ç6W'BVFvW2s°¢VFvT÷fW'f–WræVæB††VF–ær“°¢–b‚7F—fRæÆVæwF‚—¶6öç7B&÷sÖFö7VÖVçBæ7&VFTVÆVÖVçB‚w6ÖÆÂr“·&÷rçFW‡D6öçFVçCÒ~
è~
ê
øŞ
êB¦ö"Ş
é^
øŞ
é^
ø–ç6W'B
è~
ê
øŞ
ê
ø
êî
øÒ
è~
ê>
ø
é^
øŞ
é^
ê®
øŞ
ê®
éş
ë^
ëş
ë.
øŞ
ë.
ø‚âs¶VFvT÷fW'f–WræVæB‡&÷r“·Ğ¢f÷"†6öç7B—77VRöb7F—fR—°¢6öç7BF—FÆSÖFö7VÖVçBæ7&VFTVÆVÖVçB‚w7G&öærr“·F—FÆRæ6Æ74æÖSÒv6ö×7BÖ–ç6W'BÖÆ&VÂs°¢F—FÆRçFW‡D6öçFVçCÕ·÷6—F–öäÆ&VÂ†—77VRçFööÅ÷6—F–öâ’Æ—77VRæ–ç6W'DæÖWÇÆ—77VRç6·RÆ—77VRæ'&æBÆ—77VRæw&FUÒæf–ÇFW"„&ööÆVâ’æ¦ö–â‚r+rr“°¢6öç7B7G&—Ö6ö×7DVFvU7G&—†Fö7VÖVçBÆVFvTF—7Æ•&÷w2†—77VR’æÖ†SÓâ‡²ââæRÆÆ–fU–V6W3¦RçF÷FÂÇ7F'D6÷VçC¦Rç7F'BÆVæD6÷VçC¦RæVæGÒ’’“°¢6öç7B&÷sÖFö7VÖVçBæ7&VFTVÆVÖVçB‚w6V7F–öâr“·&÷ræ6Æ74æÖSÒv6ö×7BÖÆ—fRÖ–ç6W'Bs°¢6öç7B'WGFöç3ÖFö7VÖVçBæ7&VFTVÆVÖVçB‚vF—br“¶'WGFöç2æ6Æ74æÖSÒv6ö×7BÖÆ—fRÖ7F–öç2s°¢&÷ræVæB‡F—FÆRÇ7G&—Æ'WGFöç2“¶VFvT÷fW'f–WræVæB‡&÷r“°¢–b†÷bf—77VRçVçF—G“ÓÓÓbf—77VRæÖ6†–æTÆ–fTÖævVEcÓ×G'VR—°¢6öç7B7F–öãÖFö7VÖVçBæ7&VFTVÆVÖVçB‚v'WGFöâr“¶7F–öâçG—SÒv'WGFöâs¶7F–öâæ6Æ74æÖSÒvVFvR×&–Ö'’Ö7F–öâs°¢6öç7BVÆ–v–&ÆSÖ—77VRçfW&–f–6F–öäÖWF†öCÓÓÒtDÔ”åôÔåTÂrbb†—77VRæ÷væW%V–CÓÓ×&öf–ÆRçV–GÇÆ—77VRæÖ6†–æU6†&VDÖ÷VçCÓÓ×G'VR“°¢6öç7BVFvSÖ—77VRæ7W'&VçDVFvTçVÖ&W#°¢7F–öâçFW‡D6öçFVçCÖVÆ–v–&ÆRbdçVÖ&W"æ—4–çFVvW"†VFvR’bfVFvSãbfVFvSÆ—77VRæVFvW5W$–ç6W'Cğ¢u&÷FFRVFvRr¶VFvR²r(i"r²†VFvR³“¢tVFvR&÷FF–öâs°¢–b†VÆ–v–&ÆRbdçVÖ&W"æ—4–çFVvW"†VFvR’bfVFvSãbfVFvSÆ—77VRæVFvW5W$–ç6W'B—°¢7F–öâæöæ6Æ–6³Ò‚“Óæfö7W4–ç6W'D7F–öâ†—77VRÂw&÷FFRr“°¢'WGFöç2æVæB†7F–öâ“°¢ÖVÇ6W°¢6öç7Bæ÷FSÖFö7VÖVçBæ7&VFTVÆVÖVçB‚w6ÖÆÂr“°¢æ÷FRçFW‡D6öçFVçCÖVÆ–v–&ÆRbfVFvSÓÓÖ—77VRæVFvW5W$–ç6W'Cğ¢~
é^
éş
ø
é®
ëòVFvRâ–ç6W'B
êî
ëî
ë
øŞ
ëò&WGW&â
é®
øn
êş
øŞ
êò7WW'f—6÷"Ş
é
è^
ê>
ø
é^
ø
é
øŞ
éRâs ¢~
è~
ê
øŞ
êB–ç6W'BŞ
é&÷FFR
é®
øn
êş
øŞ
êò
è^
ê
ø
êî
êN
ëò
è
ë
ø
êN
ëş
êş
ëî
é^
ë^
ëş
ë.
øŞ
ë.
ø‚â7WW'f—6÷"Ş
é
è^
ê>
ø
é^
ø
é
øŞ
éRâs°¢&÷ræVæB†æ÷FR“°¢Ğ¢Ğ¢–b†÷bf—77VRçVçF—G“ÓÓÓbb—77VRæÖ6†–æU6†&VDÖ÷VçB—°¢6öç7BFCÖFö7VÖVçBæ7&VFTVÆVÖVçB‚v'WGFöâr“¶FBçG—SÒv'WGFöâs°¢FBçFW‡D6öçFVçCÒ~
è~
ê
øŞ
êB¦ö"&W÷'BŞ
ë.
øÒ
é®
ø~
ë
øŞ
é^
øŞ
é^
ë^
ø
êî
øÒs°¢FBæöæ6Æ–6³Ò‚“Óç°¢fö7W4–ç6W'D7F–öâ†—77VRÂw&W÷'Br“°¢Ó°¢'WGFöç2æVæB†FB“°¢Ğ¢–b‚7G&—æ6†–ÆG&VâæÆVæwF‚—°¢6öç7Bæ÷FSÖFö7VÖVçBæ7&VFTVÆVÖVçB‚w6ÖÆÂr“¶æ÷FRçFW‡D6öçFVçCÒ~(	Bs·&÷ræVæB†æ÷FR“°¢Ğ¢Ğ¢Ó°¢6öç7B'WGFöç3×6†6&BÂv'WGFöå·G—SÖ'WGFöåÒr“°¢6öç7BFD–ç6W'CÖ'WGFöç2æf–æB†#Óæ"çFW‡D6öçFVçBæ–æ6ÇVFW2‚tFB–ç6W'Br’“°¢6öç7BFD¦ö#Ö'WGFöç2æf–æB†#Óæ"çFW‡D6öçFVçBæ–æ6ÇVFW2‚tFB¦ö"r’“°¢6öç7BVFvT7F–öå7FGW3ÖFö7VÖVçBæ7&VFTVÆVÖVçB‚wr“°¢VFvT7F–öå7FGW2ç6WDGG&–'WFR‚w&öÆRrÂw7FGW2r“¶VFvT7F–öå7FGW2æ†–FFVã×G'VS°¢VFvT÷fW'f–WrægFW"†VFvT7F–öå7FGW2“°¢gVæ7F–öâfö7W4–ç6W'D7F–öâ†—77VRÆ¶–æB—°¢–b‚66÷VD¦ö$–ç6W'B†—77VRÇ6VÆV7FVB‚’Ç6VÆV7FVD÷W&F–öâ‚’ÆÆÆ÷vVB’—&WGW&ã°¢6öç7B6Æ÷G3×6†6&BÂu¶FFÖ–ç6W'B×6Æ÷EÒr“°¢6öç7BW†—7F–æs×6Æ÷G2æf–æB‡ƒÓæf–VÆB‡‚Ât–ç6W'Bò'&æBòw&FRr’çfÇVSÓÓÖ—77VRæ—77VT–B“°¢ÆWBF&vWCÖW†—7F–æwÇÇ6Æ÷G2æf–æB‡ƒÓâf–VÆB‡‚Ât–ç6W'Bò'&æBòw&FRr’çfÇVRbg‚æFF6WBæ—77VUVæF–ærÓÒwG'VRr“°¢–b‚F&vWBbg6Æ÷G2æÆVæwFƒÃb—¶FD–ç6W'Bæ6Æ–6²‚“·F&vWC×6†6&BÂu¶FFÖ–ç6W'B×6Æ÷EÒr’æB‚Ó“·Ğ¢–ç6W'Dw&÷Wæ÷Vã×G'VS°¢–b‚F&vWB—°¢VFvT7F–öå7FGW2æ†–FFVãÖfÇ6S°¢VFvT7F–öå7FGW2çFW‡D6öçFVçCÒ~
è~
ê
øŞ
êB¦ö"Ş
ë.
øÒ
èn
ë
ø–ç6W'B&÷w2
ê
ëş
ë
êî
øŞ
ê®
ëş
êş
ëş
ë
ø
é^
øŞ
é^
øâ
è~
ê
øŞ
êB–ç6W'B
èş
ë
øŞ
é^
ê
ë^
ør
ê®
êN
ëş
ë^
ø
é®
øn
êş
øŞ
êB&÷rŞ
é
êN
øÒ
êN
ëş
ë
é
øŞ
éRâs°¢&WGW&ã°¢Ğ¢VFvT7F–öå7FGW2æ†–FFVã×G'VS°¢–b‚W†—7F–ær—F&vWBæ&–æE&W÷'FVD–ç6W'B†—77VRæ—77VT–B“°¢–b†¶–æCÓÓÒw&÷FFRr—F&vWBæ÷Vä–ç6W'E&÷FF–öâ‚“°¢VÇ6R°¢6öç7B7F'C×2‡F&vWBÂu¶FF×6VvÖVçB×7F'EÒr“°¢7F'Bç67&öÆÄ–çFõf–Wsòâ‡¶&Æö6³¢v6VçFW"wÒ“·7F'Bæfö7W2‚“°¢Ğ¢Ğ¢6&BæFF6WBæVçG'”6Æ÷6VCÒvfÇ6Rs°¢6öç7B6Æ÷6SÖFö7VÖVçBæ7&VFTVÆVÖVçB‚v'WGFöâr“°¢6Æ÷6RçG—SÒv'WGFöâs°¢6Æ÷6RçFW‡D6öçFVçCÒt¦ö"6Æ÷6Rs°¢6Æ÷6Rç6WDGG&–'WFR‚v&–×&W76VBrÂvfÇ6Rr“°¢FD¦ö"æ&Vf÷&R†6Æ÷6R“°¢6öç7B–æfóÖFö7VÖVçBæ7&VFTVÆVÖVçB‚w7âr“°¢–æfòæ6Æ74æÖSÒv×WFVBs°¢FD¦ö"ç&VçDVÆVÖVçBægFW"†–æfò“°¢6öç7Bæ÷FW3ÖFö7VÖVçBæ7&VFTVÆVÖVçB‚vFWF–Ç2r“¶æ÷FW2æ6Æ74æÖSÒw&W÷'BÖ†VÇs°¢6öç7BFövvÆSÖFö7VÖVçBæ7&VFTVÆVÖVçB‚w7VÖÖ'’r“·FövvÆRçFW‡D6öçFVçCÒ~
é^
ëî
ë
ê>
êî
øÒò
è^
éş
ø
êN
øŞ
êB
ê
éş
ë^
éş
ëş
é^
øŞ
é^
ø‚
ë^
ëş
ë
ø
ê®
øŞ
ê®
êî
øÒ+rFÖ–â
ê®
ëş
ê
øŞ
ê
ë
øÒ
é®
ø~
ë
øŞ
é^
øŞ
é^
ë.
ëî
êî
øÒ’s°¢æ÷FW2æVæB‡FövvÆR“°¢6öç7B7F÷Æ&VÃÖFö7VÖVçBæ7&VFTVÆVÖVçB‚vÆ&VÂr’Â7F÷–çWCÖFö7VÖVçBæ7&VFTVÆVÖVçB‚v–çWBr“°¢7F÷Æ&VÂçFW‡D6öçFVçCÒtF÷vçF–ÖR†Ö–â’s·7F÷–çWBçG—SÒvçVÖ&W"s·7F÷–çWBæÖ–ãÒss·7F÷–çWBç7FWÒss·7F÷–çWBæFF6WBç7F÷Ö–çWFW3Òrs·7F÷Æ&VÂæVæB‡7F÷–çWB“¶æ÷FW2æVæB‡7F÷Æ&VÂ“°¢6öç7BçVÖ&W$f–VÆCÒ†Æ&VÂÆ¶W’“Óç°¢6öç7B&÷sÖFö7VÖVçBæ7&VFTVÆVÖVçB‚vÆ&VÂr’Â–çWCÖFö7VÖVçBæ7&VFTVÆVÖVçB‚v–çWBr“°¢&÷rçFW‡D6öçFVçCÖÆ&VÃ¶–çWBçG—SÒvçVÖ&W"s¶–çWBæÖ–ãÒss¶–çWBç7FWÒss¶–çWBç6WDGG&–'WFR†¶W’Ârr“·&÷ræVæB†–çWB“¶æ÷FW2æVæB‡&÷r“°¢Ó°¢çVÖ&W$f–VÆB‚uÆææVB¦ö"F–ÖR†Ö–âÂW†6ÇVF–ær'&V·2’rÂvFF×ÆâÖÖ–çWFW2r“°¢6öç7B67&&÷sÖFö7VÖVçBæ7&VFTVÆVÖVçB‚vF—br“·67&&÷ræ6Æ74æÖSÒwV–6²×67&s°¢6öç7B67&Æ&VÃÖFö7VÖVçBæ7&VFTVÆVÖVçB‚vÆ&VÂr’Â67&6†V6³ÖFö7VÖVçBæ7&VFTVÆVÖVçB‚v–çWBr“°¢67&6†V6²çG—SÒv6†V6¶&÷‚s·67&6†V6²æFF6WBç67&&VÖ÷fVCÒrs·67&Æ&VÂæVæB‡67&6†V6²Âr67&&VÖ÷fÂƒRÖ–â’r“°¢6öç7B67&Ö÷&SÖFö7VÖVçBæ7&VFTVÆVÖVçB‚vFWF–Ç2r’Â67&F—FÆSÖFö7VÖVçBæ7&VFTVÆVÖVçB‚w7VÖÖ'’r“°¢67&F—FÆRçFW‡D6öçFVçCÒtF–ffW&VçBF–ÖRs·67&Ö÷&Ræ†–FFVã×G'VS·67&Ö÷&RæVæB‡67&F—FÆR“°¢6öç7B67&7GVÃÖFö7VÖVçBæ7&VFTVÆVÖVçB‚v–çWBr“·67&7GVÂçG—SÒvçVÖ&W"s·67&7GVÂæÖ–ãÒss·67&7GVÂç7FWÒss°¢67&7GVÂæ–çWDÖöFSÒvçVÖW&–2s·67&7GVÂæFF6WBç67&7GVÃÒrs·67&7GVÂçfÇVSÒsRs°¢6öç7B7GVÄÆ&VÃÖFö7VÖVçBæ7&VFTVÆVÖVçB‚vÆ&VÂr“¶7GVÄÆ&VÂæVæB‚t7GVÂ67&Ö–çWFW2rÇ67&7GVÂ“·67&Ö÷&RæVæB†7GVÄÆ&VÂ“°¢6öç7B67&Ö–çWFW3ÖFö7VÖVçBæ7&VFTVÆVÖVçB‚v–çWBr“·67&Ö–çWFW2çG—SÒv†–FFVâs·67&Ö–çWFW2æFF6WBç67&Ö–çWFW3Òrs°¢6öç7B67&6†ö–6SÖFö7VÖVçBæ7&VFTVÆVÖVçB‚w6VÆV7Br“·67&6†ö–6RæFF6WBç67&6†ö–6SÒrs°¢6WD÷F–öç2‡67&6†ö–6RÂu6VÆV7B&V6öârÅ45$õ$T4ôå2æÖ‡#Óå·"Ç%Ò’“°¢67&&÷ræVæB‡67&Æ&VÂÇ67&Ö÷&RÇ67&Ö–çWFW2“°¢6öç7BVW7F–öãÖFö7VÖVçBæ7&VFTVÆVÖVçB‚wr“·VW7F–öâç6WDGG&–'WFR‚vFF×F–ÖR×VW7F–öârÂrr“·VW7F–öâç6WDGG&–'WFR‚w&öÆRrÂw7FGW2r“·VW7F–öâæÆæsÒwFs¶æ÷FW2æVæB‡VW7F–öâ“°¢f÷"†6öç7B¶¶W’ÆÆ&VÅÒöbµ²w&V6öârÂtF÷vçF–ÖRòÆ÷r÷WGWB&V6öâuÒÅ²wF–ÖTvrÂuÆææVBF–ÖRv&V6öâuÒÅ²w6WGWrÂu6WGWFVÆ’&V6öâuÒÅ²w67&rÂu67&†æFÆ–ærFVÆ’&V6öâuÒÅ²v7F–öârÂt6÷'&V7F—fR7F–öâuÕÒ—°¢6öç7Bw&W#ÖFö7VÖVçBæ7&VFTVÆVÖVçB‚vÆ&VÂr’Æ&÷ƒÖFö7VÖVçBæ7&VFTVÆVÖVçB‚wFW‡F&Vr“°¢w&W"çFW‡D6öçFVçCÖÆ&VÃ¶&÷‚æÖ„ÆVæwFƒÓ#¶&÷‚æFF6WBæ¦ö$6÷7Dæ÷FSÖ¶W“¶&÷‚ç&÷w3Ó#°¢–b†¶W“ÓÓÒw67&r—w&W"æVæB‡67&6†ö–6R“°¢w&W"æVæB†&÷‚“¶æ÷FW2æVæB‡w&W"“¶FEFÖ–ÄÖ–2†&÷‚Ç·V”ÆæwVvS¢vVârÆ6öç6VçD¶W“§&öf–ÆRæ7F—fSÓÓ×G'VS÷&öf–ÆRçV–C§VæFVf–æVBÀ¢Ö…&V6öäÆVæwFƒ¢‚“Óæ¶W“ÓÓÒw67&rbg67&6†ö–6RçfÇVRbg67&6†ö–6RçfÇVRÓÒt÷F†W"só#Ò‡67&6†ö–6RçfÇVRæÆVæwF‚³2“£#ÆvWE66÷S¢‚“Óä¥4ôâç7G&–æv–g’…¶FFRçfÇVRÇ&öf–ÆRç6†–gBÀ¢f–VÆB†6&BÂt¦ö"òG&v–ærr’çfÇVRÆf–VÆB†6&BÂtÖ6†–æRò6–FRr’çfÇVRÆ¶W•Ò—Ò“°¢–b†¶W“ÓÓÒw67&r—·w&W"æ†–FFVã×G'VS·w&W"ææW‡DVÆVÖVçE6–&Æ–æræ†–FFVã×G'VS·w&W"ææW‡DVÆVÖVçE6–&Æ–æræFF6WBç67&fö–6SÒrs·Ğ¢Ğ¢–æfòægFW"†æ÷FW2“¶æ÷FW2æ&Vf÷&R‡67&&÷r“°¢6&BçWFFTFVÆ•FööÇ3ÖFDFVÆ•&V6öåFööÇ2†æ÷FW2“°¢6öç7B7–æ567&Ò‚“Óç°¢67&Ö÷&Ræ†–FFVãÒ67&6†V6²æ6†V6¶VC°¢–b‚67&6†V6²æ6†V6¶VB—·67&7GVÂçfÇVSÒsRs·67&Ö÷&Ræ÷VãÖfÇ6S·Ğ¢67&Ö–çWFW2çfÇVS×67&6†V6²æ6†V6¶VC÷67&7GVÂçfÇVS¢ss°¢6öç7B&V6öåw&×2†æ÷FW2Âu¶FFÖ¦ö"Ö6÷7BÖæ÷FSÒ'67&%Òr’ç&VçDVÆVÖVçBÆ÷fW#ÔçVÖ&W"‡67&Ö–çWFW2çfÇVR“ãS°¢&V6öåw&æ†–FFVãÒ÷fW#·2†æ÷FW2Âu¶FF×67&×fö–6UÒr’æ†–FFVãÒ÷fW#°¢–b†÷fW"–æ÷FW2æ÷Vã×G'VS°¢&Vg&W6…F–Ö–ær‚“°¢Ó°¢67&6†V6²æFDWfVçDÆ—7FVæW"‚v6†ævRrÇ7–æ567&“·67&7GVÂæFDWfVçDÆ—7FVæW"‚v–çWBrÇ7–æ567&“°¢gVæ7F–öâÖ&´÷Vâ‚—°¢6&BæFF6WBæVçG'”6Æ÷6VCÒvfÇ6Rs°¢FVÆWFR6&BæFF6WBæ6Æ÷6UF–ÖS°¢FVÆWFR6&BæFF6WBæ6Æ÷6TÖ6†–æS°¢6Æ÷6RçFW‡D6öçFVçCÒt¦ö"6Æ÷6Rs°¢6Æ÷6Rç6WDGG&–'WFR‚v&–×&W76VBrÂvfÇ6Rr“°¢Ğ¢gVæ7F–öâ6WE7VvvW7FVD–â†æW‡B—°¢6öç7B6&G3×6†VF—F÷'2Âs§66÷Râ6V7F–öâr’Â&Wf–÷W3Ö6&G5¶6&G2æ–æFW„öb†æW‡B’ÓÓ°¢6öç7B÷ÖæW‡Bç6VÆV7FVD÷W&F–öãòâ‚“°¢–b‚&Wf–÷W3òæFF6WBæ6Æ÷6UF–ÖWÇÇ&Wf–÷W2æFF6WBæ6Æ÷6TÖ6†–æRÓÖ÷òæÖ6†–æR—&WGW&ã°¢6öç7B–çWC×2†æW‡BÂu¶&–ÖÆ&VÃÒ$–âF–ÖR%Òr“°¢–b†–çWBçfÇVRçG&–Ò‚’—&WGW&ã°¢6öç7B¶‚ÆÕÓ×&Wf–÷W2æFF6WBæ6Æ÷6UF–ÖRç7Æ—B‚s¢r’æÖ„çVÖ&W"“°¢–çWBçfÇVSÕ7G&–ær†‚S'ÇÃ"’²s¢rµ7G&–ær†Ò’çE7F'Bƒ"Âsr“°¢2†æW‡BÂu¶&–ÖÆ&VÃÒ$–âW&–öB%Òr’çfÇVSÖƒÃ#òtÒs¢uÒs°¢Ğ¢gVæ7F–öâFV6–FT6Æ÷6R†f÷&6R—°¢–b‚6VÆV7FVB‚—ÇÂ6–FRçfÇVR—¶–b†f÷&6R––æfòçFW‡D6öçFVçCÒu6VÆV7B¦ö"æB6–FRâs·&WGW&ã·Ğ¢6öç7B#×6VÆV7FVB‚’Â÷×6VÆV7FVD÷W&F–öâ‚“°¢6öç7BVçG'”&Ææ6SÖ÷ç&VÖ–æ–æuG“óôÖF‚æÖ‚ƒÆ"çF&vWEG’ÔçVÖ&W"†÷æ6ö×ÆWFVEG—ÇÃ’“°¢6öç7B7GVÃ×2†6&BÂu¶&–ÖÆ&VÃÒ%&öGV6VBVçF—G’%Òr’çfÇVS°¢–b†7GVÃÓÓÒrr—¶–b†f÷&6R––æfòçFW‡D6öçFVçCÒtVçFW"&öGV6VBVçF—G’âs·&WGW&ã·Ğ¢6öç7BÆÃ×6†VF—F÷'2Âs§66÷Râ6V7F–öâr’ÂCÖÆÂæ–æFW„öb†6&B“°¢6öç7B&–÷#ÖÆÂç6Æ–6RƒÆB’æf–ÇFW"‡ƒÓç‚æFF6WBæVçG'”6Æ÷6VCÓÓÒwG'VRrbff–VÆB‡‚Ât¦ö"òG&v–ærr’çfÇVSÓÓÖ¦ö"çfÇVRb`¢f–VÆB‡‚ÂtÖ6†–æRò6–FRr’çfÇVSÓÓ×6–FRçfÇVR’ç&VGV6R‚†âÇ‚“Óæâ´çVÖ&W"‡2‡‚Âu¶&–ÖÆ&VÃÒ%&öGV6VBVçF—G’%Òr’çfÇVWÇÃ’Ã“°¢ÆWBF–Ö–æs°¢G'—·F–Ö–æsÖVçG'”Ö–çWFW2†6Æö6´f–VÆG2†6&B’“·Ö6F6‡·Ğ¢6öç7B6öæf—&ÖVD÷WC×F–Ö–æsõ7G&–ær„ÖF‚æfÆö÷"‡F–Ö–æræ÷WDÖ–çWFW2óc’’çE7F'Bƒ"Âsr’²s¢rµ7G&–ær‡F–Ö–æræ÷WDÖ–çWFW2Sc’çE7F'Bƒ"Âsr“¢rs°¢G'—°¢6öç7B&W7VÇC×&ö¦V7D6Æ÷6R‡·F÷FÃ¤çVÖ&W"†"çF&vWEG’’ÆV&Æ–W#¤çVÖ&W"†"çF&vWEG’’ÖVçG'”&Ææ6R·&–÷"À¢7W'&VçC¤çVÖ&W"†7GVÂ’Æ7GVÄ÷WC¦6öæf—&ÖVD÷WBÆ7–6ÆS§'6T7–6ÆR†f–VÆB†6&BÂt7GVÂ7–6ÆR†Ö–ã§6V2’r’çfÇVR—Ò“°¢–b‚F–Ö–ær—°¢–b‡&W7VÇBç&V6†VGÇÆf÷&6R––æfòçFW‡D6öçFVçCÒtVçFW"7GVÂ–âæB÷WBF–ÖW2Fò6Æ÷6RF†—2VçG'’âs°¢&WGW&ã°¢Ğ¢–b‚&W7VÇBæ6Æ÷6VBbbf÷&6R—¶–æfòçFW‡D6öçFVçCÒu&VÖ–æ–æs¢r·&W7VÇBç&VÖ–æ–ær²r72r²‡&W7VÇBæW7F–ÖFVDÖ–çWFW3ÓÖçVÆÃòrs¢r+r&÷‚âr´ÖF‚æ6V–Â‡&W7VÇBæW7F–ÖFVDÖ–çWFW2’²rÖ–âBF†—27–6ÆRF–ÖRâr“·&WGW&ã·Ğ¢6&BæFF6WBæVçG'”6Æ÷6VCÒwG'VRs°¢6&BæFF6WBæ6Æ÷6UF–ÖSÖ6öæf—&ÖVD÷WC°¢6&BæFF6WBæ6Æ÷6TÖ6†–æSÖ÷æÖ6†–æS°¢6Æ÷6RçFW‡D6öçFVçCÒu&V÷Vâ¦ö"s¶6Æ÷6Rç6WDGG&–'WFR‚v&–×&W76VBrÂwG'VRr“°¢–æfòçFW‡D6öçFVçCÒt¦ö"VçG'’6Æ÷6VB+rr¶†Ò‡F–Ö–ærç'Vâ’²r'Vââr²‡&W7VÇBæ6Æ÷6VCğ¢uòVçF—G’&V6†VB‡VæF–ærFÖ–â&Wf–Wr’âs¢u&VÖ–æ–æs¢r·&W7VÇBç&VÖ–æ–ær²r72Fò6''’f÷'v&Bâr“°¢–b†ÆÅ¶B³Ò—6WE7VvvW7FVD–â†ÆÅ¶B³Ò“°¢Ö6F6‚†W'&÷"—¶–æfòçFW‡D6öçFVçCÖW'&÷"æÖW76vS·Ğ¢Ğ¢6Æ÷6RæFDWfVçDÆ—7FVæW"‚v6Æ–6²rÂ‚“Óç°¢–b†6&BæFF6WBæVçG'”6Æ÷6VCÓÓÒwG'VRr—¶Ö&´÷Vâ‚“¶–æfòçFW‡D6öçFVçCÒrs·&WGW&ã·Ğ¢FV6–FT6Æ÷6R‡G'VR“·&Vg&W6…F–Ö–ær‚“°¢Ò“°¢gVæ7F–öâ6WGW–ç6W'B†&Æö6²Ç6Æ÷B—°¢&Æö6²æFF6WBæ–ç6W'E6Æ÷CÕ7G&–ær‡6Æ÷B“°¢2†&Æö6²Âvƒ2r’çFW‡D6öçFVçCÒt–ç6W'Br·6Æ÷B²röbbs°¢6öç7B–ç6W'CÖf–VÆB†&Æö6²Ât–ç6W'Bò'&æBòw&FRr’ÆVFvSÖf–VÆB†&Æö6²Ât7W'&VçBVFvRr“°¢6öç7B6÷VçCÖf–VÆB†&Æö6²ÂuVçF—G’öâF†—2VFvRr’ÂÆ&VÃÖf–VÆB†&Æö6²ÂtVFvR7FGW2r“°¢6÷VçBçfÇVSÒrs²Æ&VÂçfÇVSÒrs²6÷VçBç&VDöæÇ“×G'VS°¢Æ&VÂç&VçDVÆVÖVçBæ†–FFVã×G'VS°¢6öç7BVFvT&ö&CÖFö7VÖVçBæ7&VFTVÆVÖVçB‚vF—br“°¢VFvT&ö&Bæ6Æ74æÖSÒwV–6²ÖVFvRÖ6ö×7Bs¶VFvT&ö&Bç6WDGG&–'WFR‚v&–ÖÆ&VÂrÂt–ç6W'BVFvR7FGW2r“°¢VFvT&ö&Bæ†–FFVã×G'VS°¢–ç6W'Bç&VçDVÆVÖVçBægFW"†VFvT&ö&B“°¢6öç7B7W'&VçD—77VSÒ‚“Óçf—6–&ÆT—77VW2‚’æf–æB†“Óæ’æ—77VT–CÓÓÖ–ç6W'BçfÇVR“°¢6öç7BVFvTÆ–Ö—CÖ“Óæ“òçVçF—G“ÓÓÓbdçVÖ&W"æ—56fT–çFVvW"†’æVFvW5W$–ç6W'B“ôÖF‚æÖ–âƒ#BÆ’æVFvW5W$–ç6W'B“£°¢6öç7BVFvU7FFSÒ†’Æâ“ÓæVFvTF—7Æ•&÷w2†’’æf–æB‡&÷sÓç&÷ræVFvSÓÓÖâ“òç7FFWÇÂuW6öÖ–ærs°¢6öç7BG&tVFvT&ö&CÒ‚“Óç°¢6öç7B&÷w3ÖVFvTF—7Æ•&÷w2†7W'&VçD—77VR‚’’æÖ†SÓâ‡²ââæRÆÆ–fU–V6W3¦RçF÷FÂÇ7F'D6÷VçC¦Rç7F'BÆVæD6÷VçC¦RæVæGÒ’“°¢6öç7B†—C×&÷w2æf–æB†SÓæRæVFvSÓÓÔçVÖ&W"†VFvRçfÇVR’“°¢–b††—Bbf6÷VçBçfÇVRÓÒrr—°¢†—Bç&W÷'E–V6W3ÔçVÖ&W"†6÷VçBçfÇVR“°¢–b††—BæÆ–fU–V6W3ÓÖçVÆÂ—¶†—Bç7F'D6÷VçC×&VD6÷VçB‡7F'BçfÇVR“¶†—BæVæD6÷VçC×&VD6÷VçB†VæBçfÇVR“·Ğ¢Ğ¢VFvT&ö&Bæ†–FFVãÒ&÷w2æÆVæwFƒ¶VFvT&ö&Bç&WÆ6T6†–ÆG&Vâ†6ö×7DVFvU7G&—†Fö7VÖVçBÇ&÷w2’“°¢Ó°¢6öç7B6÷VçDf–VÆCÒ‡&VçBÇF—FÆRÆ¶W’“Óç°¢6öç7Bw&ÖFö7VÖVçBæ7&VFTVÆVÖVçB‚vÆ&VÂr’Â&÷ƒÖFö7VÖVçBæ7&VFTVÆVÖVçB‚v–çWBr“°¢w&çFW‡D6öçFVçC×F—FÆS²&÷‚çG—SÒwFW‡Bs²&÷‚æ–çWDÖöFSÒvçVÖW&–2s²&÷‚æÖ„ÆVæwFƒÓ²&÷‚æWFö6ö×ÆWFSÒvöfbs°¢&÷‚ç6WDGG&–'WFR‚v&–ÖÆ&VÂrÇF—FÆR“²&÷‚æFF6WE¶¶W•ÓÒrs°¢w&æVæB†&÷‚“²&VçBæVæB‡w&“²&WGW&â&÷ƒ°¢Ó°¢6öç7B6VvÖVçCÖFö7VÖVçBæ7&VFTVÆVÖVçB‚vF—br“·6VvÖVçBæ6Æ74æÖSÒvVFvRÖ6÷VçFW"Öw&–Bs·6VvÖVçBæ†–FFVã×G'VS·6VvÖVçBæFF6WBæVFvU&W÷'E6VvÖVçCÒrs°¢6÷VçBç&VçDVÆVÖVçBæ&Vf÷&R‡6VvÖVçB“°¢6öç7B7F'CÖ6÷VçDf–VÆB‡6VvÖVçBÂu7F'B6÷VçBrÂw6VvÖVçE7F'Br’ÂVæCÖ6÷VçDf–VÆB‡6VvÖVçBÂtVæB6÷VçBrÂw6VvÖVçDVæBr“°¢6öç7B7W'&VçCÖFö7VÖVçBæ7&VFTVÆVÖVçB‚v÷WGWBr“¶7W'&VçBæ6Æ74æÖSÒvVFvRÖ6÷VçB×&W7VÇBs·6VvÖVçBæVæB†7W'&VçB“°¢6÷VçBç&VçDVÆVÖVçBæ†–FFVã×G'VS°¢6öç7B&ævSÒ‚“Óå·&VD6÷VçB‡7F'BçfÇVR’Ç&VD6÷VçB†VæBçfÇVR•Ó°¢6öç7BÆ—fT6÷VçCÒ‚“Óç°¢6öç7B¶Æ%Ó×&ævR‚“²6÷VçBçfÇVSÖÖçVÆÂbf"ÖçVÆÂbf#ãÖõ7G&–ær†"Ö“¢rs°¢7W'&VçBçFW‡D6öçFVçCÖ6÷VçBçfÇVRÓÒrsö6÷VçBçfÇVR²r72s¦ÖçVÆÂbf"ÖçVÆÃòtVæB6÷VçBÂ7F'B6÷VçBs¢~(	B72s°¢G&tVFvT&ö&B‚“°¢Ó°¢f÷"†6öç7B&÷‚öb·7F'BÆVæEÒ–&÷‚æFDWfVçDÆ—7FVæW"‚v–çWBrÂ‚“Óç¶&Æö6²ç&W6WE6¶—òâ‚“¶Æ—fT6÷VçB‚“·Ò“°¢6öç7BÖöFSÖFö7VÖVçBæ7&VFTVÆVÖVçB‚w6VÆV7Br’ÆÖöFTÆ&VÃÖFö7VÖVçBæ7&VFTVÆVÖVçB‚vÆ&VÂr“°¢ÖöFTÆ&VÂçFW‡D6öçFVçCÒt–ç6W'B7F–öâs¶ÖöFTÆ&VÂæVæB†ÖöFR“¶–ç6W'Bç&VçDVÆVÖVçBæ&Vf÷&R†ÖöFTÆ&VÂ“°¢ÖöFRæFF6WBæ–ç6W'DÖöFSÒrs°¢6WD÷F–öç2†ÖöFRÂu6VÆV7B–ç6W'BÖöFRrÅµ²täUrrÂtæWr–ç6W'BuÒÅ²u$õDDRrÂtVFvR&÷FF–öâuÒÅ²t4ôåD”åTRrÂt6öçF–çVR6ÖRVFvRuÕÒ“°¢ÖöFRçfÇVSÒt4ôåD”åTRs°¢ÖöFTÆ&VÂæ†–FFVã×G'VS°¢6öç7B7F–öä&#ÖFö7VÖVçBæ7&VFTVÆVÖVçB‚vF—br“¶7F–öä&"æ6Æ74æÖSÒwV–6²Ö–ç6W'BÖ7F–öç2s°¢7F–öä&"ç6WDGG&–'WFR‚w&öÆRrÂvw&÷Wr“¶7F–öä&"ç6WDGG&–'WFR‚v&–ÖÆ&VÂrÂt–ç6W'B7F–öâr“°¢6öç7B6†ö–6W3Õµ²t4ôåD”åTRrÂu6ÖRVFvRuÒÅ²u$õDDRrÂu&÷FFRVFvRuÒÅ²täUrrÂtæWr–ç6W'BuÕÓ°¢ÆWB7F–öä6†÷6VãÖfÇ6S°¢6öç7B7F–öä'WGFöç3Ö6†ö–6W2æÖ‚…·fÇVRÆæÖUÒ“Óç°¢6öç7B¶W“ÖFö7VÖVçBæ7&VFTVÆVÖVçB‚v'WGFöâr“¶¶W’çG—SÒv'WGFöâs¶¶W’çFW‡D6öçFVçCÖæÖS¶¶W’æFF6WBæ–ç6W'D7F–öã×fÇVS°¢¶W’ç6WDGG&–'WFR‚v&–×&W76VBrÂvfÇ6Rr“°¢¶W’æöæ6Æ–6³Ò‚“Óç°¢7F–öä6†÷6Vã×G'VS°¢ÖöFRçfÇVS×fÇVS·6WDÖöFR‡G'VR“¶&Æö6²ç&Vg&W6„–ç6W'DÆ—7B‚“°¢–b‡fÇVSÓÓÒu$õDDRr—¶ÖW76vRçFW‡D6öçFVçCÒrs¶fö7W5&÷FF–öä6÷VçB‚“·Ğ¢Ó¶7F–öä&"æVæB†¶W’“·&WGW&â¶W“°¢Ò“°¢ÖöFTÆ&VÂægFW"†7F–öä&"“°¢6öç7B–6µæVÃÖFö7VÖVçBæ7&VFTVÆVÖVçB‚vF—br“·–6µæVÂæ6Æ74æÖSÒwV–6²Ö–ç6W'B×–6·2s·–6µæVÂæ†–FFVã×G'VS°¢–6µæVÂç6WDGG&–'WFR‚v&–ÖÆ&VÂrÂt—77VVB–ç6W'G2öâF†—2Ö6†–æRr“¶7F–öä&"ægFW"‡–6µæVÂ“°¢6öç7B6öæf—&Õ6ÖSÖFö7VÖVçBæ7&VFTVÆVÖVçB‚v'WGFöâr“¶6öæf—&Õ6ÖRçG—SÒv'WGFöâs¶6öæf—&Õ6ÖRçFW‡D6öçFVçCÒt6öçF–çVR6ÖRVFvRs°¢6öæf—&Õ6ÖRæ6Æ74æÖSÒwV–6²Ö6öæf—&Ò×6ÖRs¶6öæf—&Õ6ÖRæ†–FFVã×G'VS·–6µæVÂægFW"†6öæf—&Õ6ÖR“°¢6öç7B6öçG&öÇ3ÖFö7VÖVçBæ7&VFTVÆVÖVçB‚vFWF–Ç2r’Ç7VÖÖ'“ÖFö7VÖVçBæ7&VFTVÆVÖVçB‚w7VÖÖ'’r“°¢7VÖÖ'’çFW‡D6öçFVçCÒt–ç6W'BFWF–Ç2s¶6öçG&öÇ2æVæB‡7VÖÖ'’“°¢&Æö6²æVæB†6öçG&öÇ2“°¢6öç7BÖW76vSÖFö7VÖVçBæ7&VFTVÆVÖVçB‚wr“¶ÖW76vRç6WDGG&–'WFR‚w&öÆRrÂw7FGW2r“¶&Æö6²æVæB†ÖW76vR“°¢&Æö6²æÖ&´–æ6ö×ÆWFT–ç6W'CÒ‚“Óç¶ÖW76vRçFW‡D6öçFVçCÒ~
è~
ê
øŞ
êB–ç6W'BŞ
ê
øÒ
ë~
ëş
ê®
øŞ
éş
øÒ
é^
ê>
é^
øŞ
é^
ø&W÷'BŞ
ë.
øÒ
é®
ø~
ë
øŞ
é^
øŞ
é^
ê®
øŞ
ê®
éş
ë^
ëş
ë.
øŞ
ë.
ø‚âVFvR
ë^
ë
ë.
ëî
ë
ø
êî
ëî
ë
ëî
êN
øâs·Ó°¢&Æö6²ç&W6WE6¶—Ò‚“Óç·Ó°¢6öç7B6VÆV7F÷#Ò‡F—FÆRÆ&–×F—FÆR“Óç°¢6öç7BÆ&VÃÖFö7VÖVçBæ7&VFTVÆVÖVçB‚vÆ&VÂr’ÆVÃÖFö7VÖVçBæ7&VFTVÆVÖVçB‚w6VÆV7Br“°¢Æ&VÂæVæB‡F—FÆRÆVÂ“¶VÂç6WDGG&–'WFR‚v&–ÖÆ&VÂrÆ&–“·&WGW&â¶Æ&VÂÆVÅÓ°¢Ó°¢6öç7B¶fÖ–Ç”Æ&VÂÆfÖ–Ç•Ó×6VÆV7F÷"‚t–ç6W'BG—Rr’Å·6—¦TÆ&VÂÇ6—¦UÓ×6VÆV7F÷"‚u6—¦Ròæ÷6R&F—W2r’À¢¶'&æDÆ&VÂÆ'&æEÓ×6VÆV7F÷"‚t'&æBr’Å·G—TÆ&VÂÇG—UÓ×6VÆV7F÷"‚tw&FRò7Fö6²—FVÒrÂt–ç6W'B6FÆöwVRr“°¢6WD÷F–öç2†fÖ–Ç’Âu6VÆV7BG—RrÇ–6´÷F–öç2‡7Fö6µ–6µ&÷w2ÂvÖöFVÂr’“°¢6öç7BÆö6F–öãÖFö7VÖVçBæ7&VFTVÆVÖVçB‚v÷WGWBr“¶Æö6F–öâæ6Æ74æÖSÒwV–6²Ö–ç6W'BÖÆö6F–öâs¶Æö6F–öâç6WDGG&–'WFR‚v&–ÖÆ&VÂrÂu7Fö6²Æö6F–öâr“°¢6öç7B·6V&6„Æ&VÂÇ6V&6…&W7VÇG5Ó×6VÆV7F÷"‚tÖF6†–ær7Fö6²—FV×2r“°¢6öç7B6V&6…w&ÖFö7VÖVçBæ7&VFTVÆVÖVçB‚vÆ&VÂr’Â6V&6„&÷ƒÖFö7VÖVçBæ7&VFTVÆVÖVçB‚v–çWBr“°¢6V&6„&÷‚çG—SÒw6V&6‚s·6V&6„&÷‚æWFö6ö×ÆWFSÒvöfbs°¢6V&6…w&æVæB‚u6V&6‚–ç6W'BÖ7FW"'’æÖRÂG—RÂ'&æB÷"w&FRrÇ6V&6„&÷‚“°¢6öç7B7Fö6´Æ&VÃ×#Óå·"æ—FVÒç7Fö6´6Æ73ÓÓÒtDTÔòsòtDTÔòDU5Bd•%5Bs¦çVÆÂÇ"æ—FVÒæFVÖô6ö×ç’Ç"æ—FVÒææÖRÇ"æ'&æBÇ"æ—FVÒæw&FRÄçVÖ&W"æ—56fT–çFVvW"‡"æ—FVÒæf–Æ&ÆR“÷"æ—FVÒæf–Æ&ÆR²r–â7Fö6²s¢u7Fö6²æ÷B6öæf—&ÖVBuÒæf–ÇFW"„&ööÆVâ’æ¦ö–â‚r+rr“°¢6öç7B6†÷tÖF6†W3Ò‚“Óç°¢6öç7BFW&Ó×6V&6„&÷‚çfÇVRçG&–Ò‚’çFôÆ÷vW$66R‚“°¢6V&6„Æ&VÂæ†–FFVãÒFW&Ó°¢6öç7B6ÆVã×cÓå7G&–ær‡cóòrr’çFôÆ÷vW$66R‚’ç&WÆ6R‚õµæ×£Ó•ÒörÂrr“°¢6öç7B6†÷'F†æC×FW&ÒæÖF6‚‚õâ…¶×¥Ò²•²âÕÒ²ƒó£²åÒ“ò…³C…Ò’Bò“°¢6öç7B†—G3×7Fö6µ–6µ&÷w2æf–ÇFW"‡#Óç°¢–b‡6†÷'F†æB—°¢6öç7B²ÆÖöFVÂÇ&F—W5Ó×6†÷'F†æC°¢6öç7B6—¦T6öFSÕ7G&–ær‡"ç6—¦Sóòrr’çG&–Ò‚’çFôÆ÷vW$66R‚“°¢&WGW&â6ÆVâ‡"æÖöFVÂ“ÓÓÖÖöFVÂbb†æWr&VtW‡‚rƒó¥çÅµãÓ•Ò“õÅÂâr·&F—W2²rƒó¢GÅµãÓ•Ò’r’çFW7B‡6—¦T6öFR—ÇÀ¢æWr&VtW‡‚uå³Ó•×³GÓr·&F—W2²rƒó¥ÅÂã²“òBr’çFW7B‡6—¦T6öFR’“°¢Ğ¢6öç7Bf–VÆG3Õ·"æ—FVÒç6·RÇ"æ—FVÒææÖRÇ"æÖöFVÂÇ"ç6—¦RÇ"æ'&æBÇ"æ—FVÒæw&FUÓ°¢6öç7Bæ÷&ÖÆ—¦VCÖ6ÆVâ‡FW&Ò“°¢6öç7BFö¶Vç3×FW&Òç7Æ—B‚õÇ2²ò’æÖ†6ÆVâ’æf–ÇFW"„&ööÆVâ“°¢&WGW&âæ÷&ÖÆ—¦VBbb†f–VÆG2ç6öÖR‡cÓæ6ÆVâ‡b’æ–æ6ÇVFW2†æ÷&ÖÆ—¦VB’—ÇÀ¢Fö¶Vç2æWfW'’‡Fö¶VãÓæf–VÆG2ç6öÖR‡cÓæ6ÆVâ‡b’æ–æ6ÇVFW2‡Fö¶Vâ’’’“°¢Ò“°¢6WD÷F–öç2‡6V&6…&W7VÇG2Æ†—G2æÆVæwFƒòt6†ö÷6RÖF6†–ær—FVÒs¢tæòÖF6†–ær–ç6W'BrÇFW&Óö†—G2ç6Æ–6RƒÃc’æÖ‡#Óå·"æ—FVÒç6·RÇ7Fö6´Æ&VÂ‡"•Ò“¥µÒ“°¢Ó°¢6V&6„Æ&VÂæ†–FFVã×G'VS°¢6V&6„&÷‚æFDWfVçDÆ—7FVæW"‚v–çWBrÇ6†÷tÖF6†W2“°¢6V&6…&W7VÇG2æFDWfVçDÆ—7FVæW"‚v6†ævRrÂ‚“Óç°¢6öç7B&÷s×7Fö6µ–6µ&÷w2æf–æB‡#Óç"æ—FVÒç6·SÓÓ×6V&6…&W7VÇG2çfÇVR“°¢–b‚&÷r—&WGW&ã°¢fÖ–Ç’çfÇVS×&÷ræÖöFVÂçFõWW$66R‚“¶f–ÆÅ6—¦W2‚“·6—¦RçfÇVS×&÷rç6—¦RçFõWW$66R‚“¶f–ÆÄ'&æG2‚“°¢'&æBçfÇVS×&÷ræ'&æBçFõWW$66R‚“¶f–ÆÅ7Fö6²‚“·G—RçfÇVS×&÷ræ—FVÒç6·S·6†÷tÆö6F–öâ‚“°¢Ò“°¢gVæ7F–öâ6†÷tÆö6F–öâ‚—°¢6öç7B&÷s×7Fö6µ–6µ&÷w2æf–æB‡#Óç"æ—FVÒç6·SÓÓ×G—RçfÇVR“°¢Æö6F–öâçFW‡D6öçFVçC×&÷sò‡&÷ræ—FVÒç7Fö6´6Æ73ÓÓÒtDTÔòsòtDTÔòDU5Bd•%5B+rr²‡&÷ræ—FVÒæFVÖô6ö×ç—ÇÂtFVÖò7WÆ–W"r’²r+rs¢rr’²‡&÷ræÆö6F–öçÇÂtÆö6F–öâæ÷B&V6÷&FVBâ6²FÖ–ââr’²r+rr²„çVÖ&W"æ—56fT–çFVvW"‡&÷ræ—FVÒæf–Æ&ÆR“÷&÷ræ—FVÒæf–Æ&ÆR²r–â7Fö6²s¢u7Fö6²æ÷B6öæf—&ÖVBr’²r+rr²‡&÷ræ—FVÒæVFvW5W$–ç6W'GÇÂ~(	Br’²rW6&ÆRVFvW2s¢rs°¢Ğ¢gVæ7F–öâf–ÆÅ7Fö6²‚—°¢6öç7B&÷w3×7Fö6µ–6µ&÷w2æf–ÇFW"‡#Óç"æÖöFVÂçFõWW$66R‚“ÓÓÖfÖ–Ç’çfÇVRbg"ç6—¦RçFõWW$66R‚“ÓÓ×6—¦RçfÇVRbg"æ'&æBçFõWW$66R‚“ÓÓÖ'&æBçfÇVR“°¢6WD÷F–öç2‡G—RÂt6†ö÷6RW†7B7Fö6²—FVÒrÇ&÷w2æÖ‡#Óå·"æ—FVÒç6·RÅ·"æ—FVÒç7Fö6´6Æ73ÓÓÒtDTÔòsòtDTÔòDU5Bd•%5Bs¦çVÆÂÇ"æ—FVÒæFVÖô6ö×ç’Ç"æ—FVÒæw&FRÇ"æ—FVÒç6·RÇ"æÆö6F–öåÒæf–ÇFW"„&ööÆVâ’æ¦ö–â‚r+rr•Ò’“°¢G—RæF—6&ÆVCÒ'&æBçfÇVS°¢–b‡&÷w2æÆVæwFƒÓÓÓ—G—RçfÇVS×&÷w5³Òæ—FVÒç6·S°¢G—TÆ&VÂæ†–FFVã×&÷w2æÆVæwFƒÃ#°¢6†÷tÆö6F–öâ‚“°¢Ğ¢gVæ7F–öâf–ÆÄ'&æG2‚—°¢6öç7B&÷w3×7Fö6µ–6µ&÷w2æf–ÇFW"‡#Óç"æÖöFVÂçFõWW$66R‚“ÓÓÖfÖ–Ç’çfÇVRbg"ç6—¦RçFõWW$66R‚“ÓÓ×6—¦RçfÇVR“°¢6WD÷F–öç2†'&æBÂu6VÆV7B'&æBrÇ–6´÷F–öç2‡&÷w2Âv'&æBr’“¶'&æBæF—6&ÆVCÒ6—¦RçfÇVS¶f–ÆÅ7Fö6²‚“°¢Ğ¢gVæ7F–öâf–ÆÅ6—¦W2‚—°¢6öç7B&÷w3×7Fö6µ–6µ&÷w2æf–ÇFW"‡#Óç"æÖöFVÂçFõWW$66R‚“ÓÓÖfÖ–Ç’çfÇVR“°¢6WD÷F–öç2‡6—¦RÂu6VÆV7B6—¦RrÇ–6´÷F–öç2‡&÷w2Âw6—¦Rr’“·6—¦RæF—6&ÆVCÒfÖ–Ç’çfÇVS¶f–ÆÄ'&æG2‚“°¢Ğ¢6öç7BÖçVÅ–6³ÖfãÓâ‚“Óç·6V&6„&÷‚çfÇVSÒrs·6†÷tÖF6†W2‚“¶fâ‚“·Ó°¢fÖ–Ç’æFDWfVçDÆ—7FVæW"‚v6†ævRrÆÖçVÅ–6²†f–ÆÅ6—¦W2’“·6—¦RæFDWfVçDÆ—7FVæW"‚v6†ævRrÆÖçVÅ–6²†f–ÆÄ'&æG2’“°¢'&æBæFDWfVçDÆ—7FVæW"‚v6†ævRrÆÖçVÅ–6²†f–ÆÅ7Fö6²’“·G—RæFDWfVçDÆ—7FVæW"‚v6†ævRrÆÖçVÅ–6²‡6†÷tÆö6F–öâ’“¶f–ÆÅ6—¦W2‚“°¢6öç7BæWt'WGFöãÖFö7VÖVçBæ7&VFTVÆVÖVçB‚v'WGFöâr“¶æWt'WGFöâçG—SÒv'WGFöâs¶æWt'WGFöâçFW‡D6öçFVçCÒu&WVW7BæWr–ç6W'Bs°¢6öç7BæWt&VÖFö7VÖVçBæ7&VFTVÆVÖVçB‚vF—br“¶æWt&Væ6Æ74æÖSÒvVFvR×&WVW7BÖw&–Bs°¢6öç7B÷6—F–öãÖFö7VÖVçBæ7&VFTVÆVÖVçB‚w6VÆV7Br’Ç÷6—F–öåw&ÖFö7VÖVçBæ7&VFTVÆVÖVçB‚vÆ&VÂr“°¢÷6—F–öâç6WDGG&–'WFR‚v&–ÖÆ&VÂrÂuFööÂ÷6—F–öâr“·÷6—F–öåw&æVæB‚uFööÂ÷6—F–öârÇ÷6—F–öâ“°¢6WD÷F–öç2‡÷6—F–öâÂtvVæW&ÂòW†—7F–ær7Fö6²v÷&¶fÆ÷rrÄö&¦V7BæVçG&–W2…DôôÅõõ4•D”ôå2’“°¢æWt&VæVæB‡6V&6…w&Ç6V&6„Æ&VÂÆfÖ–Ç”Æ&VÂÇ6—¦TÆ&VÂÆ'&æDÆ&VÂÇG—TÆ&VÂÆÆö6F–öâÇ÷6—F–öåw&“°¢6öç7BæWu7F'CÖ6÷VçDf–VÆB†æWt&VÂtVFvR7F'B6÷VçBrÂvæWtVFvU7F'Br“°¢6öç7B&WVW7DÆ—7CÖFö7VÖVçBæ7&VFTVÆVÖVçB‚vF—br“·&WVW7DÆ—7Bæ6Æ74æÖSÒwV–6²Ö–ç6W'B×&WVW7G2s·&WVW7DÆ—7Bç6WDGG&–'WFR‚v&–ÖÆ&VÂrÂt–ç6W'B&WVW7B7FGW2r“¶&Æö6²æVæB‡&WVW7DÆ—7B“°¢6öç7BæWt†–çCÖFö7VÖVçBæ7&VFTVÆVÖVçB‚w6ÖÆÂr“¶æWt†–çBæ6Æ74æÖSÒw&W÷'BÖ†–çBs¶æWt†–çBç6WDGG&–'WFR‚w&öÆRrÂw7FGW2r“¶æWt&VæVæB†æWt†–çB“°¢6öç7B6†÷töÆCÖFö7VÖVçBæ7&VFTVÆVÖVçB‚v'WGFöâr“·6†÷töÆBçG—SÒv'WGFöâs·6†÷töÆBæ†–FFVã×G'VS°¢6†÷töÆBçFW‡D6öçFVçCÒ~
ê®
ëN
ø
êò–ç6W'B
ê®
ëî
ë
øŞ
é^
øŞ
é^
ë^
ø
êî
øÒs°¢6†÷töÆBæöæ6Æ–6³Ò‚“Óç¶öÆD–ç6W'D&÷‚æ÷Vã×G'VS¶öÆD–ç6W'D&÷‚çVW'•6VÆV7F÷"‚w7VÖÖ'’r“òæfö7W2‚“¶öÆD–ç6W'D&÷‚ç67&öÆÄ–çFõf–Wsòâ‡¶&Æö6³¢væV&W7BwÒ“·Ó°¢æWt&VæVæB‡6†÷töÆBÆæWt'WGFöâ“¶6öçG&öÇ2æVæB†æWt&V“°¢6öç7B&÷FFT&VÖFö7VÖVçBæ7&VFTVÆVÖVçB‚vF—br’ÆÖWG&–73×·Ó°¢6öç7B7F—fTÆ&VÃÖFö7VÖVçBæ7&VFTVÆVÖVçB‚wr“¶7F—fTÆ&VÂæ6Æ74æÖSÒv7F—fRÖVFvRÖÆ&VÂs·&÷FFT&VæVæB†7F—fTÆ&VÂ“°¢6öç7B&÷FF–öä†–çCÖFö7VÖVçBæ7&VFTVÆVÖVçB‚w6ÖÆÂr“·&÷FF–öä†–çBæÆæsÒwFs·&÷FF–öä†–çBæ6Æ74æÖSÒw&W÷'BÖ†–çBs°¢&÷FF–öä†–çBçFW‡D6öçFVçCÒ~
êî
øn
ë~
ëş
ê
øÒ6÷VçFW#²6†–gB&öGV6VBVçF—G’
è^
ë.
øŞ
ë"âs°¢6öç7B&÷FF–öä6÷VçFW'3ÖFö7VÖVçBæ7&VFTVÆVÖVçB‚vF—br“·&÷FF–öä6÷VçFW'2æ6Æ74æÖSÒvVFvRÖ6÷VçFW"Öw&–Bs·&÷FFT&VæVæB‡&÷FF–öä6÷VçFW'2“°¢ÖWG&–72æVFvTVæD6÷VçCÖ6÷VçDf–VÆB‡&÷FF–öä6÷VçFW'2ÂtVæB6÷VçB†7W'&VçBVFvR’rÂw&÷FF–öäVæBr“°¢ÖWG&–72æVFvTVæD6÷VçBç&VçDVÆVÖVçBç7G–ÆRæw&–D6öÇVÖãÒsòÓs°¢ÖWG&–72æVFvU7F'D6÷VçCÖ6÷VçDf–VÆB‡&÷FF–öä6÷VçFW'2Âu7F'B6÷VçB‡6fVB6÷VçBÖ—76–ær’rÂw&÷FF–öå7F'Br“°¢ÖWG&–72æVFvU7F'D6÷VçBç&VçDVÆVÖVçBç7G–ÆRæw&–D6öÇVÖãÒsòÓs°¢&÷FFT&VæVæB‡&÷FF–öä†–çB“°¢6öç7BæW‡D6÷VçCÖFö7VÖVçBæ7&VFTVÆVÖVçB‚v÷WGWBr“¶æW‡D6÷VçBæ6Æ74æÖSÒvVFvRÖ6÷VçB×&W7VÇBs·&÷FF–öä6÷VçFW'2æVæB†æW‡D6÷VçB“°¢6öç7B÷F–öæÃÖFö7VÖVçBæ7&VFTVÆVÖVçB‚vFWF–Ç2r’Â÷F–öæÅF—FÆSÖFö7VÖVçBæ7&VFTVÆVÖVçB‚w7VÖÖ'’r“°¢÷F–öæÅF—FÆRçFW‡D6öçFVçCÒt÷F–öæÃ¢
è~
ê
øŞ
êBVFvRŞ
ê
øÒ&V¦V7G2b7WGF–ærF–ÖRs¶÷F–öæÂæVæB†÷F–öæÅF—FÆR“°¢6öç7BæVVFVE&V6öãÖFö7VÖVçBæ7&VFTVÆVÖVçB‚vÆ&VÂr“¶æVVFVE&V6öâæ†–FFVã×G'VS°¢æVVFVE&V6öâçFW‡D6öçFVçCÒ~
è~
ê
øŞ
êBVFvRŞ
é
é®
ø
é^
øŞ
é^
ëş
ë
êî
øÒ
êî
ëî
ë
øŞ
ë
ø
êî
øÒ
é^
ëî
ë
ê>
êî
øÒs°¢6öç7B&V6öä&÷ƒÖFö7VÖVçBæ7&VFTVÆVÖVçB‚wFW‡F&Vr“·&V6öä&÷‚æÖ„ÆVæwFƒÓ#¶æVVFVE&V6öâæVæB‡&V6öä&÷‚“°¢ÖWG&–72æVFvT6†ævU&V6öã×&V6öä&÷ƒ°¢&÷FFT&VæVæB†æVVFVE&V6öâÆ÷F–öæÂ“°¢f÷"†6öç7B¶²ÆæÖUÒöbµ²w&V¦V7FVE'G2rÂu&V¦V7B–V6W2uÒÅ²v7WGF–ætÖ–çWFW2rÂt7WGF–ærF–ÖR†Ö–â’uÕÒ—°¢6öç7Bw&ÖFö7VÖVçBæ7&VFTVÆVÖVçB‚vÆ&VÂr’Â&÷ƒÖFö7VÖVçBæ7&VFTVÆVÖVçB‚v–çWBr“°¢w&æVæB†æÖRÆ&÷‚“¶&÷‚çG—SÒvçVÖ&W"s¶&÷‚æÖ–ãÒss¶&÷‚ç7FWÖ³ÓÓÒv7WGF–ætÖ–çWFW2sòsãs¢ss°¢÷F–öæÂæVæB‡w&“¶ÖWG&–75¶µÓÖ&÷ƒ°¢Ğ¢6öç7B&÷FF–öå&Wf–WsÒ‚“Óç°¢6öç7B×&VD6÷VçB†ÖWG&–72æVFvU7F'D6÷VçBçfÇVR’Æ#×&VD6÷VçB†ÖWG&–72æVFvTVæD6÷VçBçfÇVR“°¢6öç7BG“ÖÖçVÆÂbf"ÖçVÆÂbf#ãÖö"Ö¦çVÆÃ°¢6öç7B“×f—6–&ÆT—77VW2‚’æf–æB‡cÓçbæ—77VT–CÓÓÖ–ç6W'BçfÇVR“°¢æVVFVE&V6öâæ†–FFVã×G“ÓÖçVÆÇÇÂ—ÇÇG’Ò‡&VD6÷VçB†ÖWG&–72ç&V¦V7FVE'G2çfÇVR—ÇÃ“ãÔçVÖ&W"†’æW‡V7FVE'G5W$VFvWÇÃ“°¢æW‡D6÷VçBçFW‡D6öçFVçC×G“ÓÖçVÆÃò†ÖçVÆÂbf"ÖçVÆÃòtVæB6÷VçB×W7B&R†–v†W"F†â7F'B6÷VçBâs¢rr“ ¢tRr²†“òæ7W'&VçDVFvTçVÖ&W'ÇÂrr’²r+rr¶²r(i"r¶"²r+rr·G’²r72ÂRr²‚†“òæ7W'&VçDVFvTçVÖ&W'ÇÃ’³’²r7F'C¢r¶#°¢Ó°¢f÷"†6öç7B²öb²vVFvU7F'D6÷VçBrÂvVFvTVæD6÷VçBrÂw&V¦V7FVE'G2uÒ–ÖWG&–75¶µÒæFDWfVçDÆ—7FVæW"‚v–çWBrÇ&÷FF–öå&Wf–Wr“°¢ÆWB&÷FF–öä¶W“ÖçVÆÂÇ&÷FF–öä'W7“ÖfÇ6RÆ¶VWæWtgFW%&÷FF–öãÖfÇ6S°¢6öç7B&Vg&W6…&÷FF–öãÒ‚“Óç°¢6öç7B“×f—6–&ÆT—77VW2‚’æf–æB‡cÓçbæ—77VT–CÓÓÖ–ç6W'BçfÇVR“°¢6öç7B¶W“Ö“ö’æ—77VT–B²ròr¶’æ7W'&VçDVFvTçVÖ&W#¢rs°¢6öç7B6å&÷FFSÖ“òç7FGW3ÓÓÒtõTârbf’æ7W'&VçDVFvTçVÖ&W#ãÓbf’æ7W'&VçDVFvTçVÖ&W#Æ’æVFvW5W$–ç6W'C°¢7F—fTÆ&VÂçFW‡D6öçFVçCÒ“òu6VÆV7Bâ—77VVB–ç6W'Bâs¦6å&÷FFSòtRr¶’æ7W'&VçDVFvTçVÖ&W"²r(i"Rr²†’æ7W'&VçDVFvTçVÖ&W"³“ ¢’ç7FGW3ÓÓÒtõTâsòtf–æÂVFvRâ6²FÖ–âf÷"&WGW&â÷"&WÆ6VÖVçBâs¢uF†—2–ç6W'B—26Æ÷6VBâs°¢&÷FFRæF—6&ÆVC×&÷FF–öä'W7—ÇÂ6å&÷FFS°¢&÷FFRçFW‡D6öçFVçCÖ6å&÷FFSòu6fR(i"VFvRr²†’æ7W'&VçDVFvTçVÖ&W"³’²r7F'Bs¢u6fRb7F'BæW‡BVFvRs°¢–b†¶W’Ó×&÷FF–öä¶W’—°¢&÷FF–öä¶W“Ö¶W“°¢f÷"†6öç7B¶W’öb²vVFvTVæD6÷VçBrÂw&V¦V7FVE'G2rÂv7WGF–ætÖ–çWFW2rÂvVFvT6†ævU&V6öâuÒ–ÖWG&–75¶¶W•ÒçfÇVSÒrs°¢ÖWG&–72æVFvU7F'D6÷VçBçfÇVSÖ“òæ7W'&VçDVFvU7F'D6÷VçCóòrs°¢÷F–öæÂæ÷VãÖfÇ6S·&÷FFUv—F†÷WDÖWG&–72æ†–FFVã×G'VS°¢Ğ¢6öç7B7F'E6fVC×&VD6÷VçB…7G&–ær†“òæ7W'&VçDVFvU7F'D6÷VçCóòrr’“°¢6öç7B†57F'C×7F'E6fVBÖçVÆÃ°¢–b††57F'B–ÖWG&–72æVFvU7F'D6÷VçBçfÇVSÕ7G&–ær‡7F'E6fVB“°¢ÖWG&–72æVFvU7F'D6÷VçBç&VDöæÇ“Ö†57F'C°¢ÖWG&–72æVFvU7F'D6÷VçBç&VçDVÆVÖVçBæ†–FFVãÒ6å&÷FFWÇÆ†57F'C°¢ÖWG&–72æVFvTVæD6÷VçBç&VçDVÆVÖVçBæ†–FFVãÒ6å&÷FFS°¢&÷FF–öä†–çBæ†–FFVãÒ6å&÷FFS°¢–b†6å&÷FFRbb†57F'B–7F—fTÆ&VÂçFW‡D6öçFVçB³Òr+r6fVB7F'B6÷VçB
è~
ë.
øŞ
ë.
ø‚âs°¢&÷FF–öå&Wf–Wr‚“°¢Ó°¢6öç7B&W6WCÖFö7VÖVçBæ7&VFTVÆVÖVçB‚v'WGFöâr“·&W6WBçG—SÒv'WGFöâs·&W6WBçFW‡D6öçFVçCÒu&Vg&W6‚–ç6W'B7FGW2s°¢&W6WBæöæ6Æ–6³Ö7–æ2‚“Óç°¢G'—°¢6öç7B7W'&VçCÖv—B'&–FvRæ÷W&F÷$6öçFW‡B†FFRçfÇVR“¶—77VW3Ö7W'&VçBæ—77VW3°¢v—B&Vg&W6„Ö÷VçFVDVFvW2‡G'VR“°¢6†VF—F÷'2Âu¶FFÖ–ç6W'B×6Æ÷EÒr’æf÷$V6‚‡ƒÓç‚ç&Vg&W6„–ç6W'DÆ—7B‚’“°¢6öç7B6s×f—6–&ÆT—77VW2‚’ç6öÖR†“Óæ’ç6÷W&6U&WVW7D–CÓÓ×VæF–ætæWwÇÂ‡VæF–æu&÷FF–öâbf’æ—77VT–CÓÓ×VæF–æu&÷FF–öâæ–Bbf’æ7W'&VçDVFvTçVÖ&W#çVæF–æu&÷FF–öâæVFvR’“°¢–b†&Æö6²æFF6WBæ—77VUVæF–æsÓÓÒwG'VRrbb6r–ÖW76vRçFW‡D6öçFVçCÒt–ç6W'B—77VRVæF–ærâF–Ç’&W÷'BVçF—G’6â&R6fVBæ÷s²FÖ–â6â—77VR—BÆFW"âs°¢Ö6F6‚†R—¶ÖW76vRçFW‡D6öçFVçC×&W÷'DÖW76vR†RæÖW76vR“·Ğ¢Ó°¢6öç7B&÷FFSÖFö7VÖVçBæ7&VFTVÆVÖVçB‚v'WGFöâr“·&÷FFRçG—SÒv'WGFöâs·&÷FFRçFW‡D6öçFVçCÒu6fRb7F'BæW‡BVFvRs°¢6öç7B&÷FFUv—F†÷WDÖWG&–73ÖFö7VÖVçBæ7&VFTVÆVÖVçB‚v'WGFöâr“°¢&÷FFUv—F†÷WDÖWG&–72çG—SÒv'WGFöâs·&÷FFUv—F†÷WDÖWG&–72æ†–FFVã×G'VS°¢&÷FFUv—F†÷WDÖWG&–72çFW‡D6öçFVçCÒt÷F–öæÂ
è^
ë>
ë^
ø
é^
ë>
øÒ
è~
ë.
øŞ
ë.
ëî
êî
ë.
øÒVFvR
êî
ëî
ë
øŞ
ë
øs°¢&÷FFRæ6Æ74æÖSÒvVFvR×&–Ö'’Ö7F–öâs·&÷FFT&VæVæB‡&÷FFRÇ&÷FFUv—F†÷WDÖWG&–72“¶6öçG&öÇ2æVæB‡&÷FFT&VÇ&W6WB“°¢6öç7B7–æ4–ç6W'D6÷VçFW'3Ò‚“Óç°¢6öç7B&W÷'DÖöFSÖÖöFRçfÇVSÓÓÒt4ôåD”åTRs°¢VFvRç&VçDVÆVÖVçBæ†–FFVãÒ&W÷'DÖöFWÇÂ–ç6W'BçfÇVS°¢6VvÖVçBæ†–FFVãÒ&W÷'DÖöFWÇÂ–ç6W'BçfÇVWÇÂVFvRçfÇVS°¢Ó°¢6öç7Bfö7W5&÷FF–öä6÷VçCÒ‚“Óç°¢–b†ÖöFRçfÇVRÓÒu$õDDRwÇÇ&÷FFT&Væ†–FFVçÇÇ&÷FFRæF—6&ÆVB—&WGW&ã°¢6öç7B–çWCÖÖWG&–72æVFvU7F'D6÷VçBç&VçDVÆVÖVçBæ†–FFVãöÖWG&–72æVFvTVæD6÷VçC¦ÖWG&–72æVFvU7F'D6÷VçC°¢–çWBç67&öÆÄ–çFõf–Wsòâ‡¶&Æö6³¢v6VçFW"wÒ“¶–çWBæfö7W2‚“°¢Ó°¢6öç7B6WDÖöFSÒ†÷VãÖfÇ6R“Óç°¢6öçG&öÇ2æ†–FFVãÒ7F–öä6†÷6VçÇÆÖöFRçfÇVSÓÓÒt4ôåD”åTRwÇÂÖöFRçfÇVS°¢æWt&Væ†–FFVãÖÖöFRçfÇVRÓÒtäUrs·&÷FFT&Væ†–FFVãÖÖöFRçfÇVRÓÒu$õDDRwÇÂ–ç6W'BçfÇVS°¢f÷"†6öç7B'Fâöb7F–öä'WGFöç2–'Fâç6WDGG&–'WFR‚v&–×&W76VBrÅ7G&–ær†7F–öä6†÷6Vâbf'FâæFF6WBæ–ç6W'D7F–öãÓÓÖÖöFRçfÇVR’“°¢7–æ4–ç6W'D6÷VçFW'2‚“°¢–b†÷Vâbb6öçG&öÇ2æ†–FFVâ–6öçG&öÇ2æ÷Vã×G'VS°¢Ó°¢ÖöFRæFDWfVçDÆ—7FVæW"‚v6†ævRrÂ‚“Óç·6WDÖöFR‚“¶&Æö6²ç&Vg&W6„–ç6W'DÆ—7B‚“·Ò“·6WDÖöFR‚“°¢6öç7BÖ6†–æTf÷$6&CÒ‚“Óç6VÆV7FVD÷W&F–öâ‚“òæÖ6†–æWÇÂ†6&DÖ6†–æW2‚’æÆVæwFƒÓÓÓö6&DÖ6†–æW2‚•³Ó¦çVÆÂ“°¢ÆWBVæF–ætæWsÒrrÇVæF–æu&÷FF–öãÖçVÆÃ°¢&Æö6²æ&–æE&W÷'FVD–ç6W'CÖ—77VT–CÓç°¢7F–öä6†÷6Vã×G'VS¶ÖöFRçfÇVSÒt4ôåD”åTRs¶&Æö6²ç&Vg&W6„–ç6W'DÆ—7B‚“°¢–b‚²ââæ–ç6W'Bæ÷F–öç5Òç6öÖR†óÓæòçfÇVSÓÓÖ—77VT–B’—&WGW&ã°¢–ç6W'BçfÇVSÖ—77VT–C¶F—7Æ”VFvW2†fÇ6RÆ7W'&VçD—77VR‚“òæ7W'&VçDVFvTçVÖ&W'ÇÃ“¶&Æö6²ç&Vg&W6„–ç6W'DÆ—7B‚“°¢ÖW76vRçFW‡D6öçFVçCÒ~
è~
ê
øŞ
êB
ë~
ëş
ê®
øŞ
éş
øÒò¦ö"Ş
é^
øŞ
é^
ëî
ê’VFvR
ê®
é^
ø
êN
ëò
êN
øn
ë
ëş
ê
øŞ
êN
ëî
ë.
øÒ
êî
éş
øŞ
éş
ø
êî
øÒ7F'BòVæB6÷VçB
é^
ø®
éş
ø
é
øŞ
éRâ
êî
ø®
êN
øŞ
êBVFvR6÷VçFW"
è~
é
øŞ
é^
ør
ë^
ø~
ê>
øŞ
éş
ëî
êî
øÒâs°¢Ó°¢&Æö6²æ÷VäæWt–ç6W'CÒ‚“Óç°¢7F–öä6†÷6Vã×G'VS¶ÖöFRçfÇVSÒtäUrs·6WDÖöFR‡G'VR“¶&Æö6²ç&Vg&W6„–ç6W'DÆ—7B‚“°¢6V&6„&÷‚ç67&öÆÄ–çFõf–Wsòâ‡¶&Æö6³¢v6VçFW"wÒ“·6V&6„&÷‚æfö7W2‚“°¢Ó°¢&Æö6²æ÷Vä–ç6W'E&÷FF–öãÒ‚“Óç°¢6öç7B—77VSÖ7W'&VçD—77VR‚“°¢–b‚—77VWÇÆ—77VRç7FGW2ÓÒtõTâwÇÂ†—77VRæ÷væW%V–BÓ×&öf–ÆRçV–Bbb—77VRæÖ6†–æU6†&VDÖ÷VçB—ÇÆ—77VRçfW&–f–6F–öäÖWF†öBÓÒtDÔ”åôÔåTÂr—&WGW&ã°¢7F–öä6†÷6Vã×G'VS°¢–b†ÖöFRçfÇVRÓÒu$õDDRr–¶VWæWtgFW%&÷FF–öãÖÖöFRçfÇVSÓÓÒtäUrs°¢ÖöFRçfÇVSÒu$õDDRs·6WDÖöFR‡G'VR“·&Vg&W6…&÷FF–öâ‚“°¢ÖW76vRçFW‡D6öçFVçCÒrs¶fö7W5&÷FF–öä6÷VçB‚“°¢Ó°¢&Æö6²æ6ÆV%&W÷'D–ç6W'CÒ‚“Óç°¢&Æö6²ç&W6WE6¶—‚“°¢VæF–ætæWsÒrs·VæF–æu&÷FF–öãÖçVÆÃ¶FVÆWFR&Æö6²æFF6WBæ—77VUVæF–æs°¢–ç6W'BçfÇVSÒrs¶ÖöFRçfÇVSÒt4ôåD”åTRs¶7F–öä6†÷6VãÖfÇ6S¶ÖW76vRçFW‡D6öçFVçCÒrs°¢F—7Æ”VFvW2†fÇ6R“·6WDÖöFR‚“°¢Ó°¢6öæf—&Õ6ÖRæöæ6Æ–6³Ò‚“Óç°¢6öç7B7W'&VçC×f—6–&ÆT—77VW2‚’æf–æB†“Óæ’æ—77VT–CÓÓÖ–ç6W'BçfÇVRbg6ÖTÖ6†–æR†’æÖ6†–æRÆÖ6†–æTf÷$6&B‚’’bf’ç7FGW3ÓÓÒtõTâr“°¢–b‚7W'&VçB—&WGW&ã°¢ÖöFRçfÇVSÒt4ôåD”åTRs·6WDÖöFR‚“°¢ÖW76vRçFW‡D6öçFVçCÒt6öçF–çV–ærVFvRr¶7W'&VçBæ7W'&VçDVFvTçVÖ&W"²röâr¶Ö6†–æTÆ&VÂ†7W'&VçBæÖ6†–æR’²r+r7Fö6²Væ6†ævVBâs°¢Ó°¢&Æö6²æ6†V6´–ç6W'E&WVW7CÒ‚“Óç°¢6öç7B&V¦V7FVC×VæF–ætæWrbf—77VUF–6¶WG5·VæF–ætæWuÓòç7FGW3ÓÓÒu$T¤T5DTBsö—77VUF–6¶WG5·VæF–ætæWuÓ ¢VæF–æu&÷FF–öâbg&WGW&åF–6¶WG5·VæF–æu&÷FF–öâç&WVW7D–EÓòç7FGW3ÓÓÒu$T¤T5DTBs÷&WGW&åF–6¶WG5·VæF–æu&÷FF–öâç&WVW7D–EÓ¦çVÆÃ°¢–b‚&V¦V7FVB—&WGW&ã°¢VæF–ætæWsÒrs·VæF–æu&÷FF–öãÖçVÆÃ¶FVÆWFR&Æö6²æFF6WBæ—77VUVæF–æs°¢&Æö6²ç&Vg&W6„–ç6W'DÆ—7B‚“°¢ÖW76vRçFW‡D6öçFVçCÒu&WGW&æVB'’FÖ–ã¢r²‡&V¦V7FVBæW'&÷'ÇÂt6²FÖ–âf÷"F†R&V6öââr“°¢Ó°¢&Æö6²ç&Vg&W6„–ç6W'DÆ—7CÒ‚“Óç°¢6öç7B&WcÖ–ç6W'BçfÇVRÆÖ6†–æSÖÖ6†–æTf÷$6&B‚“°¢6öç7BÖ6†–æT—77VW3×f—6–&ÆT—77VW2‚’æf–ÇFW"†“Óç6ÖTÖ6†–æR†’æÖ6†–æRÆÖ6†–æR’“°¢6öç7Bf–Æ&ÆSÖÖ6†–æT—77VW2æf–ÇFW"†“Óç66÷VD¦ö$–ç6W'B†’Ç6VÆV7FVB‚’Ç6VÆV7FVD÷W&F–öâ‚’ÆÆÆ÷vVB’b`¢†’ç7FGW3ÓÓÒtõTâwÇÂ‚†’æ—77VT–CÓÓ×&WgÇÆ’ç&¶VDf÷%&WW6WÇÆ’æ6öçF–çVVEFò’bf’ç7FGW3ÓÓÒt4Äõ4TBrbf’æ—77VVDFFSÃÖFFRçfÇVRbfFFRçfÇVSÃÖ’æ6Æ÷6VDFFR’’¢ç6÷'B‚†Æ"“ÓäçVÖ&W"†"ç7FGW3ÓÓÒtõTâr’ÔçVÖ&W"†ç7FGW3ÓÓÒtõTâr’“°¢6öç7B&WVW7G3Ôö&¦V7BçfÇVW2†—77VUF–6¶WG2’æf–ÇFW"‡CÓçBbg66÷VD¦ö$–ç6W'B‡BÇ6VÆV7FVB‚’Ç6VÆV7FVD÷W&F–öâ‚’ÆÆÆ÷vVB’b`¢‡Bç7FGW3ÓÓÒuTäD”ärwÇÇBæ—77VT–BbfÖ6†–æT—77VW2ç6öÖR†“Óæ’æ—77VT–CÓÓ×Bæ—77VT–Bbf’ç7FGW3ÓÓÒtõTâr’’¢ç6÷'B‚†Æ"“ÓäçVÖ&W"†"ç&WVW7FVDGÇÃ’ÔçVÖ&W"†ç&WVW7FVDGÇÃ’’ç6Æ–6RƒÃ‚“°¢&WVW7DÆ—7Bç&WÆ6T6†–ÆG&Vâ‚ââç&WVW7G2æÖ‡CÓç°¢6öç7BÆ–æSÖFö7VÖVçBæ7&VFTVÆVÖVçB‚wr’Æ—77VVCÖÖ6†–æT—77VW2æf–æB†“Óæ’æ—77VT–CÓÓ×Bæ—77VT–B“°¢Æ–æRçFW‡D6öçFVçCÕ·÷6—F–öäÆ&VÂ‡BçFööÅ÷6—F–öâ’ÇBç6·RÇBç7FGW3ÓÓÒuTäD”ärsòuVæF–ærFÖ–â—77VR+rF–Ç’&W÷'Bæ÷B&Æö6¶VBs ¢t—77VVBr²†—77VVCòæ7W'&VçDVFvTçVÖ&W#òr+r'Vææ–ærRr¶—77VVBæ7W'&VçDVFvTçVÖ&W#¢rr•Òæf–ÇFW"„&ööÆVâ’æ¦ö–â‚r+rr“°¢&WGW&âÆ–æS°¢Ò’“°¢&WVW7DÆ—7Bæ†–FFVã×6Æ÷BÓÓÇÂ&WVW7G2æÆVæwFƒ°¢6WD÷F–öç2†–ç6W'BÆÖ6†–æSòu6VÆV7B—77VVB–ç6W'B†÷F–öæÂ’s¢t6†ö÷6RÖ6†–æRò6–FRf—'7BrÆf–Æ&ÆRæÖ†“Óå¶’æ—77VT–BÀ¢·÷6—F–öäÆ&VÂ†’çFööÅ÷6—F–öâ’Æ’æ–ç6W'DæÖWÇÆ’ç6·RÆ’æ'&æBÆ’æw&FRÆ’æ7W'&VçDVFvTçVÖ&W#òu'Vææ–ærRr¶’æ7W'&VçDVFvTçVÖ&W#¢t6Æ÷6VBuÒæf–ÇFW"„&ööÆVâ’æ¦ö–â‚r+rr•Ò’“°¢–b„'&’æg&öÒ†–ç6W'Bæ÷F–öç2’ç6öÖR†óÓæòçfÇVSÓÓ×&Wb’––ç6W'BçfÇVS×&Wc°¢VÇ6R–b‡&Wb—¶VFvRçfÇVSÒrs¶6÷VçBçfÇVSÒrs¶Æ&VÂçfÇVSÒrs·Ğ¢–ç6W'Bç&VçDVÆVÖVçBæ†–FFVã×G'VS°¢VFvRç&VçDVÆVÖVçBæ†–FFVãÒ–ç6W'BçfÇVS°¢6öç7B–6·5f—6–&ÆSÖ7F–öä6†÷6VâbfÖöFRçfÇVRÓÒtäUrs°¢–6µæVÂæ†–FFVãÒ–6·5f—6–&ÆS°¢–6µæVÂç&WÆ6T6†–ÆG&Vâ‚“°¢–b‡–6·5f—6–&ÆR—°¢–b‚f–Æ&ÆRæÆVæwF‚—–6µæVÂçFW‡D6öçFVçCÖÖ6†–æSòtæò7F—fR–ç6W'BöâF†—2Ö6†–æRâs¢u6VÆV7BÖ6†–æRf—'7Bâs°¢VÇ6Rf÷"†6öç7B—77VRöbf–Æ&ÆR—°¢6öç7B6†ö–6SÖFö7VÖVçBæ7&VFTVÆVÖVçB‚v'WGFöâr“¶6†ö–6RçG—SÒv'WGFöâs¶6†ö–6RæFF6WBæ—77VT6†ö–6SÖ—77VRæ—77VT–C°¢6†ö–6RçFW‡D6öçFVçCÕ·÷6—F–öäÆ&VÂ†—77VRçFööÅ÷6—F–öâ’Æ—77VRæ–ç6W'DæÖWÇÆ—77VRç6·RÆ—77VRæ'&æBÂtVFvRr¶—77VRæ7W'&VçDVFvTçVÖ&W%Òæf–ÇFW"„&ööÆVâ’æ¦ö–â‚r+rr“°¢6†ö–6Rç6WDGG&–'WFR‚v&–×&W76VBrÅ7G&–ær†–ç6W'BçfÇVSÓÓÖ—77VRæ—77VT–B’“°¢6†ö–6Ræöæ6Æ–6³Ò‚“Óç°¢–b†–ç6W'BçfÇVRÓÖ—77VRæ—77VT–B—°¢–ç6W'BçfÇVSÖ—77VRæ—77VT–C°¢–ç6W'BæF—7F6„WfVçB†æWrFö7VÖVçBæFVfVÇEf–WräWfVçB‚v6†ævRrÇ¶'V&&ÆW3§G'VWÒ’“°¢ÖVÇ6R&Vg&W6…&÷FF–öâ‚“°¢f÷"†6öç7B'Fâöb–6µæVÂçVW'•6VÆV7F÷$ÆÂ‚v'WGFöâr’–'Fâç6WDGG&–'WFR‚v&–×&W76VBrÅ7G&–ær†'FãÓÓÖ6†ö–6R’“°¢6öæf—&Õ6ÖRæ†–FFVãÖÖöFRçfÇVRÓÒt4ôåD”åTRs·6WDÖöFR‚“°¢–b†ÖöFRçfÇVSÓÓÒu$õDDRr—¶ÖW76vRçFW‡D6öçFVçCÒrs¶fö7W5&÷FF–öä6÷VçB‚“·Ğ¢Ó°¢–6µæVÂæVæB†6†ö–6R“°¢Ğ¢Ğ¢6öæf—&Õ6ÖRæ†–FFVãÒ–6·5f—6–&ÆWÇÆÖöFRçfÇVRÓÒt4ôåD”åTRwÇÂ–ç6W'BçfÇVS°¢6WDÖöFR‚“°¢6öç7B&V6V—fVC×VæF–ætæWrbf—77VW2æf–æB†“Óæ’ç6÷W&6U&WVW7D–CÓÓ×VæF–ætæWrbg66÷VD¦ö$–ç6W'B†’Ç6VÆV7FVB‚’Ç6VÆV7FVD÷W&F–öâ‚’ÆÆÆ÷vVB’bf’ç7FGW3ÓÓÒtõTâr“°¢6öç7B&÷FFVC×VæF–æu&÷FF–öâbgf—6–&ÆT—77VW2‚’æf–æB†“Óæ’æ—77VT–CÓÓ×VæF–æu&÷FF–öâæ–Bbg6ÖTÖ6†–æR†’æÖ6†–æRÆÖ6†–æR’bf’æ7W'&VçDVFvTçVÖ&W#ÓÓ×VæF–æu&÷FF–öâæVFvR³“°¢–b‡&V6V—fVGÇÇ&÷FFVB—°¢6öç7B&W6W'fS×&÷FFVBbfVFvRçfÇVSÓÓÕ7G&–ær‡VæF–æu&÷FF–öâæVFvR’bb‡7F'BçfÇVRÓÒrwÇÆVæBçfÇVRÓÒrr“°¢–ç6W'BçfÇVSÒ‡&V6V—fVGÇÇ&÷FFVB’æ—77VT–C°¢–b‡&W6W'fR—¶F—7Æ”VFvW2‡G'VR“¶ÖöFRçfÇVSÖ¶VWæWtgFW%&÷FF–öâbfVFvRçfÇVSÓÓÒssòtäUrs¢t4ôåD”åTRs¶ÖW76vRçFW‡D6öçFVçCÒtVFvRr·&÷FFVBæ7W'&VçDVFvTçVÖ&W"²r—2&VG’+r7F'B6÷VçC¢r·&÷FFVBæ7W'&VçDVFvU7F'D6÷VçB²râW6RFB–ç6W'BFòÆörF†—2¦ö"öâF†RæW‡BVFvRâs·Ğ¢VÇ6W°¢F—7Æ”VFvW2†fÇ6RÂ‡&V6V—fVGÇÇ&÷FFVB’æ7W'&VçDVFvTçVÖ&W"“°¢ÖöFRçfÇVS×&V6V—fVCòtäUrs¢t4ôåD”åTRs°¢ÖW76vRçFW‡D6öçFVçC×&V6V—fVCòt–ç6W'B—77VVBâVFvR—2'Vææ–ærâs¢tVFvRr·VæF–æu&÷FF–öâæVFvR²r6fVBâVFvRr·&÷FFVBæ7W'&VçDVFvTçVÖ&W"²r—2æ÷r'Vææ–ær+r7F'B6÷VçC¢r·&÷FFVBæ7W'&VçDVFvU7F'D6÷VçB²râs°¢Ğ¢6WDÖöFR‚“¶6öçG&öÇ2æ÷VãÖfÇ6S·&Vg&W6…&÷FF–öâ‚“°¢–b‡&V6V—fVB—VæF–ætæWsÒrs¶VÇ6RVæF–æu&÷FF–öãÖçVÆÃ¶FVÆWFR&Æö6²æFF6WBæ—77VUVæF–æs°¢ÖVÇ6RF—7Æ”VFvW2‡G'VR“°¢&Vg&W6…&÷FF–öâ‚“·7–æ4–ç6W'D6÷VçFW'2‚“°¢–b‡6Æ÷CÓÓÓbbW6–ætÖævVB‚’—&VG&tÖ6†–æTVFvW2‚“°¢6öç7BÖ÷VçFVCÖÖ6†–æT—77VW2æf–ÇFW"†“Óæ’ç7FGW3ÓÓÒtõTârbfæÖVE÷6—F–öâ†’çFööÅ÷6—F–öâ“ÓÓ×÷6—F–öâçfÇVR“°¢6öç7Bv—F–æt&÷ƒÖ“ÓçfÇVW2‡&WGW&åF–6¶WG2’ç6öÖR‡CÓçBæ—77VT–CÓÓÖ’æ—77VT–BbgBç7FGW3ÓÓÒuTäD”ärrbf—4&÷…&WGW&â‡B’“°¢6öç7B÷VãÖÖ÷VçFVBç6öÖR†“Óâv—F–æt&÷‚†’’“°¢6öç7Bv—F–æs×&WVW7G2ç6öÖR‡CÓçBç7FGW3ÓÓÒuTäD”ärrbfæÖVE÷6—F–öâ‡BçFööÅ÷6—F–öâ“ÓÓ×÷6—F–öâçfÇVR—ÇÄ&ööÆVâ‡VæF–ætæWr“°¢æWt'WGFöâæF—6&ÆVCÒÖ6†–æWÇÇv—F–æwÇÆ÷Vã°¢6†÷töÆBæ†–FFVãÒ÷VçÇÆöÆD–ç6W'D&÷‚æ†–FFVã°¢æWt†–çBçFW‡D6öçFVçCÒÖ6†–æSòt6†ö÷6RÖ6†–æRò6–FRf—'7Bâs¦÷Vãğ¢‡÷6—F–öäÆ&VÂ‡÷6—F–öâçfÇVR—ÇÂuFööÂ÷6—F–öâr’²r
è~
éş
êN
øŞ
êN
ëş
ë.
øÒ–ç6W'B
èş
ë
øŞ
é^
øn
ê
ë^
ør
ê®
ø®
ë
ø
êN
øŞ
êN
ê®
øŞ
ê®
éş
øŞ
éş
ø
ë>
øŞ
ë>
êN
øâ
é^
ëN
ë
øŞ
ë
ëò
êN
ê
ëò
ê®
ëî
é^
øŞ
ë
ëş
ë.
øÒ
ë^
ø
êN
øŞ
êB
ê®
ëş
ë
é^
ø&WGW&â
ê®
êN
ëş
ë^
ø
é®
øn
êş
øŞ
êş
ø
é
øŞ
éRâs ¢v—F–æsòtFÖ–â—77VRVæF–ærâ6öçF–çVR&öGV7F–öâVçG'’æB6fRF†RF–Ç’&W÷'Bâs ¢Ö÷VçFVBæÆVæwFƒò~
ê®
ø
êN
ëş
êò–ç6W'B
é^
ø¾
ë
ëş
é^
øŞ
é^
ø‚
è^
ê
ø
ê®
øŞ
ê®
ë.
ëî
êî
øÒâ
ê®
ëN
ø
êò&÷‚&WGW&âŞ
éFÖ–â
è
ë
ø
êN
ëò
é®
øn
êş
øŞ
êB
ê®
ëş
ë
é^
ø
êN
ëî
ê
øÒ
ê®
ø
êN
ëş
êş
êN
ø‚—77VR
é®
øn
êş
øŞ
êò
êî
ø
éş
ëş
êş
ø
êî
øÒâs ¢u7Fö6²6†ævW2öæÇ’gFW"FÖ–â6öæf—&×2F†R—77VRâs°¢Ó°¢÷6—F–öâæFDWfVçDÆ—7FVæW"‚v6†ævRrÂ‚“Óæ&Æö6²ç&Vg&W6„–ç6W'DÆ—7B‚’“°¢æWt'WGFöâæöæ6Æ–6³Ö7–æ2‚“Óç°¢–b†–ç6W'BçfÇVRbf6÷VçBçfÇVRÓÒrr—¶ÖW76vRçFW‡D6öçFVçCÒuF†—2&÷rÇ&VG’†2â–ç6W'B6÷VçBâW6RFB–ç6W'Bf÷"æ÷F†W"—FVÒâs·&WGW&ã·Ğ¢æWt'WGFöâæF—6&ÆVC×G'VS°¢G'—°¢–b‚G—RçfÇVR—F‡&÷ræWrW'&÷"‚t6†ö÷6Râ—FVÒg&öÒ–ç6W'BÖ7FW"âr“°¢–b‡7Fö6µ–6µ&÷w2æf–æB‡#Óç"æ—FVÒç6·SÓÓ×G—RçfÇVR“òæ—FVÒæf–Æ&ÆSÓÓÓ—F‡&÷ræWrW'&÷"‚uF†—2–ç6W'B—2÷WBöb7Fö6²âr“°¢–b‚7Fö6µ–6µ&÷w2æf–æB‡#Óç"æ—FVÒç6·SÓÓ×G—RçfÇVR“òæÆö6F–öâ—F‡&÷ræWrW'&÷"‚u&6²ò&÷‚—2æ÷B&V6÷&FVBâ6²FÖ–âFòWFFR–ç6W'BÖ7FW"âr“°¢–b‡&VD6÷VçB†æWu7F'BçfÇVR“ÓÖçVÆÂ—F‡&÷ræWrW'&÷"‚tVçFW"VFvR7F'B6÷VçBg&öÒF†RÖ6†–æRF—7Æ’âr“°¢6öç7B&W7VÇCÖv—B'&–FvRç&WVW7DæWt–ç6W'B‡¶FFS¦FFRçfÇVRÆ&F6„–C¦¦ö"çfÇVRÇ6–FS¤çVÖ&W"‡6–FRçfÇVR’ÆÖ6†–æS¦Ö6†–æTf÷$6&B‚’Ç6·S§G—RçfÇVRÆVFvU7F'D6÷VçC¦æWu7F'BçfÇVRÇFööÅ÷6—F–öã§÷6—F–öâçfÇVWÒ“°¢VæF–ætæWs×&W7VÇBç&WVW7D–C¶&Æö6²æFF6WBæ—77VUVæF–æsÒwG'VRs°¢ÖW76vRçFW‡D6öçFVçCÒu&WVW7B6VçBâ6öçF–çVR&öGV7F–öâVçG'’æB6fRF†RF–Ç’&W÷'C²FÖ–â6â—77VRÆFW"âs°¢Ö6F6‚†R—¶ÖW76vRçFW‡D6öçFVçC×&W÷'DÖW76vR†RæÖW76vR“·Öf–æÆÇ—¶&Æö6²ç&Vg&W6„–ç6W'DÆ—7B‚“·Ğ¢Ó°¢7–æ2gVæ7F–öâ6fU&÷FF–öâ‡6¶—ÖWG&–73ÖfÇ6R—°¢–b‡&÷FF–öä'W7’—&WGW&ã°¢&÷FF–öä'W7“×G'VS·&÷FFRæF—6&ÆVC×G'VS°¢G'—°¢6öç7B×&VD6÷VçB†ÖWG&–72æVFvU7F'D6÷VçBçfÇVR’Æ#×&VD6÷VçB†ÖWG&–72æVFvTVæD6÷VçBçfÇVR“°¢–b†ÓÖçVÆÇÇÆ#ÓÖçVÆÇÇÆ#ÃÖ—F‡&÷ræWrW'&÷"‚tVçFW"âVæB6÷VçB†–v†W"F†â7F'B6÷VçBâr“°¢6öç7B&V¦V7G3ÖÖWG&–72ç&V¦V7FVE'G2çfÇVRÆ7WGF–æsÖÖWG&–72æ7WGF–ætÖ–çWFW2çfÇVS°¢6öç7Bw&öæu&V¦V7C×&V¦V7G2ÓÒrrbb‡&VD6÷VçB‡&V¦V7G2“ÓÖçVÆÇÇÄçVÖ&W"‡&V¦V7G2“æ"Ö“°¢6öç7Bw&öæuF–ÖSÖ7WGF–ærÓÒrrbb‚çVÖ&W"æ—4f–æ—FR„çVÖ&W"†7WGF–ær’—ÇÄçVÖ&W"†7WGF–ær“ÃÇÄçVÖ&W"†7WGF–ær“ã“°¢–b‚6¶—ÖWG&–72bb‡w&öæu&V¦V7GÇÇw&öæuF–ÖR’—°¢÷F–öæÂæ÷Vã×G'VS·&÷FFUv—F†÷WDÖWG&–72æ†–FFVãÖfÇ6S°¢ÖW76vRçFW‡D6öçFVçC×w&öæu&V¦V7Cò~
è~
ê
øŞ
êBVFvRŞ
ê
øÒ
êî
ø®
êN
øŞ
êN
êî
øÒr²†"Ö’²r72â&V¦V7B–V6W2
è^
êN
ë
øŞ
é^
ø
ë>
øÒ
è~
ë
ø
é^
øŞ
é^
ê>
ø
êî
øÓ²
è~
êN
ø&öGV6VBVçF—G’
è^
ë.
øŞ
ë"â
é®
ë
ëò
é®
øn
êş
øŞ
êş
ø
é
øŞ
éR
è^
ë.
øŞ
ë.
êN
ø÷F–öæÂ
è^
ë>
ë^
ø
é^
ë>
øÒ
è~
ë.
øŞ
ë.
ëî
êî
ë.
øÒVFvR
êî
ëî
ë
øŞ
ë
ø
é
øŞ
éRâs ¢t7WGF–ærF–ÖR
é®
ë
ëş
êş
ëş
ë.
øŞ
ë.
ø‚â
é®
ë
ëò
é®
øn
êş
øŞ
êş
ø
é
øŞ
éR
è^
ë.
øŞ
ë.
êN
ø÷F–öæÂ
è^
ë>
ë^
ø
é^
ë>
øÒ
è~
ë.
øŞ
ë.
ëî
êî
ë.
øÒVFvR
êî
ëî
ë
øŞ
ë
ø
é
øŞ
éRâs°¢‡w&öæu&V¦V7CöÖWG&–72ç&V¦V7FVE'G3¦ÖWG&–72æ7WGF–ætÖ–çWFW2’æfö7W2‚“°¢&WGW&ã°¢Ğ¢6öç7BW‡V7FVCÔçVÖ&W"†7W'&VçD—77VR‚“òæW‡V7FVE'G5W$VFvWÇÃ“°¢–b†"ÖÒ‡6¶—ÖWG&–73ó§&VD6÷VçB‡&V¦V7G2—ÇÃ“ÆW‡V7FVBbbÖWG&–72æVFvT6†ævU&V6öâçfÇVRçG&–Ò‚’—°¢æVVFVE&V6öâæ†–FFVãÖfÇ6S¶ÖWG&–72æVFvT6†ævU&V6öâæfö7W2‚“°¢F‡&÷ræWrW'&÷"‚tVçFW"v‡’F†RVFvRv26†ævVBV&Ç’âr“°¢Ğ¢&÷FFUv—F†÷WDÖWG&–72æ†–FFVã×G'VS°¢6öç7B—77VT–CÖ–ç6W'BçfÇVRÆÖ6†–æSÖÖ6†–æTf÷$6&B‚’Ç66÷S×&W÷'D–ç6W'E66÷RÆ¶æ÷vã×f—6–&ÆT—77VW2‚’æf–æB†“Óæ’æ—77VT–CÓÓÖ—77VT–B“°¢6öç7B&W7VÇCÖv—B'&–FvRç&V6÷&DVFvU&÷FF–öâ‡¶—77VT–BÆW‡V7FVDVFvS¦¶æ÷vãòæ7W'&VçDVFvTçVÖ&W"Ç&W÷'E66÷S§¶&F6„–C¦¦ö"çfÇVRÇ6–FS¤çVÖ&W"‡6–FRçfÇVR’ÆFFS¦FFRçfÇVRÆÖ6†–æWÒÀ¢ââäö&¦V7Bæg&öÔVçG&–W2„ö&¦V7BæVçG&–W2†ÖWG&–72’æÖ‚…¶²ÇeÒ“Óå¶²Ç6¶—ÖWG&–72be²w&V¦V7FVE'G2rÂv7WGF–ætÖ–çWFW2uÒæ–æ6ÇVFW2†²“òrs§bçfÇVUÒ’—Ò“°¢6öç7Bf–æ—6†VC×&÷FF–öå&V6V—B‡&W7VÇBæ—77VRÇ&W7VÇBæVFvR“°¢6öç7B7F–ÆÄ†W&S×&W÷'D–ç6W'E66÷SÓÓ×66÷Rbf–ç6W'BçfÇVSÓÓÖ—77VT–Bbg6ÖTÖ6†–æR†Ö6†–æTf÷$6&B‚’ÆÖ6†–æR“°¢–b‡7F–ÆÄ†W&R—VæF–æu&÷FF–öã×¶–C¦—77VT–BÆVFvS§&W7VÇBæVFvWÓ°¢–b‡&W7VÇBæ—77VRæÖ6†–æU6†&VDÖ÷VçB—6†&VDÖ÷VçG3×6†&VDÖ÷VçG2æÖ†“Óæ’æ—77VT–CÓÓ×&W7VÇBæ—77VRæ—77VT–C÷&W7VÇBæ—77VS¦’“°¢VÇ6R—77VW3Ö—77VW2æÖ†“Óæ’æ—77VT–CÓÓ×&W7VÇBæ—77VRæ—77VT–C÷&W7VÇBæ—77VS¦’“°¢6†VF—F÷'2Âu¶FFÖ–ç6W'B×6Æ÷EÒr’æf÷$V6‚‡ƒÓç‚ç&Vg&W6„–ç6W'DÆ—7B‚’“°¢–b‡7F–ÆÄ†W&R—°¢VFvT7F–öå7FGW2æ†–FFVãÖfÇ6S°¢VFvT7F–öå7FGW2çFW‡D6öçFVçCÒ†f–æ—6†VGÇÂtVFvR&÷FF–öâ6fVBâr’²‡&W7VÇBç&W÷'DÆ–æ¶VCÓÓÖfÇ6Sòr+r¦ö"&W÷'BÆ–æ²
è~
ë.
øŞ
ë.
ø‚âs¢rr“°¢Ğ¢Ö6F6‚†R—¶ÖW76vRçFW‡D6öçFVçC×&W÷'DÖW76vR†RæÖW76vR“·Öf–æÆÇ—°¢&÷FF–öä'W7“ÖfÇ6S°¢6öç7B“×f—6–&ÆT—77VW2‚’æf–æB‡cÓçbæ—77VT–CÓÓÖ–ç6W'BçfÇVR“°¢&÷FFRæF—6&ÆVCÒ—ÇÆ’ç7FGW2ÓÒtõTâwÇÆ’æ7W'&VçDVFvTçVÖ&W#ãÖ’æVFvW5W$–ç6W'C°¢Ğ¢Ğ¢&÷FFRæöæ6Æ–6³Ò‚“Óç6fU&÷FF–öâ†fÇ6R“°¢&÷FFUv—F†÷WDÖWG&–72æöæ6Æ–6³Ò‚“Óç6fU&÷FF–öâ‡G'VR“°¢f÷"†6öç7BÖWG&–2öb¶ÖWG&–72æVFvTVæD6÷VçBÆÖWG&–72ç&V¦V7FVE'G2ÆÖWG&–72æ7WGF–ætÖ–çWFW5Ò¢ÖWG&–2æFDWfVçDÆ—7FVæW"‚v–çWBrÂ‚“Óç·&÷FFUv—F†÷WDÖWG&–72æ†–FFVã×G'VS·Ò“°¢6WD÷F–öç2†–ç6W'BÂtæò–ç6W'BW6VBrÅµÒ“°¢6WD÷F–öç2†VFvRÂu6VÆV7BVFvRrÅµÒ“°¢gVæ7F–öâF—7Æ”VFvW2†¶VWÖfÇ6RÆæW‡CÓ—°¢6öç7BöÆCÖVFvRçfÇVS°¢6öç7B“Ö7W'&VçD—77VR‚’ÆÖƒÖVFvTÆ–Ö—B†’’Ç7FFSÖãÓæVFvU7FFR†’Æâ“°¢6WD÷F–öç2†VFvRÂu6VÆV7BVFvRrÄ'&’æg&öÒ‡¶ÆVæwFƒ¤ÖF‚æÖ‚ƒÆÖ‚—ÒÂ…òÆ¢“Óå¶¢³ÂtVFvRr²†¢³’²r+rr·7FFR†¢³•Ò’“°¢²ââæVFvRæ÷F–öç5Òæf÷$V6‚†óÓç¶–b†òçfÇVRbg7FFR„çVÖ&W"†òçfÇVR’“ÓÓÒuW6öÖ–ærr–òæF—6&ÆVC×G'VS·Ò“°¢6öç7BæW‡EfÇVSÕ7G&–ær†æW‡GÇÂ†¶VWôçVÖ&W"†öÆB“£—ÇÃ“°¢–b„'&’æg&öÒ†VFvRæ÷F–öç2’ç6öÖR†óÓæòçfÇVSÓÓÖæW‡EfÇVRbbòæF—6&ÆVB’–VFvRçfÇVSÖæW‡EfÇVS°¢Æ&VÂçfÇVSÖVFvRçfÇVSòtVFvRr¶VFvRçfÇVR²r+rr·7FFR„çVÖ&W"†VFvRçfÇVR’“¦Öƒòt—77VVB+r6VÆV7BW6VBVFvRs¦“òt–æF—f–GVÂVFvRæ÷B6öæf–wW&VBs¢rs°¢VFvRç&VçDVÆVÖVçBæ†–FFVãÒ“°¢7–æ4–ç6W'D6÷VçFW'2‚“°¢–b‚¶VWÇÆöÆBÓÖVFvRçfÇVR—·7F'BçfÇVSÒrs¶VæBçfÇVSÒrs·Ğ¢Æ—fT6÷VçB‚“°¢Ğ¢–ç6W'BæFDWfVçDÆ—7FVæW"‚v6†ævRrÂ‚“Óç°¢&Æö6²ç&W6WE6¶—‚“°¢6öç7B“×f—6–&ÆT—77VW2‚’æf–æB‡cÓçbæ—77VT–CÓÓÖ–ç6W'BçfÇVR“°¢F—7Æ”VFvW2†fÇ6RÆ“òæ7W'&VçDVFvTçVÖ&W'ÇÃ“·&Vg&W6…&÷FF–öâ‚“°¢Ò“°¢VFvRæFDWfVçDÆ—7FVæW"‚v6†ævRrÂ‚“Óç°¢&Æö6²ç&W6WE6¶—‚“°¢6öç7B“×f—6–&ÆT—77VW2‚’æf–æB‡cÓçbæ—77VT–CÓÓÖ–ç6W'BçfÇVR’ÆãÔçVÖ&W"†VFvRçfÇVR“°¢Æ&VÂçfÇVSÖãöVFvU7FFR†’Æâ“¢rs°¢7–æ4–ç6W'D6÷VçFW'2‚“²7F'BçfÇVSÒrs¶VæBçfÇVSÒrs¶Æ—fT6÷VçB‚“°¢Ò“°¢Ğ¢6WGW–ç6W'B†&6RÃ“°¢FD–ç6W'Bæ†–FFVã×W6–ætÖævVB‚“°¢FD–ç6W'BæF—6&ÆVC×W6–ætÖævVB‚“°¢FD–ç6W'BæFDWfVçDÆ—7FVæW"‚v6Æ–6²rÂ‚“Óç°¢6öç7Bã×6†6&BÂu¶FFÖ–ç6W'B×6Æ÷EÒr’æÆVæwFƒ°¢–b†ããÓb—&WGW&ã°¢6öç7BæW‡CÖ6ÆVâæ6ÆöæTæöFR‡G'VR“°¢–ç6W'Dw&÷WæVæB†æW‡B“¶–ç6W'Dw&÷Wæ÷Vã×G'VS°¢6WGW–ç6W'B†æW‡BÆâ³“¶æW‡Bç&Vg&W6„–ç6W'DÆ—7B‚“°¢–b†â³ÓÓÓb–FD–ç6W'BæF—6&ÆVC×G'VS°¢Ò“°¢FD¦ö"æFDWfVçDÆ—7FVæW"‚v6Æ–6²rÂ‚“Óç°¢6öç7Bã×6†VF—F÷'2Âs§66÷Râ6V7F–öâr’æÆVæwFƒ°¢–b†ããÓ2—&WGW&ã°¢6öç7BæW‡CÖ–æ—F–ÅFV×ÆFRæ6ÆöæTæöFR‡G'VR“²VF—F÷'2æVæB†æW‡B“²6öæf–wW&R†æW‡BÆâ³“°¢–b†ãÓÓÓ"—6†VF—F÷'2Âv'WGFöâr’æf–ÇFW"†#Óæ"çFW‡D6öçFVçBæ–æ6ÇVFW2‚tFB¦ö"r’’æf÷$V6‚†#Óæ"æF—6&ÆVC×G'VR“°¢Ò“°¢gVæ7F–öâ6&DÖ6†–æW2‚—°¢–b†6&BæFF6WBçVWVTÖ6†–æRbf6†÷6Vâ‚’æ–æ6ÇVFW2†6&BæFF6WBçVWVTÖ6†–æR’—&WGW&â¶6&BæFF6WBçVWVTÖ6†–æUÓ°¢–b†Ö6†–æT6÷VçBçfÇVSÓÓÒs"rbf–æFWƒÃÓ"—&WGW&â¶–æFWƒÓÓÓö†VFW$Ö6†–æRçfÇVS§6V6öæDÖ6†–æRçfÇVUÒæf–ÇFW"„&ööÆVâ“°¢&WGW&â6†÷6Vâ‚“°¢Ğ¢6öç7B¦ö$÷F–öç3Ò‚“ÓæÆÆ÷vVBæf–ÇFW"†#ÓçfÇVW2†"æ÷W&F–öç2’ç6öÖR†óÓæ6&DÖ6†–æW2‚’ç6öÖR†ÓÓç6ÖTÖ6†–æR†ÒÆòæÖ6†–æR’’’“°¢ÆWB&÷VæDÖ6†–æSÒrs°¢gVæ7F–öâ7–æ4¦ö'2‚—°¢6&Bæ†–FFVãÖ6&BæFF6WBæFVF–6FVDÖ6†–æSÓÓÒw6V6öæBrbfÖ6†–æT6÷VçBçfÇVRÓÒs"s°¢–b†6&Bæ†–FFVâ—&WGW&ã°¢6öç7BÖ6†–æSÖ6&DÖ6†–æW2‚’æ¦ö–â‚ròr’Â&Wf–÷W3Ö¦ö"çfÇVRÂ&Vf÷&S×6–FRçfÇVS°¢6öç7BWFóÒ‚&Wf–÷W2bf–æFWƒÃÔçVÖ&W"†Ö6†–æT6÷VçBçfÇVR’bfÖ6†–æRbfÖ6†–æRÓÖ&÷VæDÖ6†–æR“ğ¢7VvvW7FVEv÷&²‡v÷&´6†ö–6W2†ÆÆ÷vVBÆ6&DÖ6†–æW2‚’’“¦çVÆÃ°¢&÷VæDÖ6†–æSÖÖ6†–æS°¢6öç7B÷F–öç3Ö¦ö$÷F–öç2‚“°¢6öç7BÆ&VÃÒÖ6†–æSòu6VÆV7BÖ6†–æRf—'7Bs¦÷F–öç2æÆVæwFƒòu6VÆV7B¦ö"f÷"F†—2Ö6†–æRs¦Ö6†–æU&÷WFW4FVæ–VCòtÖ6†–æRÆÆö6F–öâ6÷VÆBæ÷BÆöBs¢tæò¦ö"ÆÆö6FVBFòF†—2Ö6†–æRs°¢6WD÷F–öç2†¦ö"ÆÆ&VÂÆ÷F–öç2æÖ†#Óå¶"æ&F6„–BÅ¶"æ¦ö$æÖRÆ"æG&v–ætæòÆ"æ6ö×ç”æÖUÒæf–ÇFW"„&ööÆVâ’æ¦ö–â‚r+rr•Ò’“°¢–b‡&Wf–÷W2bd'&’æg&öÒ†¦ö"æ÷F–öç2’ç6öÖR†óÓæòçfÇVSÓÓ×&Wf–÷W2’–¦ö"çfÇVS×&Wf–÷W3°¢VÇ6R–b†WFò–¦ö"çfÇVSÖWFòæ&F6‚æ&F6„–C°¢f–ÆÅ6–FW2†&Vf÷&Rbf¦ö"çfÇVSÓÓ×&Wf–÷W3ö&Vf÷&S¥7G&–ær†WFóòæ÷æçVÖ&W'ÇÂrr’“°¢Ğ¢6öç7B6VÆV7FVCÒ‚“ÓæÆÆ÷vVBæf–æB†#Óæ"æ&F6„–CÓÓÖ¦ö"çfÇVR“°¢6öç7B6VÆV7FVD÷W&F–öãÒ‚“ÓçfÇVW2‡6VÆV7FVB‚“òæ÷W&F–öç2’æf–æB†óÓæòæçVÖ&W#ÓÓÔçVÖ&W"‡6–FRçfÇVR’bf6&DÖ6†–æW2‚’ç6öÖR†Ö6†–æSÓç6ÖTÖ6†–æR†Ö6†–æRÆòæÖ6†–æR’’“°¢6&Bç6VÆV7FVD÷W&F–öã×6VÆV7FVD÷W&F–öã°¢gVæ7F–öâf–ÆÅ6–FW2†¶VWÒrr—°¢6öç7B#×6VÆV7FVB‚’Âf–Æ&ÆS×fÇVW2†#òæ÷W&F–öç2’æf–ÇFW"†óÓæ6&DÖ6†–æW2‚’ç6öÖR†ÓÓç6ÖTÖ6†–æR†ÒÆòæÖ6†–æR’’“°¢6WD÷F–öç2‡6–FRÂu6VÆV7B&WV—&VB6–FRrÆf–Æ&ÆRæÖ†óÓå¶òæçVÖ&W"ÆÖ6†–æTÆ&VÂ†òæÖ6†–æR’²r+r6–FRr¶òæçVÖ&W%Ò’“°¢–b†¶VWbd'&’æg&öÒ‡6–FRæ÷F–öç2’ç6öÖR†óÓæòçfÇVSÓÓÖ¶VW’—6–FRçfÇVSÖ¶VW°¢VÇ6R°¢6öç7B7VvvW7F–öãÖ"bg7VvvW7FVEv÷&²‡v÷&´6†ö–6W2…¶%ÒÆ6&DÖ6†–æW2‚’’“°¢–b‡7VvvW7F–öâ—6–FRçfÇVSÕ7G&–ær‡7VvvW7F–öâæ÷æçVÖ&W"“°¢VÇ6R–b†f–Æ&ÆRæÆVæwFƒÓÓÓ—6–FRçfÇVSÕ7G&–ær†f–Æ&ÆU³ÒæçVÖ&W"“°¢Ğ¢†VF–ærçFW‡D6öçFVçCÒt¦ö"r¶–æFW‚²†6&DÖ6†–æW2‚’æÆVæwFƒÓÓÓòr+rr¶Ö6†–æTÆ&VÂ†6&DÖ6†–æW2‚•³Ò“¢rr’²†#òr+rr¶"æ¦ö$æÖS¢rr“°¢FW67&—F–öâçFW‡D6öçFVçCÖ#õ¶"æ6ö×ç”æÖRÆ"çôçVÖ&W#òuòr¶"çôçVÖ&W#¢rrÆ"æG&v–ætæóòtG&v–ærr¶"æG&v–ætæò²†"æG&v–æu&Wf—6–öãòr&Wbr¶"æG&v–æu&Wf—6–öã¢rr“¢rrÆ"ç'DæõÒæf–ÇFW"„&ööÆVâ’æ¦ö–â‚r+rr“¢rs°¢G&v–æt'WGFöâæ†–FFVãÒ'ÇÇG—Vöb'&–FvRæG&v–ætFö7VÖVçBÓÒvgVæ7F–öâs°¢f–ÆÅ6–FR„&ööÆVâ†¶VWbg6–FRçfÇVSÓÓÖ¶VW’“°¢Ğ¢gVæ7F–öâ7–æ47–6ÆR†¶VW×G'VR—°¢6öç7B÷×6VÆV7FVD÷W&F–öâ‚“°¢6öç7BF&vWCÖf–VÆB†6&BÂt7GVÂ7–6ÆR†Ö–ã§6V2’r’Â6V3Öf—†VD7–6ÆR†÷ÆFFRçfÇVR“°¢F&vWBç&VDöæÇ“ÖfÇ6S°¢–b‚¶VW—F&vWBçfÇVSÒrs°¢6öç7B&Wf–÷W3ÔçVÖ&W"†÷òæÆ7E&W÷'FVD7–6ÆR—ÇÃ°¢–b‚¶VWbbF&vWBçfÇVRbg&Wf–÷W3ã—F&vWBçfÇVSÖ7–6ÆT–çWB„ÖF‚ç&÷VæB‡&Wf–÷W2£c’“°¢F&vWBçF—FÆS×6V3òtVçFW"F†RÖV7W&VB7–6ÆRâ&÷fVB&VfW&Væ6S¢r¶7–6ÆT–çWB‡6V2“ ¢&Wf–÷W3ãòtÆ7B7V&Ö—GFVB7–6ÆS¢r¶7–6ÆT–çWB„ÖF‚ç&÷VæB‡&Wf–÷W2£c’’²r†Ö–ã§6V2’â–÷RÖ’6÷'&V7B—Bâs¢tVçFW"F†Rf—'7BÖV7W&VB7–6ÆRF–ÖRâs°¢Ğ¢ÆWB&W÷'D–ç6W'E66÷SÖçVÆÃ°¢gVæ7F–öâf–ÆÅ6–FR†¶VWÖfÇ6R—°¢6öç7B#×6VÆV7FVB‚’Â÷×6VÆV7FVD÷W&F–öâ‚“°¢6öç7B–ç6W'E66÷SÔ¥4ôâç7G&–æv–g’…¶FFRçfÇVRÆ#òæ&F6„–BÆ÷òæÖ6†–æRÆ÷òæçVÖ&W%Ò“°¢6öç7B66÷T6†ævVCÖ–ç6W'E66÷RÓ×&W÷'D–ç6W'E66÷S°¢–b‡&W÷'D–ç6W'E66÷RÓÖçVÆÂbg66÷T6†ævVB¢6†6&BÂu¶FFÖ–ç6W'B×6Æ÷EÒr’æf÷$V6‚‡6Æ÷CÓç6Æ÷Bæ6ÆV%&W÷'D–ç6W'Còâ‚’“°¢–b‡66÷T6†ævVB—¶VFvT7F–öå7FGW2æ†–FFVã×G'VS¶VFvT7F–öå7FGW2çFW‡D6öçFVçCÒrs·Ğ¢&W÷'D–ç6W'E66÷SÖ–ç6W'E66÷S°¢–b‡66÷T6†ævVB—fö–B&Vg&W6„Ö÷VçFVDVFvW2‚“°¢7–æ47–6ÆR†¶VW“°¢&Vg&W6„Æ—fR‚“°¢ô&Ææ6Ræ†–FFVãÒ÷°¢ô&Ææ6RçFW‡D6öçFVçCÖ÷ò‡&öw&W75FW‡B†"Æ÷—ÇÂuò&Ææ6S¢r²†÷ç&VÖ–æ–æuG“óôÖF‚æÖ‚ƒÆ"çF&vWEG’ÔçVÖ&W"†÷æ6ö×ÆWFVEG—ÇÃ’’’²r72r“¢rs°¢–b‡66÷T6†ævVB—°¢6öç7BfW'6–öãÒ²¶†æF÷fW%fW'6–öã°¢†æF÷fW$6†V6²æ6†V6¶VCÖfÇ6S¶6&BæFF6WBæ†æF÷fW%&WV—&VCÒvfÇ6Rs°¢†æF÷fW$6&Bæ†–FFVãÒ÷ÇÂ'&–FvRç&Wf–÷W56†–gEFW‡C°¢†æF÷fW"çFW‡D6öçFVçCÒrs°¢–b‚†æF÷fW$6&Bæ†–FFVâ—°¢†æF÷fW"çFW‡D6öçFVçCÒtÆöF–ær&Wf–÷W26†–gN(
bs°¢'&–FvRç&Wf–÷W56†–gEFW‡B‡¶&F6ƒ¦"æ&F6„–BÇ6–FS¦÷æçVÖ&W"ÆÖ6†–æS¦÷æÖ6†–æRÆFFS¦FFRçfÇVRÇ6†–gC§&öf–ÆRç6†–gBÇF&vWEG“¦"çF&vWEG’Æ&÷fVEG“¦÷æ&÷fVEG—Ò¢çF†Vâ†ÖW76vSÓç¶–b‡fW'6–öãÓÓÖ†æF÷fW%fW'6–öâ—¶†æF÷fW"çFW‡D6öçFVçCÖÖW76vWÇÂu&Wf–÷W26†–gB&W÷'BVæF–ærs¶6&BæFF6WBæ†æF÷fW%&WV—&VCÕ7G&–ær„&ööÆVâ†ÖW76vR’bb÷VæF–æwÆæ÷Bf÷VæBö’çFW7B†ÖW76vR’“¶†æF÷fW$7F–öç2æ†–FFVãÖ6&BæFF6WBæ†æF÷fW%&WV—&VBÓÒwG'VRs·×ÒÀ¢‚“Óç¶–b‡fW'6–öãÓÓÖ†æF÷fW%fW'6–öâ–†æF÷fW"çFW‡D6öçFVçCÒu&Wf–÷W26†–gB6÷VÆBæ÷B&RÆöFVBâs·Ò“°¢Ğ¢Ğ¢&FvRçFW‡D6öçFVçCÖ÷òu4”DRr¶÷æçVÖ&W"²r+rrµ7G&–ær†÷ç7FFWÇÂt54”täTBr“¢täõB4TÄT5DTBs°¢6öç7B—4ÖævVC×W6–ætÖævVB‚“°¢Ö6†–æT–ç6W'D†÷7Bæ†–FFVãÒ—4ÖævVC°¢–ç6W'Dw&÷Wæ†–FFVãÖ—4ÖævVC°¢FD–ç6W'Bæ†–FFVãÖ—4ÖævVC°¢FD–ç6W'BæF—6&ÆVCÖ—4ÖævVGÇÇ6†6&BÂu¶FFÖ–ç6W'B×6Æ÷EÒr’æÆVæwFƒÓÓÓc°¢–b†—4ÖævVB—¶VFvT÷fW'f–Wræ†–FFVã×G'VS¶öÆD–ç6W'D&÷‚æ†–FFVã×G'VS¶6öç7B'Vä6öçG&öÃ×2†6&BÂu¶FFÖÖ6†–æR×'VâÖ6öçG&öÅÒr“¶–b‡'Vä6öçG&öÂ—'Vä6öçG&öÂæ†–FFVã×G'VS·Ğ¢&VæFW$ÖævVE'Vâ†÷“°¢æVÃòç&Vg&W6‚‚“°¢6†6&BÂu¶FFÖ–ç6W'B×6Æ÷EÒr’æf÷$V6‚†#Óæ"ç&Vg&W6„–ç6W'DÆ—7B‚’“°¢6WE7VvvW7FVD–â†6&B“°¢6&Bç7–æ56†–gDæ÷F–6Sòâ‚“·&Vg&W6…F–Ö–ær‚“°¢Ğ¢6öç7B†5&W÷'DçVÖ&W'3Ò‚“Óä&ööÆVâ…²u&öGV6VBVçF—G’rÂu&V¦V7BVçF—G’rÂt÷WBF–ÖRuÒç6öÖR†Æ&VÃÓä&ööÆVâ‡2†6&BÂu¶&–ÖÆ&VÃÒ"r¶Æ&VÂ²r%Òr“òçfÇVR’—ÇÀ¢6†6&BÂu¶FF×6VvÖVçB×7F'EÒÅ¶FF×6VvÖVçBÖVæEÒr’ç6öÖR†–çWCÓæ–çWBçfÇVR’“°¢ÆWBÖ6†–æT6†ö–6SÓ°¢6&Bç7–æ5Æææ–æu&÷WFW3×7–æ4¦ö'3°¢6&BæÇ•Æææ–æt6†ö–6SÖ7–æ2†6æF–FFRÆWFò“Óç°¢–b‚6æF–FFWÇÆFFRçfÇVRÓ×FöF’‚—ÇÆ†5&W÷'DçVÖ&W'2‚—ÇÂ6&DÖ6†–æW2‚’æ–æ6ÇVFW2†6æF–FFRæÖ6†–æR’—&WGW&ã°¢–b‚²ââæ¦ö"æ÷F–öç5Òç6öÖR†óÓæòçfÇVSÓÓÖ6æF–FFRæ&F6„–B’—&WGW&ã°¢¦ö"çfÇVSÖ6æF–FFRæ&F6„–C¶f–ÆÅ6–FW2…7G&–ær†6æF–FFRç6–FR’“°¢–b‡6VÆV7FVD÷W&F–öâ‚“òæÖ6†–æRÓÖ6æF–FFRæÖ6†–æWÇÄçVÖ&W"‡6–FRçfÇVR’ÓÖ6æF–FFRç6–FR—&WGW&ã°¢6öç7B7–6ÆTf–VÆCÖf–VÆB†6&BÂt7GVÂ7–6ÆR†Ö–ã§6V2’r“°¢–b‚7–6ÆTf–VÆBçfÇVRbf6æF–FFRç6V6öæG3ã–7–6ÆTf–VÆBçfÇVSÖ7–6ÆT–çWB†6æF–FFRç6V6öæG2“°¢–b†WFò–v—B6&Bæ7F—fFU6VÆV7FVE'Vãòâ‡¶–d–FÆT÷%6ÖS§G'VRÆ7–6ÆT†–çC¦6æF–FFRç6V6öæG7ÇÃÒ“°¢&Vg&W6…F–Ö–ær‚“°¢Ó°¢6öç7B&VÆWfçDÖ6†–æSÖ–æFWƒÓÓÓö†VFW$Ö6†–æS¦–æFWƒÓÓÓ#÷6V6öæDÖ6†–æS¦çVÆÃ°¢–b‡&VÆWfçDÖ6†–æRbfÖ6†–æU7FGW3òæ6†ö÷6R—&VÆWfçDÖ6†–æRæFDWfVçDÆ—7FVæW"‚v6†ævRrÆ7–æ2‚“Óç°¢6öç7B6VÆV7FVDÖ6†–æS×&VÆWfçDÖ6†–æRçfÇVRÇ&WVW7CÒ²¶Ö6†–æT6†ö–6S°¢–b†6&Bæ†–FFVçÇÆFFRçfÇVRÓ×FöF’‚—ÇÂ6VÆV7FVDÖ6†–æWÇÆ†5&W÷'DçVÖ&W'2‚’—&WGW&ã°¢6öç7B7W'&VçCÒ‚“Óç&WVW7CÓÓÖÖ6†–æT6†ö–6RbfFFRçfÇVSÓÓ×FöF’‚’bg&VÆWfçDÖ6†–æRçfÇVSÓÓ×6VÆV7FVDÖ6†–æRbb†5&W÷'DçVÖ&W'2‚“°¢G'—°¢6öç7Bg&W6ƒÖv—B'&–FvRæ÷W&F÷$6öçFW‡B†FFRçfÇVRÇ¶–æ6ÇVFT–ç6W'G3¦fÇ6WÒ“°¢–b‚7W'&VçB‚’—&WGW&ã°¢–b‚g&W6‚æÖ6†–æU&÷WFW4FVæ–VB—°¢ÆÆ÷vVBç7Æ–6RƒÆÆÆ÷vVBæÆVæwF‚Âââæg&W6‚æ76–væÖVçG2æf–ÇFW"†&F6ƒÓæ&F6‚æ7F—fRÓÖfÇ6R’“°¢7–æ4¦ö'2‚“°¢Ğ¢6öç7BÆãÖv—BÖ6†–æU7FGW2æ6†ö÷6R‡6VÆV7FVDÖ6†–æRÆÆÆ÷vVB“°¢–b‚7W'&VçB‚’—&WGW&ã°¢–b‡Æãòæ6äWFõ7F'B–v—B6&BæÇ•Æææ–æt6†ö–6R‡Æâæ7W'&VçGÇÇÆâææW‡BÇG'VR“°¢VÇ6R–b‡Æãòæ&Æö6²–6&BæÖ6†–æU'Väæ÷FSòâ‡Æâæ&Æö6²“°¢Ö6F6‚†W'&÷"—¶–b†7W'&VçB‚’–6&BæÖ6†–æU'Väæ÷FSòâ‚t¦ö"7FGW26÷VÆBæ÷BÆöC¢r²†W'&÷#òæÖW76vWÇÂuW6R6WB'Vææ–ærâr’“·Ğ¢Ò“°¢6öç7B7F—fFSÒ‚“Óç²²¶Ö6†–æT6†ö–6S¶–b†–æFWƒÃÔçVÖ&W"†Ö6†–æT6÷VçBçfÇVR’bfFFRçfÇVSÓÓ×FöF’‚’—fö–B6&Bæ7F—fFU6VÆV7FVE'Vãòâ‚“·Ó°¢¦ö"æFDWfVçDÆ—7FVæW"‚v6†ævRrÂ‚“Óç¶f–ÆÅ6–FW2‚“¶7F—fFR‚“·Ò“°¢6–FRæFDWfVçDÆ—7FVæW"‚v6†ævRrÂ‚“Óç¶f–ÆÅ6–FR‚“¶7F—fFR‚“·Ò“°¢FFRæFDWfVçDÆ—7FVæW"‚v6†ævRrÂ‚“Óæf–ÆÅ6–FR‡G'VR’“°¢f–VÆB†6&BÂt7GVÂ7–6ÆR†Ö–ã§6V2’r’æFDWfVçDÆ—7FVæW"‚v&ÇW"rÆSÓç¶æ÷&ÖÆ—¦T7–6ÆTf–VÆB†RçF&vWB“·&Vg&W6…F–Ö–ær‚“·Ò“°¢6&BæFDWfVçDÆ—7FVæW"‚v–çWBrÇ&Vg&W6…F–Ö–ær“°¢6&BæFDWfVçDÆ—7FVæW"‚v6†ævRrÆWfVçCÓç°¢–b†WfVçBçF&vWBæÖF6†W2‚v–çWBÇ6VÆV7Br’—°¢–b†6&BæFF6WBæVçG'”6Æ÷6VCÓÓÒwG'VRr—¶Ö&´÷Vâ‚“¶–æfòçFW‡D6öçFVçCÒrs·Ğ¢FV6–FT6Æ÷6R†fÇ6R“°¢Ğ¢&Vg&W6…F–Ö–ær‚“°¢Ò“°¢–b‡6†–gG3òæ6ö×÷6R—°¢6öç7BæVÃÖFö7VÖVçBæ7&VFTVÆVÖVçB‚vFWF–Ç2r“·æVÂæ6Æ74æÖSÒw&W÷'BÖ†VÇ6†–gBÖæ÷F–6R×6VæBs°¢6öç7BF—FÆSÖFö7VÖVçBæ7&VFTVÆVÖVçB‚w7VÖÖ'’r“·F—FÆRçFW‡D6öçFVçCÒtæW‡B6†–gB+r6VæBfö–6Ròæ÷FRs·æVÂæVæB‡F—FÆR“°¢†æF÷fW$6&BægFW"‡æVÂ“°¢6&Bç7–æ56†–gDæ÷F–6S×6†–gG2æ6ö×÷6R‡æVÂÂ‚“Óç°¢6öç7B&F6ƒ×6VÆV7FVB‚’Æ÷×6VÆV7FVD÷W&F–öâ‚“°¢–b†FFRçfÇVRÓ×FöF’‚’—&WGW&â¶÷vå6†–gC§&öf–ÆRç6†–gGÓ°¢&WGW&â¶÷vå6†–gC§&öf–ÆRç6†–gBÆ&F6„–C¦&F6ƒòæ&F6„–BÆ¦ö$æÖS¦&F6ƒòæ¦ö$æÖRÇ6–FS¤çVÖ&W"†÷òæçVÖ&W"’ÆÖ6†–æS¦÷òæÖ6†–æRÆ–æFWƒ§fÇVW2†&F6ƒòæ÷W&F–öç2’æ–æFW„öb†÷—Ó°¢Ò“°¢Ğ¢&V&–æD¦ö'2çW6‚‡7–æ4¦ö'2“·7–æ4¦ö'2‚“°¢&WGW&â6&C°¢Ğ¢6öæf–wW&R†f—'7BÃ“°¢Ö6†–æT6÷VçBæFDWfVçDÆ—7FVæW"‚v6†ævRrÂ‚“Óç°¢–b†Ö6†–æT6÷VçBçfÇVSÓÓÒs"rbg6†VF—F÷'2Âs§66÷Râ6V7F–öâr’æÆVæwFƒÓÓÓ—°¢6†f—'7BÂv'WGFöâr’æf–æB†#Óæ"çFW‡D6öçFVçBæ–æ6ÇVFW2‚tFB¦ö"r’“òæ6Æ–6²‚“°¢6öç7BFFVCÖVF—F÷'2æÆ7DVÆVÖVçD6†–ÆC°¢–b†FFVBbfFFVBÓÖf—'7B—¶FFVBæFF6WBæFVF–6FVDÖ6†–æSÒw6V6öæBs¶FFVBæ6Æ74Æ—7BæFB‚wV–6²Ö6&Br“·Ğ¢Ğ¢Ò“°¢ÆWB—77VU7G&VÕ&Wf—6–öãÓ°¢vF6ƒòâ‚v÷W&F÷$FFòr·&öf–ÆRçV–B²rö—77VW2rÆ7–æ2æöFSÓç°¢6öç7B&Wf—6–öãÒ²¶—77VU7G&VÕ&Wf—6–öã°¢6öç7B&Vg&W6†VCÔö&¦V7BæVçG&–W2†æöFWÇÇ·Ò’æÖ‚…¶—77VT–BÇeÒ“Óâ‡²ââçbÆ—77VT–GÒ’’æf–ÇFW"†“Óæ’ç6·Rbb†’ç7FGW3ÓÓÒtõTâwÇÂ†’ç7FGW3ÓÓÒt4Äõ4TBrbf’æ—77VVDFFRbf’æ6Æ÷6VDFFRbf’æ—77VVDFFSÃÖFFRçfÇVRbfFFRçfÇVSÃÖ’æ6Æ÷6VDFFR’’“°¢G'—°¢6öç7BÆFW7CÖv—B'&–FvRæ÷fW&Æ”—77VW2‡&Vg&W6†VB“°¢–b‡&Wf—6–öâÓÖ—77VU7G&VÕ&Wf—6–öâ—&WGW&ã°¢—77VW3ÖÆFW7BæÖ‡&÷sÓç°¢6öç7B¶æ÷vãÖ—77VW2æf–æB†“Óæ’æ—77VT–CÓÓ×&÷ræ—77VT–B“°¢&WGW&â¶æ÷vãòç7FGW3ÓÓÒtõTârbg&÷rç7FGW3ÓÓÒtõTârbf¶æ÷vâæ7W'&VçDVFvTçVÖ&W#ç&÷ræ7W'&VçDVFvTçVÖ&W#ö¶æ÷vã§&÷s°¢Ò“°¢&Vg&W6„Ö6†–æT÷F–öç2‚“¶&–æDÖ6†–æW2‚“°¢Ö6F6‡²ò¢ÆFW"&Vg&W6‚6â&W6öÇfRFV×÷&'’&VBW'&÷"v—F†÷WBÆ÷6–ærF†RF—7Æ–VBVFvRâ¢÷Ğ¢Ò“°¢vF6ƒòâ‚v—77VU&WVW7G2òr·&öf–ÆRçV–BÆæöFSÓç¶—77VUF–6¶WG3ÖæöFWÇÇ·Ó·6†VF—F÷'2Âu¶FFÖ–ç6W'B×6Æ÷EÒr’æf÷$V6‚‡ƒÓç·‚æ6†V6´–ç6W'E&WVW7B‚“·‚ç&Vg&W6„–ç6W'DÆ—7B‚“·Ò“·Ò“°¢vF6ƒòâ‚w&WGW&å&WVW7G2òr·&öf–ÆRçV–BÆæöFSÓç·&WGW&åF–6¶WG3ÖæöFWÇÇ·Ó·6†VF—F÷'2Âu¶FFÖ–ç6W'B×6Æ÷EÒr’æf÷$V6‚‡ƒÓç·‚æ6†V6´–ç6W'E&WVW7B‚“·‚ç&Vg&W6„–ç6W'DÆ—7B‚“·Ò“·Ò“°¢&Vg&W6…F–Ö–ær‚“°¢gVæ7F–öâÖ¶T¦ö"†6&BÆVFvTæ÷FW2—°¢–b†6&Bæ†–FFVâ—&WGW&âçVÆÃ°¢6öç7B¦ö$–CÖf–VÆB†6&BÂt¦ö"òG&v–ærr’çfÇVS°¢6öç7B6–FSÔçVÖ&W"†f–VÆB†6&BÂtÖ6†–æRò6–FRr’çfÇVR“°¢–b‚¦ö$–B’&WGW&âçVÆÃ°¢6öç7B#ÖÆÆ÷vVBæf–æB‡ƒÓç‚æ&F6„–CÓÓÖ¦ö$–B’Â÷Ö6&Bç6VÆV7FVD÷W&F–öãòâ‚“°¢–b‚÷’F‡&÷ræWrW'&÷"‚u6VÆV7BF†R6–FRv÷&¶VBf÷"F†—2¦ö"âr“°¢–b†6&BæFF6WBæ†æF÷fW%&WV—&VCÓÓÒwG'VRrbb6&Bæ†æF÷fW$6†V6³òæ6†V6¶VB¢F‡&÷ræWrW'&÷"‚~
êî
ø
ê
øŞ
êN
ø
êò6†–gBÖ6†–æRÖW76vRŞ
é
ê®
éş
ëş
êN
øŞ
êN
ø
è^
ë.
øŞ
ë.
êN
øÆ—7FVâ
é®
øn
êş
øŞ
êN
ø(	Î
ê®
éş
ëş
êN
øŞ
êN
ø~
ê
øÒò
é^
ø~
éş
øŞ
éş
ø~
ê
øŞ(	Ò
êN
ø~
ë
øŞ
ë^
ø
é®
øn
êş
øŞ
êş
ë^
ø
êî
øÒâr“°¢6öç7BcÖ&–Óç2†6&BÂu¶&–ÖÆ&VÃÒ"r¶&–²r%Òr’çfÇVS°¢6öç7Bæ÷FSÖFö7VÖVçBævWDVÆVÖVçD'”–B‚w&W÷'Dæ÷FRr’çfÇVS°¢6öç7B·6†–gE&V6öãÒ""Ç6†–gD7F–öãÒ"%ÓÖæ÷FRç7Æ—B‚wÂr’æÖ‡ƒÓç‚çG&–Ò‚’“°¢6öç7B&V6öã×2†6&BÂu¶FFÖ¦ö"Ö6÷7BÖæ÷FSÒ'&V6öâ%Òr’çfÇVRçG&–Ò‚—ÇÇ6†–gE&V6öã°¢6öç7B7F–öã×2†6&BÂu¶FFÖ¦ö"Ö6÷7BÖæ÷FSÒ&7F–öâ%Òr’çfÇVRçG&–Ò‚—ÇÇ6†–gD7F–öã°¢–b‡&V6öâæÆVæwFƒã#ÇÆ7F–öâæÆVæwFƒã#¢F‡&÷rW'&÷"‚uF†R¦ö"&V6öâæB7F–öâV6‚ÆÆ÷r#6†&7FW'2âVçFW"6†÷'FW"¦ö"×7V6–f–2&V6öâö7F–öã²F†R6†–gBæ÷FR&VÖ–ç2Væ6†ævVBâr“°¢6öç7B–ç6W'EW6vW3Ò†6&BæÖævVD–ç6W'E6VÆV7FVCòâ‚“õµÓ§6†6&BÂu¶FFÖ–ç6W'B×6Æ÷EÒr’’æfÆDÖ†&Æö6³Óç°¢6öç7B—77VT–CÖf–VÆB†&Æö6²Ât–ç6W'Bò'&æBòw&FRr’çfÇVS°¢6öç7B—77VSÖ—77VW2æf–æB‡ƒÓç‚æ—77VT–CÓÓÖ—77VT–B“°¢òò&öGV7F–öâVçF—G’æBF†RF–Ç’&W÷'B×W7BæWfW"v—Bf÷"âFÖ–à¢òò–ç6W'B—77VRâF†R—77VR6â&RÆ–æ¶VBgFW"FÖ–â†æG2—B÷fW"à¢–b†&Æö6²æFF6WBæ—77VUVæF–æsÓÓÒwG'VRr—&WGW&âµÓ°¢–b‚—77VR—&WGW&âµÓ°¢6öç7BöÖ—CÒ‚“Óç°¢&Æö6²æÖ&´–æ6ö×ÆWFT–ç6W'B‚“°¢VFvTæ÷FW2çW6‚†Ö6†–æTÆ&VÂ†÷æÖ6†–æR’²r+r6Æ÷Br¶&Æö6²æFF6WBæ–ç6W'E6Æ÷B“°¢&WGW&âµÓ°¢Ó°¢–b‚66÷VD¦ö$–ç6W'B†—77VRÆ"Æ÷ÆÆÆ÷vVB’—&WGW&âöÖ—B‚“°¢6öç7BVFvSÖf–VÆB†&Æö6²Ât7W'&VçBVFvRr’çfÇVS°¢6öç7BVçF—G“Öf–VÆB†&Æö6²ÂuVçF—G’öâF†—2VFvRr’çfÇVS°¢6öç7BVFvU7F'D6÷VçC×&VD6÷VçB‡2†&Æö6²Âu¶FF×6VvÖVçB×7F'EÒr’çfÇVR’ÆVFvTVæD6÷VçC×&VD6÷VçB‡2†&Æö6²Âu¶FF×6VvÖVçBÖVæEÒr’çfÇVR“°¢–b‚VFvWÇÇVçF—G“ÓÓÒrwÇÆVFvU7F'D6÷VçCÓÖçVÆÇÇÆVFvTVæD6÷VçCÓÖçVÆÇÇÆVFvTVæD6÷VçCÆVFvU7F'D6÷VçB—&WGW&âöÖ—B‚“°¢–b†—77VRæ6öçF–çVVEFòbdçVÖ&W"†VFvR“ÓÓÖ—77VRæ6†ævV÷fW#òæVFvRbfVFvTVæD6÷VçCæ—77VRæ6†ævV÷fW"æVæD6÷VçB—&WGW&âöÖ—B‚“°¢–b†—77VRæ6öçF–çVVDg&öÒbdçVÖ&W"†VFvR“ÓÓÖ—77VRæ6''”VFvRbdçVÖ&W"æ—56fT–çFVvW"†—77VRæ6''•7F'D6÷VçB’bfVFvU7F'D6÷VçCÆ—77VRæ6''•7F'D6÷VçB—&WGW&âöÖ—B‚“°¢–b†VFvTVæD6÷VçCÓÓÖVFvU7F'D6÷VçB—&WGW&âµÓ°¢6öç7BÆ–fS×fÇVW2†—77VRæÆ–fTWfVçG2’æf–æB‡ƒÓç‚æVFvTg&öÓÓÓÔçVÖ&W"†VFvR’bg‚æVFvUFóÓÓÔçVÖ&W"†VFvR’bg‚æVFvU7F'D6÷VçBÖçVÆÂ“°¢6öç7BÆ–fU7F'CÖÆ–fSòæVFvU7F'D6÷VçCóò†—77VRæ7W'&VçDVFvTçVÖ&W#ÓÓÔçVÖ&W"†VFvR“ö—77VRæ7W'&VçDVFvU7F'D6÷VçC§VæFVf–æVB“°¢–b„çVÖ&W"†VFvR“äçVÖ&W"†—77VRæ7W'&VçDVFvTçVÖ&W"—ÇÂ†Æ–fU7F'BÖçVÆÂbfVFvU7F'D6÷VçCÆÆ–fU7F'B—ÇÀ¢†Æ–fSòæVFvTVæD6÷VçBÖçVÆÂbfVFvTVæD6÷VçCæÆ–fRæVFvTVæD6÷VçB’—&WGW&âöÖ—B‚“°¢6öç7BW6TÖöFS×2†&Æö6²Âu¶FFÖ–ç6W'BÖÖöFUÒr’çfÇVS°¢–b‚²täUrrÂu$õDDRrÂt4ôåD”åTRuÒæ–æ6ÇVFW2‡W6TÖöFR—ÇÂ‡W6TÖöFSÓÓÒtäUrrbdçVÖ&W"†VFvR’ÓÓ—ÇÂ‡W6TÖöFSÓÓÒu$õDDRrbdçVÖ&W"†VFvR“ÃÓ’—&WGW&âöÖ—B‚“°¢&WGW&â··6Æ÷C¤çVÖ&W"†&Æö6²æFF6WBæ–ç6W'E6Æ÷B’Æ—77VT–BÇ6·S¦—77VRç6·RÇW6TÖöFRÀ¢VFvTçVÖ&W#¤çVÖ&W"†VFvR’ÆVFvUVçF—G“¤çVÖ&W"‡VçF—G’’ÆVFvU7F'D6÷VçBÆVFvTVæD6÷VçGÕÓ°¢Ò“°¢òò&VfW"W"Ö¦ö"&V6öç3²&WF–â7W÷'Bf÷"W†—7F–ær6†–gBæ÷FW2à¢&WGW&â¶¦ö$–BÇ6–FRÆÖ6†–æS¦÷æÖ6†–æRÆVçG'”6Æ÷6VC¦6&BæFF6WBæVçG'”6Æ÷6VCÓÓÒwG'VRrÆ–åF–ÖS§b‚t–âF–ÖRr’Æ–åW&–öC§b‚t–âW&–öBr’À¢÷WEF–ÖS§b‚t÷WBF–ÖRr’Æ÷WEW&–öC§b‚t÷WBW&–öBr’Æ'&V´Ö–çWFW3¦f–VÆB†6&BÂt'&V²Ö–çWFW2r’çfÇVRÀ¢6WGWÖ–çWFW3¦f–VÆB†6&BÂu6WGWÖ–çWFW2r’çfÇVRÆ7GVÄ7–6ÆS¦f–VÆB†6&BÂt7GVÂ7–6ÆR†Ö–ã§6V2’r’çfÇVRÀ¢&öGV6VC§b‚u&öGV6VBVçF—G’r’Ç&V¦V7FVC§b‚u&V¦V7BVçF—G’r’ÇW&f÷&Öæ6U&V6öã§&V6öâÆ6÷'&V7F—fT7F–öã¦7F–öâÀ¢F÷vçF–ÖTÖ–çWFW3§2†6&BÂu¶FF×7F÷ÖÖ–çWFW5Òr’çfÇVRÆF÷vçF–ÖU&V6öã§&V6öâÀ¢¦ö%ÆäÖ–çWFW3§2†6&BÂu¶FF×ÆâÖÖ–çWFW5Òr’çfÇVRÇF–ÖTv&V6öã§2†6&BÂu¶FFÖ¦ö"Ö6÷7BÖæ÷FSÒ'F–ÖTv%Òr’çfÇVRÀ¢6WGWFVÆ•&V6öã§2†6&BÂu¶FFÖ¦ö"Ö6÷7BÖæ÷FSÒ'6WGW%Òr’çfÇVRÀ¢67&Ö–çWFW3§2†6&BÂu¶FF×67&ÖÖ–çWFW5Òr’çfÇVRÇ67&&V6öã§67&FVÆ’€¢2†6&BÂu¶FF×67&ÖÖ–çWFW5Òr’çfÇVRÇ2†6&BÂu¶FF×67&Ö6†ö–6UÒr’çfÇVRÇ2†6&BÂu¶FFÖ¦ö"Ö6÷7BÖæ÷FSÒ'67&%Òr’çfÇVR’À¢–ç6W'EW6vW7Ó°¢Ğ¢ÆWBÆFW7E&WVW7G3ÖçVÆÂÆÆFW7D&÷fVCÖçVÆÂÆ†—7F÷'•fW'6–öãÓÇ7VÖÖ'•fW'6–öãÓ°¢6öç7Bv—F„VFvW3×&÷w3Óæ'&–FvRæ÷vå&W÷'DVFvW3òâ‡&÷w2“óõ&öÖ—6Rç&W6öÇfR‡&÷w2“°¢gVæ7F–öâ&VæFW$÷vâ‡F&vWBÇ&W÷'G2Ç6WVVæ6RÆ—47W'&VçBÆ÷F–öç3×·Ò—°¢–b‚vÆö&ÅF†—2ä4ä5c3r—&WGW&ã°¢6öç7BG&s×&÷w3Óç&VæFW$&÷fVD6&G2‡F&vWBÇ&÷w2æÖ†—FVÓÓæ&÷fVD6&DÖöFVÂ†vÆö&ÅF†—2ä4ä5c3rÆ—FVÒÇ¶÷W&F÷#§G'VWÒ’’Æ÷F–öç2“°¢G&r‡&W÷'G2“°¢–b†'&–FvRæ÷vå&W÷'DVFvW2bg&W÷'G2æÆVæwF‚—v—F„VFvW2‡&W÷'G2’çF†Vâ‡&÷w3Óç°¢–b†—47W'&VçB‡6WVVæ6R’–G&r‡&÷w2“°¢ÒÂ‚“Óç°¢–b†—47W'&VçB‡6WVVæ6R’–G&r‡&W÷'G2æÖ‡#Óâ‡²ââç"Æ÷W&F÷$VFvU&VE'F–Ã§G'VWÒ’’“°¢Ò“°¢Ğ¢gVæ7F–öâ&VfÆV7B‚—°¢6öç7B×7FFRç&WVW7Còç7FGW3ÓÓÒuTäD”ärwÇÇ7FFRç&WVW7Còç7FGW3ÓÓÒu$ô4U54”ärs°¢6öç7B&WcÒ²·7VÖÖ'•fW'6–öã°¢7V&Ö—BæF—6&ÆVC×7FFRæ'W7—ÇÇÇÆÆÆ÷vVBæÆVæwFƒÓÓÓ°¢6öç7B7W'&VçC×7FFRæ&÷fVCòç&WVW7D–CÓÓ×7FFRç&WVW7Còç&WVW7D–Bbg7FFRç&WVW7Còç7FGW3ÓÓÒu$ô4U54TBs÷7FFRæ&÷fVC ¢bg7FFRç&WVW7Còæ¦ö'3÷7FFRç&WVW7C¦çVÆÃ°¢–b†7W'&VçBbfvÆö&ÅF†—2ä4ä5c3r—°¢7VÖÖ'’æ†–FFVãÖfÇ6S°¢&VæFW$÷vâ‡7VÖÖ'’Å¶7W'&VçEÒÇ&WbÇcÓçcÓÓ×7VÖÖ'•fW'6–öâ“°¢7FGW2çFW‡D6öçFVçC×òtF–Ç’&W÷'B6fVB+rFÖ–âfW&–f–6F–öâVæF–ær+r&öGV7F–öâ6â6öçF–çVRâs¢tF–Ç’&W÷'B&÷fVBæB6fVBâs°¢ÖVÇ6W°¢7VÖÖ'’æ†–FFVã×G'VS°¢–b‡bg7FFRç6fVD7W'&VçCòæFFSÓÓÖFFRçfÇVR—°¢&VæFW$7W'&VçE6†–gE7VÖÖ'’‡7VÖÖ'’Ç7FFRç6fVD7W'&VçB“°¢7FGW2çFW‡D6öçFVçCÒtF–Ç’&W÷'B6fVB+rFÖ–âfW&–f–6F–öâVæF–ær+r&öGV7F–öâ6â6öçF–çVRâs°¢ÖVÇ6R–b‡—7FGW2çFW‡D6öçFVçCÒtF–Ç’&W÷'B6fVB+rFÖ–âfW&–f–6F–öâVæF–ær+r&öGV7F–öâ6â6öçF–çVRâs°¢VÇ6R–b‡7FFRç&WVW7Còç7FGW3ÓÓÒu$T¤T5DTBr—7FGW2çFW‡D6öçFVçCÒt6†ævW2&WVW7FVC¢r²‡7FFRç&WVW7BæW'&÷'ÇÂt6öçF7BFÖ–ââr“°¢VÇ6R7FGW2çFW‡D6öçFVçCÖÖ6†–æU&÷WFW4FVæ–VCòtÖ6†–æRÆÆö6F–öç26÷VÆBæ÷BÆöBâ6²FÖ–âFò6†V6²66W72âs ¢ÆÆ÷vVBæÆVæwFƒòu6VÆV7BF†R6–FRv÷&¶VBÂF†Vâ7V&Ö—BF†R&W÷'Bâs¢tæò7F—fR¦ö"ÆÆö6F–öâv2f÷VæBâ6²FÖ–âFò6†V6²¦ö"Ö7FW"(i"VF—B&÷WF–ær(i"6fRÖ6†–æRÆÆö6F–öââs°¢Ğ¢Ğ¢gVæ7F–öâ&VæFW$†—7F÷'’‚—°¢6öç7B&WcÒ²¶†—7F÷'•fW'6–öã°¢–b‚†—7F÷'—ÇÂvÆö&ÅF†—2ä4ä5c3r—&WGW&ã°¢6öç7B&W÷'G3ÖæWrÖ‡fÇVW2†ÆFW7D&÷fVB’æf–ÇFW"†—FVÓÓçfÇVW2†—FVÒæ¦ö'2’æÆVæwF‚’æÖ‡#Óå·"æFFRÇ%Ò’“°¢f÷"†6öç7B—FVÒöbfÇVW2†ÆFW7E&WVW7G2’––b…²uTäD”ärrÂu$ô4U54”äruÒæ–æ6ÇVFW2†—FVÒç7FGW2’bgfÇVW2†—FVÒæ¦ö'2’æÆVæwF‚—&W÷'G2ç6WB†—FVÒæFFRÆ—FVÒ“°¢6öç7B&÷w3Õ²ââç&W÷'G2çfÇVW2‚•Òç6÷'B‚†Æ"“Óå7G&–ær†"æFFR’æÆö6ÆT6ö×&R…7G&–ær†æFFR’’’ç6Æ–6RƒÃ3“°¢&VæFW$÷vâ††—7F÷'’Ç&÷w2Ç&WbÇcÓçcÓÓÖ†—7F÷'•fW'6–öâÇ¶Æ–Ö—C£3Æ6öÆÆ6TöÆFW#§G'VWÒ“°¢Ğ¢vF6ƒòâ‚v÷W&F÷%&W÷'Ef–Ww2òr·&öf–ÆRçV–BÇfÇVSÓç°¢ÆFW7D&÷fVC×fÇVS·&VæFW$†—7F÷'’‚“·&Vg&W6„Æ—7FVæW'2‚“°¢Ò“°¢6öç7B&Vg&W6„FFSÒ‚“Óç·7FFRç&WVW7CÖçVÆÃ·7FFRæ&÷fVCÖçVÆÃ¶VFvU6fTæ÷F–6Ræ†–FFVã×G'VS¶VFvU6fTæ÷F–6RçFW‡D6öçFVçCÒrs·&VfÆV7B‚“¶–b‡vF6‚—&Vg&W6„Æ—7FVæW'2‚“·Ó°¢gVæ7F–öâ&Vg&W6„Æ—7FVæW'2‚—·7FFRç&WVW7CÖÆFW7E&WVW7G3òå¶FFRçfÇVU×ÇÆçVÆÃ·7FFRæ&÷fVCÖÆFW7D&÷fVCòå¶FFRçfÇVU×ÇÆçVÆÃ·&VfÆV7B‚“·Ğ¢vF6ƒòâ‚w&W÷'E&WVW7G2òr·&öf–ÆRçV–BÇfÇVSÓç¶ÆFW7E&WVW7G3×fÇVS·&VæFW$†—7F÷'’‚“·&Vg&W6„Æ—7FVæW'2‚“·Ò“°¢FFRæFDWfVçDÆ—7FVæW"‚v6†ævRrÇ&Vg&W6„FFR“°¢6öç7BG&gDæ÷FSÖFö7VÖVçBævWDVÆVÖVçD'”–B‚w&W÷'Dæ÷FRr“°¢6öç7B6æöæ–6ÄG&gE&÷sÒ†6&BÇ6Æ÷B“Óç°¢–b†6&Bæ†–FFVâ—&WGW&âçVÆÃ°¢6öç7B¦ö#Öf–VÆB†6&BÂt¦ö"òG&v–ærr’çfÇVS°¢6öç7B#ÖÆÆ÷vVBæf–æB‡ƒÓç‚æ&F6„–CÓÓÖ¦ö"“°¢6öç7B6–FSÔçVÖ&W"†f–VÆB†6&BÂtÖ6†–æRò6–FRr’çfÇVR“°¢6öç7B÷Ö6&Bç6VÆV7FVD÷W&F–öãòâ‚“°¢&WGW&â÷÷·6Æ÷BÆ¦ö"Çó¥7G&–ær†"çôçVÖ&W#óòrr’Ç6–FRÆÖ6†–æS¦÷æÖ6†–æWÓ¦çVÆÃ°¢Ó°¢6öç7BG&gD6öçG&öÇ3Ö6&CÓå°¢ââå²t–âF–ÖRrÂt–âW&–öBrÂt÷WBF–ÖRrÂt÷WBW&–öBrÂu&öGV6VBVçF—G’rÂu&V¦V7BVçF—G’uÒæÖ†Óç2†6&BÂu¶&–ÖÆ&VÃÒ"r¶²r%Òr’’À¢ââå²t'&V²Ö–çWFW2rÂu6WGWÖ–çWFW2rÂt7GVÂ7–6ÆR†Ö–ã§6V2’uÒæÖ†Óæf–VÆB†6&BÆ’’À¢ââå²vFF×7F÷ÖÖ–çWFW2rÂvFF×ÆâÖÖ–çWFW2rÂvFF×67&Ö7GVÂrÂvFF×67&Ö6†ö–6RuÒæÖ†Óç2†6&BÂu²r¶²uÒr’’À¢ââå²w&V6öârÂwF–ÖTvrÂw6WGWrÂw67&rÂv7F–öâuÒæÖ†Óç2†6&BÂu¶FFÖ¦ö"Ö6÷7BÖæ÷FSÒ"r¶²r%Òr’¢Ó°¢6öç7B6&G4f÷$G&gCÒ‚“Óç6†VF—F÷'2Âs§66÷Râ6V7F–öâr“°¢gVæ7F–öâvWDÆö6ÄG&gB‚—°¢6öç7B&÷w3Ö6&G4f÷$G&gB‚’æfÆDÖ‚†6&BÇ6Æ÷B“Óç°¢6öç7B66÷SÖ6æöæ–6ÄG&gE&÷r†6&BÇ6Æ÷B“°¢–b‚66÷R—&WGW&âµÓ°¢&WGW&â·²ââç66÷RÆ–çWG3¦G&gD6öçG&öÇ2†6&B’æÖ†VÃÓæVÂçfÇVR’Ç67&§2†6&BÂu¶FF×67&×&VÖ÷fVEÒr’æ6†V6¶VGÕÓ°¢Ò“°¢&WGW&â¶FFS¦FFRçfÇVRÆÖ6†–æUÆã¦6†÷6Vâ‚’Ç&÷w2Ææ÷FS¦G&gDæ÷FRçfÇVRÂâââ‚õå¶ÖcÓ•×³cGÒBòçFW7B‡7FFRæGFV×Còç6–væGW&R“÷¶GFV×C§7FFRæGFV×GÓ§·Ò—Ó°¢Ğ¢6öç7BÆö6ÄG&gC×&öf–ÆRæ7F—fSÓÓ×G'VSöv—BÖ÷VçDG&gEFööÇ2‡¶Fö7VÖVçBÆf÷&ÒÆæ6†÷#§7FGW2Ç&öf–ÆRÆvWDG&gC¦vWDÆö6ÄG&gBÇ&W7F÷&R‡6fVB—°¢–b‡6fVBæFFRÓÖFFRçfÇVWÇÄ¥4ôâç7G&–æv–g’‡6fVBæÖ6†–æUÆâ’ÓÔ¥4ôâç7G&–æv–g’†6†÷6Vâ‚’—ÇÂ'&’æ—4'&’‡6fVBç&÷w2—ÇÂ6fVBç&÷w2æÆVæwF‡ÇÇ6fVBç&÷w2æÆVæwFƒã2—&WGW&âfÇ6S°¢6öç7B6&G3Ö6&G4f÷$G&gB‚’Â&÷w3×6fVBç&÷w2æÖ‡&÷sÓç°¢6öç7B3Ö6&G5·&÷rç6Æ÷EÓ°¢–b‚7ÇÂG&gDVçG'”ÖF6†W2‡&÷rÆ6æöæ–6ÄG&gE&÷r†2Ç&÷rç6Æ÷B’’—&WGW&âçVÆÃ°¢6öç7B6öçG&öÇ3ÖG&gD6öçG&öÇ2†2“°¢–b‚'&’æ—4'&’‡&÷ræ–çWG2—ÇÇ&÷ræ–çWG2æÆVæwF‚ÓÖ6öçG&öÇ2æÆVæwF‡ÇÂ&÷ræ–çWG2æWfW'’‡cÓçG—VöbcÓÓÒw7G&–ærrbgbæÆVæwFƒÃÓS’—&WGW&âçVÆÃ°¢&WGW&â¶2Ç&÷rÆ6öçG&öÇ7Ó°¢Ò“°¢–b‡&÷w2æ–æ6ÇVFW2†çVÆÂ’—&WGW&âfÇ6S°¢f÷"†6öç7B¶2Ç&÷rÆ6öçG&öÇ7Òöb&÷w2—°¢6öç7B67&×2†2Âu¶FF×67&×&VÖ÷fVEÒr“·67&æ6†V6¶VC×&÷rç67&ÓÓ×G'VS°¢6öçG&öÇ2æf÷$V6‚‚†VÂÆ¢“Óç¶VÂçfÇVS×&÷ræ–çWG5¶¥Ó·Ò“°¢67&æF—7F6„WfVçB†æWrFö7VÖVçBæFVfVÇEf–WräWfVçB‚v6†ævRrÇ¶'V&&ÆW3§G'VWÒ’“°¢Ğ¢G&gDæ÷FRçfÇVS×G—Vöb6fVBææ÷FSÓÓÒw7G&–ærs÷6fVBææ÷FRç6Æ–6RƒÃS“¢rs°¢–b‚õåc3…%õµÇrÕÒ²BòçFW7B‡6fVBæGFV×Còç&WVW7D–B’bbõå¶ÖcÓ•×³cGÒBòçFW7B‡6fVBæGFV×Còç6–væGW&R’—7FFRæGFV×C×6fVBæGFV×C°¢&Vg&W6…F–Ö–ær‚“·&WGW&âG'VS°¢×Ò“¦çVÆÃ°¢f÷&ÒæFDWfVçDÆ—7FVæW"‚w7V&Ö—BrÆ7–æ2WfVçCÓç°¢WfVçBç&WfVçDFVfVÇB‚“°¢–b‡7FFRæ'W7—ÇÇ7V&Ö—BæF—6&ÆVB—&WGW&ã°¢7FFRæ'W7“×G'VS²7V&Ö—BæF—6&ÆVC×G'VS²7FGW2çFW‡D6öçFVçCÒu6f–æ~(
bs°¢G'—°¢f÷"†6öç7B&÷‚öb¶Fö7VÖVçBævWDVÆVÖVçD'”–B‚w&W÷'Dæ÷FRr’Âââç6†VF—F÷'2Âw6V7F–öã¦æ÷B…¶†–FFVåÒ’¶FFÖ¦ö"Ö6÷7BÖæ÷FUÒr•Ò¢76W'D6öæf—&ÖVEfö–6U66÷R†&÷‚“°¢6öç7BVFvTæ÷FW3ÕµÓ°¢6öç7BÖ6†–æUÆãÖ6†÷6Vâ‚’Æ¦ö'3×6†VF—F÷'2Âs§66÷Râ6V7F–öâr’æÖ†6&CÓæÖ¶T¦ö"†6&BÆVFvTæ÷FW2’’æf–ÇFW"„&ööÆVâ“°¢–b†Ö6†–æUÆâæÆVæwF‚ÓÔçVÖ&W"†Ö6†–æT6÷VçBçfÇVR—ÇÆ¦ö'2æÆVæwFƒÓÓÓÇÆÖ6†–æUÆâç6öÖR†ÓÓâ¦ö'2ç6öÖR†¦ö#Óç6ÖTÖ6†–æR†¦ö"æÖ6†–æRÆÒ’’’¢F‡&÷ræWrW'&÷"‚tVçFW"¦ö"Â6–FRÂæBF–ÖW2f÷"V6‚6VÆV7FVBÖ6†–æRâr“°¢6öç7BÖ6†–æT6÷VçFW%&VF–æw3×·Ó°¢f÷"†6öç7B6&Böb6†VF—F÷'2Âs§66÷Râ6V7F–öâr’—°¢–b†6&Bæ†–FFVçÇÂ6&BæÖævVD–ç6W'E6VÆV7FVCòâ‚’–6öçF–çVS°¢6öç7B#ÖÆÆ÷vVBæf–æB‡ƒÓç‚æ&F6„–CÓÓÖf–VÆB†6&BÂt¦ö"òG&v–ærr’çfÇVR“°¢6öç7B÷Ö6&Bç6VÆV7FVD÷W&F–öãòâ‚“°¢–b‚÷–6öçF–çVS°¢6öç7BVçG&–W3Ö6&Bç&VDÖ6†–æT6÷VçFW'2‚“°¢6öç7BÖÖÖ6†–æT6÷VçFW%&VF–æw5¶÷æÖ6†–æUÓóò†Ö6†–æT6÷VçFW%&VF–æw5¶÷æÖ6†–æUÓ×·Ò“°¢f÷"†6öç7B¶–BÆ6÷VçEÒöbö&¦V7BæVçG&–W2†VçG&–W2’—°¢–b„ö&¦V7Bæ†4÷vâ†ÖÆ–B’bfÖ¶–EÒÓÖ6÷VçB—F‡&÷rW'&÷"‚uW6RöæÇ’öæR7W'&VçB&VF–ærf÷"V6‚dåT26÷VçFW"âr“°¢Ö¶–EÓÖ6÷VçC°¢Ğ¢Ğ¢6öç7BG&gC×¶FFS¦FFRçfÇVRÆæ÷FS¦Fö7VÖVçBævWDVÆVÖVçD'”–B‚w&W÷'Dæ÷FRr’çfÇVRÆÖ6†–æUÆâÆ¦ö'2À¢âââ†'&–FvRæÖ6†–æT–ç6W'G3òæFöÖ–5&W÷'CÓÓ×G'VS÷¶Ö6†–æT6÷VçFW%&VF–æw7Ó§·Ò—Ó°¢ÆWB6–væGW&SÔ¥4ôâç7G&–æv–g’†G&gB“°¢–b†Æö6ÄG&gCòæVæ&ÆVB‚’—°¢6öç7B'—FW3Öv—B7'—Fòç7V'FÆRæF–vW7B‚u4„Ó#SbrÆæWrFW‡DVæ6öFW"‚’æVæ6öFR‡6–væGW&R’“°¢6–væGW&SÔ'&’æg&öÒ†æWrV–çC„'&’†'—FW2’Æ#Óæ"çFõ7G&–ærƒb’çE7F'Bƒ"Âsr’’æ¦ö–â‚rr“°¢Ğ¢–b‡7FFRæGFV×Còç6–væGW&RÓ×6–væGW&R—7FFRæGFV×C×·6–væGW&RÇ&WVW7D–C¢uc3…%òr¶7'—Fòç&æFöÕUT”B‚—Ó°¢–b†Æö6ÄG&gCòæVæ&ÆVB‚’—·G'—¶v—BÆö6ÄG&gBçW'6—7B†vWDÆö6ÄG&gB‚’“·Ö6F6‡²ò¢Æö6Â&6·W×W7Bæ÷B7F÷fW&–f–VB6W'fW"6fRâ¢÷×Ğ¢6öç7B#Öv—B'&–FvRç7V&Ö—B‡²ââæG&gBÇ&WVW7D–C§7FFRæGFV×Bç&WVW7D–GÒ“°¢–b‚#òç&WVW7D–B—F‡&÷rW'&÷"‚uF†R6W'fW"F–Bæ÷B6öæf—&ÒF†—2&W÷'Bâr“°¢6öç7BöÖ—GFVCÕ²ââææWr6WB…²ââæVFvTæ÷FW2Ââââ‡"çVæÆ–æ¶VD–ç6W'Dw&÷W7ÇÅµÒ•Ò•Ó°¢VFvU6fTæ÷F–6Ræ†–FFVãÒöÖ—GFVBæÆVæwFƒ°¢VFvU6fTæ÷F–6RçFW‡D6öçFVçCÖöÖ—GFVBæÆVæwFƒòu&öGV7F–öâ
é®
ø~
êî
ëş
é^
øŞ
é^
ê®
øŞ
ê®
éş
øŞ
éş
êN
øâ6†–gB&W÷'BŞ
é^
øŞ
é^
ø
è
ë
ø
êN
ëş
êş
ëî
é^
ê®
øÒ
ê®
ø®
ë
ø
ê
øŞ
êN
ëî
êB–ç6W'B
é^
ê>
é^
øŞ
é^
ø
êî
éş
øŞ
éş
ø
êî
øÒ
è~
ê>
ø
é^
øŞ
é^
ê®
øŞ
ê®
éş
ë^
ëş
ë.
øŞ
ë.
ø‚‚r¶öÖ—GFVBæ¦ö–â‚rÂr’²r’âVFvR
ë^
ë
ë.
ëî
ë
ø
êî
ëî
ë
ë^
ëş
ë.
øŞ
ë.
ø‚âs¢rs°¢òòÆö6Â6ÆVçWW'&÷"6ææ÷B–çfÆ–FFRâÇ&VG’6öÖÖ—GFVB&W÷'Bà¢G'—¶v—BÆö6ÄG&gCòç6fVB‚“·Ö6F6‡·Ğ¢7FFRç6fVD7W'&VçC×"æ7W'&VçE6†–gCóöçVÆÃ°¢6öç7Bö'6W'fVCÖÆFW7E&WVW7G3òå·"ç&W÷'CòæFFUÓ°¢7FFRç&WVW7CÖö'6W'fVCòç&WVW7D–CÓÓ×"ç&WVW7D–Bbe²u$ô4U54TBrÂu$T¤T5DTBuÒæ–æ6ÇVFW2†ö'6W'fVBç7FGW2“öö'6W'fVC ¢"ç&W÷'Có÷·&WVW7D–C§"ç&WVW7D–BÇ7FGW3§"ç7FGW7Ó°¢–b‡"ç&W÷'B—¶ÆFW7E&WVW7G3×²ââæÆFW7E&WVW7G2Å·"ç&W÷'BæFFUÓ§7FFRç&WVW7GÓ·&VæFW$†—7F÷'’‚“·Ğ¢&VfÆV7B‚“°¢Ö6F6‚†W'&÷"—°¢7FGW2çFW‡D6öçFVçCÒu6fRf–ÆVB(	2&WG'“¢r·&W÷'DÖW76vR†W'&÷"æÖW76vWÇÂt6†V6²6öææV7F–öââr“°¢Öf–æÆÇ—°¢7FFRæ'W7“ÖfÇ6S²7V&Ö—BæF—6&ÆVCÕ²uTäD”ärrÂu$ô4U54”äruÒæ–æ6ÇVFW2‡7FFRç&WVW7Còç7FGW2—ÇÂÆÆ÷vVBæÆVæwFƒ°¢Ğ¢Ò“°¢&VfÆV7B‚“°§Ğ