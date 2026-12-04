const { test } = require('node:test');
const assert = require('node:assert/strict');
const C = require('../v31-core');
const fixture = {
  date: '2026-12-04', operatorCode: 'B2', machine: 'CNC-2', shift: 'B',
  jobs: [{
    number: 1, name: 'Sample', workMachine: 'CNC-2', inTime: '11', inPeriod: 'PM', outTime: '1.30', outPeriod: 'AM',
    actual: 10, good: 10, rejected: 0, side1Route: 'CNC',
    parts: [{ number: 1, partNo: 'SAMPLE', machine: 'CNC-2', side: 'SIDE-1', cycleMinutes: 5, rpm: 1200 }]
  }]
};
test('supports dot, colon and hour-only input with separate AM/PM', () => {
  assert.equal(C.parse12HourTime('1.30', 'AM'), 90);
  assert.equal(C.parse12HourTime('1:30', 'PM'), 810);
  assert.equal(C.parse12HourTime('11', 'PM'), 1380);
  assert.equal(C.format12HourTime('1.30', 'AM'), '01:30 AM');
  assert.equal(C.parse12HourTime('12', 'AM'), 0);
  assert.equal(C.parse12HourTime('12:00', 'PM'), 720);
});
test('rejects malformed times and missing or invalid periods', () => {
  for (const value of ['00', '13', '1.60', '1.3', '01:30x', '1 PM', '9:30 PM', '']) assert.equal(C.parse12HourTime(value, 'AM'), null, value);
  for (const period of ['', 'P', 'PMX']) assert.equal(C.parse12HourTime('1.30', period), null, period);
});
test('Daily Report writes database-compatible times and calculates a shift across midnight', () => {
  const checked = C.validateDailyReport(fixture);
  assert.equal(checked.ok, true, checked.errors.join('\n'));
  assert.equal(checked.value.jobs[0].inTime, '11:00');
  assert.equal(checked.value.jobs[0].outTime, '01:30');
  assert.equal(checked.value.jobs[0].activeMinutes, 150);
  assert.equal(C.reportTotals(checked.value).netActiveMinutes, 150);
});
test('invalid time cannot pass Daily Report validation', () => {
  const bad = { ...fixture, jobs: [{ ...fixture.jobs[0], outTime: '01:30x' }] };
  assert.equal(C.validateDailyReport(bad).ok, false);
});
