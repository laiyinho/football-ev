import {test} from 'node:test';
import assert from 'node:assert/strict';
import {request,normalizeOdds,normalizeResult,fetchResults,calculateEV,validDate,hongKongDate,toCsv} from './hkjc.mjs';

const now=Date.parse('2026-11-01T17:00:00Z');
function match(overrides={}) {
  return {id:'123',frontEndId:'FB123',kickOffTime:'2026-11-02T03:00:00+08:00',status:'PREEVENT',
    homeTeam:{id:'home',name_en:'Home FC',name_ch:'主隊'},awayTeam:{id:'away',name_en:'Away FC',name_ch:'客隊'},
    tournament:{code:'EPL',name_en:'English Premier',name_ch:'英超'},
    foPools:[{id:'pool',oddsType:'HAD',status:'SELLINGSTARTED',inplay:true,lines:[{main:true,status:'AVAILABLE',combinations:[
      {str:'A',status:'AVAILABLE',currentOdds:'3.40'},
      {str:'H',status:'AVAILABLE',currentOdds:'2.10'},
      {str:'D',status:'AVAILABLE',currentOdds:'3.30'},
    ]}]}],...overrides};
}
const response=data=>({ok:true,json:async()=>({data})});

test('HAD uses selection codes and supports in-play flag on pre-match pool',()=>{
  const f=normalizeOdds(match(),now);
  assert.deepEqual(f.had.odds,{H:2.1,D:3.3,A:3.4});
  assert.equal(f.had.available,true);
  assert.equal(f.date,'2026-11-02');
});
test('live, stopped, expired and malformed odds are never eligible',()=>{
  assert.equal(normalizeOdds(match({status:'FIRSTHALF'}),now).had.available,false);
  assert.equal(normalizeOdds(match(),now+86400000).had.available,false);
  for(const field of ['pool','line','selection','invalid','duplicate']) {
    const m=match(), pool=m.foPools[0], line=pool.lines[0];
    if(field==='pool') pool.status='SELLINGSTOPPED';
    if(field==='line') line.status='SUSPENDED';
    if(field==='selection') line.combinations[0].status='SUSPENDED';
    if(field==='invalid') line.combinations[0].currentOdds='---';
    if(field==='duplicate') line.combinations.push({...line.combinations[0]});
    assert.equal(normalizeOdds(m,now).had.available,false,field);
  }
});
test('full-time goals use latest confirmed sequence, excluding corners and extra time',()=>{
  const score={resultType:1,stageId:5,resultConfirmType:2,payoutConfirmed:true,homeResult:2,awayResult:1,sequence:10};
  const m=match({results:[score,{...score,sequence:9,homeResult:0},{...score,stageId:9,homeResult:4},{...score,resultType:2,homeResult:8}]});
  assert.equal(normalizeResult(m).home_goals,2);
  assert.equal(normalizeResult({...m,results:[{...score,payoutConfirmed:false}]}),null);
  assert.equal(normalizeResult({...m,poolInfo:{refundPools:['HAD']}}),null);
});
test('20-row inclusive pagination downloads every row',async()=>{
  const calls=[];
  const result=await fetchResults('2026-10-01','2026-10-02',{fetchImpl:async(url,options)=>{
    const {variables:v}=JSON.parse(options.body); calls.push(v);
    return response({matchNumByDate:{total:21},matches:Array.from({length:v.startIndex===1?20:1},(_,i)=>match({id:String(v.startIndex+i)}))});
  }});
  assert.deepEqual(calls.map(v=>[v.startIndex,v.endIndex]),[[1,20],[21,40]]);
  assert.equal(result.snapshot.total,21);
  assert.equal(result.snapshot.excluded.length,21);
});
test('partial, duplicate and changing pages fail instead of exporting incomplete history',async()=>{
  for(const fault of ['partial','duplicate','changed']) {
    let calls=0;
    const fetchImpl=async()=>{
      calls++;
      const count=fault==='partial'?0:20;
      return response({matchNumByDate:{total:fault==='changed' && calls>1?22:21},matches:Array.from({length:count},(_,i)=>match({id:String(i)}))});
    };
    await assert.rejects(fetchResults('2026-10-01','2026-10-02',{fetchImpl}));
  }
});
test('transport and GraphQL failures stay distinct from empty results',async()=>{
  await assert.rejects(request('query',{},async()=>({ok:false,status:503,text:async()=>'Unavailable'})),/HTTP 503/);
  await assert.rejects(request('query',{},async()=>({ok:true,json:async()=>({errors:[{message:'Failure'}],data:{matches:[]}})})),/GraphQL/);
  await assert.rejects(request('query',{},async()=>response({})),/missing matches/);
});
test('EV trains within league using stable IDs and refuses live matches',()=>{
  const fixture=normalizeOdds(match(),now);
  const m={date:'2026-10-01',home_id:'home',away_id:'away',home_goals:2,away_goals:1,league_code:'EPL'};
  const base=calculateEV(fixture,{matches:[m]},now);
  const withOthers=calculateEV(fixture,{matches:[m,{...m,league_code:'OTHER',home_goals:99},{...m,date:'2026-11-02',home_goals:99}]},now);
  assert.deepEqual(base,withOthers);
  assert.equal(base.trainingMatches,1);
  assert.equal(base.selections[0].evPerDollar,base.probabilities.H*2.1-1);
  assert.throws(()=>calculateEV({...fixture,status:'FIRSTHALF'},{matches:[m]},now));
});
test('real dates, Hong Kong midnight and CSV escaping',()=>{
  assert.throws(()=>validDate('2026-02-30'));
  assert.throws(()=>validDate('2026-11-2'));
  assert.equal(hongKongDate('2026-11-01T17:00:00Z'),'2026-11-02');
  assert.match(toCsv([{home:'A, "FC"'}],['home']),/"A, ""FC"""/);
});
