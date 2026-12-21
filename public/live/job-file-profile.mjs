// Stored as an append-only TRIAL entry under the existing admin archive rules.
export const PROFILE='JOB_FILE_SIDE_V1';
export const PHOTOS=Object.freeze([
 ['Jaw','JAWS','Jaw / Clamping'],['Fixture','SETUP','Fixture'],['Job','FINAL','Job / finished face'],
 ['Gauge','SETUP','Gauge'],['Tool','SETUP','Tool'],['Holder','SETUP','Tool Holder'],['Insert','SETUP','Insert'],
 ['MachineScreen','SETUP','Machine / CNC Screen']
]);
const pair=(value,n,label)=>{
 const s=String(value??'').trim();if(s.length>n)throw Error(label+' is too long.');return s;
};
export function sideProfile(raw){
 const tools=(raw.tools||[]).filter(row=>row.some(Boolean)).map(row=>{
  if(row.length!==7)throw Error('Invalid tool row.');
  return row.map((v,i)=>pair(v,[12,45,50,45,35,25,14][i],'Tool field'));
 });
 if(tools.length>8)throw Error('Use up to eight tool rows.');
 const receivedDate=pair(raw.receivedDate,10,'Received date');
 if(receivedDate&&!/^\d{4}-\d{2}-\d{2}$/.test(receivedDate))throw Error('Select a valid received date.');
 const v={
  receivedDate,gauge:pair(raw.gauge,72,'Gauge ID'),jaw:pair(raw.jaw,60,'Jaw ID'),fixture:pair(raw.fixture,60,'Fixture ID'),
  tools, preferred:pair(raw.preferred,90,'Selected Insert'), evidence:pair(raw.evidence,160,'Trial evidence'),
  problem:pair(raw.problem,700,'Spoken note'),solution:pair(raw.solution,260,'Solution')
 };
 for(const [key,max,label] of [['programRef',60,'Program number'],['programRev',40,'Program revision']]){
  const value=pair(raw[key],max,label);if(value)v[key]=value;
 }
 if(v.preferred&&!v.evidence)throw Error('Record a trial result before naming a preferred brand.');
 const json=JSON.stringify(v);if(json.length>1500)throw Error('The Side sheet is too long; shorten the note or tool names.');
 return json;
}
export function readSideProfile(row){
 if(row?.kind!=='TRIAL'||row.title!==PROFILE)return null;
 try{
  const obj=JSON.parse(row.change);
  const verified=JSON.parse(sideProfile(obj));
  return verified;
 }catch{return null;}
}
export const photoTitle=tag=>'JF PHOTO '+tag;
export const SIDE_REGISTRATION='JOB_FILE_ROUTE_V1';
const validMachine=v=>/^(CNC-[1-5]|VMC-1|VTL-1)$/.test(v);
const validSide=n=>Number.isInteger(n)&&n>=1&&n<=4;
export function routeChoices(job,records=[]){
 const map=new Map((job?.operations||[]).filter(r=>validSide(r.number)&&validMachine(r.machine))
   .map(r=>[r.number+'|'+r.machine,r]));
 const explicit=records.filter(row=>row?.kind==='TRIAL'&&row.title===SIDE_REGISTRATION);
 const prior=records.filter(row=>['PROGRAM','JAWS','SETUP','FINAL'].includes(row?.kind)||Boolean(readSideProfile(row)));
 for(const row of [...explicit,...prior]){
  if(!validSide(row.side)||!validMachine(row.machine))continue;
  const key=row.side+'|'+row.machine;
  if(map.has(key))continue;
  map.set(key,{number:row.side,machine:row.machine,cycleMinutes:row.title===SIDE_REGISTRATION&&Number.isFinite(row.cycleAfter)?row.cycleAfter/60:0,customerRate:null,archiveOnly:true});
 }
 return [...map.values()].sort((a,b)=>a.number-b.number||a.machine.localeCompare(b.machine));
}
export function nextSide(routes){
 const existing=new Set(routes.map(r=>r.number));
 return Array.from({length:10},(_,i)=>i+1).find(n=>!existing.has(n))??null;
}
