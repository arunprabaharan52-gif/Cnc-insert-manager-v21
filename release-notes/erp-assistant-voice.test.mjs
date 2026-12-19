import test from 'node:test';
import assert from 'node:assert/strict';
import {answerERP,assistantSpeech,insertStockSummary,reportSummary} from '../public/live/erp-assistant.mjs';
import {inboxPaths,noticeMatchesContext,noticeScope} from '../public/live/shift-notice.mjs';

const model={
  workOrders:[],customers:[],
  amounts:{opening:{quantity:400,value:120000},remaining:{quantity:39,value:8170}},
  stock:[
    {sku:'WNMG 080408',brand:'Sandvik',grade:'4325',size:'0.8',remaining:29,min:5,unit:200},
    {sku:'CNMG 120408',brand:'Tungaloy',grade:'T9125',size:'0.8',remaining:10,min:5,unit:237}
  ],
  assistantApproved:[
    {date:'2026-12-18',shift:'B',name:'Vijay',pending:false,jobs:[{machine:'CNC-1',name:'HUB',target:100,actual:92,good:90,rejected:2}]},
    {date:'2026-12-18',shift:'B',name:'Kumar',pending:false,jobs:[{machine:'CNC-3',name:'PLUG',target:50,actual:45,good:44,rejected:1}]},
    {date:'2026-12-18',shift:'B',name:'Other',pending:false,jobs:[{machine:'VMC-1',name:'VMC JOB',target:20,actual:20,good:20,rejected:0}]}
  ]
};

test('Tamil insert stock question returns live names and remaining quantities',()=>{
  const answer=answerERP('இன்றைய தேதியில் இன்செட்டு எவ்வளவு ஸ்டாக் இருக்குது? அதோட பேர் என்ன?',model,{today:'2026-12-19'});
  assert.equal(answer.kind,'stock');
  assert.equal(answer.total,39);
  assert.equal(answer.value,8170);
  assert.notEqual(answer.value,model.amounts.opening.value);
  assert.deepEqual(answer.rows.map(x=>x.quantity),[29,10]);
  assert.match(assistantSpeech(answer),/WNMG 080408/);
  assert.match(assistantSpeech(answer),/CNMG 120408/);
  assert.match(assistantSpeech(answer),/₹8,170/);
  assert.equal(insertStockSummary(model).total,39);
  assert.equal(insertStockSummary(model).value,8170);
  const followup=answerERP('அதோட வேல்யூ எவ்வளவு?',model,{today:'2026-12-19',context:answer});
  assert.equal(followup.kind,'stock');
  assert.equal(followup.value,8170);
});

test('Tamil voice-style question resolves yesterday Night Shift five-CNC report',()=>{
  const answer=answerERP('நேற்று நைட் அஞ்சு CNC-ல என்ன production நடந்துச்சு?',model,{today:'2026-12-19'});
  assert.equal(answer.date,'2026-12-18');
  assert.equal(answer.shift,'B');
  assert.equal(answer.allCnc,true);
  assert.equal(answer.reports.length,2);
  const summary=reportSummary(answer);
  assert.deepEqual(summary.map(x=>x.machine),['CNC-1','CNC-2','CNC-3','CNC-4','CNC-5']);
  assert.equal(summary[0].percent,90);
  assert.equal(summary[1].missing,true);
  assert.match(assistantSpeech(answer),/CNC-2 Report பதிவு செய்யப்படவில்லை/);
});

test('Assistant explains ERP module usage',()=>{
  const answer=answerERP('Planning எப்படி பயன்படுத்த வேண்டும்?',model,{today:'2026-12-19'});
  assert.equal(answer.help[0],'Planning');
  assert.match(answer.help[1],/Priority 1\/2\/3/);
});

test('Operator notice is scoped to next shift with machine, job and side',()=>{
  const scope=noticeScope({role:'operator',ownShift:'A',machine:'CNC-5',batchId:'BATCH_5',index:1,jobName:'D2 JOB',side:2});
  assert.deepEqual(scope,{machine:'CNC-5',shift:'B',batchId:'BATCH_5',index:1,jobName:'D2 JOB',side:2});
  assert.deepEqual(inboxPaths('CNC-5','B'),['ALL/ALL','ALL/B','CNC-5/ALL','CNC-5/B']);
  const context={machine:'CNC-5',batchId:'BATCH_5',index:1,side:2};
  assert.equal(noticeMatchesContext({job:'BATCH_5',index:1},'CNC-5/B',context),true);
  assert.equal(noticeMatchesContext({job:'OTHER',index:1},'CNC-5/B',context),false);
  assert.equal(noticeMatchesContext({text:'Admin general'},'ALL/ALL',context),true);
  assert.equal(noticeMatchesContext({text:'Machine general'},'CNC-5/B',context),true);
});
