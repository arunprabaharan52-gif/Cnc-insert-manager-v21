const greeting='என்ன வேண்டும் சொல்லுங்கள், செய்கிறேன்.';
const wake=/^(?:(?:hello|hi|ஹலோ|ஹெல்லோ|வணக்கம்)\s+)?(?:henaam|henam|ஹேனாம்|ஹேனம்)[\s,!.?।]*$/iu;
export function isHenaamGreeting(text){return wake.test(text.trim());}
export function mountOwnerVoice(host,ask,{logo}={}){
  const doc=host.ownerDocument,win=doc.defaultView;
  const Recognition=win.SpeechRecognition||win.webkitSpeechRecognition;
  const row=doc.createElement('div'),brand=doc.createElement(logo?'img':'strong'),mic=doc.createElement('button');
  const status=doc.createElement('p'),typed=doc.createElement('details'),summary=doc.createElement('summary');
  const form=doc.createElement('form'),input=doc.createElement('input'),send=doc.createElement('button');
  let recording=null,busy=false,generation=0;
  row.className='owner-voice-row';
  if(logo){brand.src=logo;brand.alt='HENAAM AI';brand.width=112;}
  else brand.textContent='HENAAM AI';
  mic.type='button';mic.textContent='🎙 பேசுங்கள்';mic.setAttribute('aria-pressed','false');
  summary.textContent='எழுதிக் கேள்';typed.className='owner-voice-text';
  input.placeholder='எந்த மெஷினில் எந்த ஜாப் ஓடுகிறது?';input.setAttribute('aria-label','ஹேனாமிடம் கேளுங்கள்');
  input.required=true;input.maxLength=1000;
  send.textContent='கேள்';form.append(input,send);typed.append(summary,form);
  status.hidden=true;status.setAttribute('role','status');status.className='owner-voice-status';
  row.append(brand,mic,typed);host.replaceChildren(row,status);
  const message=text=>{status.textContent=text;status.hidden=!text;};
  function speak(text,after){
    const synth=win.speechSynthesis,voice=synth?.getVoices().find(item=>/^ta(?:[-_]|$)/i.test(item.lang));
    if(!voice||!win.SpeechSynthesisUtterance)return false;
    const utterance=new win.SpeechSynthesisUtterance(text);
    utterance.voice=voice;utterance.lang=voice.lang;
    if(after)utterance.onend=after;
    synth.cancel();synth.speak(utterance);return true;
  }
  async function submit(question,spoken){
    if(!question||busy)return;
    const turn=++generation;
    if(isHenaamGreeting(question)){
      message(greeting);
      if(spoken)speak(greeting,()=>{if(turn===generation&&host.contains(row)&&!recording)listen();});
      return;
    }
    busy=true;
    message('பதில் வருகிறது…');
    try{
      const answer=await ask(question);
      if(turn!==generation||!host.contains(row))return;
      message(answer);if(spoken)speak(answer);
    }catch(error){if(host.contains(row))message(error.message);}
    finally{busy=false;}
  }
  function listen(){
    if(busy)return;
    if(!Recognition){typed.open=true;input.focus();message('இந்த உலாவியில் மைக் வசதி கிடைக்கவில்லை. எழுதிக் கேட்கலாம்.');return;}
    const session=new Recognition();
    recording=session;session.lang='ta-IN';session.continuous=false;
    let transcript='';
    mic.textContent='■ நிறுத்து';mic.setAttribute('aria-pressed','true');message('');
    session.onresult=event=>{transcript=event.results[0][0].transcript.trim().slice(0,1000);};
    session.onerror=()=>{if(host.contains(row))message('மைக் பதில் கிடைக்கவில்லை. மீண்டும் முயற்சி செய்யுங்கள்.');};
    session.onend=()=>{
      if(recording===session)recording=null;
      mic.textContent='🎙 பேசுங்கள்';mic.setAttribute('aria-pressed','false');
      if(transcript&&host.contains(row))submit(transcript,true);
    };
    try{session.start();}
    catch{recording=null;mic.textContent='🎙 பேசுங்கள்';mic.setAttribute('aria-pressed','false');message('மைக் திறக்கவில்லை.');}
  }
  mic.onclick=()=>{if(recording)recording.stop();else listen();};
  form.onsubmit=event=>{event.preventDefault();submit(input.value.trim(),false);};
}
