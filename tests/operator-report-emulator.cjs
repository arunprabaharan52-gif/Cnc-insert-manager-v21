'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { initializeTestEnvironment, assertFails } = require('@firebase/rules-unit-testing');
const { ref, set, get, update, serverTimestamp } = require('firebase/database');
const fnRequire = require('node:module').createRequire(require.resolve('../functions/index.cjs'));
const { initializeApp, deleteApp } = fnRequire('firebase-admin/app');
const { getDatabase } = fnRequire('firebase-admin/database');
const core = require('../v31-core');
const PROJECT = 'demo-erp-v38';
const HOST = '127.0.0.1:19092';
if (process.env.FIREBASE_DATABASE_EMULATOR_HOST !== HOST) throw new Error('Only run this test against the dedicated local demo emulator.');
process.env.ERP_REPORT_DB_INSTANCE = PROJECT;
process.env.ERP_REPORT_DB_REGION = 'us-central1';
const automatic = process.env.ERP_EXPECT_AUTOMATIC_TRIGGER === '1';
const handler = automatic ? null : require('../functions/index.cjs').processOperatorDailyReport;

test('authorized Operator submits; backend checks and saves; Admin and Operator see separate views', {timeout:automatic ? 90000 : 20000}, async () => {
  const env = await initializeTestEnvironment({ projectId:PROJECT, database:{host:'127.0.0.1',port:19092,rules:fs.readFileSync('database.rules.json','utf8')} });
  const app = initializeApp({ projectId:PROJECT, databaseURL:`http://${HOST}?ns=${PROJECT}` });
  const root = getDatabase(app).ref('cncManager');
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
    await root.update({
      users:accounts,
      'operatorData/operator/reports/2026-12-03':{date:'2026-12-03',note:'old record'}
    });
    const op = env.authenticatedContext('operator').database();
    const admin = env.authenticatedContext('admin').database();
    const peer = env.authenticatedContext('peer').database();
    await update(ref(admin,'cncManager'), core.batchAssignmentUpdates(batch));
    await update(ref(admin,'cncManager'), core.batchAssignmentUpdates({...batch,batchId:'unassigned',assignedOperatorUid:'peer'}));
    const myBatches = (await get(ref(op,'cncManager/operatorAssignments/operator'))).val();
    assert.deepEqual(Object.keys(myBatches),['batch1']);
    assert.equal(myBatches.batch1.jobName,'Trusted Job');
    const clientPath = `cncManager/${path}`;
    const publish = async (id, count, batchId) => {
      await set(ref(op,clientPath), submission(id,count,batchId));
      if (automatic) return { async run() {
        for (let attempt = 0; attempt < 125; attempt += 1) {
          const current = (await root.child(path).get()).val();
          if (current?.requestId === id && ['PROCESSED','REJECTED','FAILED'].includes(current.status)) return current.status;
          await new Promise(resolve => setTimeout(resolve, 150));
        }
        throw new Error('The Firebase emulator did not process the submitted report automatically.');
      } };
      const snapshot = await root.child(path).get();
      const event = { params:{uid:'operator',date}, data:{after:snapshot} };
      return { event, run: () => handler.run(event) };
    };
    const initial = await publish('report-1',100);
    if (automatic) {
      assert.equal(await initial.run(),'PROCESSED');
    } else {
      await assertFails(set(ref(op,clientPath), submission('duplicate',100)));
      const result = await Promise.all([initial.run(), initial.run()]);
      assert.deepEqual(result.sort(), ['IGNORED','PROCESSED']);
    }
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
    assert.equal((await root.child(path).get()).val().status,'PROCESSED');

    assert.equal(await (await publish('report-2',101)).run(),'REJECTED');
    assert.match((await root.child(path).get()).val().error,/PO limit/);
    assert.equal((await root.child(saved).get()).val().jobs[0].actual,100);
    assert.equal(await (await publish('report-3',10,'unassigned')).run(),'REJECTED');
    assert.match((await root.child(path).get()).val().error,/not assigned/);
    assert.equal(await (await publish('report-4',95)).run(),'PROCESSED');
    assert.equal((await root.child(privateView).get()).val().jobs[0].actual,95);
    assert.equal((await root.child('operatorData/operator/reports/2026-12-03').get()).val().note,'old record');
    if (!automatic) assert.equal(await initial.run(),'IGNORED');
  } finally {
    await env.cleanup();
    await deleteApp(app);
  }
});
