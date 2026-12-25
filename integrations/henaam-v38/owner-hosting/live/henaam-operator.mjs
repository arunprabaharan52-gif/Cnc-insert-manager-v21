export const correctionLabels=Object.freeze({
  RESOLVED:'சரி செய்யப்பட்டது',
  UNRESOLVED:'இன்னும் சரி செய்யப்படவில்லை',
  NEXT_SHIFT:'அடுத்த ஷிப்டில் சரி செய்ய வேண்டும்'
});

export function lowOutputQuestion(value) {
  if(typeof value!=='string'&&typeof value!=='number'||String(value).trim()==='')return '';
  const percent=Number(value);
  return Number.isFinite(percent)&&percent>=0&&percent<90
    ?'இந்த ஜாப் '+percent.toFixed(1)+' சதவீதம். 90 சதவீதத்துக்குக் கீழே வந்த காரணம் என்ன? காரணத்தைச் சொல்லுங்கள். சரி செய்தீர்களா, அல்லது அடுத்த ஷிப்டில் தொடர வேண்டுமா?':'';
}

export function correctionAction({percent,reason,status,action}) {
  if(!lowOutputQuestion(percent))return action;
  if(!reason.trim())throw Error('90%க்குக் கீழே வந்த ஜாப்புக்கு காரணத்தைப் பதிவு செய்யுங்கள்.');
  if(!Object.hasOwn(correctionLabels,status))throw Error('சரி செய்த நிலையைத் தேர்வு செய்யுங்கள்.');
  if(status!=='UNRESOLVED'&&!action.trim())throw Error('செய்த நடவடிக்கை அல்லது அடுத்த ஷிப்ட் செய்ய வேண்டிய வேலையைச் சொல்லுங்கள்.');
  const value=[correctionLabels[status],action.trim()].filter(Boolean).join(' · ');
  if(value.length>200)throw Error('நிலையும் நடவடிக்கையும் சேர்த்து 200 எழுத்துக்குள் இருக்க வேண்டும்.');
  return value;
}

export function amPmGuidance({elapsed,shift,inPeriod,outPeriod}) {
  if(!Number.isFinite(elapsed)||elapsed<=12*60)return '';
  const base='பதிவு செய்த வேலை நேரம் 12 மணியைத் தாண்டுகிறது. In மற்றும் Out AM, PM தேர்வுகளைச் சரிபாருங்கள்.';
  if(shift==='A'&&inPeriod==='PM')return base+' காலையில் தொடங்கியிருந்தால் In Time-க்கு AM தேர்வு செய்யுங்கள்.';
  if(shift==='B'&&inPeriod==='AM'&&outPeriod==='PM')return base+' இரவில் தொடங்கியிருந்தால் In Time-க்கு PM தேர்வு செய்யுங்கள்.';
  return base+' ஓவர்டைம் சரியாக இருந்தால், பதிவு செய்த நேரத்தை வைத்துக்கொள்ளுங்கள்.';
}

export function speakGuidance(doc,message){
  const win=doc.defaultView,synth=win?.speechSynthesis;
  if(!message||!synth||!win.SpeechSynthesisUtterance)return false;
  const voice=synth.getVoices().find(item=>item.lang.toLowerCase().startsWith('ta'));
  if(!voice)return false;
  const utterance=new win.SpeechSynthesisUtterance(message);
  utterance.lang=voice.lang;utterance.voice=voice;utterance.rate=.9;
  synth.cancel();synth.speak(utterance);return true;
}
