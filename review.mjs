import {fixturePrediction} from './model.mjs';

export function hkDate(timestamp){
  if(!Number.isFinite(Date.parse(timestamp))||!/(Z|[+-]\d{2}:\d{2})$/.test(timestamp))throw Error('A timezone-aware timestamp is required');
  return new Date(Date.parse(timestamp)+8*3600000).toISOString().slice(0,10);
}
export function actualOutcome(home,away){return home>away?'H':home===away?'D':'A';}

export function reviewMatch(fixture,result,history,archives=[],generatedAt=new Date().toISOString()){
  const valid=archives.filter(a=>a.matchId===fixture.matchId&&a.forecast?.topScores?.length&&a.trainingCutoff===fixture.date&&Date.parse(a.recordedAt)<Date.parse(fixture.kickOffTime));
  valid.sort((a,b)=>Date.parse(b.recordedAt)-Date.parse(a.recordedAt));
  let forecast=valid[0]?.forecast??null,error=null;
  const kind=forecast?'saved':'reconstructed';
  if(!forecast){try{forecast=fixturePrediction(fixture,history,{});}catch(e){error=e.message.includes('Unknown')?'球隊較早紀錄不足':'未有足夠較早賽果';}}
  const actual={home:result.home_goals,away:result.away_goals,outcome:actualOutcome(result.home_goals,result.away_goals)};
  return {fixture,actual,forecast,kind:forecast?kind:'unavailable',predictionAt:valid[0]?.recordedAt??null,generatedAt,
    trainingCutoff:fixture.date,trainingRule:forecast?.uefa
      ? 'date < cutoff; UEFA competitions and domestic form; finished-season coefficients'
      : forecast?.crossLeague ? 'date < cutoff; related club competitions and domestic form'
      : 'date < cutoff; same league; reconstructed forecasts exclude all current xG/injury/lineup snapshots',
    outcomeHit:forecast?forecast.predictedOutcome===actual.outcome:null,
    scoreHit:forecast?forecast.topScores[0].home===actual.home&&forecast.topScores[0].away===actual.away:null,error};
}

export function summarizeReview(rows){
  const evaluated=rows.filter(r=>r.forecast);
  const hits=evaluated.filter(r=>r.outcomeHit).length,scoreHits=evaluated.filter(r=>r.scoreHit).length;
  return {total:rows.length,evaluated:evaluated.length,skipped:rows.length-evaluated.length,outcomeHits:hits,scoreHits,
    outcomeAccuracy:evaluated.length?hits/evaluated.length:null,scoreAccuracy:evaluated.length?scoreHits/evaluated.length:null,
    saved:evaluated.filter(r=>r.kind==='saved').length,reconstructed:evaluated.filter(r=>r.kind==='reconstructed').length};
}

export function filterReview(rows,{date='',league='',query='',kind=''}={}){
  const q=query.trim().toLowerCase();
  return rows.filter(r=>(!date||r.fixture.date===date)&&(!league||r.fixture.tournament.code===league)&&(!kind||r.kind===kind)&&(!q||[r.fixture.home.name_en,r.fixture.home.name_ch,r.fixture.away.name_en,r.fixture.away.name_ch,r.fixture.matchCode].join(' ').toLowerCase().includes(q)));
}
