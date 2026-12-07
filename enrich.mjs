import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import {saveJson} from './hkjc.mjs';
const FPL='https://fantasy.premierleague.com/api/';
const ESPN='https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1/';
const canonical=s=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]/g,'');
const aliases={'newcastleunited':'newcastle','manchestercity':'mancity','manchesterunited':'manutd','tottenhamhotspur':'spurs','tottenham':'spurs','nottinghamforest':'nottmforest','coventry':'coventrycity','hull':'hullcity','ipswich':'ipswichtown','leedsunited':'leeds'};
const key=s=>aliases[canonical(s)]??canonical(s);
async function json(url){const r=await fetch(url,{signal:AbortSignal.timeout(25000)});if(!r.ok)throw Error(`HTTP ${r.status}: ${url}`);return r.json();}
async function parallel(values,work){let cursor=0;await Promise.all(Array.from({length:4},async()=>{while(cursor<values.length){const i=cursor++;await work(values[i],i);}}));}

export function confirmedStarters(summary,side){
  if(summary.header?.competitions?.[0]?.status?.type?.state!=='pre')return [];
  const roster=summary.rosters?.find(r=>r.homeAway===side);
  const starters=(roster?.roster??[]).filter(p=>p.starter===true).map(p=>({id:p.athlete?.id,name:p.athlete?.displayName??p.athlete?.fullName}));
  return starters.length===11 && starters.every(p=>p.name)?starters:[];
}

export function availability(players,fixture,lastKickoff,observedAt,confirmed=[]){
  const rank=p=>Number(p.minutes)||0;
  const position={1:'GK',2:'DEF',3:'MID',4:'FWD'};
  const chance=p=>{
    const value=p.chance_of_playing_this_round;
    return Number.isFinite(value)?value/100:['i','s','u'].includes(p.status)?0:p.status==='a'?1:null;
  };
  const expected=[];
  for(const [pos,count]of [[1,1],[2,4],[3,4],[4,2]]){
    expected.push(...players.filter(p=>p.element_type===pos&&rank(p)>0&&chance(p)!==0).sort((a,b)=>rank(b)*(chance(b)??0.5)-rank(a)*(chance(a)??0.5)).slice(0,count).map(p=>({id:String(p.id),name:p.web_name,position:position[pos]})));
  }
  if(expected.length<11){const ids=new Set(expected.map(p=>p.id));expected.push(...players.filter(p=>p.element_type!==1&&rank(p)>0&&chance(p)!==0&&!ids.has(String(p.id))).sort((a,b)=>rank(b)-rank(a)).slice(0,11-expected.length).map(p=>({id:String(p.id),name:p.web_name,position:position[p.element_type]})));}
  const injuries=players.filter(p=>p.status!=='a'&&p.status!=='u').map(p=>({id:String(p.id),name:p.web_name,status:p.status,news:p.news,newsAdded:p.news_added,chance:chance(p),minutes:p.minutes}));
  const attackTotal=players.reduce((s,p)=>s+Number(p.expected_goal_involvements||0),0);
  const defenceTotal=players.filter(p=>p.element_type<=2).reduce((s,p)=>s+rank(p),0);
  let attackLoss=0,defenceLoss=0;const adjustments=[];
  // Only new availability changes since the last completed fixture are incremental.
  for(const p of players){
    if(p.status==='u'||rank(p)<90)continue;
    const announced=Date.parse(p.news_added);
    const fresh=Number.isFinite(announced)&&announced>Date.parse(lastKickoff)&&announced<=Date.parse(observedAt);
    let absent=chance(p)===null?0:1-chance(p),reason='recent availability news';
    if(confirmed.length===11){
      const found=confirmed.some(x=>key(x.name)===key(p.first_name+' '+p.second_name)||key(x.name)===key(p.web_name));
      if(found)absent=0;
      // Names absent from the XI may still be substitutes; use only a recent injury here.
    }
    if(!fresh||absent<=0)continue;
    const a=attackTotal?Number(p.expected_goal_involvements||0)/attackTotal*absent:0;
    const d=defenceTotal&&p.element_type<=2?rank(p)/defenceTotal*absent:0;
    attackLoss+=a;defenceLoss+=d;
    adjustments.push({player:p.web_name,absenceProbability:absent,reason,attackShare:a,defenceShare:d});
  }
  let lineupFactor=1,matchedLineup=0;
  if(confirmed.length===11){
    const actual=confirmed.map(c=>{const matches=players.filter(p=>key(c.name)===key(p.first_name+' '+p.second_name)||key(c.name)===key(p.web_name));return matches.length===1?matches[0]:null;});
    matchedLineup=actual.filter(Boolean).length;
    if(matchedLineup===11&&expected.length===11&&new Set(actual.map(p=>p.id)).size===11){
      const per90=p=>(Number(p.expected_goal_involvements||0)+0.6)/(rank(p)/90+3);
      const normal=expected.map(x=>players.find(p=>String(p.id)===x.id));
      const ratio=actual.reduce((s,p)=>s+per90(p),0)/normal.reduce((s,p)=>s+per90(p),0);
      lineupFactor=Math.max(0.85,Math.min(1.15,1+0.5*(ratio-1)));
      adjustments.push({player:'Confirmed XI',reason:'Fully matched confirmed XI vs minutes-based XI; smoothed xGI per 90, scenario only',factor:lineupFactor});
      // XI comparison supersedes attack absence penalties to avoid counting twice.
      attackLoss=0;
    }
  }
  return {injuries,estimatedXI:expected,lineup:{status:confirmed.length===11?'confirmed':'not_announced',players:confirmed,matchedPlayers:matchedLineup},
    attackFactor:(1-Math.min(0.15,attackLoss*0.5))*lineupFactor,concessionFactor:1+Math.min(0.10,defenceLoss*0.3),adjustments};
}

export async function enrich(){
  const odds=JSON.parse(fs.readFileSync('data/hkjc-odds.json')),history=JSON.parse(fs.readFileSync('data/hkjc-results.json'));
  const fetchedAt=new Date().toISOString();
  const [bootstrap,fixtures]=await Promise.all([json(FPL+'bootstrap-static/'),json(FPL+'fixtures/')]);
  const raw={bootstrap,fixtures,keepers:{},summaries:{},scoreboards:{}};
  const teamById=new Map(bootstrap.teams.map(t=>[t.id,t]));
  const hkjcTeams=new Map(history.matches.flatMap(r=>[[key(r.home),r.home_id],[key(r.away),r.away_id]]));
  for(const f of odds.fixtures)for(const t of [f.home,f.away])hkjcTeams.set(key(t.name_en),t.id);
  const mapTeam=id=>hkjcTeams.get(key(teamById.get(id)?.name??''));
  const keeperStats=new Map();
  const keepers=bootstrap.elements.filter(p=>p.element_type===1&&p.minutes>0);
  const failures=[];
  console.log(`Fetching ${keepers.length} goalkeeper match histories for xG reconstruction…`);
  await parallel(keepers,async p=>{try{
    const d=await json(FPL+`element-summary/${p.id}/`);raw.keepers[p.id]=d;
    for(const row of d.history??[]){
      if(row.minutes<=0||!Number.isFinite(Number(row.expected_goals_conceded))||row.expected_goals_conceded===null||row.expected_goals_conceded===undefined)continue;
      const fixture=fixtures.find(f=>f.id===row.fixture);
      if(!fixture?.finished||Date.parse(fixture.kickoff_time)>=Date.parse(fetchedAt))continue;
      const side=row.was_home?'home':'away',entry=keeperStats.get(row.fixture)??{};
      entry[side]??={minutes:0,xga:0};entry[side].minutes+=row.minutes;entry[side].xga+=Number(row.expected_goals_conceded);keeperStats.set(row.fixture,entry);
    }
  }catch(e){failures.push({player:p.id,error:e.message});}});
  const xgByMatchId={},xgUnmatched=[];
  for(const [id,s]of keeperStats){
    // A full 90 minutes of goalkeeping coverage on BOTH sides is mandatory.
    if(s.home?.minutes!==90||s.away?.minutes!==90)continue;
    const f=fixtures.find(x=>x.id===id),home=mapTeam(f.team_h),away=mapTeam(f.team_a);
    const date=new Date(Date.parse(f.kickoff_time)+8*3600000).toISOString().slice(0,10);
    const matches=history.matches.filter(r=>r.home_id===home&&r.away_id===away&&r.date===date&&r.home_goals===f.team_h_score&&r.away_goals===f.team_a_score);
    if(matches.length!==1){xgUnmatched.push(id);continue;}
    xgByMatchId[matches[0].match_id]={home:s.away.xga,away:s.home.xga,observedAt:fetchedAt,source:'FPL goalkeeper on-pitch xGC; both sides 90-minute coverage',fixtureId:id};
  }
  const contexts={};
  const currentEvent=bootstrap.events.find(e=>e.is_current)?.id;
  const targets=odds.fixtures.filter(f=>/English Premier/.test(f.tournament.name_en)&&Date.parse(f.kickOffTime)>Date.parse(fetchedAt));
  for(const f of targets){
    const ht=bootstrap.teams.find(t=>key(t.name)===key(f.home.name_en)),at=bootstrap.teams.find(t=>key(t.name)===key(f.away.name_en));
    const ff=fixtures.filter(x=>x.team_h===ht?.id&&x.team_a===at?.id&&Math.abs(Date.parse(x.kickoff_time)-Date.parse(f.kickOffTime))<3600000);
    if(!ht||!at||ff.length!==1){failures.push({match:f.matchId,error:'Exact FPL fixture mapping unavailable'});continue;}
    let summary={};
    try{
      const date=ff[0].kickoff_time.slice(0,10).replaceAll('-','');
      const board=raw.scoreboards[date]??await json(ESPN+'scoreboard?dates='+date);raw.scoreboards[date]=board;
      const events=board.events?.filter(e=>e.competitions?.[0]?.competitors.some(c=>c.homeAway==='home'&&key(c.team.shortDisplayName??c.team.displayName)===key(ht.name))&&e.competitions[0].competitors.some(c=>c.homeAway==='away'&&key(c.team.shortDisplayName??c.team.displayName)===key(at.name))&&Math.abs(Date.parse(e.date)-Date.parse(f.kickOffTime))<3600000)??[];
      if(events.length===1){summary=await json(ESPN+'summary?event='+events[0].id);raw.summaries[f.matchId]=summary;}
    }catch(e){failures.push({match:f.matchId,error:e.message});}
    const side=(team,which)=>{
      const last=fixtures.filter(x=>x.finished&&[x.team_h,x.team_a].includes(team.id)&&Date.parse(x.kickoff_time)<Date.parse(fetchedAt)).sort((a,b)=>Date.parse(b.kickoff_time)-Date.parse(a.kickoff_time))[0];
      // Use the right FPL round flag. Future rounds beyond next cannot be inferred.
      const players=bootstrap.elements.filter(p=>p.team===team.id).map(p=>({...p,chance_of_playing_this_round:ff[0].event===currentEvent?p.chance_of_playing_this_round:ff[0].event===currentEvent+1?p.chance_of_playing_next_round:null}));
      return availability(players,ff[0],last?.kickoff_time??fetchedAt,fetchedAt,confirmedStarters(summary,which));
    };
    const home=side(ht,'home'),away=side(at,'away');
    contexts[f.matchId]={observedAt:fetchedAt,fixtureId:ff[0].id,source:FPL,sourceLineup:ESPN,home,away,
      factors:{home:home.attackFactor*away.concessionFactor,away:away.attackFactor*home.concessionFactor},
      adjustments:[...home.adjustments.map(x=>({...x,side:'home'})),...away.adjustments.map(x=>({...x,side:'away'}))],
      method:'Uncalibrated scenario: new absence weighted by xGI share (attack cap -15%) and defender/GK minute share (concession cap +10%); older absences not applied again.'};
  }
  const result={schemaVersion:1,fetchedAt,sources:[FPL,ESPN],coverage:'English Premier League only; other competitions fall back to goals + opponent strength',xgByMatchId,contexts,failures,xgUnmatched};
  saveJson('data/enrichment.json',result);saveJson(`data/raw/enrichment-${fetchedAt.replace(/[:.]/g,'-')}.json`,raw);
  console.log(`Saved ${Object.keys(xgByMatchId).length} matched xG histories, ${Object.keys(contexts).length} availability contexts; ${failures.length} fetch/mapping warnings`);
  return result;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)enrich().catch(e=>{console.error(e.message);process.exitCode=1;});
