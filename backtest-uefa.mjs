import fs from 'node:fs';
import {fixturePrediction} from './model.mjs';

const {results} = JSON.parse(fs.readFileSync(new URL('./sites/football-ev/dist/data.json', import.meta.url)));
const candidates = [0.15,0.25,0.40].flatMap(coefficient =>
  [0.25,0.45,0.65].map(domestic => ({coefficient, domestic, otherCompetition:0.65})));
const competitions = new Set(['UCL','UEC','UEF']);
const targetRows = results.matches.filter(r => competitions.has(r.league_code) && r.date >= '2026-08-01');
const outcomes = ['H','D','A'];

function cases(start, end) {
  return targetRows.filter(row => row.date >= start && row.date <= end).flatMap(row => {
    const fixture = {matchId:row.match_id,date:row.date,tournament:{code:row.league_code},
      home:{id:row.home_id,name_en:row.home},away:{id:row.away_id,name_en:row.away}};
    const outcome = row.home_goals === row.away_goals ? 'D' : row.home_goals > row.away_goals ? 'H' : 'A';
    return [{fixture,outcome}];
  });
}

function prediction(fixture, settings) {
  try { return fixturePrediction(fixture, {...results,modelSettings:{...results.modelSettings,...settings}}); }
  catch (error) {
    if (/Unknown team|No matches before/.test(error.message)) return null;
    throw error;
  }
}

function compare(cases, weights) {
  return cases.map(({fixture,outcome})=>({
    outcome, code:fixture.tournament.code,
    baseline:prediction(fixture,{uefa:false}),
    upgraded:prediction(fixture,{uefa:true,uefaWeights:weights}),
  }));
}

function metrics(rows, version) {
  const count = rows.length;
  if (!count) return {count};
  let logLoss=0, brier=0, hits=0;
  for (const row of rows) {
    const model = row[version];
    logLoss -= Math.log(model.probabilities[row.outcome]);
    brier += outcomes.reduce((sum,key)=>sum+(model.probabilities[key]-Number(key===row.outcome))**2,0);
    hits += Number(model.predictedOutcome===row.outcome);
  }
  return {count,logLoss:logLoss/count,brier:brier/count,accuracy:hits/count};
}

function summary(rows) {
  const paired=rows.filter(r=>r.baseline&&r.upgraded);
  return {
    total:rows.length, baselineAvailable:rows.filter(r=>r.baseline).length,
    upgradedAvailable:rows.filter(r=>r.upgraded).length,
    baseline:metrics(paired,'baseline'), upgraded:metrics(paired,'upgraded'),
  };
}

const development = cases('2026-08-01','2026-09-30');
const test = cases('2026-10-01','2026-11-02');
const tuning = candidates.map(weights=>({weights,...summary(compare(development,weights))}));
tuning.sort((a,b)=>a.upgraded.logLoss-b.upgraded.logLoss);
const selected = tuning[0].weights;
const compared = compare(test,selected);
const report = {
  developmentPeriod:['2026-08-01','2026-09-30'], testPeriod:['2026-10-01','2026-11-02'],
  selected,tuning, test:summary(compared), championsLeague:summary(compared.filter(r=>r.code==='UCL')),
};
fs.writeFileSync(new URL('./data/uefa-backtest.json',import.meta.url),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({...report,tuning:undefined},null,2));
