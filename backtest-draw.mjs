import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {normalizeOdds} from './hkjc.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const snapshot = JSON.parse(fs.readFileSync(path.join(root, 'sites/football-ev/dist/data.json')));
const split = '2026-10-19';
const minimumDevelopmentPicks = 150;

// Use only comparable score-only reconstructions. Each forecast used earlier dates.
const rows = snapshot.review.rows.filter(row =>
  row.kind === 'reconstructed' && row.forecast?.expectedGoals);
const development = rows.filter(row => row.fixture.date < split);
const test = rows.filter(row => row.fixture.date >= split);

function measure(rows, select = () => true) {
  const picks = rows.filter(select);
  const hits = picks.filter(row => row.actual.outcome === 'D').length;
  const actualDraws = rows.filter(row => row.actual.outcome === 'D').length;
  const n = picks.length;
  const rate = n ? hits / n : null;
  // Wilson intervals describe sample size assuming independent match outcomes.
  const z = 1.96;
  const center = n ? (rate + z*z/(2*n)) / (1+z*z/n) : null;
  const width = n ? z*Math.sqrt(rate*(1-rate)/n + z*z/(4*n*n))/(1+z*z/n) : null;
  return {
    count: n, hits, rate, coverage: n/rows.length, actualDraws,
    recall: actualDraws ? hits/actualDraws : null,
    averageModelProbability: n ? picks.reduce((sum, row) => sum+row.forecast.probabilities.D, 0)/n : null,
    wilson95: n ? [Math.max(0, center-width), Math.min(1, center+width)] : null,
  };
}

const probabilityRules = Array.from({length: 11}, (_, i) => (24+i)/100).map(minDrawProbability => ({
  rule: {minDrawProbability},
  select: row => row.forecast.probabilities.D >= minDrawProbability,
}));
const scoringRules = [1.8, 2, 2.2, 2.4, 2.6].flatMap(maxExpectedTotal =>
  [0.2, 0.35, 0.5, 0.75].map(maxExpectedGap => ({
    rule: {maxExpectedTotal, maxExpectedGap},
    select: ({forecast: {expectedGoals: {home, away}}}) =>
      home+away <= maxExpectedTotal && Math.abs(home-away) <= maxExpectedGap,
  })));

function choose(candidates) {
  return candidates.map(candidate => ({...candidate, development: measure(development, candidate.select)}))
    .filter(candidate => candidate.development.count >= minimumDevelopmentPicks)
    .sort((a,b) => b.development.wilson95[0] - a.development.wilson95[0])[0];
}

const probability = choose(probabilityRules);
const scoring = choose(scoringRules);
const winner = [probability, scoring].sort((a,b) => b.development.wilson95[0] - a.development.wilson95[0])[0];
const evaluate = ({rule, select, development}) => ({rule, development, test:measure(test, select)});
function range(rows) {
  const dates = rows.map(row => row.fixture.date).sort();
  return [dates[0], dates.at(-1)];
}
const baseline = measure(test);

// Audit coverage of official draw odds captured strictly before kickoff.
const oddsIds = new Set();
const testIds = new Set(test.map(row => row.fixture.matchId));
const rawDir = path.join(root, 'data/raw');
for (const file of fs.readdirSync(rawDir)) {
  const parts = file.match(/^odds-(\d{4}-\d{2}-\d{2}T\d{2})-(\d{2})-(\d{2})-(\d{3})Z\.json$/);
  if (!parts) continue;
  const capturedAt = Date.parse(`${parts[1]}:${parts[2]}:${parts[3]}.${parts[4]}Z`);
  const raw = JSON.parse(fs.readFileSync(path.join(rawDir, file)));
  for (const match of raw.matches ?? []) {
    if (!testIds.has(match.id)) continue;
    const fixture = normalizeOdds(match, capturedAt);
    if (fixture.had.available && Number.isFinite(fixture.had.odds.D)) oddsIds.add(match.id);
  }
}
const report = {
  generatedAt: new Date().toISOString(),
  source: 'HKJC confirmed normal-time results, bundled review snapshot',
  developmentRange: range(development), testRange: range(test),
  developmentMatches: development.length, testMatches: test.length,
  selectionRule: 'Choose the greatest development Wilson lower bound with at least 150 selections. Freeze both family winners before scoring the later period.',
  baseline,
  currentTopOutcome: measure(test, row => row.forecast.predictedOutcome === 'D'),
  probability: evaluate(probability), scoring: evaluate(scoring),
  chosenRule: winner.rule,
  matchedHistoricalOdds: oddsIds.size,
  matchedProbabilityRuleOdds: test.filter(row => probability.select(row) && oddsIds.has(row.fixture.matchId)).length,
  matchedScoringRuleOdds: test.filter(row => scoring.select(row) && oddsIds.has(row.fixture.matchId)).length,
};
fs.writeFileSync(path.join(root,'data/draw-backtest.json'), JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report,null,2));
