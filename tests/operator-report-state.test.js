const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const core = require('../v31-core');
const source = fs.readFileSync(path.join(__dirname, '../operator-app.js'), 'utf8');
const bootstrap = source.indexOf('  if (!C || !globalThis.CNCAuth)');
assert.ok(bootstrap >= 0);
const date = '2026-12-04';
const report = { date, shift: 'B', machine: 'VTL-1', jobs: [
  { name: '<Sample>', actual: 12, workMachine: 'CNC-2', insertUsed: true, insertUsages: [{sku:'CNMG', issueId:'SAMPLE'}],
    parts: [{partNo:'P01', number:1, cycleMinutes: 5, estimatedCycleMinutes: 4, machine:'CNC-2'}] },
] };
function harness(request, saved, dirty = true) {
  const button = {};
  const dom = { reportDate: {value: date}, reportForm: {querySelector: () => button}, reportStatus: {}, savedReportSummary: {}, reportNote: {value: 'unsaved entry'} };
  const vars = { reportDirty: dirty, reportRequests: { [date]: request }, reports: { [date]: saved } };
  const ui = vm.runInNewContext(source.slice(0, bootstrap) + `
    Object.assign(state, vars);
    return { state, renderReportStatus, renderSavedReportSummary, syncReportView, saveReport };
  })();`, { CNCV37: core, vars, document:{getElementById: key => { assert.ok(dom[key], key); return dom[key]; }} });
  return { ...ui, button, dom };
}
test('queued or processing report is not called saved and another save cannot write', async () => {
  for (const status of ['PENDING', 'PROCESSING']) {
    const ui = harness({status}, report);
    await ui.saveReport({preventDefault() {}});
    assert.equal(ui.button.disabled, true);
    assert.equal(ui.dom.reportStatus.className, 'notice warn');
    assert.match(ui.dom.reportStatus.textContent, /நிலுவையில்/);
  }
});
test('processed report can arrive before the saved record; it does not show false success', () => {
  const ui = harness({status:'PROCESSED'});
  ui.renderReportStatus();
  ui.renderSavedReportSummary();
  assert.equal(ui.dom.reportStatus.className, 'notice warn');
  assert.equal(ui.dom.savedReportSummary.hidden, true);
});
test('saved view updates without clearing an unsaved edit and uses safe text for names', () => {
  const ui = harness({status:'PROCESSED'}, report);
  ui.syncReportView();
  assert.equal(ui.dom.reportNote.value, 'unsaved entry');
  assert.equal(ui.dom.reportStatus.className, 'notice ok');
  assert.equal(ui.dom.savedReportSummary.hidden, false);
  assert.match(ui.dom.savedReportSummary.textContent, /Shift B/);
  assert.match(ui.dom.savedReportSummary.textContent, /<Sample>.*CNC-2.*12.*4 \/ 5.*25\.0%.*CNMG/);
  assert.equal(ui.dom.savedReportSummary.innerHTML, undefined);
});
test('rejected reports show the reason and permit correction', () => {
  const ui = harness({status:'REJECTED', error:'Check selected job'});
  ui.renderReportStatus();
  assert.equal(ui.dom.reportStatus.className, 'notice error');
  assert.match(ui.dom.reportStatus.textContent, /Check selected job/);
  assert.equal(ui.button.disabled, false);
});
