(function(root){
"use strict";
const company=typeof module!=="undefined"&&module.exports?require("./company-master.js"):root.SRUCompanyMaster;
function register(x){company.validate(x.company);for(const k of ["id","serial","type","size","location"])if(typeof x[k]!=="string"||!x[k].trim())throw Error(k+" required");return {...x,status:"in",history:[]};}
function move(gauges,{ids,customer,direction,reference,at,actor,dc=false}){
 company.validate(customer);
 if(!Array.isArray(ids)||!ids.length||new Set(ids).size!==ids.length||!["in","out"].includes(direction)||typeof reference!=="string"||!reference.trim()||typeof actor!=="string"||!actor.trim()||!Number.isSafeInteger(at)||at<=0||(dc&&direction!=="out"))throw Error("Invalid movement");
 if(new Set(gauges.map(g=>g.id)).size!==gauges.length)throw Error("Duplicate gauge identity");
 const selected=ids.map(id=>{const g=gauges.find(x=>x.id===id);if(!g||g.company!==customer||g.status===direction)throw Error("Gauge unavailable or wrong company");return g;});
 return {gauges:gauges.map(g=>ids.includes(g.id)?{...g,status:direction,history:[...(g.history||[]),{reference,at,actor,direction,dc}]}:g),challan:dc?{customer,reference,at,items:selected.map(g=>({id:g.id,serial:g.serial,type:g.type,size:g.size,quantity:1})),totalQuantity:selected.length,status:"draft"}:null};
}
function stock(gauges,customer){company.validate(customer);const list=gauges.filter(g=>g.company===customer);return {total:list.length,in:list.filter(g=>g.status==="in").length,out:list.filter(g=>g.status==="out").length};}
function requirements(gauges,customer,items){company.validate(customer);return items.map(r=>{if(!Number.isSafeInteger(r.quantity)||r.quantity<1)throw Error("Invalid required quantity");const available=gauges.filter(g=>g.company===customer&&g.status==="in"&&g.type===r.type&&g.size===r.size).length;return {...r,available,shortage:Math.max(0,r.quantity-available),requiresReview:true};});}
const api=Object.freeze({register,move,stock,requirements});if(typeof module!=="undefined"&&module.exports)module.exports=api;else root.SRUGaugeMaster=api;
})(globalThis);
