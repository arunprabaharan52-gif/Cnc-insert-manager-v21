const { test } = require('node:test');
const assert = require('node:assert/strict');
const C = require('../v31-core');
const report = { date:'2026-12-05', operatorCode:'A01', machine:'CNC-3', shift:'A' };
const fixture = {
  name:'Example Job', workMachine:'CNC-3', inTime:'7', inPeriod:'AM', outTime:'3', outPeriod:'PM',
  recordedBreakMinutes:30, downtimeMinutes:60, downtimeReason:'Fixture not ready',
  actual:75,good:75,rejected:0,side1Route:'CNC', exceptionNotesV1:true,
  parts:[{number:1,partNo:'P1',machine:'CNC-3',side:'SIDE-1',cycleMinutes:5,rpm:1200}]
};
const check = (patch = {}) => C.validateDailyReport({...report,jobs:[{...fixture,...patch}]});
test('downtime reduces cutting time without making a missed target look green', () => {
  const ready = check({correctiveAction:'Prepare before shift',actionOwner:'Shift lead',actionDueDate:'2026-12-06'});
  assert.equal(ready.ok,true,ready.errors.join(' '));
  const r = ready.value.jobs[0];
  assert.equal(r.runMinutes,390);
  assert.equal(C.reportTotals(ready.value).target,90);
  assert.deepEqual(C.jobPerformance(r),{target:90,percent:83.3,needsAction:true,tone:'warn'});
  assert.equal(r.actionOwner,'Shift lead');
});
test('new reports must explain stops and low performance; legacy reports still read', () => {
  assert.match(check().errors.join(' '),/அடுத்த நடவடிக்கையும் தேவை/);
  assert.match(check({downtimeReason:'',correctiveAction:'Prepare',performanceReason:'Slow setup'}).errors.join(' '),/Machine stop காரணம்/);
  assert.match(check({downtimeMinutes:451}).errors.join(' '),/remaining job minutes/);
  assert.equal(check({exceptionNotesV1:false}).ok,true);
});
test('thresholds are red below 80, amber from 80 to 90 inclusive, green above 90', () => {
  for (const [actual,tone,required] of [[71,'badtxt',true],[72,'warn',true],[81,'warn',true],[82,'goodtxt',false]]) {
    const p = C.jobPerformance({...fixture,actual});
    assert.equal(p.tone,tone);
    assert.equal(p.needsAction,required);
  }
});
