import {gaugeJobRegister,gaugeDcDocument,printableGaugeJob,printGaugeNode} from './gauge-job-register.mjs';
const tn='௦௧௨௩௪௫௬௭௮௯';
const normalize=x=>String(x??'').normalize('NFKC').toLowerCase().replace(/[௦-௯]/g,c=>String(tn.indexOf(c)))
 .replace(/பி\s*எச்\s*எல்|பிஹெச்எல்|பிஹெச்எல்|\bbhl\b/g,'bhel').replace(/பி\s*ஓ|பிவோ/g,'po')
 .replace(/எஸ்\s*ஆர்/g,'sr').replace(/சி\s*என்\s*சி|சிஎன்சி/g,'cnc').replace(/வி\s*எம்\s*சி/g,'vmc').replace(/வி\s*டி\s*எல்/g,'vtl')
 .replace(/ஷிஃப்ட்|ஷிப்ட்/g,'shift').replace(/நைட்\s*ஷிப்ட்|நைட்|இரவு/g,'shift b').replace(/காலை\s*ஷிப்ட்|காலையில|காலை/g,'shift a')
 .replace(/ஜாப்\s*ஃபைல்|ஜாப்\s*பைல்/g,'job file').replace(/கேஜ்|கேஜு/g,' gauge ')
 .replace(/டிசி|டி\s*சி/g,'dc')
 .replace(/அஞ்சு|ஐந்து/g,'5').replace(/நாலு|நான்கு/g,'4').replace(/மூணு|மூன்று/g,'3').replace(/ரெண்டு|இரண்டு/g,'2').replace(/ஒண்ணு|ஒன்று/g,'1')
 .replace(/[–—]/g,'-').replace(/\s+/g,' ').trim();
const key=x=>normalize(x).replace(/[^\p{L}\p{M}\p{N}]/gu,'');
const val=x=>x===null||x===undefined||x===''?'—':x;
const poKey=x=>key(x).replace(/^po(?=.+)/,'');
const srKey=x=>key(x).replace(/^sr(?=.+)/,'');
const dayISO=/^\d{4}-\d\d-\d\d$/;
const validDate=x=>dayISO.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
const ist=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const named=(q,name)=>{const n=normalize(name);if(n.length<3)return false;return (' '+q.replace(/[^\p{L}\p{M}\p{N}]+/gu,' ')+' ').includes(' '+n.replace(/[^\p{L}\p{M}\p{N}]+/gu,' ')+' ');};
const guide={
 software:['SRU ERP பயன்படுத்துவது','முக்கிய வேலை வரிசை: Job Master-ல் PO / Drawing / Qty சேமிக்கவும் → Machine-wise Allocation செய்யவும் → Planning-ல் Running, Next, Queue அமைக்கவும் → Operator Daily Report பதிவு செய்யவும் → Admin Daily Report Review-ல் ஒப்புதல் அளிக்கவும் → Production Follow-up-ல் Side, Cleaning, Punching, QC, Oil, Packing நிலையைப் பார்க்கவும் → Job History-ல் பழைய பதிவுகளைத் திறக்கவும்.'],
 dashboard:['Dashboard','Dashboard-ல் Insert Stock, Daily/Monthly Target, Achieved, Balance, Machine Performance, Shift Performance, Running மற்றும் Next Job நிலையைப் பார்க்கலாம். Approved பதிவுகள் மட்டும் உறுதி செய்யப்பட்ட Production கணக்கில் வரும்.'],
 job:['Job File','Dashboard → Job File → PO / Drawing No. / Job பெயர். சரியான பதிவைத் திறந்து Print Job File தேர்வு செய்யலாம்.'],
 gauge:['Gauge Master','Dashboard → Gauge Master → SR எண் அல்லது Gauge பெயர். IN / OUT நிலையைப் பார்க்கலாம்.'],
 dc:['OUT DC History','Dashboard → Gauge Master → DC History. சேமித்த DC எண்ணைத் தேடி Open / Print OUT DC தேர்வு செய்யலாம்.'],
 report:['Daily Report','Operator page-ல் Shift, Machine, allocated Job, Side, In/Out, Break, Setup, Standard/Actual Cycle, Qty, Reject மற்றும் Insert Edge பதிவுகளை நிரப்பி Save செய்யவும். Admin Tasks → Daily Report Review-ல் ஒப்புதல் பெற்றதும் Dashboard Production கணக்கில் வரும்.'],
 run:['Running Job','Dashboard → Job Control → Auto Planning-ல் Machine-wise Running, Next மற்றும் Queue அமைக்கவும். Operator அந்த Machine / Job / Side-ஐ Start செய்த பிறகே Dashboard-ல் Running என உறுதி செய்யப்படும்.'],
 planning:['Planning','Job Master-ல் Job சேமித்த பிறகு Machine-wise Allocation செய்யவும். Planning-ல் Priority 1/2/3, Planned Date, Running, Next Job மற்றும் Queue வரிசையை அமைக்கலாம். Postpone Date-க்கு முன் அந்த Job plan-ல் வராது.'],
 insert:['Insert Management','Insert & CRM-ல் New Insert அல்லது Demo Insert சேர்க்கவும். Operator report-ல் பயன்படுத்திய Insert மற்றும் Edge Count பதிவு செய்யவும். Issue, Return, Scrap மற்றும் Low Stock நிலையை Admin பக்கத்தில் பார்க்கலாம்.'],
 approval:['Admin Approval','Admin Tasks → Daily Report Review-ல் Pending report-ஐத் திறந்து Qty, Cycle, Reject, Insert மற்றும் காரணத்தைச் சரிபார்க்கவும். Approve செய்தால் Dashboard-ல் கணக்கு சேரும்; Return செய்தால் Operator திருத்த வேண்டும்.'],
 follow:['Production Follow-up','Production Follow-up-ல் Job Entry → Planning → Side 1/2 → Cleaning → Punching → QC → Oiling → Packing → Dispatch Ready என visual flow காணலாம். பச்சை முடிந்தது; ஆரஞ்சு தற்போது நடப்பது; grey காத்திருப்பது.'],
 handover:['Shift Voice Notice','Operator Daily Report-ல் Machine மற்றும் Job தேர்வு செய்த பிறகு Next Shift · Send voice / note திறக்கவும். Voice அல்லது Tamil text பதிவு Send செய்தால் அடுத்த Shift அதே Machine தேர்வு செய்யும்போது புதிய notice காணலாம், கேட்கலாம் அல்லது text-ஐ தமிழில் வாசிக்கலாம்.']
};
const helpKind=q=>/planning|பிளானிங்|priority|queue|next job/.test(q)?'planning':/insert|இன்சர்ட்|stock/.test(q)?'insert':/approve|approval|அப்ரூவ்|pending/.test(q)?'approval':/follow.?up|ஃபாலோ|packing|பேக்கிங்/.test(q)?'follow':/voice|mic|மைக்|அடுத்த shift|handover|நோட்டிஃபிகேஷன்/.test(q)?'handover':/dashboard|டாஷ்போர்டு/.test(q)?'dashboard':/daily|report|ரிப்போர்ட்/.test(q)?'report':/running|ஓடுது|ஓடுகிறது/.test(q)?'run':/gauge|sr|கேஜ்/.test(q)?'gauge':/\bdc\b/.test(q)?'dc':/job file|ஹிஸ்டரி/.test(q)?'job':'software';
export const examples=['இன்றைய Insert Stock எவ்வளவு? பெயர்களை சொல்லு','நேற்று Night Shift 5 CNC Production என்ன?','CNC-2 இப்ப என்ன Job ஓடுது?','Planning எப்படி பயன்படுத்துவது?','Next Shift voice note எப்படி அனுப்புவது?','BHEL PO 4120 Gauge','Hub Job File'];
const insertWord=/(?:\binsert\b|இன்சர்ட்|இன்செர்ட்|இன்செட்|இன்செட்டு|இன்சர்ட்டு)/;
const stockWord=/(?:\bstock\b|ஸ்டாக்|கையிருப்பு|மீதம்|balance|quantity|qty|எவ்வளவு|பெயர்|\bvalue\b|வேல்யூ|மதிப்பு|ரூபாய்|amount)/;
const valueWord=/(?:\bvalue\b|வேல்யூ|மதிப்பு|ரூபாய்|₹|amount|விலை)/;
const wantsInsertStock=q=>insertWord.test(q)&&stockWord.test(q);
export function insertStockSummary(model){
 const rows=(model?.stock||model?.inserts||[]).map(row=>({
  name:[row.sku||row.name,row.brand,row.grade,row.size].filter(Boolean).join(' · ')||'பெயர் பதிவு இல்லை',
  quantity:Number.isFinite(Number(row.remaining))?Math.max(0,Number(row.remaining)):0,
  minimum:Number.isFinite(Number(row.min))?Math.max(0,Number(row.min)):0,
  unit:Number.isFinite(Number(row.unit??row.unitValue))?Math.max(0,Number(row.unit??row.unitValue)):0
 }));
 for(const row of rows)row.value=Math.round(row.quantity*row.unit*100)/100;
 const calculated=rows.reduce((sum,row)=>sum+row.value,0),verified=Number(model?.amounts?.remaining?.value);
 const value=Number.isFinite(verified)&&verified>=0?verified:Math.round(calculated*100)/100;
 return {rows,total:rows.reduce((sum,row)=>sum+row.quantity,0),value};
}
const jobsFor=(q,model,po,customer)=>{
 const list=(model.workOrders||[]).filter(j=>!customer||j.companyId===customer.id);
 if(po)return list.filter(j=>poKey(j.poNumber)===poKey(po));
 return list.filter(j=>named(q,j.jobName)||named(q,j.drawingNo)||named(q,j.poNumber));
};
export function answerERP(text,model,{today=ist(),planning,context}={}){
 const q=normalize(text).slice(0,250);
 if(!q)return {hint:'PO எண், SR எண், Job பெயர் அல்லது Machine-ஐ எழுதுங்க.'};
 if(!model)return {hint:'ERP பதிவுகள் இன்னும் கிடைக்கவில்லை. மீண்டும் முயற்சி செய்யுங்க.'};
 const po=q.match(/(?:^|\s)po\s*[:#-]?\s*([a-z\d][a-z\d./_-]*\d[a-z\d./_-]*|\d+)/i)?.[1]?.replace(/[-./_]+$/,'');
 const sr=q.match(/(?:^|\s)sr(?:\s+(?:no\.?|number))?\s*[:#-]?\s*([a-z\d][a-z\d._/-]*)/i)?.[1]?.replace(/[-./_]+$/,'');
 const dcRef=q.match(/\bdc(?:\s*[:#-]?\s*|[-_])([a-z0-9._/-]*\d[a-z0-9._/-]*)/i)?.[1]?.replace(/[-./_]+$/,'');
 const customer=(model.customers||[]).find(c=>named(q,c.name));
 const known=(model.workOrders||[]).some(j=>named(q,j.jobName)||named(q,j.drawingNo)||named(q,j.poNumber));
 if(wantsInsertStock(q)||context?.kind==='stock'&&valueWord.test(q))return {kind:'stock',...insertStockSummary(model)};
 const isReport=/daily|report|shift|ரிப்போர்ட்|உற்பத்தி|நேற்று|நேத்து|எவ்வளவு.*ஓடி/.test(q);
 const isRun=/\brunning\b|ஓடுது|ஓடுகிறது|ஓடிட்டு|ஓடுற|கரண்ட்|இப்ப.*job|இப்ப.*ஜாப்/.test(q);
 const isDc=/\bdc\b|\bchallan\b/.test(q);
 const isGauge=!!sr||/\bgauge\b|கேசு/.test(q);
 const kind=isDc?'dc':isGauge?'gauge':isReport?'report':isRun?'run':'job';
 if(/(?:approve|delete|create|update|save|cancel)\b|அழி|மாற்று|உருவாக்கு|சேமி|அப்ரூவ்\s*பண்ணு/.test(q)&&
    !/எப்படி|எங்கே|\bhow\b|\bwhere\b/.test(q))return {hint:'இந்தப் பதிப்பு பதிவுகளைப் படிக்கும் மட்டும். Save, Approve, Create DC அல்லது மாற்றங்கள் செய்யாது.'};
 if(/எங்கே|எப்படி|பயன்படுத்த|வழிமுறை|\bhow\b|\bwhere\b|\bhelp\b|\bmanual\b/.test(q))return {help:guide[helpKind(q)]};
 if(isReport||isRun){
  const machine=q.match(/\bcnc\s*[- ]?\s*([1-5])\b/)?.[1];
  const other=q.match(/\b(vtl|vmc)(?:\s*-?\s*1)?\b(?!\s*-?\s*\d)/)?.[1];
  const m=machine?'CNC-'+machine:other?other.toUpperCase()+'-1':'';
  if(!m&&/\b(?:cnc|vmc|vtl)\s*[- ]?\s*\d+/.test(q))return {hint:'CNC-1 முதல் CNC-5 வரை சரியான Machine எண்ணைக் கொடுங்க.'};
  const shift=q.match(/\bshift\s*[-:]?\s*([ab])\b/)?.[1]?.toUpperCase();
  const specified=q.match(/\b\d{4}-\d\d-\d\d\b/)?.[0];
  if(isReport&&(specified&&!validDate(specified)||!specified&&/\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}/.test(q)))return {hint:'Report தேதியை YYYY-MM-DD வடிவத்தில் எழுதுங்க.'};
  const date=specified||(/நேற்று|நேத்து|yesterday/.test(q)?new Date(Date.parse(today)-86400000).toISOString().slice(0,10):today);
  const allCnc=/\b5\s*cnc\b|எல்லா.*cnc|all.*cnc/.test(q);
  const jobFilter=known?jobsFor(q,model,po,customer):[];
  if((isReport||isRun)&&po)return {hint:'Shift Report / Running தேடலில் Machine மற்றும் தேதி கொடுங்க. PO-வுக்கு Job File தேடலைப் பயன்படுத்துங்க.'};
  const matchJob=n=>!jobFilter.length||jobFilter.some(j=>key(j.jobName)===key(n));
  const runs=isRun?(planning??model.jobPlanning??[]).filter(r=>r.liveRun&&(!m||r.machine===m)&&(!customer||(r.companyId===customer.id||key(r.companyName)===key(customer.name)))&&matchJob(r.jobName)) : undefined;
  const reports=isReport?(model.assistantApproved||model.approvedCards||[]).filter(r=>!r.pending&&r.date===date&&(!shift||String(r.shift).toUpperCase()===shift))
    .flatMap(r=>(r.jobs||[]).filter(j=>(!m||j.machine===m)&&(!allCnc||/^CNC-[1-5]$/.test(j.machine))&&(!customer||j.companyId===customer.id)&&(!jobFilter.length||jobFilter.some(x=>x.id===j.workOrderId))).map(j=>({r,j}))) : undefined;
  return {runs,reports,date,m,shift,allCnc};
 }
 const jobs=jobsFor(q,model,po,customer), unresolved=!!po||known;
 if(unresolved&&!jobs.length)return {hint:'இந்த Company / PO / Job-க்கு பொருந்தும் பதிவு கிடைக்கவில்லை.'};
 if(jobs.length>1)return {choices:jobs,kind,sr,dcRef};
 const job=jobs[0];
 if(kind==='gauge'||kind==='dc')return scopedResult(model,{job,customer,kind,sr,dcRef,q});
 if(job)return {kind:'job',job};
 return {hint:'ஒரு Job பெயர், PO எண், Gauge SR எண், DC எண் அல்லது Machine-ஐக் கொடுங்க. உதாரணங்கள் கீழே இருக்கு.'};
}
export function scopedResult(model,{job,customer,kind,sr,dcRef,q}){
 const reg=job?gaugeJobRegister(job,model):null;
 if(kind==='job')return {kind,job};
 if(kind==='gauge'){
  const list=reg ? reg.related :
    (model.gauges||[]).filter(g=>!customer||g.companyId===customer.id);
  const rows=list.filter(g=>sr?srKey(g.serial)===srKey(sr):job||customer||q&&named(q,g.name));
  return {kind,job,rows,sr};
 }
 const list=reg?reg.events:[...new Map((model.challans||[]).map(x=>[x.id,x])).values()];
 const rows=list.filter(dc=>dc.direction==='OUT'&&(!customer||dc.companyId===customer.id)&&(!dcRef||key(dc.id).replace(/^dc/,'')===key(dcRef).replace(/^dc/,'')));
 return {kind:'dc',job,rows,dcRef};
}
export function reportSummary(a){
 if(!Array.isArray(a?.reports))return [];
 const map=new Map();
 for(const {r,j} of a.reports){
  const machine=j.machine||'Machine not recorded', row=map.get(machine)||{machine,target:0,actual:0,good:0,rejected:0,targetKnown:false,jobs:[],operators:new Set()};
  if(Number.isFinite(j.target)){row.target+=j.target;row.targetKnown=true;}
  if(Number.isFinite(j.actual))row.actual+=j.actual;if(Number.isFinite(j.good))row.good+=j.good;if(Number.isFinite(j.rejected))row.rejected+=j.rejected;
  row.jobs.push(j.name||'Job');if(r.name)row.operators.add(r.name);map.set(machine,row);
 }
 const machines=a.allCnc?Array.from({length:5},(_,i)=>'CNC-'+(i+1)):[...map.keys()].sort();
 return machines.map(machine=>{
  const row=map.get(machine);if(!row)return {machine,missing:true,jobs:[],operators:[]};
  return {...row,operators:[...row.operators],percent:row.targetKnown&&row.target>0?Math.round(row.good/row.target*1000)/10:null};
 });
}
export function assistantSpeech(a){
 if(a?.hint)return a.hint;if(a?.help)return a.help.join('. ');
 if(a?.kind==='stock'){
  if(!a.rows?.length)return 'Insert Stock பதிவு எதுவும் இல்லை.';
  return ['இன்றைய மொத்த Insert Stock '+a.total+' பீஸ்','மீதமுள்ள Stock மதிப்பு ₹'+Number(a.value||0).toLocaleString('en-IN'),...a.rows.map(row=>row.name+', '+row.quantity+' பீஸ், மதிப்பு ₹'+Number(row.value||0).toLocaleString('en-IN')+(row.quantity<=row.minimum?' Low Stock':''))].join('. ');
 }
 if(Array.isArray(a?.reports)){
  const list=reportSummary(a);if(!list.some(x=>!x.missing))return 'இந்தத் தேர்வுக்கு Approved Production Report இல்லை.';
  return [a.date+(a.shift?' Shift '+a.shift:'')+' Production Summary',...list.map(x=>x.missing?x.machine+' Report பதிவு செய்யப்படவில்லை.':
   [x.machine,x.jobs.join(' மற்றும் '),'Good '+x.good,x.targetKnown?'Target '+Math.round(x.target):'',x.percent==null?'Percentage கணக்கிட முடியவில்லை':x.percent+' சதவீதம்','Reject '+x.rejected].filter(Boolean).join(', '))].join('. ');
 }
 if(Array.isArray(a?.runs))return a.runs.length?a.runs.map(r=>[r.machine,r.jobName,'Side '+val(r.side),r.liveRun?.stale?'Update தேவை':'Running'].join(', ')).join('. '):'உறுதிப்படுத்தப்பட்ட Running Job பதிவு இல்லை.';
 if(a?.job)return [a.job.jobName,a.job.companyName,a.job.poNumber&&'PO '+a.job.poNumber].filter(Boolean).join(', ');
 return 'முடிவுகள் திரையில் காட்டப்பட்டுள்ளன.';
}
export function mountERPAssistant(d,host,{model,planning,allowed,openPage,openJob,openGauge}){
 const w=d.defaultView, Recognition=w.SpeechRecognition||w.webkitSpeechRecognition;
 const e=(tag,text,cls)=>{const n=d.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
 const btn=(text,fn)=>{const b=e('button',text);b.type='button';b.onclick=()=>{if(!allowed()){clear();return;}fn();};return b;};
 const root=e('details',null,'erp-assist');root.append(e('summary','SRU AI ERP Assistant'),e('small','தமிழில் கேளுங்கள் · Live ERP பதில் · Voice + Text · மாற்றங்கள் செய்யாது'));
 const form=e('form'), input=e('input');input.type='search';input.maxLength=250;input.placeholder='PO, SR, Job, Machine…';input.setAttribute('aria-label','ERP கேள்வி');
 const mic=e('button','🎙️ கேளுங்கள்');mic.type='button';mic.className='erp-assist-mic';
 const submit=e('button','தேடு');submit.type='submit';form.append(input,mic,submit);
 const voiceBar=e('div',null,'erp-assist-voice'),voiceStatus=e('span','Mic தயார்'),read=e('button','🔊 பதிலை கேள்'),stop=e('button','■ நிறுத்து'),copy=e('button','பதிலை Copy செய்');
 for(const b of [read,stop,copy])b.type='button';read.disabled=copy.disabled=true;voiceBar.append(voiceStatus,read,stop,copy);
 const output=e('div',null,'erp-assist-results');output.setAttribute('aria-live','polite');
 const samples=e('details');samples.append(e('summary','உதாரணங்கள்'),...examples.map(x=>btn(x,()=>{input.value=x;run();})));
 root.append(form,voiceBar,output,samples);host.replaceChildren(root);
 let recognition,lastAnswer='',lastResult=null,listening=false,listenUntil=0,listenClock=0,restartClock=0,finishAfterEnd=false,spoken=[];
 const resetMic=()=>{clearInterval(listenClock);clearTimeout(restartClock);mic.textContent='🎙️ கேளுங்கள்';};
 const cancelListening=()=>{listening=false;finishAfterEnd=false;resetMic();try{recognition?.abort?.();}catch{}recognition=null;};
 const clear=()=>{w.speechSynthesis?.cancel();cancelListening();output.replaceChildren();input.value='';lastAnswer='';lastResult=null;read.disabled=copy.disabled=true;root.open=false;};
 const text=x=>output.append(e('p',x));
 const preferredTamilVoice=()=>{
  const voices=w.speechSynthesis?.getVoices?.()||[];
  const tamil=voices.filter(v=>String(v.lang||'').toLowerCase().startsWith('ta'));
  const score=v=>{
   const name=String(v.name||'').toLowerCase(),lang=String(v.lang||'').toLowerCase();
   return (lang==='ta-in'?100:70)+(/google|microsoft|samsung|natural|premium|neural/.test(name)?30:0)+(/female|woman|vani|vaani|pallavi|lekha|heera|shreya/.test(name)?20:0)-(/compact|espeak|english/.test(name)?40:0);
  };
  return tamil.sort((a,b)=>score(b)-score(a))[0];
 };
 const speak=value=>{
  value=String(value||'').trim();if(!value||!w.speechSynthesis||!w.SpeechSynthesisUtterance){voiceStatus.textContent='இந்த சாதனத்தில் தமிழ் voice reply கிடைக்கவில்லை.';return;}
  w.speechSynthesis.cancel();spoken=value.split(/(?<=[.!?।])\s+/).flatMap(part=>part.length<=180?[part]:part.match(/.{1,180}(?:\s|$)/g)||[part]).map(x=>x.trim()).filter(Boolean);
  const next=()=>{
   const part=spoken.shift();if(!part){voiceStatus.textContent='Mic தயார்';return;}
   const speech=new w.SpeechSynthesisUtterance(part);speech.lang='ta-IN';speech.rate=.8;speech.pitch=1.05;speech.volume=1;
   const voice=preferredTamilVoice();if(voice)speech.voice=voice;
   speech.onstart=()=>{voiceStatus.textContent='தெளிவான தமிழ் பதில் வாசிக்கப்படுகிறது…';};speech.onend=next;speech.onerror=()=>{spoken=[];voiceStatus.textContent='Voice reply நிறுத்தப்பட்டது.';};w.speechSynthesis.speak(speech);
  };
  next();
 };
 read.onclick=()=>{if(allowed())speak(lastAnswer);};stop.onclick=()=>{cancelListening();spoken=[];w.speechSynthesis?.cancel();voiceStatus.textContent='நிறுத்தப்பட்டது.';};
 copy.onclick=async()=>{if(!lastAnswer)return;try{await w.navigator.clipboard.writeText(lastAnswer);voiceStatus.textContent='பதில் Copy செய்யப்பட்டது.';}catch{voiceStatus.textContent='Copy முடியவில்லை. பதிலைத் தேர்வு செய்து Copy செய்யவும்.';}};
 if(!Recognition){mic.disabled=true;mic.textContent='Mic கிடைக்கவில்லை';voiceStatus.textContent='Text கேள்வி பயன்படுத்தலாம்.';}
 else {
  const finishListening=submit=>{
   if(!listening)return;listening=false;finishAfterEnd=submit;resetMic();voiceStatus.textContent=submit?'கேள்வியைப் புரிந்துகொள்கிறேன்…':'நிறுத்தப்பட்டது.';
   try{recognition?.stop?.();}catch{const shouldRun=finishAfterEnd;finishAfterEnd=false;if(shouldRun&&input.value.trim())run(true);}
  };
  const startRecognition=()=>{
   if(!listening)return;const base=input.value.trim();recognition=new Recognition();recognition.lang='ta-IN';recognition.interimResults=true;recognition.continuous=true;recognition.maxAlternatives=3;
   recognition.onstart=()=>{mic.textContent='✓ பேசி முடித்தேன்';};
   recognition.onresult=event=>{let words='';for(let i=0;i<event.results.length;i++)words+=event.results[i][0].transcript+' ';input.value=[base,words.trim()].filter(Boolean).join(' ').slice(0,250);};
   recognition.onerror=event=>{
    if(event.error==='not-allowed'||event.error==='service-not-allowed'){listening=false;finishAfterEnd=false;resetMic();voiceStatus.textContent='Microphone permission வழங்கப்படவில்லை.';}
    else if(!['aborted','no-speech'].includes(event.error))voiceStatus.textContent='Voice connection மீண்டும் முயற்சிக்கிறது…';
   };
   recognition.onend=()=>{
    recognition=null;
    if(listening&&Date.now()<listenUntil){voiceStatus.textContent='இன்னும் கேட்கிறேன்… பேசத் தொடருங்கள்.';restartClock=setTimeout(startRecognition,250);return;}
    const submit=finishAfterEnd||Date.now()>=listenUntil;finishAfterEnd=false;resetMic();
    if(submit&&input.value.trim())run(true);else if(!input.value.trim())voiceStatus.textContent='குரல் கேட்கவில்லை. மீண்டும் முயற்சி செய்யுங்கள்.';
   };
   try{recognition.start();}catch{restartClock=setTimeout(startRecognition,350);}
  };
  mic.onclick=()=>{
   if(!allowed())return clear();if(listening)return finishListening(true);
   w.speechSynthesis?.cancel();input.value='';listening=true;finishAfterEnd=false;listenUntil=Date.now()+60000;
   voiceStatus.textContent='60 விநாடி வரை கேட்கிறேன். இடைவெளி விட்டும் பேசலாம்.';mic.textContent='✓ பேசி முடித்தேன்';
   listenClock=setInterval(()=>{if(!listening)return;const left=Math.max(0,Math.ceil((listenUntil-Date.now())/1000));voiceStatus.textContent='கேட்கிறேன்… '+left+' விநாடி · முடிந்ததும் மேலுள்ள button-ஐ அழுத்துங்கள்.';if(!left)finishListening(true);},1000);
   startRecognition();
  };
 }
 function open(fn){if(fn()!==false){root.open=false;output.replaceChildren();}}
 function preview(title,body){
  output.replaceChildren(e('h3',title),body,btn('Print / Save PDF',()=>{if(!model())return clear();printGaugeNode(d,body.cloneNode(true));}),btn('← முடிவுகள்',run));
 }
 const jobLabel=j=>[j.jobName,j.companyName,j.poNumber&&(/^po[ -]/i.test(j.poNumber)?j.poNumber:'PO '+j.poNumber),j.drawingNo].filter(Boolean).join(' · ');
 const rows=(target,data)=>{for(const line of data)target.append(e('p',line));};
 function render(a){
  output.replaceChildren();
  if(a.hint)text(a.hint);
  if(a.help){output.append(e('strong',a.help[0]));text(a.help[1]);}
  if(a.choices){
   text('ஒரே பெயர் / எண் கொண்ட பல Jobs இருக்கு. சரியான PO-வைத் தேர்வு செய்யுங்க:');
   for(const j of a.choices.slice(0,20))output.append(btn(jobLabel(j),()=>{
    const snapshot=model();const live=snapshot?.workOrders?.find(x=>x.id===j.id);
    if(!live)return render({hint:'இந்த Job இப்போது கிடைக்கவில்லை.'});
    render(scopedResult(snapshot,{...a,job:live}));
   }));
   if(a.choices.length>20)text('முழு PO எண்ணைத் தேடினால் பட்டியல் குறையும்.');
  }
  if(a.kind==='job'&&a.job){
   text(jobLabel(a.job));
   output.append(btn('Job File திற',()=>open(()=>openJob(a.job.id))),
     btn('Print Job File பார்க்க',()=>open(()=>openJob(a.job.id,true))));
  }
  if(a.kind==='stock'){
   output.append(e('h3','இன்றைய Insert Stock · '+a.total+' பீஸ் · ₹'+Number(a.value||0).toLocaleString('en-IN')));
   if(!a.rows.length)text('Insert Stock பதிவு எதுவும் இல்லை.');
   for(const item of a.rows){const row=e('article',null,'erp-assist-record');row.append(e('strong',item.name),e('p',item.quantity+' பீஸ் · ₹'+Number(item.value||0).toLocaleString('en-IN')+(item.quantity<=item.minimum?' · LOW STOCK':'')));output.append(row);}
   output.append(btn('Insert Stock திற',()=>open(()=>openPage('Insert & CRM'))));
  }
  if(a.kind==='gauge'){
   if(a.job)text(jobLabel(a.job));
   if(!a.rows.length)text('பொருந்தும் Gauge பதிவு இல்லை.');
   const cards=e('div');
   const stock=(id)=>model()?.gauges?.find(g=>g.id===id);
   for(const g of a.rows.slice(0,25)){
    const row=e('article',null,'erp-assist-record');
    row.append(e('strong',[g.name,g.serial&&'SR '+g.serial,g.type,g.status].filter(Boolean).join(' · ')));
    rows(row,[[g.receivedOn&&'IN '+g.receivedOn,g.lastOutOn&&'OUT '+g.lastOutOn].filter(Boolean).join(' · ')].filter(Boolean));
    if(!a.job)row.append(btn('Gauge Master திற',()=>{const live=stock(g.id);if(live)open(()=>openGauge({gauge:live}));}));
    cards.append(row);
   }
   output.append(cards);
   if(a.job)output.append(btn('Gauge Master திற',()=>open(()=>openGauge({jobId:a.job.id}))),
    btn('Gauge Sheet Preview',()=>{const m=model(),j=m?.workOrders?.find(x=>x.id===a.job.id);if(j)preview('Gauge Sheet Preview',printableGaugeJob(d,j,gaugeJobRegister(j,m)));}));
  }
  if(a.kind==='dc'){
   if(!a.rows.length)text('பொருந்தும் சேமித்த OUT DC கிடைக்கவில்லை.');
   for(const dc of a.rows.slice(0,20))output.append(btn([dc.id,dc.date,dc.companyName].filter(Boolean).join(' · '),()=>{
    const m=model(), saved=m?.challans?.find(x=>x.id===dc.id);
    if(saved)preview('OUT DC Preview',gaugeDcDocument(d,saved));
   }));
   if(a.rows.length>20)text('மேலும் துல்லியமாக தேட DC எண்ணைக் கொடுங்க.');
  }
  if(a.reports){
   const box=e('section');box.append(e('h3','Approved Daily Report · '+[a.date,a.shift&&'Shift '+a.shift,a.m].filter(Boolean).join(' · ')));
   for(const r of reportSummary(a)){
    const card=e('article',null,'erp-assist-record');card.append(e('strong',r.machine+(r.missing?' · Report இல்லை':'')));
    if(!r.missing)rows(card,[[r.jobs.join(' / '),'Target '+(r.targetKnown?Math.round(r.target):'—'),'Actual '+r.actual,'Good '+r.good,'Reject '+r.rejected,'Achievement '+(r.percent==null?'—':r.percent.toFixed(1)+'%')].join(' · '),r.operators.length?'Operator: '+r.operators.join(', '):'']);
    box.append(card);
   }
   if(!a.reports.length)box.append(e('p','இந்தத் தேர்வுக்கு Approved Report இல்லை.'));
   output.append(box,btn('Dashboard திற',()=>open(()=>openPage('Dashboard'))));
   if(a.reports.length)output.append(btn('Report Print Preview',()=>preview('Report Print Preview',box.cloneNode(true))));
  }
  if(a.runs){
   output.append(e('h3','இப்போது · Running Job'));
   if(!a.runs.length)text('உறுதிப்படுத்தப்பட்ட Running Job பதிவு இல்லை.');
   rows(output,a.runs.slice(0,25).map(r=>[r.machine,r.jobName,'Side '+val(r.side),r.liveRun.stale?'Update தேவை':'Running',r.remainingQty!=null?'Balance '+r.remainingQty:''].filter(Boolean).join(' · ')));
   output.append(btn('Auto Planning திற',()=>open(()=>openPage('Job Master','jobPlanningAnchor'))));
  }
 }
 const run=(voice=false)=>{const answer=answerERP(input.value,model(),{planning:planning?.(),context:lastResult});render(answer);lastResult=answer;lastAnswer=assistantSpeech(answer);read.disabled=copy.disabled=!lastAnswer;if(voice)speak(lastAnswer);};
 form.onsubmit=ev=>{ev.preventDefault();if(allowed())run();else clear();};
 root.ontoggle=()=>{if(root.open&&allowed())input.focus({preventScroll:true});};
 return {clear};
}
