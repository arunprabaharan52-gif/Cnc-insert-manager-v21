"use strict";
// Independent job master validation; no writes to legacy Firebase paths.
function createJob(input){
 if(!input||typeof input!=="object")throw Error("Job required");
 const required=k=>{if(typeof input[k]!=="string"||!input[k].trim())throw Error(k+" required");return input[k].trim()};
 const qty=input.authorizedQty;
 if(!Number.isSafeInteger(qty)||qty<1)throw Error("Invalid PO quantity");
 if(!Array.isArray(input.operations)||!input.operations.length)throw Error("Operations required");
 return {id:required("id"),customer:required("customer"),poNumber:required("poNumber"),drawingNumber:required("drawingNumber"),revision:required("revision"),jobName:required("jobName"),authorizedQty:qty,operations:input.operations.map((op,i)=>{
 if(!op||typeof op.machine!=="string"||!op.machine.trim())throw Error("Machine required");
 if(!Number.isFinite(op.cycleMinutes)||op.cycleMinutes<=0||!Number.isFinite(op.setupMinutes)||op.setupMinutes<0)throw Error("Invalid planned time");
 return {side:i+1,machine:op.machine.trim(),cycleMinutes:op.cycleMinutes,setupMinutes:op.setupMinutes,completedQty:0,setupCompletedAt:null};
 })};
}
function remaining(job,side){
 if(!Number.isSafeInteger(side)||side<1||side>job.operations.length)throw Error("Invalid side");
 const op=job.operations[side-1], limit=side===1?job.authorizedQty:Math.min(job.authorizedQty,job.operations[side-2].completedQty);
 return Math.max(0,limit-op.completedQty);
}
const api={createJob,remaining};
if(typeof module!=="undefined"&&module.exports)module.exports=api;else globalThis.SRUJobMaster=Object.freeze(api);
