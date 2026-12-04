const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
const { ref, set, get, serverTimestamp } = require('firebase/database');
const fs = require('node:fs');
const { test } = require('node:test');
const core = require('../v31-core');

test('ERP demo policies isolate operator access and preserve admin jobs', async () => {
  const env = await initializeTestEnvironment({
    projectId: 'demo-erp-v38', // Never target a live project.
    database: {host:'127.0.0.1', port:19092, rules:fs.readFileSync('database.rules.json','utf8')},
  });
  try {
    await env.withSecurityRulesDisabled(async ctx => {
      const db = ctx.database();
      await set(ref(db, 'cncManager/users'), {
        'test-admin': { role:'admin', active:true },
        'test-operator': { role:'operator', active:true, operatorCode:'B2', shift:'B' },
        'other-operator': { role:'operator', active:true },
      });
      await set(ref(db, 'cncManager/publicMaster/companies/sample'), { companyId:'sample', code:'SAMPLE', name:'Sample', active:true });
      await set(ref(db, 'cncManager/operatorReportViews/test-operator/sample'), { note:'isolated fixture' });
    });
    const anon = env.unauthenticatedContext().database();
    const admin = env.authenticatedContext('test-admin').database();
    const op = env.authenticatedContext('test-operator').database();
    const other = env.authenticatedContext('other-operator').database();
    const reportPath = 'cncManager/operatorReportViews/test-operator';
    await assertFails(get(ref(anon, reportPath)));
    await assertFails(get(ref(other, reportPath)));
    await assertSucceeds(get(ref(op, reportPath)));
    await assertSucceeds(get(ref(admin, reportPath)));
    await assertFails(set(ref(op, reportPath + '/sample'),{note:'fixture'}));
    const path = 'cncManager/publicMaster/jobs/sample-job';
    const operation = {number:1, name:'Side 1', machine:'CNC-1', cycleMinutes:5, rpm:600, customerRate:0};
    const job = {jobMasterId:'sample-job', companyId:'sample', companyName:'Sample', name:'Fixture Job', partNo:'TEST', operationCount:1, operations:[operation], totalCustomerRate:0, active:true};
    await assertSucceeds(set(ref(admin, path), job));
    await assertFails(set(ref(admin, path), {...job, operationCount:2}));
    await assertFails(set(ref(admin, path), {...job, operations:[operation, {...operation,number:2}]}));
    await assertFails(set(ref(op, path), job));
    const date = '2026-12-04';
    const checked = core.validateDailyReport({
      date, operatorCode: 'B2', machine: 'CNC-2', shift: 'B',
      jobs: [{ number:1, name:'Sample', workMachine:'CNC-2', inTime:'11', inPeriod:'PM', outTime:'1.30', outPeriod:'AM',
        actual:10, good:10, rejected:0, side1Route:'CNC',
        parts:[{number:1,partNo:'SAMPLE',machine:'CNC-2',side:'SIDE-1',cycleMinutes:5,rpm:1200}]}],
    });
    require('node:assert/strict').equal(checked.ok, true, checked.errors.join(' '));
    const requestPath = `cncManager/reportRequests/test-operator/${date}`;
    const request = {...checked.value, ownerUid:'test-operator', requestId:'isolated-fixture', requestedAt:serverTimestamp(), status:'PENDING'};
    await assertSucceeds(set(ref(op, requestPath), request));
    await assertFails(set(ref(other, requestPath), request));
  } finally { await env.cleanup(); }
});
