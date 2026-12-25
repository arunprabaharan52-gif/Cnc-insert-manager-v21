import test from 'node:test';
import assert from 'node:assert/strict';
import {answerOwner,canReadOwner,ownerData,validateScopes} from './owner-data.mjs';
import {completedJobList,loadJobFile,loadJobFileBytes} from './owner-job-files.mjs';

const model={
  date:'2026-12-25',
  finalDashboard:{
    daily:[{date:'2026-12-25',target:1000,achieved:500,balance:500,achievement:50,hasReports:true,productionTargetQty:100,producedQty:60}],
    monthly:[{date:'2026-12',target:5000,achieved:3000,balance:2000,achievement:60,hasReports:true}],
    machines:[{machine:'CNC-2',target:150,comparableActual:132,balance:18,percent:88}],
    amounts:{remaining:{quantity:39,value:8170}},
    operators:[{name:'Fixture Person',percentage:88,salary:900,shiftPercentage:{A:88}}],
    inserts:[{sku:'I-1',name:'Insert',remaining:39,internalSecret:'secret',history:[{machine:'CNC-2',status:'OPEN',lifeCount:130,
      parts:[{edge:1,state:'Completed',total:130},{edge:2,state:'Running',total:null},{edge:3,state:'Unused',total:null}]}]}]
  },
  assistantApproved:[
    {date:'2026-12-25',name:'Fixture Person',shift:'A',jobs:[{machine:'CNC-2',name:'J1',actual:134,good:132,rejected:2}]},
    {date:'2026-12-25',pending:true,shift:'A',jobs:[{machine:'CNC-2',actual:999}]},
    {date:'2026-12-25',shift:'B',jobs:[{machine:'CNC-2',actual:30}]}
  ],
  jobHistory:[{date:'2026-12-24',machine:'CNC-2',name:'J1',poNumber:'PO1',storageUrl:'secret'}]
};

test('owner grant fails closed, and cannot enable Admin, Operator or unknown scopes',()=>{
  assert.equal(canReadOwner(null,null),false);
  assert.equal(canReadOwner(null,{enabled:false,scopes:['reports']}),false);
  assert.equal(canReadOwner(null,{enabled:true,scopes:['admin']}),false);
  assert.equal(canReadOwner({active:true,role:'operator'},{enabled:true,scopes:['reports']}),false);
  assert.equal(canReadOwner(null,{enabled:true,scopes:['reports']}),true);
  assert.throws(()=>validateScopes(['reports','__proto__']));
});

test('owner output with only daily report excludes operators, private fields and other sections',()=>{
  const data=ownerData(model,['reports'],0);
  assert.deepEqual(Object.keys(data),['date','asOf','reportSummary','reports']);
  assert.equal(data.reports.length,2);
  assert.equal(data.reports[0].operator,undefined);
  assert.doesNotMatch(JSON.stringify(data),/Fixture Person|999|secret|salary/);
  assert.match(answerOwner('ஹலோ ஹேனாம் CNC2 A ஷிப்ட் ப்ரொடக்ஷன் எவ்வளவு?',data),/மொத்தம் 134.*நல்லது 132/);
  assert.doesNotMatch(answerOwner('CNC2 A shift report',data),/மொத்தம் 30/);
  assert.match(answerOwner('இன்சர்ட் இருப்பு',data),/Admin அனுமதி/);
  assert.match(answerOwner('நேற்று CNC2 report',data),/இன்றைய/);
});
test('daily and monthly rupee targets, operator percentage and 3 edge states stay accurate',()=>{
  const data=ownerData(model,['targets','reports','inserts','operators','history'],0,{completedJobs:[{name:'J1',machine:'CNC-2',po:'PO1',status:'DISPATCH READY'}]});
  assert.match(answerOwner('இன்று டார்கெட்',data),/₹1,000.*₹500/);
  assert.match(answerOwner('இந்த மாதம் டார்கெட்',data),/₹5,000.*₹3,000/);
  assert.match(answerOwner('இன்சர்ட் இருப்பு எவ்வளவு',data),/39.*₹8,170/);
  assert.match(answerOwner('CNC2 இன்சர்ட் எட்ஜ்',data),/முடிந்தது 130.*ஓடுகிறது.*பயன்படுத்தவில்லை/);
  assert.match(answerOwner('ஆபரேட்டர் A shift',data),/Fixture Person · 88%/);
  assert.match(answerOwner('Job History PO1',data),/PO1/);
  assert.doesNotMatch(JSON.stringify(data),/storageUrl|internalSecret|salary/);
  assert.match(answerOwner('approve report',data),/Admin அனுமதி/);
});
test('verified current V38 calculations run on the server and distinguish absent production',async()=>{
  await import('./v38-vendor/spark-compatible-core.js');
  const {dashboardData}=await import('./v38-vendor/dashboard-data.mjs');
  const data=dashboardData(globalThis.CNCV37,{settings:{dailyTargets:{'2026-12-25':1000},monthlyTurnover:{'2026-12':{target:5000}}}},'2026-12-25',{compactEdges:true});
  const owner=ownerData(data,['targets'],0);
  assert.equal(owner.targets.daily.target,1000);
  assert.equal(owner.targets.monthly.target,5000);
  assert.equal(owner.targets.daily.achieved,null);
  assert.equal(owner.targets.monthly.achieved,null);
});

test('weekly view uses configured Monday to Sunday targets and verified running jobs only',()=>{
  const date='2026-12-25';
  const live={...model.finalDashboard,insertToday:{taken:4,running:2,completed:3},
    machines:[...model.finalDashboard.machines,{machine:'CNC-3',target:10}]};
  const data=ownerData({...model,finalDashboard:live,assistantIssues:[{date,sku:'I-1',quantity:4}]},
    ['targets','inserts'],0,{
      dailyTargets:{'2026-12-21':200,'2026-12-25':1000,'2026-12-26':300,'2026-12-28':999},
      running:{'CNC-2':{state:'RUNNING',job:'Housing',currentSide:2},'CNC-3':{state:'RUNNING',job:'Unverified',uncertain:true}}
    });
  assert.deepEqual([data.targets.weekly.from,data.targets.weekly.to,data.targets.weekly.target,data.targets.weekly.achieved],['2026-12-21','2026-12-27',1500,500]);
  assert.match(answerOwner('இந்த வார இலக்கு',data),/₹1,500/);
  assert.match(answerOwner('இப்ப எந்த CNC2 ஜாப் ஓடுது?',data),/Housing.*Side 2/);
  assert.doesNotMatch(JSON.stringify(data),/Unverified/);
  assert.match(answerOwner('இன்னைக்கு எவ்வளவு இன்சர்ட் எடுத்தாங்க?',data),/4 இன்சர்ட்/);
  assert.equal(data.inserts.list[0].todayTaken,4);
});

test('B38 owner glance distinguishes running, planned and unverified machine activity',()=>{
  const finishAt=Date.parse('2026-12-25T08:00:00Z');
  const data=ownerData({...model,finalDashboard:{...model.finalDashboard,machines:[
    {machine:'CNC-2',target:120},{machine:'CNC-3',target:80},{machine:'CNC-4',target:100},{machine:'VMC-1',target:60}
  ]}},['targets','inserts'],0,{running:{
    'CNC-2':{state:'RUNNING',job:'Housing',currentSide:2,next:'Hub',nextSide:1,finishAt,remainingQty:18},
    'CNC-3':{state:'PLANNED',job:'Spindle Pad',currentSide:1},
    'CNC-4':{state:'RUNNING',job:'Unverified private run',next:'Hidden Queue',uncertain:true},
    'VMC-1':{state:'RUNNING',job:'Cover',currentSide:3}
  }});
  assert.match(answerOwner('எந்த மெஷினில் எந்த ஜாப் ஓடுகிறது?',data),/CNC-2.*Housing.*Side 2/);
  assert.match(answerOwner('CNC2 அடுத்த ஜாப் என்ன?',data),/Hub.*Side 1/);
  assert.match(answerOwner('VMCல் என்ன ஓடுது?',data),/VMC-1.*Cover/);
  assert.equal(data.targets.machines[0].remainingQty,18);
  assert.equal(data.targets.machines[1].running,'');
  assert.equal(data.targets.machines[1].currentJob,'Spindle Pad');
  assert.doesNotMatch(JSON.stringify(data),/Unverified private run|Hidden Queue/);
  assert.match(answerOwner('மொத்த இன்சர்ட் ஸ்டாக் வேல்யூ?',data),/மொத்த இன்சர்ட் இருப்பு[\s\S]*இன்று பயன்படுத்தியது[\s\S]*மீதம்/);
});

test('completed Job Files require the V38 final process state and never serve another job’s photo',async()=>{
  await import('./v38-vendor/spark-compatible-core.js');
  const C=globalThis.CNCV37;
  const done={batchId:'B1',inspectionComplete:true,oilingComplete:true,packingComplete:true,dispatchReady:true,
    operations:[{number:1,machine:'CNC-2',state:'COMPLETE',completedQty:50}]};
  const data={
    workOrders:{jobA:{batchId:'B1',jobName:'Housing',poNumber:'PO-1',quantity:50},
      jobB:{batchId:'B2',jobName:'Pending'},jobC:{batchId:'B3',jobName:'Unpacked'},jobD:{batchId:'B4',jobName:'Cancelled'}},
    productionBatches:{B1:done,B2:{...done,batchId:'B2',operations:[{state:'RUNNING'}]},
      B3:{...done,batchId:'B3',packingComplete:false},B4:{...done,batchId:'B4',jobCancellation:{reason:'Cancelled'}}}
  };
  const [job]=completedJobList(C,data);
  assert.deepEqual(completedJobList(C,data).map(value=>value.id),['jobA']);
  const own={jobId:'jobA',kind:'JAWS',side:1,machine:'CNC-2',title:'JF PHOTO Jaw',fileName:'jaw.png',createdAt:5};
  const paths={'jobArchive/photoA':own,'jobArchive/photoB':{...own,jobId:'jobB'},
    'jobArchiveFiles/photoA':{name:'jaw.png',bytes:Buffer.from([137,80,78,71,13,10,26,10]).toString('base64')}};
  const root={child(path){return {
    get:async()=>({val:()=>paths[path]}),
    orderByChild:()=>({equalTo:()=>({get:async()=>({val:()=>({photoA:own,captionA:{
      jobId:'jobA',kind:'TRIAL',title:'JOB_FILE_PHOTO_NAME_V1',side:1,machine:'CNC-2',createdAt:10,
      change:'{"id":"photoA","name":"Jaw setup"}'
    }})})})})
  };}};
  assert.equal((await loadJobFile(root,job)).files[0].caption,'Jaw setup');
  assert.equal((await loadJobFileBytes(root,job,{source:'archive',id:'photoA'})).mime,'image/png');
  assert.equal(await loadJobFileBytes(root,job,{source:'archive',id:'photoB'}),null);
});
