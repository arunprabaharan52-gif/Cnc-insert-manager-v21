(function(root){
"use strict";
// Incentive eligibility only; no payroll amount or Firebase authorization implied.
function evaluate({machines,overlapMinutes,setupMinutes=[],incidentCount=0,policy="review"}){
 if(!Array.isArray(machines)||machines.length<1||machines.length>2||new Set(machines.map(m=>m.machine)).size!==machines.length)throw Error("One or two distinct machines required");
 if(!Number.isFinite(overlapMinutes)||overlapMinutes<0||overlapMinutes>480||!Number.isSafeInteger(incidentCount)||incidentCount<0||!Array.isArray(setupMinutes)||setupMinutes.some(n=>!Number.isFinite(n)||n<0))throw Error("Invalid shift metrics");
 const performance=machines.map(m=>{
 if(typeof m.machine!=="string"||!m.machine.trim()||!Number.isSafeInteger(m.actual)||m.actual<0||!Number.isSafeInteger(m.target)||m.target<=0)throw Error("Invalid machine output");
 return {machine:m.machine,percent:m.actual/m.target*100};
 });
 const rates=performance.map(m=>m.percent).sort((a,b)=>b-a);
 const dual=rates.length===2;
 const criteria={overFiveHours:dual&&overlapMinutes>300,bothAbove80:dual&&rates.every(p=>p>80),asymmetric:dual&&rates[0]>=90&&rates[1]>=75};
 const policies={review:null,timeOnly:criteria.overFiveHours,outputOnly:criteria.bothAbove80||criteria.asymmetric,timeAndOutput:criteria.overFiveHours&&(criteria.bothAbove80||criteria.asymmetric),timeOrOutput:criteria.overFiveHours||criteria.bothAbove80||criteria.asymmetric};
 if(!Object.prototype.hasOwnProperty.call(policies,policy))throw Error("Unknown incentive policy");
 return {performance,criteria,eligible:policies[policy],setupUnder90:setupMinutes.length?setupMinutes.every(n=>n<90):null,incidentFree:incidentCount===0};
}
const api=Object.freeze({evaluate});if(typeof module!=="undefined"&&module.exports)module.exports=api;else root.SRUOperatorPerformance=api;
})(globalThis);
