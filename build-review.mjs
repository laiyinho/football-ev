import fs from 'node:fs';
import {hkDate,reviewMatch,summarizeReview} from './review.mjs';
import {fixturePrediction} from './model.mjs';
import {saveJson,toCsv} from './hkjc.mjs';

export function buildReview(){
  const history=JSON.parse(fs.readFileSync('data/hkjc-results.json'));
  if(fs.existsSync('data/hkjc-recent-results.json')){
    const recent=JSON.parse(fs.readFileSync('data/hkjc-recent-results.json'));
    const map=new Map(history.matches.map(r=>[r.match_id,r]));for(const e of recent.excluded??[])map.delete(e.matchId);for(const r of recent.matches)map.set(r.match_id,r);
    history.matches=[...map.values()].sort((a,b)=>a.date.localeCompare(b.date)||a.match_id.localeCompare(b.match_id));
    history.endDate=[history.endDate,recent.endDate].sort().at(-1);history.fetchedAt=[history.fetchedAt,recent.fetchedAt].sort().at(-1);
    history.mergeNote='Existing date range plus refreshed recent confirmed results; see individual raw responses for exclusions';
  }
  // Keep the browser review bounded; all older rows remain available for training.
  const reviewStart=new Date(Date.parse(history.endDate)-44*86400000).toISOString().slice(0,10);
  const details=new Map();
  const rawFiles=fs.readdirSync('data/raw').filter(n=>{const m=n.match(/^results-(\d{4}-\d{2}-\d{2})-(\d{4}-\d{2}-\d{2})-/);return m&&m[2]>=reviewStart;}).sort();
  for(const file of rawFiles){const raw=JSON.parse(fs.readFileSync('data/raw/'+file));for(const p of raw.pages??[])for(const m of p.data.matches??[])details.set(m.id,m);}
  const odds=JSON.parse(fs.readFileSync('data/hkjc-odds.json'));
  const enrichment=fs.existsSync('data/enrichment.json')?JSON.parse(fs.readFileSync('data/enrichment.json')):{};
  const archiveFile='data/prediction-archive.json';
  const archives=fs.existsSync(archiveFile)?JSON.parse(fs.readFileSync(archiveFile)):[];
  const generatedAt=new Date().toISOString();
  // Save new predictions only while the match is still in the future. Never backdate.
  for(const f of odds.fixtures){
    if(f.status!=='PREEVENT'||Date.parse(f.kickOffTime)<=Date.parse(generatedAt))continue;
    try{const forecast=fixturePrediction(f,history,enrichment);archives.push({matchId:f.matchId,recordedAt:generatedAt,trainingCutoff:f.date,oddsFetchedAt:odds.fetchedAt,forecast,markets:{hilo:f.hilo??[]}});}catch{}
  }
  saveJson(archiveFile,archives);
  const rows=[];
  for(const r of history.matches){
    if(r.date<reviewStart)continue;
    const m=details.get(r.match_id);if(!m)continue;
    const f={matchId:m.id,matchCode:m.frontEndId,date:hkDate(m.kickOffTime),kickOffTime:m.kickOffTime,status:m.status,home:m.homeTeam,away:m.awayTeam,tournament:m.tournament};
    rows.push(reviewMatch(f,r,history,archives,generatedAt));
  }
  rows.sort((a,b)=>b.fixture.date.localeCompare(a.fixture.date)||a.fixture.kickOffTime.localeCompare(b.fixture.kickOffTime));
  const result={generatedAt,resultsFetchedAt:history.fetchedAt,reviewStart,summary:summarizeReview(rows),rows,
    note:'Reconstructed rows use only earlier-date results, including domestic and cup results for supported cross-league fixtures. Current xG, injuries and lineups are excluded.'};
  saveJson('data/hkjc-review.json',result);
  const exports=rows.map(r=>({date:r.fixture.date,match_id:r.fixture.matchId,league:r.fixture.tournament.name_ch,home:r.fixture.home.name_ch,away:r.fixture.away.name_ch,
    predicted_outcome:r.forecast?.predictedOutcome,predicted_score:r.forecast?`${r.forecast.topScores[0].home}:${r.forecast.topScores[0].away}`:'',
    actual_score:`${r.actual.home}:${r.actual.away}`,outcome_hit:r.outcomeHit,score_hit:r.scoreHit,type:r.kind,training_cutoff_exclusive:r.trainingCutoff,recorded_at:r.predictionAt,generated_at:r.generatedAt}));
  fs.writeFileSync('data/hkjc-review.csv','\uFEFF'+toCsv(exports,Object.keys(exports[0]??{})));
  return {history,review:result};
}
