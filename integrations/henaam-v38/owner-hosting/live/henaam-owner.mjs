const mode=document.documentElement.dataset.henaamMode;
const status=document.getElementById('status');
const login=document.getElementById('login');
const work=document.getElementById('work');
const content=document.getElementById('content');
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
function table(headers,items){
  if(!items.length)return el('p','பொருந்தும் பதிவு இல்லை.');
  const box=el('div',null,'scroll'),t=el('table'),head=el('thead'),tr=el('tr'),body=el('tbody');
  for(const label of headers){const th=el('th',label);th.scope='col';tr.append(th);}
  head.append(tr);
  for(const item of items){const row=el('tr');for(const value of item)row.append(el('td',value));body.append(row);}
  t.append(head,body);box.append(t);return box;
}
function section(label,child){
  const wrapper=el('section');wrapper.append(el('h2',label),child);return wrapper;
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
function ownerSections(data) {
  const out=[];
  if(data.targets) {
    const cards=el('div',null,'grid');
    for(const [label,row] of [['இன்று',data.targets.daily],['இந்த வாரம்',data.targets.weekly],['இந்த மாதம்',data.targets.monthly]]){
      const card=el('article');card.append(el('h3',label),
        el('p','இலக்கு '+fmt(row?.target,'₹')),el('p','சாதித்தது '+fmt(row?.achieved,'₹')),
        el('p','மீதம் '+fmt(row?.balance,'₹')),el('p','சாதனை '+fmt(row?.percentage)+(row?.percentage==null?'':'%')),
        ...(row?.pieces!=null?[el('p','உற்பத்தி '+fmt(row.pieces)+' பீஸ்')]:[]));
      if(row?.from)card.append(el('small',row.from+' முதல் '+row.to+' · இலக்கு பதிவு செய்யப்பட்ட நாட்கள் '+row.plannedDays));
      cards.append(card);
    }
    out.push(section(labels.targets,cards));
    out.push(section('இப்போது ஓடும் ஜாப்',table(['மெஷின்','ஜாப்','Side','இன்றைய இலக்கு (பீஸ்)','சாதனை %'],
      data.targets.machines.map(row=>[row.machine,row.running||(row.state==='CHECK'?'நிலை உறுதிசெய்ய வேண்டும்':'Running பதிவு இல்லை'),
        row.side??'—',fmt(row.target),fmt(row.percentage)]))));
  }
  if(data.reports){
    const withOperator=data.operators!==undefined;
    const headers=['மெஷின்','ஷிப்ட்','ஜாப்','இலக்கு','மொத்தம்','நல்லது','ரிஜெக்ட்','சாதனை %'];
    out.push(section(labels.reports,table(withOperator?['ஆபரேட்டர்',...headers]:headers,data.reports.map(row=>[
      ...(withOperator?[row.operator]:[]),row.machine,row.shift,row.job,fmt(row.target),fmt(row.actual),fmt(row.good),fmt(row.rejected),fmt(row.percentage)
    ]))));
  }
  if(data.inserts){
    const box=el('div'),cards=el('div',null,'grid');
    for(const [key,label] of [['opening','தொடக்க இருப்பு'],['used','இன்று பயன்படுத்தியது'],['remaining','மீதம்']]){
      const card=el('article');card.append(el('strong',label),el('p',fmt(data.inserts.amounts[key].quantity)+' பீஸ் · '+fmt(data.inserts.amounts[key].value,'₹')));cards.append(card);
    }
    box.append(cards,el('p','இன்று எடுத்தது '+fmt(data.inserts.taken)+' இன்சர்ட் · தற்போது ஓடுவது '+fmt(data.inserts.running)+' இன்சர்ட் · இன்று முடிந்த எட்ஜ்கள் '+fmt(data.inserts.completedEdges)));
    for(const item of data.inserts.list){
      const group=el('details');group.append(el('summary',[item.name,item.sku,fmt(item.remaining)+' பீஸ்',item.stockState].filter(Boolean).join(' · ')));
      group.append(el('p','இன்று எடுத்தது '+fmt(item.todayTaken)+' · இன்று பயன்படுத்தியது '+fmt(item.todayUsed)+' பீஸ்'));
      group.append(el('p','சாம்பல் · பயன்படுத்தவில்லை | பச்சை · ஓடுகிறது | சிவப்பு · முடிந்தது'));
      for(const issue of item.issues){
        const card=el('article');card.append(el('strong',[issue.date,issue.machine,issue.status].join(' · ')),
          el('p','முடிந்த எட்ஜ்களின் பதிவான மொத்தம் '+fmt(issue.pieces)+' பீஸ்'));
        const edgeList=el('ul',null,'edges');
        for(const edge of issue.edges){
          const edgeEl=el('li','E'+edge.edge+' · '+stateLabel[edge.state]+(edge.pieces==null?'':' · '+fmt(edge.pieces)+' பீஸ்'));
          edgeEl.dataset.state=edge.state;
          if(edge.start!=null)edgeEl.append(el('div','கவுண்டர் '+fmt(edge.start)+(edge.end==null?'':' → '+fmt(edge.end))));
          edgeList.append(edgeEl);
        }
        card.append(edgeList);group.append(card);
      }
      box.append(group);
    }
    out.push(section(labels.inserts,box));
  }
  if(data.operators){
    const box=el('div');
    box.append(table(['ஆபரேட்டர்','ஷிப்ட்','இன்று %','A %','B %'],
      data.operators.map(row=>[row.name,row.shift,fmt(row.percentage),fmt(row.A),fmt(row.B)])));
    const history=el('details'),picker=el('select'),output=el('div');
    const heading=el('summary','ஆபரேட்டர் வாரியாக முந்தைய ரிப்போர்ட்');
    picker.setAttribute('aria-label','ஆபரேட்டரைத் தேர்வு செய்யுங்கள்');
    const none=el('option','ஆபரேட்டரைத் தேர்வு செய்யுங்கள்');none.value='';picker.append(none);
    for(const person of data.operators.filter(row=>row.historyAvailable)){
      const option=el('option',person.name+' · '+person.code);option.value=person.code;picker.append(option);
    }
    output.setAttribute('aria-live','polite');
    let request=0;
    picker.addEventListener('change',async()=>{
      const current=++request;
      if(!picker.value){output.replaceChildren();return;}
      output.textContent='முந்தைய ரிப்போர்ட்டைப் பெறுகிறது…';
      try{
        const {history:record}=await api('henaamOwnerView',{operatorCode:picker.value});
        if(current!==request)return;
        output.replaceChildren(el('p',record.name+' · '+record.from+' முதல் '+record.to+
          ' · இந்த வாரம் '+fmt(record.week)+'% · இந்த மாதம் '+fmt(record.month)+'%'),
          table(['தேதி','ஷிப்ட்','மெஷின்','ஜாப்','இலக்கு','நல்ல பீஸ்','ரிஜெக்ட்','சாதனை %'],
            record.reports.map(row=>[row.date,row.shift,row.machine,row.job,fmt(row.target),fmt(row.good),fmt(row.rejected),fmt(row.percentage)])));
      }catch(error){if(current===request)output.textContent=error.message;}
    });
    history.append(heading,picker,output);box.append(history);out.push(section(labels.operators,box));
  }
  if(data.history){
    const box=el('div'),search=el('input'),results=el('div');
    search.type='search';search.placeholder='ஜாப், PO, Drawing No. தேடுங்கள்';search.setAttribute('aria-label','Job History தேடல்');
    const update=()=>{const q=search.value.trim().toLowerCase();results.replaceChildren(table(['தேதி','மெஷின்','ஜாப்','PO','Drawing','நல்ல பீஸ்','ரிஜெக்ட்'],
      data.history.filter(row=>[row.name,row.po,row.drawing,row.part].some(x=>x.toLowerCase().includes(q)))
        .map(row=>[row.date,row.machine,row.name,row.po,row.drawing,fmt(row.good),fmt(row.rejected)])));};
    search.addEventListener('input',update);update();box.append(search,results);
    const optional=el('details');optional.append(el('summary',labels.history+' பார்க்க'),box);out.push(optional);
  }
  return out;
}

async function refresh(){
  const current=++sequence;
  if(!auth.currentUser)return;
  if(mode==='general'){
    content.replaceChildren(assistant('henaamGeneral','ஹேனாம் AI','கடிதம், ஸ்கிரிப்ட் அல்லது கோடிங் கேள்வி எழுதுங்கள்'));
    notice('பொதுப் பயன்பாட்டு தமிழ் AI');return;
  }
  notice('பதிவுகளைப் பெறுகிறது…');
  try{
    if(mode==='owner'){
      const {data}=await api('henaamOwnerView');
      if(sequence!==current)return;
      const rendered=new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'}).format(new Date(data.asOf));
      const panels=ownerSections(data);
      const help=el('details');
      help.append(el('summary','ஹேனாமிடம் கேளுங்கள்'),
        assistant('henaamOwnerView','தமிழ் உதவியாளர்','இன்றைய CNC2 உற்பத்தி எவ்வளவு?'));
      content.replaceChildren(button('புதுப்பி',refresh),...panels.slice(0,data.targets?2:1),help,...panels.slice(data.targets?2:1));
      notice('ERP தேதி '+data.date+' · புதுப்பிப்பு '+rendered+' IST');return;
    }
    const {grants}=await api('henaamOwnerAccess',{action:'list'});
    if(sequence!==current)return;
    renderAdmin(grants);notice('');
  }catch(error){if(current===sequence){content.replaceChildren();notice(error.message);}}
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
  notice('SRU ERP V38 Firebase அமைப்பு தேவை.');
}else{
  const app=firebase.apps.length?firebase.app():firebase.initializeApp(config);
  auth=app.auth();
  login.addEventListener('submit',async event=>{
    event.preventDefault();const data=new FormData(login);
    try{await auth.signInWithEmailAndPassword(String(data.get('email')).trim(),String(data.get('password')));login.reset();}
    catch{notice('உள்நுழைய முடியவில்லை. SRU V38 கணக்கைச் சரிபார்க்கவும்.');}
  });
  document.getElementById('signout').onclick=()=>auth.signOut();
  auth.onAuthStateChanged(async user=>{
    ++sequence;login.hidden=Boolean(user);work.hidden=!user;content.replaceChildren();
    if(!user){notice('SRU V38 கணக்கில் உள்நுழையுங்கள்.');return;}
    if(mode==='owner'&&!user.emailVerified){
      notice('ஓனர் மின்னஞ்சலை உறுதிசெய்ய வேண்டும்.');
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
