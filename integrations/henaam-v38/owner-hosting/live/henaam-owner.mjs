import {mountOwnerVoice} from './henaam-owner-voice.mjs';
import {dashboardPanels,jobHistoryPanel} from './henaam-owner-b38.mjs';
const mode=document.documentElement.dataset.henaamMode;
const status=document.getElementById('status');
const login=document.getElementById('login');
const work=document.getElementById('work');
const content=document.getElementById('content');
const ownerAssistant=document.getElementById('owner-assistant');
const config=globalThis.FIREBASE_CONFIG;
const base='https://asia-southeast1-sru-erp-v38.cloudfunctions.net/';
const labels={targets:'தினசரி / மாத இலக்கு',reports:'Daily Report',inserts:'இன்சர்ட் விவரம்',operators:'ஆபரேட்டர் சதவீதம்',history:'Job History'};
const pageUrl=new URL('owner.html',location.href);
const stateLabel={Running:'ஓடுகிறது',Completed:'முடிந்தது',Unused:'பயன்படுத்தவில்லை'};
const fmt=(value,unit='')=>Number.isFinite(value)?unit+new Intl.NumberFormat('en-IN',{maximumFractionDigits:1}).format(value):'பதிவு இல்லை';
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
const notice=text=>{status.textContent=text;};
let auth;
let sequence=0;

async function api(endpoint,body={}){
  const current=auth.currentUser;
  if(!current)throw Error('உள்நுழையுங்கள்.');
  const token=await current.getIdToken();
  const response=await fetch(base+endpoint,{method:'POST',cache:'no-store',
    headers:{'content-type':'application/json',authorization:'Bearer '+token},body:JSON.stringify(body)});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw Error(data.error||'V38 சேவையிலிருந்து பதில் கிடைக்கவில்லை.');
  if(auth.currentUser?.uid!==current.uid)throw Error('உள்நுழைவு மாறிவிட்டது.');
  return data;
}
function button(text,handler) {
  const node=el('button',text);node.type='button';node.addEventListener('click',handler);return node;
}
function assistant(endpoint,label,placeholder) {
  const wrap=el('section'),form=el('form'),field=el('input'),labelEl=el('label','தமிழில் கேளுங்கள்'),
    submit=el('button','கேள்'),reply=el('p',null,'answer'),read=button('🔊 பதிலைக் கேள்',()=>{
      if(!window.speechSynthesis||!window.SpeechSynthesisUtterance)return;
      const voice=window.speechSynthesis.getVoices().find(x=>x.lang.toLowerCase().startsWith('ta'));
      if(!voice){notice('இந்தப் போனில் தமிழ் குரல் கிடைக்கவில்லை. பதில் திரையில் உள்ளது.');return;}
      const message=new SpeechSynthesisUtterance(reply.textContent);message.voice=voice;message.lang='ta-IN';
      window.speechSynthesis.cancel();window.speechSynthesis.speak(message);
    });
  field.required=true;field.maxLength=1000;field.placeholder=placeholder;
  read.hidden=true;reply.setAttribute('aria-live','polite');labelEl.append(field);
  form.append(labelEl,submit);
  const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition;
  if(Recognition){
    let recording=null;
    const mic=button('🎙️ தமிழில் கேள்',()=>{
      if(recording){recording.stop();return;}
      const session=new Recognition();recording=session;session.lang='ta-IN';
      mic.textContent='■ பேசி முடித்தேன்';
      session.onresult=event=>{
        field.value=event.results[0][0].transcript.slice(0,1000);
        form.requestSubmit();
      };
      session.onerror=()=>{notice('மைக் கிடைக்கவில்லை. கேள்வியை எழுதலாம்.');};
      session.onend=()=>{recording=null;mic.textContent='🎙️ தமிழில் கேள்';};
      try{session.start();}catch{recording=null;mic.textContent='🎙️ தமிழில் கேள்';}
    });
    form.append(mic);
  }
  form.append(reply,read);wrap.append(el('h2',label),form);
  form.addEventListener('submit',async event=>{
    event.preventDefault();if(submit.disabled||!field.value.trim())return;
    submit.disabled=true;read.hidden=true;reply.textContent='பதில் தயாராகிறது…';
    try{const result=await api(endpoint,{question:field.value.trim()});reply.textContent=result.answer;read.hidden=false;}
    catch(error){reply.textContent=error.message;}
    finally{submit.disabled=false;}
  });
  return wrap;
}
let ownerTab='Dashboard';
function renderOwner(data) {
  if(data.history===undefined)ownerTab='Dashboard';
  const nav=el('nav',undefined,'owner-nav'), body=el('div',undefined,'fd-home');
  if(!ownerAssistant.firstElementChild)
    mountOwnerVoice(ownerAssistant,async question=>(await api('henaamOwnerView',{question})).answer);
  ownerAssistant.hidden=false;
  const tabs=[];
  const draw=()=>{
    const showHistory=ownerTab==='Job History';
    for(const link of tabs){
      if(link.textContent===ownerTab)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');
    }
    body.replaceChildren(...(showHistory?[jobHistoryPanel(data.history,body=>api('henaamOwnerView',body))]:dashboardPanels(data)));
  };
  for(const name of ['Dashboard',...(data.history===undefined?[]:['Job History'])]){
    const link=el('a',name);link.href=name==='Dashboard'?'#dashboard':'#job-history';
    link.addEventListener('click',event=>{event.preventDefault();ownerTab=name;draw();});
    tabs.push(link);nav.append(link);
  }
  const actions=el('div',undefined,'owner-actions');
  actions.append(nav,button('Refresh',refresh));
  draw();
  content.replaceChildren(actions,body);
}

async function refresh(){
  const current=++sequence;
  if(!auth.currentUser)return;
  if(mode==='general'){
    content.replaceChildren(assistant('henaamGeneral','ஹேனாம் AI','கடிதம், ஸ்கிரிப்ட் அல்லது கோடிங் கேள்வி எழுதுங்கள்'));
    notice('பொதுப் பயன்பாட்டு தமிழ் AI');return;
  }
  notice('Loading ERP reports…');
  try{
    if(mode==='owner'){
      const {data}=await api('henaamOwnerView');
      if(sequence!==current)return;
      const rendered=new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'}).format(new Date(data.asOf));
      renderOwner(data);
      notice('ERP date '+data.date+' · Updated '+rendered+' IST');return;
    }
    const {grants}=await api('henaamOwnerAccess',{action:'list'});
    if(sequence!==current)return;
    renderAdmin(grants);notice('');
  }catch(error){if(current===sequence){content.replaceChildren();
    if(ownerAssistant){ownerAssistant.replaceChildren();ownerAssistant.hidden=true;}
    notice(error.message);}}
}

function renderAdmin(grants){
  const form=el('form'),email=el('input'),caption=el('label','ஓனரின் தனி Firebase மின்னஞ்சல்');
  email.type='email';email.required=true;caption.append(email);form.append(caption);
  const checkboxes=new Map();
  for(const [scope,label] of Object.entries(labels)){
    const item=el('label',label,'choice'),field=el('input');field.type='checkbox';field.checked=true;item.prepend(field);form.append(item);checkboxes.set(scope,field);
  }
  const save=el('button','அனுமதி சேமி');form.append(save);
  form.addEventListener('submit',async event=>{
    event.preventDefault();save.disabled=true;
    try{
      await api('henaamOwnerAccess',{action:'grant',email:email.value,scopes:[...checkboxes].filter(([,field])=>field.checked).map(([key])=>key)});
      await refresh();
    }catch(error){notice(error.message);}finally{save.disabled=false;}
  });
  const contacts=el('div');
  for(const grant of grants){
    const item=el('article');
    item.append(el('strong',grant.email),el('p',grant.enabled?grant.scopes.map(key=>labels[key]).filter(Boolean).join(' · '):'அணுகல் நீக்கப்பட்டது'));
    item.append(button('திருத்து',()=>{
      email.value=grant.email;
      for(const [key,field] of checkboxes)field.checked=grant.scopes.includes(key);
      email.focus();
    }));
    if(grant.enabled)item.append(button('அணுகலை நீக்கு',async event=>{
      const control=event.currentTarget;
      if(!window.confirm(grant.email+' ஓனர் அணுகலை நீக்கவா?'))return;
      control.disabled=true;
      try{await api('henaamOwnerAccess',{action:'revoke',email:grant.email});await refresh();}
      catch(error){notice(error.message);control.disabled=false;}
    }));
    contacts.append(item);
  }
  const link=el('a','ஓனர் லிங்கைத் திற');link.href=pageUrl.href;link.target='_blank';link.rel='noopener';
  content.replaceChildren(link,button('ஓனர் லிங்கை Copy செய்',async()=>{
    try{await navigator.clipboard.writeText(pageUrl.href);notice('ஓனர் லிங்க் Copy செய்யப்பட்டது.');}
    catch{notice(pageUrl.href);}
  }),form,contacts);
}

if(config?.projectId!=='sru-erp-v38'||!globalThis.firebase){
  notice('SRU ERP V38 Firebase configuration is required.');
}else{
  const app=firebase.apps.length?firebase.app():firebase.initializeApp(config);
  auth=app.auth();
  login.addEventListener('submit',async event=>{
    event.preventDefault();const data=new FormData(login);
    try{await auth.signInWithEmailAndPassword(String(data.get('email')).trim(),String(data.get('password')));login.reset();}
    catch{notice('Unable to sign in. Check your SRU V38 credentials.');}
  });
  document.getElementById('signout').onclick=()=>auth.signOut();
  auth.onAuthStateChanged(async user=>{
    ++sequence;login.hidden=Boolean(user);work.hidden=!user;content.replaceChildren();
    if(ownerAssistant){ownerAssistant.replaceChildren();ownerAssistant.hidden=true;}
    if(!user){notice('Sign in with your SRU V38 owner account.');return;}
    if(mode==='owner'&&!user.emailVerified){
      notice('Verify your owner email address.');
      content.append(button('உறுதிப்படுத்தும் மின்னஞ்சலை அனுப்பு',async event=>{
        event.currentTarget.disabled=true;
        try{await user.sendEmailVerification();notice('மின்னஞ்சல் அனுப்பப்பட்டது. உறுதிசெய்த பிறகு இந்தப் பக்கத்தை மீண்டும் திறக்கவும்.');}
        catch{notice('மின்னஞ்சல் அனுப்ப முடியவில்லை. பின்னர் முயற்சி செய்யுங்கள்.');}
      }),button('உறுதிசெய்தேன்',async()=>{
        await user.reload();await user.getIdToken(true);
        if(user.emailVerified)await refresh();else notice('மின்னஞ்சல் இன்னும் உறுதிசெய்யப்படவில்லை.');
      }));
      return;
    }
    await refresh();
  });
}
