export const MACHINES=['CNC-1','CNC-2','CNC-3','CNC-4','CNC-5','VMC-1','VTL-1'];
const readableShift=s=>['A','B'].includes(s);
const formatMachine=m=>m==='ALL'?'All Machines':m.replace('-',' ');
const approvedMime=/^audio\/(webm|ogg|mp4)$/;
const limit=225000;
const textLimit=20000;
const safeId=/^[A-Za-z0-9_-]{1,180}$/;
export function inboxPaths(machine,shift){
 if(!readableShift(shift))return [];
 const list=['ALL/ALL','ALL/'+shift];
 if(MACHINES.includes(machine))list.push(machine+'/ALL',machine+'/'+shift);
 return list;
}
export function noticeMatchesContext(row,path,current){
 const machine=String(path||'').split('/')[0];
 if(machine==='ALL'||!row?.job)return true;
 if(!current?.batchId)return false;
 return row.job===current.batchId&&(!Number.isInteger(row.index)||!Number.isInteger(current.index)||row.index===current.index);
}
export function noticeScope({machine,shift,role,ownShift,batchId,index,jobName,side}){
 if(role==='admin'&&['ALL',...MACHINES].includes(machine)&&['ALL','A','B'].includes(shift))return {machine,shift};
 if(role==='operator'&&MACHINES.includes(machine)&&readableShift(ownShift)&&safeId.test(batchId||'')&&Number.isInteger(index)&&index>=0&&index<=3)
  return {machine,shift:ownShift==='A'?'B':'A',batchId,index,jobName:String(jobName||'').trim().slice(0,120),side:Number.isInteger(side)&&side>=1&&side<=10?side:index+1};
 throw Error('Select the Machine and Job before sending.');
}
const mimeOf=b=>String(b.type||'').split(';')[0].toLowerCase();
export async function submitShiftNotice({write,scope,uid,id,timestamp,text='',blob}){
 text=String(text).trim();
 if(text.length>textLimit)throw Error('Message is limited to '+textLimit+' characters.');
 if(!text&&!(blob?.size>0))throw Error('Record a voice note or type a message.');
 if(blob&&(!approvedMime.test(mimeOf(blob))||blob.size>limit||blob.size<1))throw Error('Voice note must be smaller than 220 KB. Record a shorter note.');
 const base='shiftMachineNotices/'+scope.machine+'/'+scope.shift;
 const metadata={text,hasVoice:!!blob,sender:uid,createdAt:timestamp,...(scope.batchId?{job:scope.batchId,index:scope.index,jobName:scope.jobName||'',side:scope.side}:{})};
 const updates={[base+'/inbox/'+id]:metadata};
 if(blob){
  const bytes=new Uint8Array(await blob.arrayBuffer());
  let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.slice(i,i+8192));
  updates[base+'/voice/'+id]={mime:mimeOf(blob),data:btoa(binary)};
 }
 await write(updates);
}
const element=(d,tag,text)=>{const e=d.createElement(tag);if(text)e.textContent=text;return e;};
const but=(d,text)=>{const b=element(d,'button',text);b.type='button';return b;};
function drop(d,label,options){const wrap=element(d,'label',label),s=element(d,'select');
 for(const [value,text] of options){const o=element(d,'option',text);o.value=value;s.append(o);}wrap.append(s);return [wrap,s];}
export function mountShiftComposer({host,role,scopeFor,write,uid,timestamp,makeId}){
 const d=host.ownerDocument,w=d.defaultView;
 const form=element(d,'div');form.className='shift-notice-composer';host.append(form);
 let machine,shift;
 if(role==='admin'){
  const m=drop(d,'Send to',[['','Select audience'],...['ALL',...MACHINES].map(x=>[x,formatMachine(x)])]);
  const s=drop(d,'Shift',[['ALL','Both shifts'],['A','Shift A'],['B','Shift B']]);machine=m[1];shift=s[1];form.append(m[0],s[0]);
 }
 const context=element(d,'p'), note=element(d,'textarea'), controls=element(d,'div'), feedback=element(d,'p');
 feedback.setAttribute('role','status');note.placeholder='செய்தி / note';note.setAttribute('aria-label','Shift notice text');note.maxLength=textLimit;note.rows=2;
 const record=but(d,'Record audio (max 40 sec)'),dictate=but(d,'தமிழ் Mic → Text'),clear=but(d,'Remove recording'),send=but(d,'Send notice');
 const player=element(d,'audio');player.controls=true;player.preload='none';player.hidden=clear.hidden=true;
 controls.className='actions';controls.append(record,dictate,clear,send);form.append(context,note,controls,player,feedback);
 let blob,url,recorder,timer,stream,heldScope,busy=false,cut=false,dictation,dictating=false,dictationRestart=0,dictationBase='';
 const Recognition=w.SpeechRecognition||w.webkitSpeechRecognition;if(!Recognition){dictate.disabled=true;dictate.textContent='Tamil text mic unavailable';}
 const getScope=()=>scopeFor(machine?.value,shift?.value);
 const label=s=>formatMachine(s.machine)+' · '+(s.shift==='ALL'?'Both shifts':'Shift '+s.shift);
 function scopeKey(s){return JSON.stringify(s);}
 function discard(){
  if(url)w.URL.revokeObjectURL(url);url=null;blob=null;heldScope=null;player.removeAttribute('src');player.hidden=clear.hidden=true;
 }
 function stopTracks(){stream?.getTracks().forEach(t=>t.stop());stream=null;clearTimeout(timer);}
 function sync(){
   let current;try{current=getScope();}catch{}
   context.textContent=current?'To: '+label(current):role==='admin'?'Select who should receive this.':'Select a Machine and Job.';
   if((blob||recorder?.state==='recording')&&(!current||scopeKey(current)!==heldScope)){
     if(recorder?.state==='recording'){cut=true;recorder.stop();}
     discard();feedback.textContent='Audience changed. Record again before sending.';
   }
   record.disabled=!current||busy;dictate.disabled=!Recognition||!current||busy;send.disabled=!current||busy||recorder?.state==='recording';
 }
 for(const select of [machine,shift])select?.addEventListener('change',sync);
 record.onclick=async()=>{
  if(recorder?.state==='recording'){recorder.stop();return;}
  if(!w.navigator.mediaDevices?.getUserMedia||!w.MediaRecorder){feedback.textContent='Mic unavailable. You can send a typed note.';return;}
  try{
   const startScope=scopeKey(getScope()); discard();record.disabled=true;
   stream=await w.navigator.mediaDevices.getUserMedia({audio:true});
   if(scopeKey(getScope())!==startScope){stopTracks();sync();return;}
   heldScope=startScope;cut=false;const chunks=[];
   const mime=['audio/webm;codecs=opus','audio/ogg;codecs=opus','audio/mp4'].find(x=>w.MediaRecorder.isTypeSupported(x));
   recorder=new w.MediaRecorder(stream,{...(mime?{mimeType:mime}:{}),audioBitsPerSecond:24000});
   recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
   recorder.onerror=()=>{cut=true;stopTracks();feedback.textContent='Recording failed. Type a note instead.';};
   recorder.onstop=()=>{
    stopTracks();record.textContent='Record audio (max 40 sec)';
    const clip=new w.Blob(chunks,{type:recorder.mimeType||chunks[0]?.type||''});
    if(!cut&&clip.size&&clip.size<=limit&&approvedMime.test(mimeOf(clip))){
      blob=clip;url=w.URL.createObjectURL(blob);player.src=url;player.hidden=clear.hidden=false;feedback.textContent='Ready to preview or send.';
    }else if(!cut){discard();feedback.textContent='Record a shorter clip, or type a note.';}
    sync();
   };
   recorder.start();record.textContent='Stop audio';feedback.textContent='Audio recording… max 40 sec';sync();
   timer=setTimeout(()=>{if(recorder?.state==='recording')recorder.stop();},40000);
  }catch(error){stopTracks();feedback.textContent='Microphone unavailable: '+(error?.message||'type a note');sync();}
 };
 const stopDictation=(message='Voice-to-text முடிந்தது. Text சரிபார்த்து Send notice அழுத்தவும்.')=>{
  dictating=false;w.clearTimeout(dictationRestart);dictationRestart=0;
  try{dictation?.stop?.();}catch{}
  dictate.textContent='தமிழ் Mic → Text · Start';
  feedback.textContent=message;
 };
 const startDictationSegment=()=>{
  if(!dictating||!Recognition)return;
  const r=new Recognition();dictation=r;r.lang='ta-IN';r.interimResults=true;r.continuous=true;r.maxAlternatives=1;
  let finalWords='';
  r.onstart=()=>{if(dictating){dictate.textContent='Mic OFF · End / Stop';feedback.textContent='தொடர்ந்து கேட்கிறது… இடைவெளி விட்டாலும் End / Stop அழுத்தும் வரை கேட்கும்.';}};
  r.onresult=event=>{
   let interim='';
   for(let i=event.resultIndex;i<event.results.length;i++){
    const words=(event.results[i][0]?.transcript||'').trim();if(!words)continue;
    if(event.results[i].isFinal)finalWords+=(finalWords?' ':'')+words;else interim+=(interim?' ':'')+words;
   }
   const candidate=[dictationBase,finalWords,interim].filter(Boolean).join(' ').trim();
   note.value=candidate.slice(0,textLimit);
   note.dispatchEvent(new w.Event('input',{bubbles:true}));
   if(candidate.length>=textLimit)stopDictation('20,000 எழுத்து limit முடிந்தது. இதை Send notice செய்து, அடுத்த பகுதியை புதிய notice-ஆக தொடங்குங்கள்.');
  };
  r.onerror=event=>{
   if(['not-allowed','service-not-allowed','audio-capture'].includes(event.error)){
    dictating=false;dictate.textContent='தமிழ் Mic → Text · Start';feedback.textContent='Microphone permission தேவை. Browser Settings-ல் Mic Allow செய்யவும்.';
   }
  };
  r.onend=()=>{
   if(!dictating){dictate.textContent='தமிழ் Mic → Text · Start';return;}
   dictationBase=note.value.trim();feedback.textContent='சிறிய இடைவெளி… Mic மீண்டும் இணைகிறது.';
   dictationRestart=w.setTimeout(startDictationSegment,650);
  };
  try{r.start();}catch{dictationRestart=w.setTimeout(startDictationSegment,650);}
 };
 dictate.textContent='தமிழ் Mic → Text · Start';
 dictate.onclick=()=>{
  if(!Recognition)return;
  if(dictating){stopDictation();return;}
  try{getScope();}catch(error){feedback.textContent=error?.message||'Select a Machine and Job.';return;}
  dictation?.abort?.();dictationBase=note.value.trim();dictating=true;startDictationSegment();
 };
 clear.onclick=()=>{discard();sync();feedback.textContent='Recording removed.';};
 send.onclick=async()=>{
   if(busy||recorder?.state==='recording')return;
   try{
     const scope=getScope();
     if(blob&&scopeKey(scope)!==heldScope)throw Error('Audience changed. Record again before sending.');
     if(role==='admin'&&scope.machine==='ALL'&&!w.confirm('Send this notice to '+label(scope)+'?'))return;
     const body=note.value,clip=blob;busy=true;sync();feedback.textContent='Sending to '+label(scope)+'…';
     await submitShiftNotice({write,uid,id:makeId(),scope,timestamp,text:body,blob:clip});
     if(note.value===body)note.value='';discard();feedback.textContent='Sent · '+label(scope);
   }catch(error){feedback.textContent='Not sent: '+(error?.message||'try again');}
   finally{busy=false;sync();}
 };
 w?.addEventListener('pagehide',()=>{cut=true;dictating=false;w.clearTimeout(dictationRestart);dictation?.abort?.();if(recorder?.state==='recording')recorder.stop();stopTracks();discard();},{once:true});
 sync();return sync;
}
export function mountShiftInbox({host,shift,subscribe,fetchVoice}){
 const d=host.ownerDocument,w=d.defaultView, cache=new Map();let cancels=[],epoch=0,current=null,urls=[];
 const title=host.querySelector('summary'),body=element(d,'div');body.setAttribute('aria-live','polite');host.append(body);
 const seenKey=row=>'sru-shift-notice:'+shift+':'+row.path+':'+row.id;
 const isSeen=row=>{try{return w.localStorage.getItem(seenKey(row))==='1';}catch{return false;}};
 const markSeen=row=>{try{w.localStorage.setItem(seenKey(row),'1');}catch{}row.card?.classList.remove('is-new');};
 const speak=(row,button)=>{markSeen(row);if(!row.text||!w.speechSynthesis||!w.SpeechSynthesisUtterance){button.textContent='Text voice unavailable';return;}w.speechSynthesis.cancel();const u=new w.SpeechSynthesisUtterance(row.text);u.lang='ta-IN';u.rate=.92;w.speechSynthesis.speak(u);};
 function cleanup(){for(const u of urls)w.URL.revokeObjectURL(u);urls=[];}
 function draw(token){
  if(token!==epoch)return;cleanup();body.replaceChildren();
  const entries=[...cache].flatMap(([path,rows])=>Object.entries(rows||{}).map(([id,row])=>({path,id,...row})))
    .filter(row=>noticeMatchesContext(row,row.path,current))
    .sort((a,b)=>Number(b.createdAt)-Number(a.createdAt)).slice(0,10);
  const fresh=entries.filter(row=>!isSeen(row)).length;
  const context=current?.machine?[formatMachine(current.machine),current.jobName,current.side&&'Side '+current.side].filter(Boolean).join(' · '):'';
  title.textContent=(fresh?'NEW '+fresh+' · ':'')+'Shift Notices'+(context?' · '+context:'')+' ('+entries.length+')';
  if(fresh)host.open=true;
  if(!entries.length)body.append(element(d,'p','No messages for this machine / shift.'));
  for(const row of entries){
    const card=element(d,'article');card.className='shift-notice-card';
    row.card=card;if(!isSeen(row))card.classList.add('is-new');
    const [m,s]=row.path.split('/');
    card.append(element(d,'strong',formatMachine(m)+' · '+(s==='ALL'?'Both shifts':'Shift '+s)));
    if(row.jobName||row.side)card.append(element(d,'b',[row.jobName,row.side&&'Side '+row.side].filter(Boolean).join(' · ')));
    if(Number.isSafeInteger(row.createdAt)&&row.createdAt>0)card.append(element(d,'small',new Date(row.createdAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'})));
    if(row.text){card.append(element(d,'p',row.text));const read=but(d,'🔊 Text-ஐ தமிழில் கேள்');read.onclick=()=>speak(row,read);card.append(read);}
    if(row.hasVoice){
      const button=but(d,'▶ Voice message கேள்');card.append(button);
      button.onclick=async()=>{
        button.disabled=true;markSeen(row);
        try{
          const a=await fetchVoice('shiftMachineNotices/'+row.path+'/voice/'+row.id);
          if(token!==epoch||!card.isConnected)return;
          if(!a||!approvedMime.test(a.mime)||typeof a.data!=='string'||a.data.length>300000)throw Error('Voice unavailable.');
          const url=w.URL.createObjectURL(new w.Blob([Uint8Array.from(atob(a.data),x=>x.charCodeAt(0))],{type:a.mime}));
          urls.push(url);const player=element(d,'audio');player.controls=true;player.preload='metadata';player.src=url;
          button.replaceWith(player);void player.play().catch(()=>{});
        }catch{button.textContent='Voice unavailable · Retry';button.disabled=false;}
      };
    }
    const done=but(d,isSeen(row)?'Read':'Mark as read');done.onclick=()=>{markSeen(row);done.textContent='Read';draw(token);};card.append(done);
    body.append(card);
  }
 }
 const select=value=>{
  const next=typeof value==='string'?{machine:value}:value&&typeof value==='object'?value:null;
  const key=JSON.stringify(next&&{machine:next.machine||'',batchId:next.batchId||'',index:Number.isInteger(next.index)?next.index:null,side:next.side||null});
  const prior=JSON.stringify(current&&{machine:current.machine||'',batchId:current.batchId||'',index:Number.isInteger(current.index)?current.index:null,side:current.side||null});
  if(key===prior)return;current=next;
  const token=++epoch;cancels.forEach(close=>close?.());cancels=[];cache.clear();draw(token);
  for(const path of inboxPaths(next?.machine,shift))cancels.push(subscribe('shiftMachineNotices/'+path+'/inbox',value=>{if(token===epoch){cache.set(path,value);draw(token);}},()=>{if(token===epoch&&!cache.size)body.textContent='Notices unavailable. Refresh later.';}));
 };
 w?.addEventListener('pagehide',()=>{++epoch;cancels.forEach(close=>close?.());cleanup();},{once:true});
 return select;
}
