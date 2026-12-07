// Shared, browser-safe model. No network or filesystem access.
import {isUefaCompetition,uefaTraining} from './uefa-model.mjs';
import {crossLeagueTraining} from './cross-league-model.mjs';

export function ev(p, odds) {
  if (!Number.isFinite(p) || p<0 || p>1 || !Number.isFinite(odds) || odds<=1) throw Error('Invalid probability or decimal odds');
  return p*odds-1;
}

export function scoreDistribution(home,away) {
  const pmf=l=>{const p=[Math.exp(-l)];for(let k=1;k<=60;k++)p.push(p[k-1]*l/k);return p;};
  const h=pmf(home),a=pmf(away),probabilities={H:0,D:0,A:0},scores=[];
  for(let i=0;i<h.length;i++)for(let j=0;j<a.length;j++){
    const probability=h[i]*a[j];probabilities[i>j?'H':i===j?'D':'A']+=probability;scores.push({home:i,away:j,probability});
  }
  const total=Object.values(probabilities).reduce((s,p)=>s+p,0);
  for(const k in probabilities)probabilities[k]/=total;
  scores.sort((a,b)=>b.probability-a.probability);
  const ranked=Object.entries(probabilities).sort((a,b)=>b[1]-a[1]);
  return {probabilities,topScores:scores.slice(0,5),predictedOutcome:ranked[0][0],outcomeProbability:ranked[0][1]};
}

export function predict(matches,home,away,date,options={}) {
  if(home===away)throw Error('Home and away must differ');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date)))throw Error('Invalid prediction date');
  const lookbackDays=options.lookbackDays??365;
  if(!Number.isFinite(lookbackDays)||lookbackDays<1)throw Error('Invalid lookback window');
  const trainingStart=new Date(Date.parse(date)-lookbackDays*86400000).toISOString().slice(0,10);
  const prior=matches.filter(m=>m.date<date&&m.date>=trainingStart);
  if(!prior.length)throw Error('No matches before prediction date');
  const teams=[...new Set([...prior.flatMap(m=>[m.home,m.away]), ...(options.teamPriors?.keys() ?? [])])],index=new Map(teams.map((t,i)=>[t,i]));
  if(!index.has(home)||!index.has(away))throw Error('Unknown team: use exact CSV names');
  const groupNames=[...new Set(options.teamGroups?.values() ?? [])];
  const groupIndex=new Map(groupNames.map((name,i)=>[name,i]));
  const teamGroup=teams.map(id=>groupIndex.get(options.teamGroups?.get(id)));
  const groupStrength=Array(groupNames.length).fill(0), groupGames=Array(groupNames.length).fill(0);
  const component=groupNames.map((_,i)=>i);
  const root=i=>{while(component[i]!==i)i=component[i];return i;};
  let xgMatches=0,weight=0,gh=0,ga=0;
  const training=prior.map(m=>{
    if(![m.hg,m.ag].every(n=>Number.isFinite(n)&&n>=0))throw Error('Invalid historical goals');
    const w=(m.weight ?? 1)*Math.exp(-Math.LN2*(Date.parse(date)-Date.parse(m.date))/86400000/180);
    // xG rows must have been recorded before the target kickoff; same-day data excluded above.
    const x=m.xg;const valid=x&&[x.home,x.away].every(n=>Number.isFinite(n)&&n>=0)&&Number.isFinite(Date.parse(x.observedAt))&&Date.parse(x.observedAt)<=Date.parse(options.kickOffTime??date);
    const yh=valid?0.5*m.hg+0.5*x.home:m.hg,ya=valid?0.5*m.ag+0.5*x.away:m.ag;
    if(valid)xgMatches++;weight+=w;gh+=w*yh;ga+=w*ya;
    const h=index.get(m.home),a=index.get(m.away), hg=teamGroup[h],ag=teamGroup[a];
    const bridge=hg!==undefined && ag!==undefined && hg!==ag;
    if(bridge){groupGames[hg]+=w;groupGames[ag]+=w;component[root(hg)]=root(ag);}
    return {h,a,yh,ya,w,hg,ag,bridge};
  });
  const priorAttack=teams.map(id=>options.teamPriors?.get(id)?.attack ?? 0);
  const priorDefence=teams.map(id=>options.teamPriors?.get(id)?.defence ?? 0);
  const n=teams.length,attack=[...priorAttack],defence=[...priorDefence],games=Array(n).fill(0);
  for(const r of training){games[r.h]+=r.w;games[r.a]+=r.w;}
  let muH=Math.log(Math.max(gh/weight,0.15)),muA=Math.log(Math.max(ga/weight,0.15));
  const ridge=5;
  const groupRidge=25;
  // Joint ridge-regularized Poisson fit: opponent attack and defence enter each observation.
  for(let iter=0;iter<300;iter++){
    const gA=attack.map((x,i)=>ridge*(x-priorAttack[i])),gD=defence.map((x,i)=>ridge*(x-priorDefence[i]));
    const gGroup=groupStrength.map(x=>groupRidge*x);
    let gH=0,gV=0;
    for(const r of training){
      const gap=r.bridge ? groupStrength[r.hg]-groupStrength[r.ag] : 0;
      const lh=Math.exp(Math.max(-4,Math.min(3,muH+attack[r.h]+defence[r.a]+gap)));
      const la=Math.exp(Math.max(-4,Math.min(3,muA+attack[r.a]+defence[r.h]-gap)));
      const eh=r.w*(lh-r.yh),ea=r.w*(la-r.ya);
      gA[r.h]+=eh;gD[r.a]+=eh;gA[r.a]+=ea;gD[r.h]+=ea;gH+=eh;gV+=ea;
      if(r.bridge){gGroup[r.hg]+=eh-ea;gGroup[r.ag]+=ea-eh;}
    }
    for(let i=0;i<n;i++){attack[i]-=0.12*gA[i]/(games[i]+ridge);defence[i]-=0.12*gD[i]/(games[i]+ridge);}
    for(let i=0;i<groupStrength.length;i++)groupStrength[i]-=0.08*gGroup[i]/(groupGames[i]+groupRidge);
    muH-=0.08*gH/(weight+1);muA-=0.08*gV/(weight+1);
  }
  const h=index.get(home),a=index.get(away), hg=teamGroup[h], ag=teamGroup[a];
  const gap=hg!==undefined && ag!==undefined && root(hg)===root(ag) ? groupStrength[hg]-groupStrength[ag] : 0;
  const base={home:Math.min(10,Math.exp(muH+attack[h]+defence[a]+gap)),away:Math.min(10,Math.exp(muA+attack[a]+defence[h]-gap))};
  const context=options.context;
  const contextValid=context&&Number.isFinite(Date.parse(context.observedAt))&&Number.isFinite(Date.parse(options.kickOffTime))&&Date.parse(context.observedAt)<=Date.parse(options.kickOffTime)&&Date.parse(options.kickOffTime)-Date.parse(context.observedAt)<=7*86400000;
  const factors=contextValid?context.factors??{home:1,away:1}:{home:1,away:1};
  if(![factors.home,factors.away].every(v=>Number.isFinite(v)&&v>=0.7&&v<=1.3))throw Error('Invalid availability adjustment');
  const expectedGoals={home:base.home*factors.home,away:base.away*factors.away};
  return {...scoreDistribution(expectedGoals.home,expectedGoals.away),expectedGoals,baseExpectedGoals:base,trainingMatches:prior.length,trainingStart,lookbackDays,
    opponentAdjusted:true,xgMatches,contextUsed:!!contextValid,availabilityApplied:!!contextValid&&!!context.adjustments?.length,
    availabilityFactors:factors,modelVersion:'opponent-poisson-v2',
    strength:{home:{attack:Math.exp(attack[h]),defensiveConcession:Math.exp(defence[h])},away:{attack:Math.exp(attack[a]),defensiveConcession:Math.exp(defence[a])}},
  };
}

export function fixturePrediction(fixture,results,enrichment={}) {
  const context=enrichment.contexts?.[fixture.matchId];
  const xg=enrichment.xgByMatchId??{};
  const lookbackDays=results.modelSettings?.lookbackDays??365;
  const uefa=uefaTraining(fixture,results,lookbackDays);
  const cross=isUefaCompetition(fixture.tournament.code) ? null : crossLeagueTraining(fixture,results,lookbackDays);
  const rows=uefa?.continental ?? cross?.rows ?? results.matches.filter(r=>r.league_code===fixture.tournament.code);
  const otherWeight=uefa?.otherWeight ?? cross?.otherWeight ?? 1;
  const matches=rows.map(r=>({date:r.date,home:r.home_id,away:r.away_id,hg:r.home_goals,ag:r.away_goals,
    xg:xg[r.match_id],weight:r.league_code===fixture.tournament.code ? 1 : otherWeight}));
  const forecast=predict(matches,fixture.home.id,fixture.away.id,fixture.date,{
    kickOffTime:fixture.kickOffTime,context,lookbackDays,teamPriors:uefa?.teamPriors ?? cross?.teamPriors,
    teamGroups:cross?.teamGroups,
  });
  if(uefa)return {...forecast,modelVersion:'uefa-poisson-v3',uefa:uefa.coverage};
  return cross ? {...forecast,modelVersion:'cross-league-poisson-v3',crossLeague:cross.coverage} : forecast;
}
