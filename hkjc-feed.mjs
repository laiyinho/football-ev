import {parseGoalLine} from './totals.mjs';

export const ENDPOINT = 'https://info.cld.hkjc.com/graphql/base/';

export async function request(query, variables, fetchImpl = fetch) {
  let response;
  try {
    response = await fetchImpl(ENDPOINT, {
      method: 'POST', headers: {'content-type':'application/json', accept:'application/json'},
      body: JSON.stringify({query, variables}), signal: AbortSignal.timeout(30000),
    });
  } catch(e) {
    throw Error(`HKJC connection failed: ${e.cause?.message ?? e.message}`);
  }
  if (!response.ok) throw Error(`HKJC HTTP ${response.status}: ${(await response.text()).slice(0,300)}`);
  let payload;
  try { payload = await response.json(); } catch { throw Error('HKJC returned invalid JSON'); }
  if (payload.errors?.length) throw Error(`HKJC GraphQL: ${payload.errors.map(e=>e.message).join('; ')}`);
  if (!payload.data || !Array.isArray(payload.data.matches)) throw Error('HKJC response missing matches array');
  return payload.data;
}

export function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value ?? '') || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0,10)!==value) throw Error('Date must be a real YYYY-MM-DD date');
  return value;
}

export function hongKongDate(time) {
  if (typeof time!=='string' || !/(Z|[+-]\d{2}:\d{2})$/.test(time) || !Number.isFinite(Date.parse(time))) throw Error('Missing or invalid kickoff timestamp');
  return new Date(Date.parse(time)+8*3600000).toISOString().slice(0,10);
}

export function normalizeOdds(match, now=Date.now()) {
  const pools=(match.foPools ?? []).filter(p=>p.oddsType==='HAD');
  // Match by H/D/A codes: HKJC often returns combinations in H/A/D order.
  const pool=pools.length===1?pools[0]:null;
  const lines=pool?.lines ?? [];
  const line=lines.find(l=>l.main===true) ?? (lines.length===1?lines[0]:null);
  const odds={}, combinations=line?.combinations ?? [];
  for(const code of ['H','D','A']) {
    const entries=combinations.filter(c=>c.str===code);
    const c=entries.length===1?entries[0]:null, value=Number(c?.currentOdds);
    odds[code]=c?.status==='AVAILABLE' && Number.isFinite(value) && value>1?value:null;
  }
  let reason=null;
  if(match.status!=='PREEVENT') reason='Match is not pre-match';
  else if(!Number.isFinite(Date.parse(match.kickOffTime)) || Date.parse(match.kickOffTime)<=now) reason='Kickoff passed or missing';
  else if(!pool || !line) reason='HAD market missing or ambiguous';
  else if(pool.status!=='SELLINGSTARTED' || line.status!=='AVAILABLE') reason='HAD market suspended or closed';
  else if(Object.values(odds).some(o=>o===null)) reason='HAD selection unavailable or invalid';
  return {
    matchId:match.id, matchCode:match.frontEndId, kickOffTime:match.kickOffTime,
    date:hongKongDate(match.kickOffTime), status:match.status,
    home:match.homeTeam, away:match.awayTeam, tournament:match.tournament,
    had:{poolId:pool?.id ?? null,status:pool?.status ?? null,updatedAt:pool?.updateAt ?? null,
      inplaySupported:pool?.inplay ?? null,odds,available:reason===null,unavailableReason:reason},
    hilo:normalizeHiLo(match,now),
  };
}

export function normalizeHiLo(match,now=Date.now()){
  const pools=(match.foPools??[]).filter(p=>p.oddsType==='HIL');
  if(pools.length!==1)return [];
  const pool=pools[0],ids=(pool.lines??[]).map(l=>l.lineId);
  return (pool.lines??[]).map(line=>{
    const odds={O:null,U:null};let parsed=null,reason=null;
    try{parsed=parseGoalLine(line.condition);}catch{reason='Unknown goal-line format';}
    for(const [key,code]of [['O','H'],['U','L']]){const c=(line.combinations??[]).filter(c=>c.str===code);const n=Number(c[0]?.currentOdds);if(c.length===1&&c[0].status==='AVAILABLE'&&Number.isFinite(n)&&n>1)odds[key]=n;}
    if(match.status!=='PREEVENT'||!Number.isFinite(Date.parse(match.kickOffTime))||Date.parse(match.kickOffTime)<=now)reason='Match not pre-match';
    else if(pool.status!=='SELLINGSTARTED'||line.status!=='AVAILABLE')reason='HIL market suspended or closed';
    else if(ids.filter(id=>id===line.lineId).length!==1)reason='Ambiguous HIL line';
    else if(Object.values(odds).some(n=>n===null))reason='HIL selection unavailable';
    return {poolId:pool.id,lineId:line.lineId,line:parsed?parsed.join('/'):String(line.condition??''),rawLine:line.condition,main:line.main===true,
      status:pool.status,lineStatus:line.status,updatedAt:pool.updateAt,odds,available:reason===null,unavailableReason:reason};
  });
}

export function normalizeResult(match) {
  // Website: resultType 1 = goals; stage 3 = HT, 5 = FT, 9 = extra time.
  // Select the latest confirmed FT result, never corners or extra-time scores.
  if((match.poolInfo?.refundPools ?? []).includes('HAD')) return null;
  const scores=(match.results ?? []).filter(r=>r.resultType===1 && r.stageId===5 && r.resultConfirmType>1 && r.payoutConfirmed===true)
    .sort((a,b)=>b.sequence-a.sequence);
  const score=scores[0];
  if(!score || ![score.homeResult,score.awayResult].every(n=>Number.isInteger(n) && n>=0)) return null;
  if(!match.id || !match.homeTeam?.id || !match.awayTeam?.id || !match.tournament?.code) throw Error('HKJC result missing match/team/league identity');
  return {
    date:hongKongDate(match.kickOffTime), home:match.homeTeam.name_en, away:match.awayTeam.name_en,
    home_goals:score.homeResult, away_goals:score.awayResult,
    league_code:match.tournament.code, league_en:match.tournament.name_en, league_ch:match.tournament.name_ch,
    home_id:match.homeTeam.id, away_id:match.awayTeam.id, match_id:match.id,
  };
}

export async function fetchOdds(query, fetchImpl=fetch) {
  const raw=await request(query,{fbOddsTypes:['HAD','HIL'],fbOddsTypesM:['HAD','HIL']},fetchImpl);
  const fetchedAt=new Date().toISOString();
  return {snapshot:{source:ENDPOINT,fetchedAt,fixtures:raw.matches.map(m=>normalizeOdds(m,Date.parse(fetchedAt)))},raw};
}

export async function fetchResults(query,startDate,endDate,{fetchImpl=fetch,onProgress=()=>{}}={}) {
  validDate(startDate); validDate(endDate);
  if(startDate>endDate) throw Error('Start date must be before or equal to end date');
  const matches=new Map(),pages=[];
  let total=null;
  // The website uses 20-row, one-based inclusive pages. Larger pages return [].
  const pageSize=20;
  for(let first=1;first<=100000;first+=pageSize) {
    const variables={startDate,endDate,startIndex:first,endIndex:first+pageSize-1,teamId:null};
    const data=await request(query,variables,fetchImpl);
    const currentTotal=data.matchNumByDate?.total;
    if(!Number.isInteger(currentTotal) || currentTotal<0) throw Error('HKJC missing results total');
    if(total!==null && currentTotal!==total) throw Error('HKJC results changed during pagination; rerun for a consistent snapshot');
    total=currentTotal;
    pages.push({variables,data});
    for(const m of data.matches) {
      if(!m.id || matches.has(m.id)) throw Error('Duplicate/missing match ID during HKJC pagination; refusing incomplete export');
      matches.set(m.id,m);
    }
    onProgress({received:matches.size,total});
    if(matches.size===total) break;
    if(matches.size>total || data.matches.length!==pageSize) throw Error('Incomplete HKJC results page; refusing partial export');
    if(first+pageSize>100000) throw Error('Too many results; use a smaller date range');
  }
  const rows=[],excluded=[];
  for(const m of matches.values()) {
    const row=normalizeResult(m);
    if(row) rows.push(row);
    else excluded.push({matchId:m.id,status:m.status,reason:'No confirmed normal-time goals or HAD refunded'});
  }
  rows.sort((a,b)=>a.date.localeCompare(b.date) || a.match_id.localeCompare(b.match_id));
  return {snapshot:{source:ENDPOINT,fetchedAt:new Date().toISOString(),startDate,endDate,total,excluded,matches:rows},raw:{pages}};
}

