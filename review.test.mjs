import {test} from 'node:test';
import assert from 'node:assert/strict';
import {hkDate,reviewMatch,summarizeReview,filterReview} from './review.mjs';
const fixture={matchId:'m1',matchCode:'FB1',date:'2026-11-01',kickOffTime:'2026-11-01T20:00:00+08:00',home:{id:'A',name_en:'Alpha',name_ch:'甲隊'},away:{id:'B',name_en:'Beta',name_ch:'乙隊'},tournament:{code:'L1'}};
const old=Array.from({length:12},(_,i)=>({date:`2026-10-${String(i+1).padStart(2,'0')}`,home_id:i%2?'B':'A',away_id:i%2?'A':'B',home_goals:2,away_goals:1,league_code:'L1'}));
const actual={home_goals:2,away_goals:1};
test('Hong Kong day changes at UTC 16:00, not UTC midnight',()=>{assert.equal(hkDate('2026-11-01T15:59:00Z'),'2026-11-01');assert.equal(hkDate('2026-11-01T16:00:00Z'),'2026-11-02');assert.throws(()=>hkDate('2026-11-01'));});
test('changing actual/same-day/future outcomes cannot alter reconstructed predictions',()=>{
 const a=reviewMatch(fixture,actual,{matches:old},[],'2026-11-02T00:00:00Z');
 const b=reviewMatch(fixture,{home_goals:0,away_goals:9},{matches:[...old,{...old[0],date:'2026-11-01',home_goals:99},{...old[0],date:'2026-11-02',away_goals:99}]},[],'2026-11-02T00:00:00Z');
 assert.deepEqual(a.forecast,b.forecast);assert.equal(a.kind,'reconstructed');assert.equal(a.predictionAt,null);assert.equal(a.forecast.xgMatches,0);assert.equal(a.forecast.availabilityApplied,false);
});
test('post-kickoff archive cannot masquerade as a pre-match forecast',()=>{
 const forecast={predictedOutcome:'H',topScores:[{home:2,away:1,probability:0.12}]};
 const record={matchId:'m1',trainingCutoff:fixture.date,recordedAt:'2026-11-01T12:01:00Z',forecast};
 assert.equal(reviewMatch(fixture,actual,{matches:old},[record]).kind,'reconstructed');
 record.recordedAt='2026-11-01T11:00:00Z';const r=reviewMatch(fixture,actual,{matches:old},[record]);assert.equal(r.kind,'saved');assert.equal(r.scoreHit,true);assert.equal(r.outcomeHit,true);
});
test('unknown teams retain actual scores and are excluded from accuracy denominator',()=>{
 const known=reviewMatch(fixture,actual,{matches:old});
 const unknown=reviewMatch({...fixture,matchId:'m2',home:{id:'unknown'}},actual,{matches:old});
 const s=summarizeReview([known,unknown]);assert.equal(s.total,2);assert.equal(s.evaluated,1);assert.equal(s.skipped,1);assert.equal(unknown.outcomeHit,null);assert.equal(summarizeReview([]).outcomeAccuracy,null);
});
test('combined date, league, name and provenance filters are exact',()=>{
 const r=reviewMatch(fixture,actual,{matches:old});
 assert.equal(filterReview([r],{date:'2026-11-01',league:'L1',query:'alpha',kind:'reconstructed'}).length,1);
 assert.equal(filterReview([r],{date:'2026-11-02'}).length,0);assert.equal(filterReview([r],{kind:'saved'}).length,0);
});
