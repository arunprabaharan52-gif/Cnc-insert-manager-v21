const assert = require('node:assert/strict');
const { test } = require('node:test');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const { planSide } = require('../erp/planning');
const C = require('../v31-core');
const source = fs.readFileSync(path.join(__dirname, '../admin-app.js'), 'utf8');
const bootstrap = source.indexOf('  if (!C || !globalThis.CNCAuth)');
assert.ok(bootstrap >= 0);

test('300 pieces at 5 minutes: 25 hours; 90 this shift; 210 carryover; three more shifts', () => {
  assert.deepEqual(planSide({ quantity: 300, cycleMinutes: 5, todayMinutes: 450 }), {
    remaining: 300, runMinutes: 1500, requiredMinutes: 1500, todayPieces: 90,
    todayUsedMinutes: 450, carryover: 210, additionalShifts: 3, finishShiftMinute: 150
  });
});
test('uses completed quantity and remaining setup without counting a partial piece', () => {
  const p = planSide({ quantity: 100, completed: 80, cycleMinutes: 5, setupMinutes: 12, todayMinutes: 30 });
  assert.equal(p.requiredMinutes, 112);
  assert.equal(p.todayPieces, 3);
  assert.equal(p.todayUsedMinutes, 27);
  assert.equal(p.carryover, 17);
  assert.equal(p.finishShiftMinute, 85);
});
test('does not assume zero time is a full shift; supports setup carrying into the next shift', () => {
  const p = planSide({ quantity: 2, cycleMinutes: 5, setupMinutes: 12, todayMinutes: 0, shiftMinutes: 10 });
  assert.equal(p.todayPieces, 0);
  assert.equal(p.additionalShifts, 3);
  assert.equal(p.finishShiftMinute, 5);
});
test('preserves fractional minutes, completion at the PO cap and invalid inputs', () => {
  assert.equal(planSide({ quantity: 10, cycleMinutes: 0.1, todayMinutes: 1 }).todayPieces, 10);
  assert.equal(planSide({ quantity: 10, completed: 10, cycleMinutes: 1, todayMinutes: 0 }).requiredMinutes, 0);
  assert.throws(() => planSide({ quantity: 10, completed: 11, cycleMinutes: 1, todayMinutes: 10 }));
  assert.throws(() => planSide({ quantity: 10, cycleMinutes: 10, todayMinutes: 0, shiftMinutes: 9 }), /does not fit/);
});
function adminHarness(action, options = {}) {
  const written = [], alerts = [];
  const prompts = ['Revised Operator', 'B', '600'];
  const code = options.code || 'op-12';
  const values = { 'approval-name': options.name ?? 'Official Operator', 'approval-code': code, 'approval-shift': 'A', 'approval-salary': '500' };
  const fixture = {
    users: { uid1: { role: 'operator', displayName: 'Old Name', operatorCode: 'OP-12', shift: 'A', dailySalary: 500 } },
    operators: options.collision ? { 'OP-12': { code: 'OP-12', uid: 'uid2' } } : { 'OP-12': { code: 'OP-12', uid: 'uid1', name: 'Old Name' } },
    roleRequests: { uid1: { status: 'PENDING', email: 'operator@example.invalid', displayName: 'Signup Name' } },
    user: { uid: 'admin1' },
    db: { ref: () => ({ update: async x => written.push(x), set: async () => {} }) }
  };
  return {
    written, alerts,
    run: vm.runInNewContext(source.slice(0, bootstrap) + `
      Object.assign(state, fixture);
      return ${action}('uid1');
    })();`, {
      fixture, CNCV37: C, CSS: { escape: x => x },
      alert: x => alerts.push(x), confirm: () => true, prompt: () => prompts.shift(),
      firebase: { database: { ServerValue: { TIMESTAMP: 1 } } },
      document: { querySelector: sel => ({ value: values[sel.match(/\.([a-z-]+)/)[1]] }) }
    })
  };
}
test('Admin approval writes the verified name to both linked records for the same UID and normalized code', async () => {
  const h = adminHarness('approveUser');
  await h.run;
  const write = h.written[0];
  assert.equal(write['cncManager/users/uid1'].displayName, 'Official Operator');
  const operator = Object.entries(write).find(([key]) => key.startsWith('cncManager/publicMaster/operators/'))[1];
  assert.equal(operator.name, 'Official Operator');
  assert.equal(operator.code, 'OP-12');
  assert.equal(operator.uid, 'uid1');
  assert.equal(write['cncManager/roleRequests/uid1/status'], 'APPROVED');
});
test('rejects blank names and duplicate operator codes without writing', async () => {
  for (const options of [{ name: '  ' }, { collision: true }]) {
    const h = adminHarness('approveUser', options);
    await h.run;
    assert.equal(h.written.length, 0);
    assert.equal(h.alerts.length, 1);
  }
});
test('Admin can correct an existing name without changing code or login', async () => {
  const h = adminHarness('editUser');
  await h.run;
  const write = h.written[0];
  assert.equal(write['cncManager/users/uid1/displayName'], 'Revised Operator');
  assert.equal(Object.entries(write).find(([key]) => key.endsWith('/name'))[1], 'Revised Operator');
  assert.ok(!Object.keys(write).some(key => /\/(email|operatorCode|uid)$/.test(key)));
});
