import {test} from 'node:test';
import assert from 'node:assert/strict';
import {predict,scoreDistribution,fixturePrediction} from './model.mjs';
import {availability,confirmedStarters} from './enrich.mjs';

test('Asian club forecasts combine earlier regional and domestic matches, isolated by region and gender', () => {
  const row=(date,league_code,home_id,away_id,home_goals=2,away_goals=1)=>({
    date,league_code,home_id,away_id,home_goals,away_goals,home:home_id,away:away_id,
  });
  const history=[
    row('2026-06-12','ACL','japan','korea'),
    row('2026-06-13','AC2','jp2','kr2',4,0),
    row('2026-06-14','JV1','japan','jp2'),
    row('2026-06-16','JD1','japan','jp2'),
    row('2026-06-17','KD1','korea','kr2'),
  ];
  const fixture={date:'2026-06-28',home:{id:'japan'},away:{id:'korea'},tournament:{code:'ACL'}};
  const forecast=fixturePrediction(fixture,{matches:history});
  assert.equal(forecast.crossLeague.region,'亞洲');
  assert.equal(forecast.crossLeague.home.domesticMatches,2);
  assert.equal(forecast.trainingMatches,2);
  const extra=[
    row(fixture.date,'JD1','japan','jp2',99,0),
    row('2026-06-20','ACLW','x','y',99,0),
    row('2026-06-20','LBC','z','w',99,0),
  ];
  assert.deepEqual(fixturePrediction(fixture,{matches:[...history,...extra]}),forecast);
  assert.equal(fixturePrediction(fixture,{matches:history,modelSettings:{crossLeague:false}}).trainingMatches,1);
});

test('UEFA forecasts use completed coefficients and only earlier domestic and continental results', () => {
  const home={id:'athens',name_en:'AEK Athens'}, away={id:'madrid',name_en:'Real Madrid'};
  const row=(date,league_code,h,a,home_goals,away_goals)=>({
    date,league_code,home_id:h.id,away_id:a.id,home:h.name_en,away:a.name_en,home_goals,away_goals,
  });
  const barcelona={id:'barcelona',name_en:'Barcelona'};
  const records=[
    row('2026-06-12','UCL',home,away,1,2),
    row('2026-06-20','UEF',home,barcelona,1,0),
    row('2026-06-22','SFL',away,barcelona,3,1),
  ];
  const fixture={date:'2026-06-28',home,away,tournament:{code:'UCL'}};
  const forecast=fixturePrediction(fixture,{matches:records});
  assert.equal(forecast.uefa.away.coefficient,143.5);
  assert.equal(forecast.uefa.away.domesticMatches,1);
  assert.equal(forecast.uefa.home.europeanMatches,2);
  assert.equal(forecast.trainingMatches,2);
  const later=[
    row(fixture.date,'SFL',away,barcelona,9,0),
    row('2026-07-01','UEC',home,barcelona,9,0),
  ];
  assert.deepEqual(fixturePrediction(fixture,{matches:[...records,...later]}),forecast);
  assert.equal(fixturePrediction({...fixture,date:'2026-07-01'},{matches:records}).uefa.away.coefficient,144.5);
  const baseline=fixturePrediction(fixture,{matches:records,modelSettings:{uefa:false}});
  assert.notDeepEqual(forecast.probabilities,baseline.probabilities);
});
const rows=Array.from({length:24},(_,i)=>({date:`2026-10-${String(i+1).padStart(2,'0')}`,home:i%2?'B':'A',away:i%2?'A':'B',hg:2,ag:1}));
test('score distribution sums to one and five scores are ranked',()=>{const p=scoreDistribution(1.6,0.9);assert.ok(Math.abs(Object.values(p.probabilities).reduce((s,x)=>s+x)-1)<1e-12);assert.equal(p.topScores.length,5);assert.ok(p.topScores.every((s,i)=>!i||s.probability<=p.topScores[i-1].probability));assert.equal(p.predictedOutcome,'H');});
test('training windows exclude older games at the exact boundary',()=>{const m=[...rows,{date:'2026-09-30',home:'A',away:'B',hg:99,ag:0}];const p=predict(m,'A','B','2026-11-01',{lookbackDays:30});assert.equal(p.trainingStart,'2026-10-02');assert.equal(p.trainingMatches,23);assert.deepEqual(p,predict(rows,'A','B','2026-11-01',{lookbackDays:30}));assert.throws(()=>predict(rows,'A','B','2026-11-01',{lookbackDays:-1}));});
test('future/same-day goals and xG do not leak',()=>{const base=predict(rows,'A','B','2026-11-03');assert.deepEqual(base,predict([...rows,{date:'2026-11-03',home:'A',away:'B',hg:99,ag:0}],'A','B','2026-11-03'));});
test('xG is used only if observed before kickoff',()=>{const x=rows.map(r=>({...r,xg:{home:0.2,away:3,observedAt:'2026-11-02T00:00:00Z'}}));const enabled=predict(x,'A','B','2026-11-03',{kickOffTime:'2026-11-03T00:00:00Z'});assert.equal(enabled.xgMatches,24);assert.ok(enabled.expectedGoals.home<predict(rows,'A','B','2026-11-03').expectedGoals.home);const future=x.map(r=>({...r,xg:{...r.xg,observedAt:'2026-11-04T00:00:00Z'}}));assert.equal(predict(future,'A','B','2026-11-03').xgMatches,0);});
test('stale or post-kickoff availability cannot shift forecasts',()=>{const context={observedAt:'2026-11-04T00:00:00Z',factors:{home:0.8,away:1.1},adjustments:[{}]};const options={kickOffTime:'2026-11-03T04:00:00+08:00',context};assert.equal(predict(rows,'A','B','2026-11-03',options).availabilityApplied,false);context.observedAt='2026-11-02T00:00:00Z';assert.equal(predict(rows,'A','B','2026-11-03',options).availabilityApplied,true);context.observedAt='2026-10-01T00:00:00Z';assert.equal(predict(rows,'A','B','2026-11-03',options).availabilityApplied,false);});
test('joint fit responds to opposing team schedule',()=>{const records=[];for(let i=0;i<12;i++){const date='2026-10-01';records.push({date,home:'A',away:'C',hg:2,ag:1},{date,home:'B',away:'D',hg:2,ag:1},{date,home:'C',away:'D',hg:4,ag:0});}const p=predict(records,'A','B','2026-11-03');assert.ok(p.strength.home.attack>p.strength.away.attack,'Same scoring versus stronger defence receives higher attack strength');});
test('availability does not count old injuries twice, and handles null chance',()=>{const p={id:1,web_name:'Player',first_name:'A',second_name:'Player',element_type:3,status:'d',minutes:500,expected_goal_involvements:'3',chance_of_playing_this_round:50,news_added:'2026-10-28T00:00:00Z'};assert.equal(availability([p],{},'2026-10-30T00:00:00Z','2026-11-02T00:00:00Z').adjustments.length,0);assert.ok(availability([p],{},'2026-10-25T00:00:00Z','2026-11-02T00:00:00Z').attackFactor<1);assert.equal(availability([{...p,chance_of_playing_this_round:null}],{},'2026-10-25T00:00:00Z','2026-11-02T00:00:00Z').adjustments.length,0);});
test('a roster is not confirmed without exactly 11 explicit starters',()=>{const summary={header:{competitions:[{status:{type:{state:'pre'}}}]},rosters:[{homeAway:'home',roster:Array.from({length:11},(_,i)=>({starter:true,athlete:{id:i,displayName:'P'+i}}))}]};assert.equal(confirmedStarters(summary,'home').length,11);summary.rosters[0].roster[0].starter=false;assert.equal(confirmedStarters(summary,'home').length,0);});
