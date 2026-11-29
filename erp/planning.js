(function(root){
"use strict";
function positive(v,name){if(typeof v!=="number"||!Number.isFinite(v)||v<=0)throw Error("Invalid "+name);return v;}
function plan({quantity,completed=0,cycleMinutes,setupMinutes=0,shiftMinutes=480,breakMinutes=0}){
 if(!Number.isSafeInteger(quantity)||quantity<1||!Number.isSafeInteger(completed)||completed<0||completed>quantity)throw Error("Invalid quantity");
 positive(cycleMinutes,"cycle time");positive(shiftMinutes,"shift duration");
 if(!Number.isFinite(setupMinutes)||setupMinutes<0||!Number.isFinite(breakMinutes)||breakMinutes<0||breakMinutes>=shiftMinutes)throw Error("Invalid setup or break");
 const remaining=quantity-completed, available=shiftMinutes-breakMinutes;
 const requiredMinutes=remaining?setupMinutes+remaining*cycleMinutes:0;
 return {remaining,requiredMinutes,firstShiftCapacity:Math.min(remaining,Math.max(0,Math.floor((available-setupMinutes)/cycleMinutes))),estimatedShifts:Math.ceil(requiredMinutes/available)};
}
function performance(actual,target){if(!Number.isFinite(actual)||actual<0)throw Error("Invalid output");return target>0&&Number.isFinite(target)?actual/target*100:null;}
const api={plan,performance};if(typeof module!=="undefined"&&module.exports)module.exports=api;else root.SRUPlanning=api;
})(typeof globalThis!=="undefined"?globalThis:this);
