(function(root){
"use strict";
// Proposed equal-weight rating; missing evidence is not scored.
function rate({performance,setupUnder90,incidentFree,criteria,cycleWithinStandard}){
 if(!Array.isArray(performance)||!performance.length||performance.length>2||performance.some(p=>!Number.isFinite(p.percent)||p.percent<0))throw Error("Invalid performance");
 const metrics={output:performance.every(p=>p.percent>=100),cycle:cycleWithinStandard??null,setup:setupUnder90??null,dualMachine:performance.length===2?Boolean(criteria&&(criteria.overFiveHours&&(criteria.bothAbove80||criteria.asymmetric))):null,safety:incidentFree??null};
 if(Object.values(metrics).some(v=>v!==null&&typeof v!=="boolean"))throw Error("Invalid rating evidence");
 const values=Object.values(metrics).filter(v=>v!==null);
 return {metrics,earned:values.filter(Boolean).length,available:values.length,stars:values.length?Math.round(5*values.filter(Boolean).length/values.length*10)/10:null,provisional:true};
}
const api=Object.freeze({rate});if(typeof module!=="undefined"&&module.exports)module.exports=api;else root.SRUStarRating=api;
})(globalThis);
