import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import {predict as enhancedPredict,ev as enhancedEV} from './model.mjs';

// CSV reader supports quoted names, escaped quotes, and CRLF.
export function csv(text) {
  const rows = []; let row = [], cell = '', quoted = false;
  text = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = !quoted;
    } else if (!quoted && (c === ',' || c === '\n')) {
      row.push(cell.trim()); cell = '';
      if (c === '\n') { if (row.some(Boolean)) rows.push(row); row = []; }
    } else if (c !== '\r') cell += c;
  }
  if (quoted) throw Error('Unclosed CSV quote');
  row.push(cell.trim()); if (row.some(Boolean)) rows.push(row);
  const headers = rows.shift();
  if (!headers) throw Error('Empty CSV');
  return rows.map(r => Object.fromEntries(headers.map((h, i) => [h, r[i] ?? ''])));
}

export function history(text) {
  return csv(text).map((r, i) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date ?? '') || !Number.isFinite(Date.parse(r.date))) throw Error(`Row ${i + 2}: invalid date`);
    const hg = Number(r.home_goals), ag = Number(r.away_goals);
    if (!r.home || !r.away || r.home === r.away || r.home_goals === '' || r.away_goals === '' || !Number.isInteger(hg) || !Number.isInteger(ag) || hg < 0 || ag < 0) throw Error(`Row ${i + 2}: invalid teams or goals`);
    return { date: r.date, home: r.home, away: r.away, hg, ag };
  }).sort((a,b) => a.date.localeCompare(b.date));
}

export function legacyPredict(matches, home, away, date) {
  if (home === away) throw Error('Home and away must differ');
  const prior = matches.filter(m => m.date < date);
  if (!prior.length) throw Error('No matches before prediction date');
  const stats = new Map(); let weight = 0, gh = 0, ga = 0;
  for (const m of prior) {
    const w = Math.exp(-Math.LN2 * (Date.parse(date) - Date.parse(m.date)) / 86400000 / 180);
    weight += w; gh += w*m.hg; ga += w*m.ag;
    for (const [name, side, scored, conceded] of [[m.home,'h',m.hg,m.ag],[m.away,'a',m.ag,m.hg]]) {
      if (!stats.has(name)) stats.set(name, {h:[0,0,0],a:[0,0,0]});
      const s = stats.get(name)[side]; s[0]+=w; s[1]+=w*scored; s[2]+=w*conceded;
    }
  }
  if (!stats.has(home) || !stats.has(away)) throw Error('Unknown team: use exact CSV names');
  const baseH = Math.max(gh/weight, 0.1), baseA = Math.max(ga/weight, 0.1);
  const h = stats.get(home).h, a = stats.get(away).a;
  const rate = (s, index, baseline) => (s[index] + 5*baseline)/(s[0]+5);
  const lambdaH = Math.min(10, rate(h,1,baseH)*rate(a,2,baseH)/baseH);
  const lambdaA = Math.min(10, rate(a,1,baseA)*rate(h,2,baseA)/baseA);
  const poisson = l => { const p = [Math.exp(-l)]; for(let i=1;i<=60;i++) p.push(p[i-1]*l/i); return p; };
  const ph=poisson(lambdaH), pa=poisson(lambdaA);
  const p={H:0,D:0,A:0};
  for(let i=0;i<ph.length;i++) for(let j=0;j<pa.length;j++) p[i>j?'H':i===j?'D':'A']+=ph[i]*pa[j];
  const total=p.H+p.D+p.A; for(const k of Object.keys(p)) p[k]/=total;
  return {probabilities:p, expectedGoals:{home:lambdaH,away:lambdaA}, trainingMatches:prior.length};
}

function legacyEV(p, odds) {
  if (!Number.isFinite(p) || p<0 || p>1 || !Number.isFinite(odds) || odds<=1) throw Error('Invalid probability or decimal odds');
  return p*odds-1;
}

export const predict=enhancedPredict;
export const ev=enhancedEV;

function main() {
  const [command, file, ...args] = process.argv.slice(2);
  if (!file || !['predict','backtest'].includes(command)) throw Error('Usage: node predict.mjs predict history.csv HOME AWAY YYYY-MM-DD H_ODDS D_ODDS A_ODDS\n       node predict.mjs backtest history.csv');
  const matches = history(fs.readFileSync(file,'utf8'));
  if(command==='backtest') {
    let n=0, loss=0, brier=0, baseline=0;
    for(const m of matches) {
      const past=matches.filter(x=>x.date<m.date);
      if(past.length<30) continue;
      let result; try { result=predict(past,m.home,m.away,m.date); } catch {continue;}
      const actual=m.hg>m.ag?'H':m.hg===m.ag?'D':'A';
      loss-=Math.log(Math.max(result.probabilities[actual],1e-15));
      const counts={H:1,D:1,A:1};
      for(const x of past) counts[x.hg>x.ag?'H':x.hg===x.ag?'D':'A']++;
      baseline-=Math.log(counts[actual]/(past.length+3));
      for(const k of ['H','D','A']) brier+=(result.probabilities[k]-(k===actual?1:0))**2;
      n++;
    }
    if(!n) throw Error('Need more history: at least 30 earlier matches and known teams');
    console.log(JSON.stringify({evaluatedMatches:n,logLoss:loss/n,baselineLogLoss:baseline/n,brier:brier/n,note:'Lower is better. No betting ROI: historical pre-match odds are required.'},null,2));
    return;
  }
  if(args.length!==6) throw Error('Provide HOME AWAY DATE and three decimal odds');
  const [home,away,date,...raw]=args;
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date))) throw Error('Invalid prediction date');
  const result=predict(matches,home,away,date), odds=raw.map(Number);
  odds.forEach(o=>ev(0.5,o));
  const overround=odds.reduce((s,o)=>s+1/o,0);
  const selections=['H','D','A'].map((selection,i)=>({selection,probability:result.probabilities[selection],odds:odds[i],fairOdds:1/result.probabilities[selection],marketProbabilityNoMargin:(1/odds[i])/overround,evPerDollar:ev(result.probabilities[selection],odds[i])}));
  console.log(JSON.stringify({...result,overround:overround-1,selections,note:'Model estimates only; odds entered manually. EV excludes dividend rounding.'},null,2));
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {main();} catch(e) {console.error(e.message); process.exitCode=1;}
}
