const { test } = require('node:test');
const assert = require('node:assert/strict');
const C = require('../v31-core');

test('batch projection keeps the fields the operator needs without costing or unrelated personal data', () => {
  const row = { batchId:'B1', assignedOperatorUid:'U2', assignedOperatorName:'Private name', targetQty:100, poNumber:'PO1', operations:[
    { number:1, machine:'CNC-1', cycleMinutes:5, customerRate:200, toolUnitCost:150 }
  ] };
  const updates = C.batchAssignmentUpdates(row, 'U1');
  assert.equal(updates['operatorAssignments/U1/B1'], null);
  assert.equal(updates['productionBatches/B1'].operations[0].customerRate, 200);
  const view = updates['operatorAssignments/U2/B1'];
  assert.equal(view.poNumber,'PO1');
  assert.equal(view.targetQty,100);
  assert.equal(view.operations[0].cycleMinutes,5);
  assert.equal(view.assignedOperatorName,undefined);
  assert.equal(view.operations[0].customerRate,undefined);
  assert.equal(view.operations[0].toolUnitCost,undefined);
});

test('editing an existing batch writes a patch rather than replacing the canonical record', () => {
  const row = { batchId:'B1', assignedOperatorUid:'U2', hold:true, operations:[{machine:'CNC-1'}] };
  const updates = C.batchAssignmentUpdates(row, 'U2', {hold:true});
  assert.equal(updates['productionBatches/B1/hold'],true);
  assert.equal(updates['productionBatches/B1'],undefined);
  assert.equal(updates['operatorAssignments/U2/B1'].hold,true);
  assert.throws(() => C.batchAssignmentUpdates({...row,batchId:'B/1'}));
});
