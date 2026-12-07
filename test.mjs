import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {csv,history,predict,ev} from './predict.mjs';
const matches=history(fs.readFileSync('example.csv','utf8'));
test('EV includes returned stake',()=>{assert.ok(Math.abs(ev(0.55,2)-0.1)<1e-12);assert.equal(ev(0.5,2),0);assert.throws(()=>ev(0.5,NaN));});
test('probabilities sum to one and future results cannot leak',()=>{
  const p=predict(matches,'Team A','Team B','2026-02-01');
  assert.ok(Math.abs(Object.values(p.probabilities).reduce((a,b)=>a+b)-1)<1e-12);
  assert.deepEqual(p,predict([...matches,{date:'2026-02-01',home:'Team A',away:'Team B',hg:99,ag:0}],'Team A','Team B','2026-02-01'));
  assert.throws(()=>predict(matches,'Unknown','Team B','2026-02-01'));
});
test('CSV quoted names and validation',()=>{assert.equal(csv('home,away\n"A, FC",B')[0].home,'A, FC');assert.throws(()=>history('date,home,away,home_goals,away_goals\n2026-01-01,A,B,-1,0'));});
