'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { initializeTestEnvironment, assertFails } = require('@firebase/rules-unit-testing');
const { ref, set, get, update, serverTimestamp } = require('firebase/database');
const core = require('../v31-core');
const { reviewReport } = require('../functions/report.cjs');
const PROJECT = 'demo-erp-v38';
const HOST = '127.0.0.1:19092';
if (process.env.FIREBASE_DATABASE_EMULATOR_HOST !== HOST) throw new Error('Local Database emulator only.');
const reviewRoot = db => ({
  child: path => ({ get: () => get(ref(db, 'cncManager/' + path)) }),
  update: changes => update(ref(db, 'cncManager'), changes)
});

test('Spark: operator submits, Admin checks and approves, no Cloud Function required', { timeout: 30000 }, async () => {
  const env = await initializeTestEnvironment({ projectId:PROJECT, database:{host:'127.0.0.1',port:19092,rules:fs.readFileSync('database.rules.json','utf8')} });
  const date = '2026-12-04';
  const path = `reportRequests/operator/${date}`;
  const saved = `operatorData/operator/reports/${date}`;
  const privateView = `operatorReportViews/operator/${date}`;
  const accounts = {
    admin: {role:'admin',active:true},
    operator: {role:'operator',active:true,operatorCode:'B2',shift:'B',dailySalary:600,displayName:'Fixture Operator'},
    peer: {role:'operator',active:true,operatorCode:'B3',shift:'B'}
  };
  const batch = {batchId:'batch1', assignedOperatorUid:'operator', partNo:'SAMPLE', jobName:'Trusted Job', targetQty:100, operations:[{number:1,name:'Side 1',machine:'CNC-2',cycleMinutes:4,rpm:1200,customerRate:45}]};
  const submission = (requestId, count, batchId = 'batch1') => {
    const checked = core.validateDailyReport({date,operatorCode:'B2',machine:'CNC-2',shift:'B',dailySalary:600,jobs:[{
      number:1,name:'Trusted Job',batchId,workMachine:'CNC-2',inTime:'11',inPeriod:'PM',outTime:'1.30',outPeriod:'AM',
      actual:count,good:count,rejected:0,recordedBreakMinutes:10,setupMinutes:8,scrapMinutes:7,exceptionNotesV1:true,downtimeMinutes:13,downtimeReason:'Fixture not ready',correctiveAction:'Prepare fixture before shift',side1Route:'CNC',parts:[{number:1,partNo:'SAMPLE',machine:'CNC-2',side:'SIDE-1',cycleMinutes:5,rpm:1200}]
    }]});
    assert.equal(checked.ok,true,checked.errors.join(' '));
    return {...checked.value, ownerUid:'operator', requestId, status:'PENDING', requestedAt:serverTimestamp()};
  };
  try {
    await env.withSecurityRulesDisabled(context => update(ref(context.database(), 'cncManager'), {
      users:accounts,
      'operatorData/operator/reports/2026-12-03':{date:'2026-12-03',note:'old record'}
    }));
    const op = env.authenticatedContext('operator').database();
    const admin = env.authenticatedContext('admin').database();
    const peer = env.authenticatedContext('peer').database();
    await update(ref(admin,'cncManager'), core.batchAssignmentUpdates(batch));
    await update(ref(admin,'cncManager'), core.batchAssignmentUpdates({...batch,batchId:'unassigned',assignedOperatorUid:'peer'}));
    const myBatches = (await get(ref(op,'cncManager/operatorAssignments/operator'))).val();
    assert.deepEqual(Object.keys(myBatches),['batch1']);
    assert.equal(myBatches.batch1.jobName,'Trusted Job');
    const clientPath = `cncManager/${path}`;
    const decide = (db, reviewerUid, requestId) => reviewReport(reviewRoot(db), {
      uid: 'operator', date, reviewerUid, requestId, timestamp: serverTimestamp()
    });
    const publish = (id, count, batchId) => set(ref(op, clientPath), submission(id, count, batchId));
    await publish('report-1',100);
    assert.equal((await get(ref(admin,clientPath))).val().status,'PENDING');
    assert.equal((await get(ref(admin,`cncManager/${saved}`))).exists(),false);
    await assertFails(set(ref(op,clientPath), submission('duplicate',100)));
    await assertFails(get(ref(peer,clientPath)));
    await assertFails(decide(op, 'operator', 'report-1'));
    await assertFails(update(ref(admin,clientPath), {status:'PROCESSED',reviewedBy:'admin',processedAt:serverTimestamp()}));
    assert.equal(await decide(admin,'admin','report-1'),'PROCESSED');
    assert.equal(await decide(admin,'admin','report-1'),'IGNORED');
    const adminReport = (await get(ref(admin,`cncManager/${saved}`))).val();
    const operatorReport = (await get(ref(op,`cncManager/${privateView}`))).val();
    assert.equal(adminReport.dailySalary,600);
    assert.equal(adminReport.jobs[0].activeMinutes,150);
    assert.equal(adminReport.jobs[0].runMinutes,112);
    assert.equal(adminReport.jobs[0].downtimeMinutes,13);
    assert.equal(adminReport.jobs[0].downtimeReason,'Fixture not ready');
    assert.equal(adminReport.jobs[0].correctiveAction,'Prepare fixture before shift');
    assert.equal(operatorReport.jobs[0].recordedBreakMinutes,10);
    assert.equal(adminReport.jobs[0].parts[0].estimatedCycleMinutes,4);
    assert.equal(operatorReport.dailySalary,undefined);
    assert.equal(operatorReport.jobs[0].actual,100);
    await assertFails(get(ref(peer,`cncManager/${privateView}`)));
    await assertFails(get(ref(op,`cncManager/${saved}`)));
    assert.equal((await get(ref(admin,clientPath))).val().status,'PROCESSED');

    await publish('report-2',101);
    assert.equal(await decide(admin,'admin','report-2'),'REJECTED');
    assert.match((await get(ref(admin,clientPath))).val().error,/PO limit/);
    assert.equal((await get(ref(admin,`cncManager/${saved}`))).val().jobs[0].actual,100);
    await publish('report-3',10,'unassigned');
    assert.equal(await decide(admin,'admin','report-3'),'REJECTED');
    assert.match((await get(ref(admin,clientPath))).val().error,/not assigned/);
    await publish('report-4',95);
    assert.equal(await decide(admin,'admin','report-4'),'PROCESSED');
    assert.equal((await get(ref(op,`cncManager/${privateView}`))).val().jobs[0].actual,95);
    assert.equal((await get(ref(admin,'cncManager/operatorData/operator/reports/2026-12-03'))).val().note,'old record');
  } finally {
    await env.cleanup();
  }
});
