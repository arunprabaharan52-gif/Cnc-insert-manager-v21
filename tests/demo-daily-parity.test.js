const { test } = require('node:test');
const assert = require('node:assert/strict');
const C = require('../v31-core');
const rated = { 'CNC-3': { minPerMinute:6, maxPerMinute:6.67 } };
const job = { name:'Part', workMachine:'CNC-3', good:300, rejected:5, actual:305, activeMinutes:180,
  parts:[{number:1,machine:'CNC-3',sideRate:5,cycleMinutes:0.5}] };
test('daily balance values good pieces and recorded minutes at the conservative machine rate', () => {
  const r = C.dailyJobBalance(job,rated);
  assert.equal(r.value,1500);
  assert.equal(r.machineCost,1200.60);
  assert.equal(r.balance,299.40);
  assert.equal(r.percent.toFixed(2),'19.96');
  assert.ok(C.dailyJobBalance({...job,activeMinutes:250},rated).balance < 0);
});
test('missing quote/rate and unallocated multi-machine time are not reported as zero cost', () => {
  assert.equal(C.dailyJobBalance(job,{}).balance,null);
  assert.equal(C.dailyJobBalance({...job,parts:[{...job.parts[0],sideRate:0}]},rated).value,null);
  assert.equal(C.dailyJobBalance({...job,parts:[...job.parts,{number:2,machine:'CNC-1',sideRate:2}]},rated).machineCost,null);
});
test('shop floor distinguishes recorded running, queued and held jobs, plus no record', () => {
  const b=(batchId,state,hold=false)=>({batchId,jobName:batchId,targetQty:100,hold,operations:[{number:1,machine:'CNC-3',state,completedQty:25}]});
  const rows=C.shopFloorSummary({a:b('A','PENDING'),b:b('B','RUNNING'),c:b('C','RUNNING',true)});
  assert.deepEqual(rows.find(x=>x.machine==='CNC-3').batches.map(x=>[x.status,x.remaining]),[['RUNNING',75],['PENDING',75],['ON HOLD',75]]);
  assert.equal(rows.find(x=>x.machine==='CNC-4').batches.length,0);
});

test('recorded breaks only, with optional setup/scrap and reason over ten minutes', () => {
  const shift = { date:'2026-12-04', operatorCode:'B2', machine:'CNC-3', shift:'B' };
  const entry = { ...job, actual:10, good:10, rejected:0, side1Route:'CNC',
    inTime:'7', inPeriod:'PM', outTime:'4', outPeriod:'AM',
    parts:[{...job.parts[0],partNo:'P1',side:'SIDE-1',rpm:1200}] };
  const check = patch => C.validateDailyReport({...shift,jobs:[{...entry,...patch}]});
  assert.equal(check({}).value.jobs[0].runMinutes,540);
  assert.equal(check({recordedBreakMinutes:40,setupMinutes:20,scrapMinutes:7}).value.jobs[0].runMinutes,473);
  assert.match(check({scrapMinutes:11}).errors.join(' '),/needs a reason/);
  assert.equal(check({scrapMinutes:11,scrapReason:'Extra cleaning'}).ok,true);
  assert.equal(check({recordedBreakMinutes:600}).ok,false);
});
