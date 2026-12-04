const { test } = require('node:test');
const assert = require('node:assert/strict');
const C = require('../v31-core');

const date = '2026-12-04';
const roster = Object.fromEntries(['A', 'B'].flatMap(shift => Array.from({ length: 6 }, (_, index) => {
  const code = shift + (index + 1);
  return [code, { code, name: 'Sample ' + code, shift }];
})));
function row(operatorCode, shift, actual, target, day = date) {
  return {
    date: day, operatorCode, shift, machine: 'CNC-2',
    jobs: [{ name: 'Sample', actual, good: actual, activeMinutes: target * 2, cycleMinutes: target > 0 ? 2 : 0 }]
  };
}
const dashboard = (reports, operators = roster, extra = {}) => C.dashboardBusinessMetrics({ date, operators, reports, ...extra });

test('counts 6 active operators per shift; weights A+B by target, not by averaging percentages', () => {
  const summary = dashboard([row('A1', 'A', 72, 90), row('B2', 'B', 10, 30), row('B3', 'B', 50, 50)]);
  assert.deepEqual(summary.shiftPerformance.A, { shift: 'A', activeOperators: 6, target: 90, actual: 72, reports: 1, submittedOperators: 1, percentage: 80 });
  assert.deepEqual(summary.shiftPerformance.B, { shift: 'B', activeOperators: 6, target: 80, actual: 60, reports: 2, submittedOperators: 2, percentage: 75 });
  assert.equal(summary.combinedShiftPerformance.percentage.toFixed(1), '77.6');
  assert.equal(summary.combinedShiftPerformance.submittedOperators, 3);
  assert.equal(summary.operatorPerformance.length, 12);
});

test('distinguishes no report, a valid zero result and a submitted report without a target', () => {
  const summary = dashboard([row('A1', 'A', 0, 30), row('A2', 'A', 0, 0)]);
  const byCode = Object.fromEntries(summary.operatorPerformance.map(row => [row.code, row]));
  assert.equal(byCode.A1.reports, 1);
  assert.equal(byCode.A1.percentage, 0);
  assert.equal(byCode.A2.reports, 1);
  assert.equal(byCode.A2.percentage, null);
  assert.equal(byCode.A3.reports, 0);
  assert.equal(byCode.A3.percentage, null);
  assert.equal(summary.shiftPerformance.B.percentage, null);
});

test('selected-date filter excludes other dates', () => {
  const summary = dashboard([row('B2', 'B', 10, 30), row('A1', 'A', 500, 50, '2026-12-03')]);
  assert.equal(summary.shiftPerformance.A.reports, 0);
  assert.equal(summary.combinedShiftPerformance.actual, 10);
});

test('uses the shift recorded on a submitted report, not today’s roster shift', () => {
  const summary = dashboard([row('A1', 'B', 40, 50)]);
  assert.equal(summary.shiftPerformance.A.submittedOperators, 0);
  assert.equal(summary.shiftPerformance.B.submittedOperators, 1);
  assert.equal(summary.operatorPerformance.find(row => row.code === 'A1').shift, 'B');
});

test('counts submitters uniquely and leaves underlying report metrics unchanged', () => {
  const summary = dashboard([row('A1', 'A', 8, 10), row('a1', 'A', 12, 15)]);
  assert.equal(summary.shiftPerformance.A.reports, 2);
  assert.equal(summary.shiftPerformance.A.submittedOperators, 1);
  assert.equal(summary.shiftPerformance.A.actual, 20);
  assert.equal(summary.shiftPerformance.A.target, 25);
  assert.equal(summary.operatorPerformance.find(row => row.code === 'A1').reports, 2);
});

test('a stock issue alone does not masquerade as a submitted daily report', () => {
  const summary = dashboard([], roster, { issues: { sample: { operatorCode: 'B2', issuedDate: date, quantity: 1, unitValue: 100 } } });
  const operator = summary.operatorPerformance.find(row => row.code === 'B2');
  assert.equal(operator.insertValue, 100);
  assert.equal(operator.reports, 0);
  assert.equal(summary.shiftPerformance.B.submittedOperators, 0);
  assert.equal(summary.combinedShiftPerformance.percentage, null);
});

test('Admin rendering shows distinct statuses and the combined percentage without Firebase', () => {
  const vm = require('node:vm');
  const fs = require('node:fs');
  const path = require('node:path');
  const script = fs.readFileSync(path.join(__dirname, '../admin-app.js'), 'utf8');
  const hook = "  if (!C || !globalThis.CNCAuth)";
  assert.ok(script.includes(hook));
  const elements = new Map([['dashDate', { value: date }]]);
  vm.runInNewContext(script.slice(0, script.indexOf(hook)) + `
    state.operators = fixture.roster;
    state.legacyReports = fixture.reports;
    renderDashboard();
  })();`, {
    CNCV37: C,
    fixture: { roster, reports: [row('A1', 'A', 72, 90), row('B2', 'B', 10, 30), row('B3', 'B', 50, 50), row('A2', 'A', 0, 0)] },
    document: {
      getElementById(id) {
        if (!elements.has(id)) elements.set(id, {});
        return elements.get(id);
      },
      querySelectorAll: () => []
    }
  });
  const shift = elements.get('shiftPerformance').innerHTML;
  const operators = elements.get('operatorPerformanceRows').innerHTML;
  assert.match(shift, /Shift A.*80\.0%/);
  assert.match(shift, /Shift B.*75\.0%/);
  assert.match(shift, /A \+ B Overall.*77\.6%/);
  assert.match(operators, /Not submitted/);
  assert.match(operators, /No target/);
});
