(function(root){"use strict";
function apply(events,event){
 if(!Array.isArray(events)||!event||!["in","out"].includes(event.type)||!Number.isSafeInteger(event.at)||event.at<0||typeof event.id!=="string"||!event.id.trim())throw Error("Invalid attendance event");
 const old=events.find(e=>e.id===event.id);if(old){if(old.at!==event.at||old.type!==event.type)throw Error("Conflicting event");return events;}
 const last=events[events.length-1];if((last&&event.at<=last.at)||event.type!==(last&&last.type==="in"?"out":"in"))throw Error("Select alternating IN/OUT in chronological order");
 return [...events,{id:event.id,type:event.type,at:event.at,reason:String(event.reason||"")}];
}
function summary(events){let work=0,breaks=0;for(let i=1;i<events.length;i++){const delta=(events[i].at-events[i-1].at)/60000;if(events[i-1].type==="in")work+=delta;else breaks+=delta;}return {workMinutes:work,breakMinutes:breaks,open:events.length>0&&events[events.length-1].type==="in"};}
const api={apply,summary};if(typeof module!=="undefined"&&module.exports)module.exports=api;else root.SRUAttendance=api;
})(globalThis);