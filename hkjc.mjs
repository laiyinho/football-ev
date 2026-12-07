import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {predict, ev} from './predict.mjs';
import {fixturePrediction} from './model.mjs';
import {totalsForFixture} from './totals.mjs';
import {fetchOdds as fetchFeedOdds, fetchResults as fetchFeedResults} from './hkjc-feed.mjs';
export {ENDPOINT, request, validDate, hongKongDate, normalizeOdds, normalizeHiLo, normalizeResult} from './hkjc-feed.mjs';

// Exact public website query shapes are required by the upstream allowlist.
export const ODDS_QUERY = fs.readFileSync(new URL('./queries/odds.graphql',import.meta.url),'utf8');
export const RESULTS_QUERY = fs.readFileSync(new URL('./queries/results.graphql',import.meta.url),'utf8');

export function saveJson(file, value) {
  fs.mkdirSync(path.dirname(file), {recursive:true});
  fs.writeFileSync(file, JSON.stringify(value,null,2)+'\n','utf8');
}

export function toCsv(rows, columns) {
  const quote=v=>'"'+String(v ?? '').replaceAll('"','""')+'"';
  return [columns.join(','),...rows.map(r=>columns.map(c=>quote(r[c])).join(','))].join('\n')+'\n';
}

export const fetchOdds = fetchImpl => fetchFeedOdds(ODDS_QUERY, fetchImpl);
export const fetchResults = (startDate, endDate, options) => fetchFeedResults(RESULTS_QUERY, startDate, endDate, options);

export function calculateEV(fixture, snapshot, now=Date.now(),enrichment={}) {
  if(fixture.status!=='PREEVENT' || Date.parse(fixture.kickOffTime)<=now || !fixture.had.available) throw Error(fixture.had.unavailableReason ?? 'Match already started');
  const rows=snapshot.matches.filter(r=>r.league_code===fixture.tournament.code);
  const training=rows.map(r=>({date:r.date,home:r.home_id,away:r.away_id,hg:r.home_goals,ag:r.away_goals}));
  // Stable HKJC team IDs avoid spelling/translation mismatches.
  const result=fixturePrediction(fixture,snapshot,enrichment);
  const selections=['H','D','A'].map(selection=>({selection,probability:result.probabilities[selection],
    odds:fixture.had.odds[selection],evPerDollar:ev(result.probabilities[selection],fixture.had.odds[selection])}));
  const prior=training.filter(r=>r.date<fixture.date&&r.date>=result.trainingStart);
  const homeSamples=prior.filter(r=>r.home===fixture.home.id || r.away===fixture.home.id).length;
  const awaySamples=prior.filter(r=>r.home===fixture.away.id || r.away===fixture.away.id).length;
  return {fixture,...result,homeSamples,awaySamples,selections,totals:totalsForFixture(fixture,result),
    warning:Math.min(homeSamples,awaySamples)<10?'Small team sample; EV is an uncalibrated model estimate':'EV is an uncalibrated model estimate',
  };
}

function persistOdds({snapshot,raw},file) {
  saveJson(file,snapshot);
  saveJson(path.join(path.dirname(file),'raw',`odds-${snapshot.fetchedAt.replace(/[:.]/g,'-')}.json`),raw);
  const rows=snapshot.fixtures.map(f=>({match_id:f.matchId,match_code:f.matchCode,kickoff:f.kickOffTime,
    league:f.tournament.name_ch,home:f.home.name_ch,away:f.away.name_ch,status:f.status,
    H:f.had.odds.H,D:f.had.odds.D,A:f.had.odds.A,available:f.had.available,reason:f.had.unavailableReason,
    fetched_at:snapshot.fetchedAt,odds_updated_at:f.had.updatedAt}));
  fs.writeFileSync(file.replace(/\.json$/i,'')+'.csv','\uFEFF'+toCsv(rows,['match_id','match_code','kickoff','league','home','away','status','H','D','A','available','reason','fetched_at','odds_updated_at']),'utf8');
  const hiloRows=snapshot.fixtures.flatMap(f=>(f.hilo??[]).map(l=>({match_id:f.matchId,match_code:f.matchCode,date:f.date,kickoff:f.kickOffTime,league:f.tournament.name_ch,home:f.home.name_ch,away:f.away.name_ch,line:l.line,main:l.main,over:l.odds.O,under:l.odds.U,available:l.available,reason:l.unavailableReason,fetched_at:snapshot.fetchedAt,updated_at:l.updatedAt})));
  fs.writeFileSync(file.replace(/\.json$/i,'')+'-hilo.csv','\uFEFF'+toCsv(hiloRows,['match_id','match_code','date','kickoff','league','home','away','line','main','over','under','available','reason','fetched_at','updated_at']),'utf8');
}

async function main() {
  const [command='odds',...args] = process.argv.slice(2);
  if(command==='odds') {
    const file=args[0] ?? 'data/hkjc-odds.json';
    const data=await fetchOdds();
    persistOdds(data,file);
    console.log(`Saved ${data.snapshot.fixtures.length} HKJC fixtures (${data.snapshot.fixtures.filter(f=>f.had.available).length} pre-match HAD markets available) to ${file} and CSV`);
    console.table(data.snapshot.fixtures.filter(f=>f.had.available).slice(0,10).map(f=>({id:f.matchId,home:f.home.name_ch,away:f.away.name_ch,...f.had.odds})));
  } else if(command==='results') {
    const [start,end,file='data/hkjc-results.json']=args;
    const data=await fetchResults(start,end,{onProgress:({received,total})=>console.error(`HKJC results: ${received}/${total}`)});
    saveJson(file,data.snapshot);
    saveJson(path.join(path.dirname(file),'raw',`results-${start}-${end}-${data.snapshot.fetchedAt.replace(/[:.]/g,'-')}.json`),data.raw);
    fs.writeFileSync(file.replace(/\.json$/i,'')+'.csv',toCsv(data.snapshot.matches,['date','home','away','home_goals','away_goals','league_code','league_en','league_ch','home_id','away_id','match_id']),'utf8');
    console.log(`Saved ${data.snapshot.matches.length} confirmed FT results; excluded ${data.snapshot.excluded.length}. Files: ${file} and CSV`);
  } else if(command==='ev') {
    const [id,file='data/hkjc-results.json']=args;
    if(!id) throw Error('Provide match ID or match code from the odds export');
    const historySnapshot=JSON.parse(fs.readFileSync(file,'utf8'));
    const data=await fetchOdds();
    persistOdds(data,'data/hkjc-odds.json');
    const fixture=data.snapshot.fixtures.find(f=>f.matchId===id || f.matchCode===id);
    if(!fixture) throw Error('Match not found in current HKJC fixtures');
    const enrichment=fs.existsSync('data/enrichment.json')?JSON.parse(fs.readFileSync('data/enrichment.json')):{};
    const report={source:ENDPOINT,oddsFetchedAt:data.snapshot.fetchedAt,resultsFetchedAt:historySnapshot.fetchedAt,...calculateEV(fixture,historySnapshot,Date.now(),enrichment)};
    saveJson('data/hkjc-ev.json',report);
    console.log(JSON.stringify(report,null,2));
  } else throw Error('Usage: node hkjc.mjs odds [output.json]\n       node hkjc.mjs results START_DATE END_DATE [output.json]\n       node hkjc.mjs ev MATCH_ID [results.json]');
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  main().catch(e=>{console.error(e.message);process.exitCode=1;});
}
