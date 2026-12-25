import {initializeApp} from 'firebase-admin/app';
import {getAuth} from 'firebase-admin/auth';
import {getDatabase} from 'firebase-admin/database';
import {onRequest} from 'firebase-functions/v2/https';
import {defineSecret,defineString} from 'firebase-functions/params';
import {answerOwner,canReadOwner,ownerData,operatorHistory,sections,validateScopes} from './owner-data.mjs';

import {completedJob,completedJobList,loadJobFile,loadJobFileBytes,validJobFileKey} from './owner-job-files.mjs';

const project='sru-erp-v38';
const databaseURL='https://sru-erp-v38-default-rtdb.asia-southeast1.firebasedatabase.app';
const allowedOrigins=['https://sru-erp-v38.web.app','https://sru-erp-v38.firebaseapp.com','https://henaam-ai.arunprabaharan52.chatgpt.site'];
const options={region:'asia-southeast1',cors:allowedOrigins,maxInstances:3,timeoutSeconds:45};
const zone=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'});
const atPath=[
  'operatorData','publicMaster/operators','publicMaster/inserts','inventory','stockLedger','issues','settings',
  'productionBatches','reportSideTotals','workOrders','jobStatusRows','jobStatusSlots','jobNextPlans',
  'jobRateRevisions','temporaryEmergencyRuns','emergencyRunLinks','operatorRotations'
];
const modelParam=defineString('HENAAM_OPENAI_MODEL',{default:'gpt-5.4-mini'});
const aiKey=defineSecret('HENAAM_OPENAI_API_KEY');
let app,calculator;

const fail=(status,message)=>Object.assign(new Error(message),{status});
function connection() {
  const runtime=process.env.GCLOUD_PROJECT||process.env.GOOGLE_CLOUD_PROJECT||JSON.parse(process.env.FIREBASE_CONFIG||'{}').projectId;
  if(runtime!==project)throw fail(503,'SRU V38 project is required.');
  app??=initializeApp({projectId:project,databaseURL},'henaam-v38-owner');
  return {auth:getAuth(app),root:getDatabase(app).ref('cncManager')};
}

async function identity(req,auth){
  const token=req.get('authorization')?.match(/^Bearer ([^ ]+)$/)?.[1];
  if(!token)throw fail(401,'Firebase login required.');
  try{return await auth.verifyIdToken(token,true);}
  catch{throw fail(401,'Please sign in to SRU V38 again.');}
}
const read=async(root,path)=>(await root.child(path).get()).val();
const isAdmin=profile=>profile?.active===true&&profile.role==='admin';
const answerLimit=1000;
const validQuestion=q=>typeof q==='string'&&q.trim()&&q.length<=answerLimit;
function wrap(task) {
  return async(req,res)=>{
    res.set('Cache-Control','private, no-store');
    res.set('X-Content-Type-Options','nosniff');
    if(req.method!=='POST'){res.set('Allow','POST').status(405).json({error:'Use POST.'});return;}
    try{
      if(typeof req.body!=='object'||req.body===null||Array.isArray(req.body))throw fail(400,'JSON object required.');
      const {auth,root}=connection(),user=await identity(req,auth);
      res.json(await task(req.body,{root,auth,user}));
    } catch(error) {
      if(!error.status)console.error('HENAAM V38 endpoint failed',error.code||error.name);
      res.status(error.status||503).json({error:error.status?error.message:'HENAAM could not load verified data. Try again.'});
    }
  };
}
async function v38Core(){
  await import('./v38-vendor/spark-compatible-core.js');
  return globalThis.CNCV37;
}
async function buildModel(root,date) {
  calculator??=(async()=>{
    await v38Core();
    const {dashboardData}=await import('./v38-vendor/dashboard-data.mjs');
    const {dashboardMachineJobs}=await import('./v38-vendor/dashboard-job-glance.mjs');
    return {dashboardData,dashboardMachineJobs};
  })();
  const {dashboardData,dashboardMachineJobs}=await calculator;
  const snap=await Promise.all(atPath.map(async key=>[key,await read(root,key)]));
  const data=Object.fromEntries(snap.filter(([key])=>!key.startsWith('publicMaster/')));
  data.publicMaster={operators:snap[1][1],inserts:snap[2][1]};
  const C=globalThis.CNCV37;
  return {model:dashboardData(C,data,date,{compactEdges:true}),running:dashboardMachineJobs(C,data),dailyTargets:data.settings?.dailyTargets||{},C,data};
}

export const henaamOwnerAccess=onRequest(options,wrap(async(body,{root,auth,user})=>{
  if(!isAdmin(await read(root,'users/'+user.uid)))throw fail(403,'Active Admin access required.');
  if(body.action==='list')return {grants:Object.values(await read(root,'henaamOwnerAccess')||{}).map(row=>({
    email:row.email,enabled:row.enabled===true,scopes:row.scopes||[]
  }))};
  if(typeof body.email!=='string'||!body.email.includes('@')||body.email.length>254)throw fail(400,'A valid owner email is required.');
  const email=body.email.trim().toLowerCase();
  if(!['grant','revoke'].includes(body.action))throw fail(400,'Invalid access action.');
  let ownerUid;
  if(body.action==='revoke'){
    ownerUid=Object.entries(await read(root,'henaamOwnerAccess')||{}).find(([,row])=>row.email===email)?.[0];
    if(!ownerUid)throw fail(404,'Owner permission record not found.');
  }else{
    try{ownerUid=(await auth.getUserByEmail(email)).uid;}
    catch(error){if(error.code==='auth/user-not-found')throw fail(404,'Create the separate owner account in SRU V38 Firebase Authentication first.');throw error;}
    if(await read(root,'users/'+ownerUid).then(profile=>profile?.active===true))throw fail(400,'Use a separate owner login without an active Admin or Operator role.');
  }
  let scopes;
  try{scopes=body.action==='revoke'?[]:validateScopes(body.scopes);}
  catch{throw fail(400,'Choose valid report sections.');}
  if(body.action==='grant'&&!scopes.length)throw fail(400,'Choose at least one section.');
  if(!isAdmin(await read(root,'users/'+user.uid)))throw fail(403,'Active Admin access required.');
  await root.child('henaamOwnerAccess/'+ownerUid).set({
    email,scopes,enabled:body.action==='grant',updatedBy:user.uid,updatedAt:Date.now()
  });
  return {email,scopes,enabled:body.action==='grant'};
}));

export const henaamOwnerView=onRequest(options,wrap(async(body,{root,user})=>{
  const rights=()=>Promise.all([read(root,'users/'+user.uid),read(root,'henaamOwnerAccess/'+user.uid)]);
  const [profile,grant]=await rights();
  if(!user.email_verified||!canReadOwner(profile,grant)||user.email?.toLowerCase()!==grant.email)
    throw fail(403,'Verified owner login and Admin permission required.');
  const scopes=grant.scopes.filter(key=>sections.includes(key));
  if(body.question!==undefined&&!validQuestion(body.question))throw fail(400,'Enter a question up to 1,000 characters.');
  const date=zone.format(new Date());
  if(body.operatorCode!==undefined&&(!scopes.includes('operators')||typeof body.operatorCode!=='string'||body.operatorCode.length>80))
    throw fail(403,'Operator history permission required.');
  const verifyGrant=async()=>{
    const [currentProfile,currentGrant]=await rights();
    if(!canReadOwner(currentProfile,currentGrant)||JSON.stringify(currentGrant)!==JSON.stringify(grant))
      throw fail(403,'Owner permissions changed. Reopen the dashboard.');
  };
  if(body.jobId!==undefined){
    if(!scopes.includes('history')||!validJobFileKey(body.jobId))throw fail(403,'Job History permission required.');
    const verifiedJob=async()=>{
      const order=await read(root,'workOrders/'+body.jobId);
      const batch=validJobFileKey(order?.batchId)?await read(root,'productionBatches/'+order.batchId):null;
      const job=completedJob(await v38Core(),body.jobId,order,batch);
      if(!job)throw fail(404,'Completed Job File not found.');
      return job;
    };
    const job=await verifiedJob();
    const file=body.photo!==undefined;
    const value=await (file?loadJobFileBytes(root,job,body.photo):loadJobFile(root,job));
    if(!value)throw fail(404,'Saved file not found.');
    await Promise.all([verifyGrant(),verifiedJob()]);
    return file?{file:value}:{job:value};
  }
  const {model,running,dailyTargets,C,data}=await buildModel(root,date);
  const completedJobs=scopes.includes('history')?completedJobList(C,data):[];
  const result=ownerData(model,scopes,Date.now(),{running,dailyTargets,completedJobs});
  await verifyGrant();
  if(body.question!==undefined)return {answer:answerOwner(body.question,result),asOf:result.asOf};
  if(body.operatorCode!==undefined){
    const history=operatorHistory(model,body.operatorCode);
    if(!history)throw fail(404,'A unique operator record was not found.');
    return {history,asOf:result.asOf};
  }
  return {scopes,data:result};
}));

export const henaamGeneral=onRequest({...options,secrets:[aiKey]},wrap(async(body,{root,user})=>{
  if(!isAdmin(await read(root,'users/'+user.uid)))throw fail(403,'Active Admin access required for general AI.');
  if(!validQuestion(body.question))throw fail(400,'Enter a question up to 1,000 characters.');
  const key=aiKey.value();
  if(!key)throw fail(503,'The general AI connection has not been configured.');
  const day=zone.format(new Date());
  const quota=await root.child('henaamGeneralQuota/'+user.uid).transaction(current=>{
    const count=current?.day===day?Number(current.count)||0:0;
    return count>=50?undefined:{day,count:count+1};
  },undefined,false);
  if(!quota.committed)throw fail(429,'Daily general AI limit reached.');
  const response=await fetch('https://api.openai.com/v1/responses',{
    method:'POST',signal:AbortSignal.timeout(30000),headers:{authorization:'Bearer '+key,'content-type':'application/json'},
    body:JSON.stringify({model:modelParam.value(),store:false,max_output_tokens:1000,
      instructions:'You are HENAAM AI. Match the user language, preferring Tamil. For actual factory records direct users to the authenticated SRU V38 view. You have no ERP access in this mode.',
      input:body.question.trim()})
  });
  if(!response.ok)throw fail(502,'General AI provider did not complete the request.');
  const result=await response.json();
  const text=result.output?.flatMap(item=>item.content||[]).filter(part=>part.type==='output_text').map(part=>part.text).join('\n');
  if(!text)throw fail(502,'No general AI answer was returned.');
  return {answer:text};
}));
