(function(root){
"use strict";
function create(count){
 if(!Number.isSafeInteger(count)||count<1||count>32)throw Error("Invalid usable edge count");
 return Array.from({length:count},(_,i)=>({number:i+1,status:"unused",quantity:0,history:[]}));
}
function apply(edges,event){
 if(!Array.isArray(edges)||!event||!Number.isSafeInteger(event.edge)||event.edge<1||event.edge>edges.length)throw Error("Invalid edge");
 if(typeof event.id!=="string"||!event.id.trim())throw Error("Event ID required");
 if(edges.some(e=>e.history.some(h=>h.id===event.id)))return edges;
 const next=edges.map(e=>({...e,history:e.history.slice()})), edge=next[event.edge-1];
 switch(event.type){
 case "activate":
 if(edge.status==="finished"||next.some(e=>e.status==="active"))throw Error("Edge unavailable or another edge active");
 edge.status="active";break;
 case "production":
 if(edge.status!=="active"||!Number.isSafeInteger(event.quantity)||event.quantity<=0||!Number.isSafeInteger(edge.quantity+event.quantity))throw Error("Invalid production");
 edge.quantity+=event.quantity;break;
 case "finish":
 if(edge.status!=="active")throw Error("Only active edge can finish");
 edge.status="finished";break;
 case "return":
 if(edge.status!=="active")throw Error("Only active edge can return");
 edge.status=edge.quantity?"partial":"unused";break;
 default:throw Error("Unknown event");
 }
 edge.history.push({id:event.id,type:event.type,quantity:event.quantity||0,job:event.job||"",machine:event.machine||"",operator:event.operator||"",durationMinutes:event.durationMinutes??null,at:event.at??null});
 return next;
}
const api={create,apply};if(typeof module!=="undefined"&&module.exports)module.exports=api;else root.SRUEdgeRotation=api;
})(typeof globalThis!=="undefined"?globalThis:this);
