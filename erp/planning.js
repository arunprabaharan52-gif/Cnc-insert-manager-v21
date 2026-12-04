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
// One machine, one side, whole pieces; setup can carry over but a piece cannot.
function planSide({quantity,completed=0,cycleMinutes,setupMinutes=0,todayMinutes,shiftMinutes=450}){
 if(!Number.isSafeInteger(quantity)||quantity<1||quantity>100000000||!Number.isSafeInteger(completed)||completed<0||completed>quantity)throw Error("Enter a valid PO and completed quantity.");
 const ms=(n,max)=>Number.isFinite(n)&&n>=0&&n<=max?Math.round(n*60000):NaN;
 const cycle=ms(cycleMinutes,1440), setup=ms(setupMinutes,1440*30), today=ms(todayMinutes,1440), shift=ms(shiftMinutes,1440);
 if(!(cycle>0&&shift>0)||!Number.isFinite(setup)||!Number.isFinite(today))throw Error("Check cycle, setup and available minutes.");
 const remaining=quantity-completed;
 if(!remaining)return {remaining,runMinutes:0,requiredMinutes:0,todayPieces:0,todayUsedMinutes:0,carryover:0,additionalShifts:0,finishShiftMinute:0};
 const run=remaining*cycle;
 if(!Number.isSafeInteger(run+setup))throw Error("Plan is too large.");
 const setupToday=Math.min(today,setup), todayPieces=Math.min(remaining,Math.floor((today-setupToday)/cycle));
 const todayUsed=setupToday+todayPieces*cycle, carryover=remaining-todayPieces;
 const result={remaining,runMinutes:run/60000,requiredMinutes:(run+setup)/60000,todayPieces,todayUsedMinutes:todayUsed/60000,carryover,additionalShifts:0,finishShiftMinute:todayUsed/60000};
 if(!carryover)return result;
 const fullCapacity=Math.floor(shift/cycle);
 if(!fullCapacity)throw Error("One piece does not fit inside a future shift.");
 const setupLeft=setup-setupToday, setupOnly=Math.floor(setupLeft/shift), partialSetup=setupLeft%shift;
 const mixedPieces=Math.min(carryover,Math.floor((shift-partialSetup)/cycle));
 if(mixedPieces===carryover)return {...result,additionalShifts:setupOnly+1,finishShiftMinute:(partialSetup+mixedPieces*cycle)/60000};
 const left=carryover-mixedPieces, extra=Math.ceil(left/fullCapacity);
 return {...result,additionalShifts:setupOnly+1+extra,finishShiftMinute:((left-(extra-1)*fullCapacity)*cycle)/60000};
}
function performance(actual,target){if(!Number.isFinite(actual)||actual<0)throw Error("Invalid output");return target>0&&Number.isFinite(target)?actual/target*100:null;}
const api={plan,planSide,performance};if(typeof module!=="undefined"&&module.exports)module.exports=api;else root.SRUPlanning=api;
})(typeof globalThis!=="undefined"?globalThis:this);
