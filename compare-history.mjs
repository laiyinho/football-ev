import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import {predict} from './model.mjs';
import {saveJson} from './hkjc.mjs';

const metric=()=>({count:0,logLoss:0,brier:0,outcomeHits:0,scoreHits:0,reliability:Array.from({length:10},()=>({count:0,predictedSum:0,hits:0}))});
function add(m,p,actual){
  const truth=actual.hg>actual.ag?'H':actual.hg===actual.ag?'D':'A';
  m.count++;m.logLoss-=Math.log(Math.max(p.probabilities[truth],1e-15));m.brier+=['H','D','A'].reduce((s,k)=>s+(p.probabilities[k]-(k===truth?1:0))**2,0);
  const hit=p.predictedOutcome===truth;m.outcomeHits+=Number(hit);m.scoreHits+=Number(p.topScores?.[0]?.home===actual.hg&&p.topScores?.[0]?.away===actual.ag);
  const bucket=m.reliability[Math.min(9,Math.floor(p.outcomeProbability*10))];bucket.count++;bucket.predictedSum+=p.outcomeProbability;bucket.hits+=Number(hit);
}
function finish(m){
  const n=m.count;
  return {...m,logLoss:n?m.logLoss/n:null,brier:n?m.brier/n:null,outcomeAccuracy:n?m.outcomeHits/n:null,scoreAccuracy:n?m.scoreHits/n:null,
    reliability:m.reliability.map((r,i)=>({bin:`${i*10}-${i*10+10}%`,count:r.count,meanProbability:r.count?r.predictedSum/r.count:null,observedRate:r.count?r.hits/r.count:null}))};
}

export function evaluatePeriod(rows,start,end,{windows=[30,180,365],predictor=predict,onProgress=()=>{}}={}){
  if(start>end)throw Error('Invalid evaluation range');
  const groups=new Map();for(const r of rows){if(!groups.has(r.league_code))groups.set(r.league_code,[]);groups.get(r.league_code).push({date:r.date,home:r.home_id,away:r.away_id,hg:r.home_goals,ag:r.away_goals});}
  const models=Object.fromEntries(windows.map(w=>[w,metric()])),available=Object.fromEntries(windows.map(w=>[w,0]));const baseline=metric();let total=0,paired=0;
  for(const [league,matches]of groups){
    for(const m of matches.filter(m=>m.date>=start&&m.date<=end)){
      total++;const past=matches.filter(x=>x.date<m.date),predictions={};
      for(const window of windows){try{predictions[window]=predictor(past,m.home,m.away,m.date,{lookbackDays:window});available[window]++;}catch{}}
      if(!windows.every(w=>predictions[w]))continue;
      paired++;for(const w of windows)add(models[w],predictions[w],m);
      const counts={H:1,D:1,A:1};for(const p of past.filter(p=>p.date>=new Date(Date.parse(m.date)-365*86400000).toISOString().slice(0,10)))counts[p.hg>p.ag?'H':p.hg===p.ag?'D':'A']++;
      const sum=Object.values(counts).reduce((s,n)=>s+n,0),probabilities=Object.fromEntries(Object.entries(counts).map(([k,n])=>[k,n/sum]));const [outcome,probability]=Object.entries(probabilities).sort((a,b)=>b[1]-a[1])[0];
      add(baseline,{probabilities,predictedOutcome:outcome,outcomeProbability:probability},m);
    }
    onProgress({league,total,paired});
  }
  return {start,end,total,paired,available,models:Object.fromEntries(windows.map(w=>[w,finish(models[w])])),frequencyBaseline:finish(baseline)};
}

export function compareHistory(){
  const snapshot=JSON.parse(fs.readFileSync('data/hkjc-results.json'));
  const validation=evaluatePeriod(snapshot.matches,'2026-09-01','2026-09-30',{onProgress:({league,total})=>{if(total)process.stderr.write(`Validation ${league}: ${total} matches\n`);}});
  if(!validation.paired)throw Error('No paired validation matches');
  const selected=Object.entries(validation.models).filter(([,m])=>m.count>0).sort((a,b)=>a[1].logLoss-b[1].logLoss)[0][0];
  // Window choice is frozen before the final chronological test period is evaluated.
  const test=evaluatePeriod(snapshot.matches,'2026-10-01','2026-11-01',{onProgress:({league,total})=>{if(total)process.stderr.write(`Test ${league}: ${total} matches\n`);}});
  const report={generatedAt:new Date().toISOString(),source:snapshot.source,dataStart:snapshot.startDate,dataEnd:snapshot.endDate,totalMatches:snapshot.matches.length,selectedLookbackDays:Number(selected),selectionRule:'Minimum September validation log loss on shared eligible matches; October test never used for window selection',validation,test,
    notes:['Same-league date-ordered evaluation; same-day and future results excluded.','Only shared eligible matches are scored for direct comparison; per-window availability is also reported.','Current xG, injury and lineup snapshots excluded from historical evaluation.','Historical scores were downloaded now; this is reconstructed evaluation, not saved pre-match forecasts.','No betting ROI and no promise of profitable or calibrated probabilities.']};
  saveJson('data/history-comparison.json',report);
  snapshot.modelSettings={lookbackDays:Number(selected),selectedOn:'2026-09-01/2026-09-30',heldOutTest:'2026-10-01/2026-11-01'};saveJson('data/hkjc-results.json',snapshot);
  console.log(JSON.stringify({total:report.totalMatches,selectedLookbackDays:report.selectedLookbackDays,validationPaired:validation.paired,testPaired:test.paired,test: Object.fromEntries(Object.entries(test.models).map(([w,m])=>[w,{logLoss:m.logLoss,brier:m.brier,accuracy:m.outcomeAccuracy}]))},null,2));
  return report;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){try{compareHistory();}catch(e){console.error(e.message);process.exitCode=1;}}
