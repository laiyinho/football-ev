import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import {fetchResults,saveJson,toCsv,validDate} from './hkjc.mjs';

export function monthRanges(start,end){
  validDate(start);validDate(end);if(start>end)throw Error('Invalid date range');
  const ranges=[];let cursor=start;
  while(cursor<=end){const d=new Date(cursor+'T00:00:00Z');const next=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,1)).toISOString().slice(0,10);const last=new Date(Date.parse(next)-86400000).toISOString().slice(0,10);ranges.push([cursor,last<end?last:end]);cursor=next;}
  return ranges;
}

export function mergeSnapshots(snapshots){
  const ordered=[...snapshots].sort((a,b)=>Date.parse(a.fetchedAt)-Date.parse(b.fetchedAt));
  const rows=new Map(),excluded=new Map();
  for(const s of ordered){for(const e of s.excluded??[]){rows.delete(e.matchId);excluded.set(e.matchId,e);}for(const r of s.matches){rows.set(r.match_id,r);excluded.delete(r.match_id);}}
  const matches=[...rows.values()].sort((a,b)=>a.date.localeCompare(b.date)||a.match_id.localeCompare(b.match_id));
  return {source:'https://info.cld.hkjc.com/graphql/base/',fetchedAt:ordered.at(-1).fetchedAt,
    startDate:ordered.map(s=>s.startDate).sort()[0],endDate:ordered.map(s=>s.endDate).sort().at(-1),
    total:matches.length+excluded.size,excluded:[...excluded.values()],matches,
    coverage:ordered.map(s=>({startDate:s.startDate,endDate:s.endDate,fetchedAt:s.fetchedAt,confirmed:s.matches.length})),
    note:'Merged completed monthly downloads by stable HKJC match ID. Later observations replace earlier scores; refunds/exclusions remove earlier valid rows.'};
}

async function resilientFetch(url,options){
  for(let attempt=0;attempt<3;attempt++){
    try{const r=await fetch(url,{...options,signal:AbortSignal.timeout(30000)});if((r.status===429||r.status>=500)&&attempt<2){await r.text();await new Promise(resolve=>setTimeout(resolve,1000*(attempt+1)));continue;}return r;}
    catch(e){if(attempt===2)throw e;await new Promise(resolve=>setTimeout(resolve,1000*(attempt+1)));}
  }
}

export async function backfill(start,end){
  const ranges=monthRanges(start,end);fs.mkdirSync('data/history-months',{recursive:true});let cursor=0,completed=0;
  const snapshots=[];
  await Promise.all(Array.from({length:4},async()=>{
    while(cursor<ranges.length){
      const [from,to]=ranges[cursor++],cache=`data/history-months/${from}-${to}.json`;
      let cached;try{cached=JSON.parse(fs.readFileSync(cache));}catch{}
      if(cached?.startDate===from&&cached?.endDate===to&&cached.matches.length+cached.excluded.length===cached.total){snapshots.push(cached);completed++;console.log(`Cached ${from}: ${cached.matches.length} confirmed`);continue;}
      const data=await fetchResults(from,to,{fetchImpl:resilientFetch,onProgress:({received,total})=>{if(received%200===0||received===total)console.log(`${from}: ${received}/${total} matches; ${completed}/${ranges.length} months done`);}});
      saveJson(`data/raw/results-${from}-${to}-${data.snapshot.fetchedAt.replace(/[:.]/g,'-')}.json`,data.raw);
      saveJson(cache+'.tmp',data.snapshot);fs.renameSync(cache+'.tmp',cache);
      snapshots.push(data.snapshot);completed++;console.log(`Completed ${from}: ${data.snapshot.matches.length} confirmed`);
    }
  }));
  const existing=JSON.parse(fs.readFileSync('data/hkjc-results.json'));
  const recent=fs.existsSync('data/hkjc-recent-results.json')?JSON.parse(fs.readFileSync('data/hkjc-recent-results.json')):null;
  const merged=mergeSnapshots([existing,...snapshots,...(recent?[recent]:[])]);
  if(!fs.existsSync('data/history-before-backfill.json'))saveJson('data/history-before-backfill.json',existing);
  saveJson('data/hkjc-results.json',merged);
  fs.writeFileSync('data/hkjc-results.csv',toCsv(merged.matches,['date','home','away','home_goals','away_goals','league_code','league_en','league_ch','home_id','away_id','match_id']));
  console.log(`Saved ${merged.matches.length} confirmed matches: ${merged.startDate} to ${merged.endDate}`);
  return merged;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){const [start,end]=process.argv.slice(2);backfill(start,end).catch(e=>{console.error(e.message);process.exitCode=1;});}
