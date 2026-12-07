const day = 86400000;
const regions = [
  ['歐洲', 'UCL UEC UEF USC', [
    ['EPL ED1 ED2 ED3','EFA ELC ELT ESH'],
    ['GSL GD2','GSC GCC'], ['SFL SF2','SFC SSC'], ['FFL FF2','FFA FCT'],
    ['ISA','IFC ISC'], ['DFL DF2','DAC DSC'], ['BFL','BFC BSC'],
    ['PFL','PFC PLC PSC'], ['SPL','SLC SFA'], ['RPL','RFC RSC'],
    ['NTL','NWC'], ['SAL','SWC'], ['FVL',''], ['DK1','DKC'],
    ['AT1','ATC'], ['SU1','SUC'],
  ]],
  ['亞洲', 'ACL AC2 ACGL', [
    ['JD1 JD2 JV1','JLC JEC JV2'], ['KD1 KD2','KFA'],
    ['SDL','SKC'], ['UPR','ULP UPP'], ['QSL','QSC QAC'], ['TL1',''],
    ['AD1 ANS AVC AQL','AFA AD2'],
  ]],
  ['南美洲', 'LBC SAC SAS', [
    ['BD1 BD2','BDC BPC'], ['APL','AGC AUC'], ['CD1','CHC CSC'], ['UD1','UDC'],
  ]],
  ['中北美洲', 'CNC LCP', [['MLS USL','MLC'], ['MXL MD1','MCC']]],
  ['歐洲女子', 'UCLW UECW', [
    ['EPLW','EFAW ELCW'], ['GSLW','GSCW'], ['SFLW','SFCW SSCW'],
    ['FFLW','FFAW'], ['ISAW','IFCW ISCW'], ['DFLW','DACW DSCW'],
    ['SPLW','SLCW SFAW'], ['RPLW','RFCW'], ['NTLW','NWCW'], ['SALW','SWCW'],
  ]],
  ['亞洲女子', 'ACLW', [['JD1W','JECW JLCW'], ['KD1W',''], ['AD1W','']]],
  ['南美洲女子', 'LBCW', [['BD1W','BPCW'], ['APLW','']]],
  ['中北美洲女子', '', [['MLSW',''], ['MXLW','']]],
  ['非洲', '', []], ['大洋洲', '', []],
];

const byLeague = new Map();
const byCup = new Map();
const regionByName = new Map();
for (const [label, competitionCodes, countries] of regions) {
  const region = {label, women:label.includes('女子'), leagues:new Set(), cups:new Set(competitionCodes.split(' ').filter(Boolean))};
  regionByName.set(label,region);
  for (const code of region.cups) byCup.set(code,region);
  for (const [leagueCodes, cupCodes] of countries) {
    const leagues = new Set(leagueCodes.split(' '));
    const cups = new Set(cupCodes.split(' ').filter(Boolean));
    const country = {label:'本土盃賽',women:region.women,region,leagues,cups};
    for (const code of leagues) {
      byLeague.set(code,country);
      region.leagues.add(code);
    }
    for (const code of cups) byCup.set(code,country);
  }
}
const namedCompetitions = [
  [/afc challenge league/i,'亞洲'], [/caf (?:champions league|confederation cup|super cup)/i,'非洲'],
  [/ofc champions league/i,'大洋洲'],
];
const world = [false,true].map(women=>({
  label:women?'女子球會跨區':'球會跨區',women,
  leagues:new Set([...byLeague].filter(([,g])=>g.women===women).map(([code])=>code)),
}));
const mixed = new Set(['CUP','CLB']);
const worldName = /(?:club world cup|intercontinental cup)/i;
const womenName = /women|féminin|feminino|femenino|女足|女子/i;
const leagueKey = code => code==='JV1' ? 'JD1' : code;
function competition(code, name) {
  const group = byCup.get(code);
  if (group) return group;
  const entry = namedCompetitions.find(([pattern])=>pattern.test(name ?? ''));
  return entry ? regionByName.get(entry[1]) : worldName.test(name ?? '') ? world[Number(womenName.test(name))] : null;
}

export function supportsCrossLeague(code, name) {
  return mixed.has(code) || Boolean(competition(code,name));
}

export function crossLeagueTraining(fixture, results, lookbackDays) {
  const {code, name_en:name} = fixture.tournament;
  if (results.modelSettings?.crossLeague === false || !supportsCrossLeague(code,name)) return null;
  const end = Date.parse(fixture.date);
  const start = new Date(end-lookbackDays*day).toISOString().slice(0,10);
  const prior = results.matches.filter(row=>row.date >= start && row.date < fixture.date);
  const latestLeague = new Map();
  const continental = new Map();
  for (const row of prior) {
    const domestic = byLeague.get(row.league_code);
    const cup = competition(row.league_code,row.league_en);
    for (const id of [row.home_id,row.away_id]) {
      if (domestic && (latestLeague.get(id)?.date ?? '') <= row.date) {
        latestLeague.set(id,{date:row.date,code:leagueKey(row.league_code),group:domestic});
      }
      if (cup && (continental.get(id)?.date ?? '') <= row.date) {
        continental.set(id,{date:row.date,group:cup});
      }
    }
  }
  const affiliation = id => latestLeague.get(id)?.group ?? continental.get(id)?.group;
  const regionOf = group => group?.region ?? group;
  const homeGroup = affiliation(fixture.home.id), awayGroup = affiliation(fixture.away.id);
  let group = competition(code,name);
  if (!group) {
    // The feed uses the same generic code for unrelated cups and friendlies.
    const women = homeGroup?.women ?? awayGroup?.women ??
      womenName.test([fixture.home.name_en,fixture.away.name_en,name].join(' '));
    if ([homeGroup,awayGroup].some(g=>g && g.women!==women)) return null;
    const sameRegion = homeGroup && awayGroup && regionOf(homeGroup)===regionOf(awayGroup);
    group = homeGroup && homeGroup===awayGroup ? homeGroup : sameRegion ? regionOf(homeGroup) : world[Number(women)];
  }

  const targetIds = new Set([fixture.home.id,fixture.away.id]);
  const isWorld = world.includes(group);
  const fittingRows = prior.filter(row=>{
    const rowGroup = competition(row.league_code,row.league_en);
    if (rowGroup === group) return true;
    if (isWorld && rowGroup && !rowGroup.region && rowGroup.women===group.women) return true;
    if (row.league_code!==code || !mixed.has(code)) return false;
    const h = affiliation(row.home_id), a = affiliation(row.away_id);
    if ([h,a].some(g=>g && g.women!==group.women)) return false;
    if (womenName.test(row.home+' '+row.away) && !group.women) return false;
    if (h && a && (isWorld || (group.region ? h===group && a===group : regionOf(h)===group && regionOf(a)===group))) return true;
    return targetIds.has(row.home_id) && targetIds.has(row.away_id);
  });
  if (!fittingRows.length) return null;
  const teams = new Set([...targetIds,...fittingRows.flatMap(r=>[r.home_id,r.away_id])]);
  const domesticRows = prior.filter(row=>group.leagues.has(row.league_code));
  const decay = date => Math.exp(-Math.LN2*(end-Date.parse(date))/day/180);
  const means = new Map();
  for (const row of domesticRows) {
    const league = leagueKey(row.league_code);
    const mean = means.get(league) ?? {home:0,away:0,weight:0};
    const w = decay(row.date);
    mean.home += w*row.home_goals;
    mean.away += w*row.away_goals;
    mean.weight += w;
    means.set(league,mean);
  }
  const form = new Map();
  function add(id, league, gf, ga, expectedFor, expectedAgainst, weight) {
    if (!teams.has(id) || latestLeague.get(id)?.code!==league) return;
    const stats = form.get(id) ?? {count:0,gf:0,ga:0,ef:0,ea:0};
    stats.count++;
    stats.gf += weight*gf;
    stats.ga += weight*ga;
    stats.ef += weight*expectedFor;
    stats.ea += weight*expectedAgainst;
    form.set(id,stats);
  }
  for (const row of domesticRows) {
    const league = leagueKey(row.league_code);
    const mean = means.get(league);
    const h = mean.home/mean.weight, a = mean.away/mean.weight, w = decay(row.date);
    add(row.home_id,league,row.home_goals,row.away_goals,h,a,w);
    add(row.away_id,league,row.away_goals,row.home_goals,a,h,w);
  }
  const weights = results.modelSettings?.crossWeights ?? {domestic:0.65,otherCompetition:0.65};
  const teamPriors = new Map([...form].map(([id,s])=>[id,{
    attack:weights.domestic*Math.log((s.gf+8)/(s.ef+8)),
    defence:weights.domestic*Math.log((s.ga+8)/(s.ea+8)),
  }]));
  const teamGroups = new Map([...teams].flatMap(id=>{
    const league = latestLeague.get(id)?.code;
    return group.leagues.has(league) ? [[id,league]] : [];
  }));
  const describe = id => ({
    domesticMatches:form.get(id)?.count ?? 0,
    crossMatches:fittingRows.filter(row=>row.home_id===id||row.away_id===id).length,
  });
  return {rows:fittingRows,teamPriors,teamGroups,otherWeight:weights.otherCompetition,
    coverage:{region:group.label,home:describe(fixture.home.id),away:describe(fixture.away.id)}};
}
