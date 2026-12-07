import fs from 'node:fs';
import {legacyPredict} from './predict.mjs';
import {predict} from './model.mjs';
const history=JSON.parse(fs.readFileSync('data/hkjc-results.json'));
const leagues=new Map();for(const r of history.matches){if(!leagues.has(r.league_code))leagues.set(r.league_code,[]);leagues.get(r.league_code).push(r);}
const metrics={legacy:{logLoss:0,brier:0},opponent:{logLoss:0,brier:0}};let evaluated=0;
for(const rows of leagues.values()){
  const mapped=rows.map(r=>({date:r.date,home:r.home_id,away:r.away_id,hg:r.home_goals,ag:r.away_goals}));
  for(const m of mapped){const past=mapped.filter(r=>r.date<m.date);if(past.length<30)continue;
    let a,b;try{a=legacyPredict(past,m.home,m.away,m.date);b=predict(past,m.home,m.away,m.date);}catch{continue;}
    const truth=m.hg>m.ag?'H':m.hg===m.ag?'D':'A';evaluated++;
    for(const [name,p]of [['legacy',a],['opponent',b]]){metrics[name].logLoss-=Math.log(Math.max(1e-15,p.probabilities[truth]));metrics[name].brier+=['H','D','A'].reduce((s,k)=>s+(p.probabilities[k]-(k===truth?1:0))**2,0);}
  }
}
if(!evaluated)throw Error('No eligible validation matches');for(const m of Object.values(metrics)){m.logLoss/=evaluated;m.brier/=evaluated;}
const result={evaluated,range:[history.startDate,history.endDate],metrics,note:'Date-ordered, same-league folds; lower scores are better. Current-only xG/injury/lineup snapshots are excluded to prevent leakage. No ROI or advanced-feature validation.'};
fs.writeFileSync('data/model-validation.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));
