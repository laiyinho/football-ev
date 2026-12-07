import {uefaSeasons} from './uefa-data.mjs';

const european = new Set(['UCL', 'UEC', 'UEF']);
export const isUefaCompetition = code => european.has(code) || code==='USC';
const domestic = {
  Aut:'AT1', Bel:'BFL', Den:'DK1', Eng:'EPL', Esp:'SFL', Fin:'FVL',
  Fra:'FFL', Ger:'GSL', Ita:'ISA', Ned:'DFL', Nor:'NTL', Por:'PFL',
  Sco:'SPL', Sui:'SU1', Swe:'SAL',
};
const domesticCodes = new Set(Object.values(domestic));
const key = name => name.normalize('NFKD').replace(/\p{Mark}/gu, '').toLowerCase().replace(/[^a-z0-9]/g, '');
// Exact aliases between HKJC and the coefficient table. No fuzzy matching.
const aliases = {
  'Austria Vienna':'Austria Wien', Barcelona:'FC Barcelona', Basaksehir:'Istanbul Basaksehir',
  Basel:'FC Basel', 'Bayern Munich':'Bayern München', Betis:'Real Betis', Bilbao:'Athletic Bilbao',
  'Bodo Glimt':'Bodø/Glimt', Braga:'Sporting Braga', Brann:'SK Brann', Bruges:'Club Brugge',
  'Celta Vigo':'Celta de Vigo', Copenhagen:'FC København', Dortmund:'Borussia Dortmund',
  'Dynamo Kiev':'Dynamo Kyiv', Frankfurt:'Eintracht Frankfurt', Freiburg:'SC Freiburg',
  Genk:'KRC Genk', Hacken:'BK Häcken', Hearts:'Heart of Midlothian',
  Hoffenheim:'TSG Hoffenheim', 'Inter Milan':'Internazionale', 'LASK Linz':'LASK',
  'Legia Warszawa':'Legia Warsaw', Lens:'RC Lens', Leverkusen:'Bayer Leverkusen',
  Lille:'Lille OSC', Lyon:'Olympique Lyon', Mainz:'FSV Mainz 05', Malmo:'Malmö FF',
  'Manchester Utd':'Manchester United', Marseille:'Olympique Marseille', Midtjylland:'FC Midtjylland',
  Monaco:'AS Monaco', Newcastle:'Newcastle United', Nice:'OGC Nice', Olympiakos:'Olympiakos Piraeus',
  PAOK:'PAOK Thessaloniki', Pafos:'Pafos FC', Qarabag:'Qarabag FK',
  Porto:'FC Porto', Rangers:'Glasgow Rangers', 'Rapid Vienna':'Rapid Wien', Rennes:'Stade Rennais',
  Rijeka:'HNK Rijeka', Roma:'AS Roma', Salzburg:'FC Salzburg',
  'Slavia Prague':'Slavia Praha', 'Sparta Prague':'Sparta Praha', Sporting:'Sporting CP Lisbon',
  Strasbourg:'RC Strasbourg', Stuttgart:'VfB Stuttgart', Tottenham:'Tottenham Hotspur',
  Twente:'FC Twente', Utrecht:'FC Utrecht', Vallecano:'Rayo Vallecano', 'Young Boys Bern':'Young Boys',
  Zalgiris:'Zalgiris Vilnius',
};
const aliasKeys = new Map(Object.entries(aliases).map(([name, alias]) => [key(name), key(alias)]));
const seasons = uefaSeasons.map(season => ({
  ...season, lookup: new Map(season.clubs.map(([name, country, points]) => [key(name), {country, points}])),
}));
const clamp = (x, min, max) => Math.max(min, Math.min(max, x));
const day = 86400000;

export function uefaTraining(fixture, results, lookbackDays) {
  if (!isUefaCompetition(fixture.tournament.code) || results.modelSettings?.uefa === false) return null;
  const {date} = fixture;
  const season = seasons.findLast(s => s.effectiveFrom <= date);
  if (!season) return null;
  const weights = results.modelSettings?.uefaWeights ?? {coefficient:0.25, domestic:0.65, otherCompetition:0.65};
  const end = Date.parse(date), start = new Date(end-lookbackDays*day).toISOString().slice(0,10);
  const prior = results.matches.filter(row => row.date >= start && row.date < date);
  const continental = prior.filter(row => european.has(row.league_code) || row.league_code===fixture.tournament.code);
  if (!continental.length) return null;

  const clubs = new Map();
  for (const row of continental) {
    clubs.set(row.home_id, row.home);
    clubs.set(row.away_id, row.away);
  }
  clubs.set(fixture.home.id, fixture.home.name_en);
  clubs.set(fixture.away.id, fixture.away.name_en);
  const ratings = new Map([...clubs].map(([id, name]) => {
    const normalized = key(name ?? '');
    return [id, season.lookup.get(normalized) ?? season.lookup.get(aliasKeys.get(normalized))];
  }));
  const leagueMeans = new Map();
  for (const row of prior) {
    if (!domesticCodes.has(row.league_code)) continue;
    const league = leagueMeans.get(row.league_code) ?? {home:0, away:0, weight:0};
    const w = Math.exp(-Math.LN2 * (end-Date.parse(row.date))/day/180);
    league.home += w*row.home_goals;
    league.away += w*row.away_goals;
    league.weight += w;
    leagueMeans.set(row.league_code, league);
  }
  const form = new Map();
  function addForm(id, leagueCode, gf, ga, expectedFor, expectedAgainst, w) {
    const rating = ratings.get(id);
    if (!rating || domestic[rating.country] !== leagueCode) return;
    const team = form.get(id) ?? {count:0, gf:0, ga:0, expectedFor:0, expectedAgainst:0};
    team.count++;
    team.gf += w*gf;
    team.ga += w*ga;
    team.expectedFor += w*expectedFor;
    team.expectedAgainst += w*expectedAgainst;
    form.set(id, team);
  }
  for (const row of prior) {
    const league = leagueMeans.get(row.league_code);
    if (!league) continue;
    const w = Math.exp(-Math.LN2 * (end-Date.parse(row.date))/day/180);
    const homeMean = league.home/league.weight, awayMean = league.away/league.weight;
    addForm(row.home_id, row.league_code, row.home_goals, row.away_goals, homeMean, awayMean, w);
    addForm(row.away_id, row.league_code, row.away_goals, row.home_goals, awayMean, homeMean, w);
  }

  const teamPriors = new Map();
  for (const [id, rating] of ratings) {
    if (!rating) continue;
    const team = form.get(id);
    // Seed attack and defensive concession on the same scale, then let UEFA scores move both.
    const strength = weights.coefficient * clamp(Math.log((rating.points+10)/50), -1.5, 1.5);
    const attack = team ? weights.domestic*Math.log((team.gf+8)/(team.expectedFor+8)) : 0;
    const defence = team ? weights.domestic*Math.log((team.ga+8)/(team.expectedAgainst+8)) : 0;
    teamPriors.set(id, {attack:strength+attack, defence:-strength+defence});
  }
  const describe = id => ({
    coefficient:ratings.get(id)?.points ?? null,
    domesticMatches:form.get(id)?.count ?? 0,
    europeanMatches:continental.filter(row => row.home_id === id || row.away_id === id).length,
  });
  return {
    teamPriors, continental, otherWeight:weights.otherCompetition,
    coverage:{season:season.season, home:describe(fixture.home.id), away:describe(fixture.away.id)},
  };
}
