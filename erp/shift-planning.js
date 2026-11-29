(function(root){
"use strict";
function schedule({jobs,machines,shiftMinutes=480,breakMinutes=0}){
 if(!Array.isArray(jobs)||!Array.isArray(machines)||!Number.isSafeInteger(shiftMinutes)||!Number.isSafeInteger(breakMinutes)||breakMinutes<0||shiftMinutes<=breakMinutes)throw Error("Invalid planning inputs");
 const capacity=shiftMinutes-breakMinutes, slots=new Map();
 for(const machine of machines){if(typeof machine!=="string"||!machine.trim()||slots.has(machine))throw Error("Invalid machine");slots.set(machine,0);}
 const allocations=[],pending=[],seen=new Set();
 for(const job of jobs){
 if(!job||typeof job.id!=="string"||!job.id||seen.has(job.id)||!Number.isSafeInteger(job.authorizedQty)||job.authorizedQty<1||!Array.isArray(job.operations)||!job.operations.length)throw Error("Invalid job");
 seen.add(job.id);
 const index=job.operations.findIndex(op=>!op.verified);
 if(index<0)continue;
 const op=job.operations[index];
 if(!Number.isSafeInteger(op.completedQty)||op.completedQty<0||op.completedQty>job.authorizedQty||!Number.isFinite(op.cycleMinutes)||op.cycleMinutes<=0||!Number.isFinite(op.setupMinutes)||op.setupMinutes<0)throw Error("Invalid operation");
 if(job.operations.slice(0,index).some(p=>!p.verified||p.completedQty!==job.authorizedQty))throw Error("Invalid previous side");
 const remaining=job.authorizedQty-op.completedQty;
 const item={jobId:job.id,side:index+1,machine:op.machine,remaining};
 if(!remaining){pending.push({...item,reason:"awaiting-verification"});continue;}
 if(!slots.has(op.machine)){pending.push({...item,reason:"machine-unavailable"});continue;}
 const start=slots.get(op.machine), setup=Number.isFinite(op.setupCompletedAt)?0:op.setupMinutes;
 const target=Math.min(remaining,Math.max(0,Math.floor((capacity-start-setup)/op.cycleMinutes)));
 if(!target){pending.push({...item,reason:"insufficient-shift-time"});continue;}
 const end=start+setup+target*op.cycleMinutes;
 slots.set(op.machine,end);
 allocations.push({...item,startMinute:start,endMinute:end,setupMinutes:setup,target,carryover:remaining-target});
 }
 return {capacity,allocations,pending,machines:[...slots].map(([machine,plannedMinutes])=>({machine,plannedMinutes,freeMinutes:capacity-plannedMinutes,utilization:plannedMinutes/capacity*100}))};
}
const api=Object.freeze({schedule});if(typeof module!=="undefined"&&module.exports)module.exports=api;else root.SRUShiftPlanning=api;
})(globalThis);
