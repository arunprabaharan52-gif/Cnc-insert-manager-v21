(function(root){
"use strict";
const companies=Object.freeze(["BHEL","MM Forging","Rane","Sanmar","KPN","Harihar Alloys"]);
function validate(name){if(!companies.includes(name))throw Error("Select a registered company");return name;}
const api=Object.freeze({companies,validate});if(typeof module!=="undefined"&&module.exports)module.exports=api;else root.SRUCompanyMaster=api;
})(globalThis);
