import fs from 'node:fs';
import {buildReview} from '../../build-review.mjs';
import './sync-feed.mjs';
const dir=new URL('./dist/',import.meta.url);
fs.mkdirSync(dir,{recursive:true});
const odds=JSON.parse(fs.readFileSync(new URL('../../data/hkjc-odds.json',import.meta.url)));
const {history:results,review}=buildReview();
const enrichmentFile=new URL('../../data/enrichment.json',import.meta.url);
const enrichment=fs.existsSync(enrichmentFile)?JSON.parse(fs.readFileSync(enrichmentFile)):{};
const validationFile=new URL('../../data/history-comparison.json',import.meta.url);
const validation=fs.existsSync(validationFile)?JSON.parse(fs.readFileSync(validationFile)):null;
fs.writeFileSync(new URL('data.json',dir),JSON.stringify({odds,results,enrichment,review,validation}));
for(const name of ['model','uefa-model','uefa-data','cross-league-model']){
  const source=fs.readFileSync(new URL(`../../${name}.mjs`,import.meta.url),'utf8');
  fs.writeFileSync(new URL(`${name}.js`,dir),source.replace(/'(\.\/(?:uefa-(?:model|data)|cross-league-model))\.mjs'/g,"'$1.js'"));
}
fs.copyFileSync(new URL('../../totals.mjs',import.meta.url),new URL('totals.js',dir));
fs.writeFileSync(new URL('review.js',dir),fs.readFileSync(new URL('../../review.mjs',import.meta.url),'utf8').replace("'./model.mjs'","'./model.js'"));
console.log(`Dashboard data: ${odds.fixtures.length} fixtures, ${results.matches.length} results`);
