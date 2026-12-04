'use strict';
const fs = require('node:fs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { initializeTestEnvironment, assertFails } = require('@firebase/rules-unit-testing');
const { ref, get, set, update } = require('firebase/database');
const C = require('../v31-core');
if (process.env.FIREBASE_DATABASE_EMULATOR_HOST !== '127.0.0.1:19092') throw new Error('Run only against local demo emulator.');

test('Admin publishes to assigned Operator only, can move it, and cannot leave a stale copy', {timeout:15000}, async () => {
  const env = await initializeTestEnvironment({projectId:'demo-erp-v38',database:{
    host:'127.0.0.1',port:19092,rules:fs.readFileSync('database.rules.json','utf8')
  }});
  try {
    const uid = db => ref(db,'cncManager');
    await env.withSecurityRulesDisabled(async ctx => {
      await set(ref(ctx.database(),'cncManager/users'),{
        admin:{role:'admin',active:true},
        opA:{role:'operator',active:true},opB:{role:'operator',active:true},opC:{role:'operator',active:true}
      });
    });
    const admin = env.authenticatedContext('admin').database();
    const a = env.authenticatedContext('opA').database();
    const b = env.authenticatedContext('opB').database();
    const c = env.authenticatedContext('opC').database();
    const path = (who) => `cncManager/operatorAssignments/${who}`;
    const batch = {batchId:'B1',companyName:'Fixture Company',jobName:'Sample Job',poNumber:'PO-1',partNo:'P1',assignedOperatorUid:'opA',targetQty:100,
      operations:[{number:1,machine:'CNC-1', cycleMinutes:5, customerRate:300, rpm:1200}]};

    await update(uid(admin),C.batchAssignmentUpdates(batch));
    let seen = (await get(ref(a,path('opA')))).val();
    assert.equal(seen.B1.jobName,'Sample Job');
    assert.equal(seen.B1.operations[0].customerRate,undefined);
    assert.equal((await get(ref(b,path('opB')))).exists(),false);
    await assertFails(get(ref(b,path('opA'))));
    await assertFails(set(ref(a,path('opA')+'/B1'),C.operatorBatchView(batch)));

    const moved = {...batch,assignedOperatorUid:'opB'};
    await update(uid(admin),C.batchAssignmentUpdates(moved,'opA',{assignedOperatorUid:'opB'}));
    assert.equal((await get(ref(a,path('opA')))).exists(),false);
    seen = (await get(ref(b,path('opB')))).val();
    assert.equal(seen.B1.poNumber,'PO-1');
    await assertFails(update(uid(admin),C.batchAssignmentUpdates({...batch,assignedOperatorUid:'opC'},'opA',{assignedOperatorUid:'opC'})));
    assert.equal((await get(ref(c,path('opC')))).exists(),false);
    await update(uid(admin),C.batchAssignmentUpdates({...moved,hold:true},'opB',{hold:true}));
    assert.equal((await get(ref(b,path('opB')+'/B1/hold'))).val(),true);
  } finally { await env.cleanup(); }
});
