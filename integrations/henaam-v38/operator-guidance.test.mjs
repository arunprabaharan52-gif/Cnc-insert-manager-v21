import assert from 'node:assert/strict';
import {test} from 'node:test';
import {amPmGuidance,correctionAction,lowOutputQuestion} from './owner-hosting/live/henaam-operator.mjs';

test('a known percentage below 90 prompts, including zero; 90 and unknown values do not',()=>{
  for(const value of [undefined,null,'',90,'90',100,NaN,Infinity,-1])assert.equal(lowOutputQuestion(value),'');
  assert.match(lowOutputQuestion(89.9),/89\.9/);
  assert.match(lowOutputQuestion('0'),/0\.0/);
});

test('the existing action field stores confirmed correction or next-shift instruction',()=>{
  const job={percent:'86.5',reason:'மெஷின் நின்றது',status:'NEXT_SHIFT',action:'கருவியைச் சரிபார்க்கவும்'};
  assert.equal(correctionAction(job),'அடுத்த ஷிப்டில் சரி செய்ய வேண்டும் · கருவியைச் சரிபார்க்கவும்');
  assert.throws(()=>correctionAction({...job,reason:''}),/காரணத்/);
  assert.throws(()=>correctionAction({...job,status:''}),/நிலை/);
  assert.throws(()=>correctionAction({...job,action:''}),/நடவடிக்கை/);
  assert.equal(correctionAction({...job,status:'UNRESOLVED',action:''}),'இன்னும் சரி செய்யப்படவில்லை');
  assert.throws(()=>correctionAction({...job,action:'X'.repeat(200)}),/200/);
  assert.equal(correctionAction({...job,percent:90,action:'existing note'}),'existing note');
});

test('AM/PM guide does not mark a normal overnight shift as wrong',()=>{
  assert.equal(amPmGuidance({elapsed:480,shift:'B',inPeriod:'PM',outPeriod:'AM'}),'');
  assert.match(amPmGuidance({elapsed:900,shift:'A',inPeriod:'PM',outPeriod:'PM'}),/AM தேர்வு/);
  assert.match(amPmGuidance({elapsed:780,shift:'A',inPeriod:'AM',outPeriod:'PM'}),/ஓவர்டைம்/);
});
