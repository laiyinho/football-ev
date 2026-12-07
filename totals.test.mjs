import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseGoalLine,settleTotal,totalMarket,totalsForFixture,totalReview} from './totals.mjs';
import {normalizeHiLo} from './hkjc.mjs';

test('official slash lines and decimal quarter lines are equivalent',()=>{assert.deepEqual(parseGoalLine('2.5/3.0'),[2.5,3]);assert.deepEqual(parseGoalLine(2.75),[2.5,3]);assert.deepEqual(parseGoalLine('[2/2.5]'),[2,2.5]);for(const x of ['',null,NaN,'2/3','3/2.5','2.3',-1])assert.throws(()=>parseGoalLine(x));});
test('HKJC 1000 stake 1.90 over 2.5/3 pays 1450 at exactly three goals',()=>{const s=settleTotal(3,'2.5/3','O',1.9);assert.equal(s.state,'halfWin');assert.equal((1+s.netReturn)*1000,1450);assert.equal(settleTotal(4,'2.5/3','O',1.9).state,'fullWin');assert.equal(settleTotal(2,'2.5/3','O',1.9).state,'fullLoss');});
test('HKJC over 3/3.5 refunds half the stake at three goals',()=>{assert.equal((1+settleTotal(3,'3/3.5','O',1.9).netReturn)*1000,500);assert.equal(settleTotal(3,'3/3.5','U',1.9).state,'halfWin');assert.equal(settleTotal(2,'2/2.5','U',1.9).state,'halfWin');});
test('integer goal lines push and half goal lines never push',()=>{assert.equal(settleTotal(3,3,'O',2).netReturn,0);assert.equal(settleTotal(3,3,'U',2).state,'push');assert.equal(settleTotal(3,2.5,'U',2).state,'fullLoss');assert.equal(settleTotal(2,2.5,'U',2).state,'fullWin');});
test('all five probability states normalize and fair odds yield zero EV',()=>{
 for(const line of [0,2,2.25,2.5,2.75,3,3.25,3.5]){const m=totalMarket(2.7,line);for(const s of m.selections){assert.ok(Math.abs(Object.values(s.probabilities).reduce((a,b)=>a+b)-1)<1e-12);if(s.fairOdds>1)assert.ok(Math.abs(totalMarket(2.7,line,{[s.side]:s.fairOdds}).selections.find(x=>x.side===s.side).evPerDollar)<1e-12);}}
});
test('half-goal EV matches binary formula, quarter EV includes half payouts',()=>{
 const s=totalMarket(2.8,2.5,{O:1.9}).selections[0];assert.ok(Math.abs(s.evPerDollar-(s.winProbability*1.9-1))<1e-12);
 const q=totalMarket(2.8,2.75,{O:1.9}).selections[0],p=q.probabilities;assert.ok(Math.abs(q.evPerDollar-(0.9*p.fullWin+0.45*p.halfWin-0.5*p.halfLoss-p.fullLoss))<1e-12);assert.ok(Math.abs(q.evPerDollar-(q.winProbability*1.9-1))>0.01);
});
test('missing odds do not create EV and zero expected goals remains valid',()=>{assert.equal(totalMarket(2.5,2.5).selections[0].evPerDollar,null);assert.equal(totalMarket(0,0).selections[0].probabilities.push,1);assert.throws(()=>totalMarket(NaN,2.5));assert.throws(()=>totalMarket(2,2.5,{O:0}));});
const match=()=>({status:'PREEVENT',kickOffTime:'2026-11-03T04:00:00+08:00',foPools:[{id:'p',oddsType:'HIL',status:'SELLINGSTARTED',lines:[{lineId:'1',main:true,condition:'2.5/3.0',status:'AVAILABLE',combinations:[{str:'L',currentOdds:'1.75',status:'AVAILABLE'},{str:'H',currentOdds:'1.95',status:'AVAILABLE'}]}]}]});
test('HiLo importer maps H/L by code and respects every selling status',()=>{
 const now=Date.parse('2026-11-02T00:00:00Z'),m=match();const p=normalizeHiLo(m,now)[0];assert.deepEqual(p.odds,{O:1.95,U:1.75});assert.equal(p.available,true);
 for(const type of ['live','pool','line','selection','format','duplicate']){const x=match();if(type==='live')x.status='FIRSTHALF';if(type==='pool')x.foPools[0].status='SELLINGSTOPPED';if(type==='line')x.foPools[0].lines[0].status='SUSPENDED';if(type==='selection')x.foPools[0].lines[0].combinations[0].status='SUSPENDED';if(type==='format')x.foPools[0].lines[0].condition='unknown';if(type==='duplicate')x.foPools[0].lines.push({...x.foPools[0].lines[0]});assert.equal(normalizeHiLo(x,now)[0].available,false,type);}
});
test('unknown lines fail closed while historical reference lines never invent odds',()=>{const t=totalsForFixture({hilo:[{line:'unknown',available:false}]},{expectedGoals:{home:1,away:1}});assert.equal(t[0].analysis,null);const r=totalReview({forecast:{expectedGoals:{home:1.7,away:1.2}},actual:{home:2,away:1}},2.5);assert.equal(r.actualGoals,3);assert.equal(r.selection.odds,null);assert.equal(r.selection.evPerDollar,null);});
