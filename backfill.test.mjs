import {test} from 'node:test';
import assert from 'node:assert/strict';
import {monthRanges,mergeSnapshots} from './backfill.mjs';
import {evaluatePeriod} from './compare-history.mjs';

test('monthly chunks cover partial months and leap day without gaps',()=>{
 assert.deepEqual(monthRanges('2024-01-30','2024-03-02'),[['2024-01-30','2024-01-31'],['2024-02-01','2024-02-29'],['2024-03-01','2024-03-02']]);assert.throws(()=>monthRanges('2026-02-30','2026-03-01'));
});
test('later score revisions and exclusions win regardless of input order',()=>{
 const old={startDate:'2025-11-01',endDate:'2025-11-30',fetchedAt:'2026-11-01T00:00:00Z',matches:[{match_id:'1',date:'2025-11-01',home_goals:1},{match_id:'2',date:'2025-11-02'}],excluded:[]};
 const recent={...old,fetchedAt:'2026-11-02T00:00:00Z',matches:[{match_id:'1',date:'2025-11-01',home_goals:2}],excluded:[{matchId:'2'}]};const r=mergeSnapshots([recent,old]);assert.equal(r.matches.length,1);assert.equal(r.matches[0].home_goals,2);assert.equal(r.excluded.length,1);
});
test('window comparisons use identical test matches and strictly prior training',()=>{
 const rows=[{date:'2026-08-01',league_code:'L',home_id:'A',away_id:'B',home_goals:1,away_goals:0},{date:'2026-09-01',league_code:'L',home_id:'A',away_id:'B',home_goals:2,away_goals:0},{date:'2026-09-02',league_code:'L',home_id:'A',away_id:'B',home_goals:0,away_goals:2}];
 const predictor=(past,h,a,date,options)=>{assert.ok(past.every(r=>r.date<date));if(date==='2026-09-02'&&options.lookbackDays===30)throw Error('Unknown team');return {probabilities:{H:0.5,D:0.2,A:0.3},predictedOutcome:'H',outcomeProbability:0.5,topScores:[{home:1,away:0}]};};
 const r=evaluatePeriod(rows,'2026-09-01','2026-09-30',{predictor});assert.equal(r.total,2);assert.equal(r.paired,1);assert.equal(r.available[30],1);assert.equal(r.available[365],2);assert.ok(Object.values(r.models).every(m=>m.count===1));
});
