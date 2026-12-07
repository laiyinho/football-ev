import {fetchOdds, fetchResults, hongKongDate} from './hkjc-feed.js';
import {ODDS_QUERY, RESULTS_QUERY} from './hkjc-queries.js';
import {reviewMatch, summarizeReview} from './review.js';

const day = 86400000;
const shiftDate = (date, days) => new Date(Date.parse(date) + days * day).toISOString().slice(0, 10);
const matchOrder = (a, b) => a.date.localeCompare(b.date) || a.match_id.localeCompare(b.match_id);

export async function refreshData(previous, report, fetchImpl = fetch) {
  const today = hongKongDate(new Date().toISOString());
  const lastDate = previous.results.endDate < today ? previous.results.endDate : today;
  const firstDate = shiftDate(lastDate, -2);
  const matches = new Map(previous.results.matches.map(row => [row.match_id, row]));
  const confirmed = new Map();
  const reviewStart = shiftDate(today, -44);
  const rows = new Map((previous.review?.rows ?? [])
    .filter(row => row.fixture.date >= reviewStart)
    .map(row => [row.fixture.matchId, row]));

  let fetchedAt;
  for (let start = firstDate; start <= today; start = shiftDate(start, 7)) {
    const end = shiftDate(start, 6) < today ? shiftDate(start, 6) : today;
    const {snapshot, raw} = await fetchResults(RESULTS_QUERY, start, end, {
      fetchImpl,
      onProgress: ({received, total}) => report(`讀取馬會賽果 ${start} 至 ${end}（${received}/${total}）…`),
    });
    fetchedAt = snapshot.fetchedAt;
    for (const {matchId} of snapshot.excluded) {
      matches.delete(matchId);
      rows.delete(matchId);
      confirmed.delete(matchId);
    }
    for (const result of snapshot.matches) {
      matches.set(result.match_id, result);
      confirmed.set(result.match_id, result);
    }
    for (const {data} of raw.pages) {
      for (const match of data.matches) {
        const result = confirmed.get(match.id);
        if (result?.date >= reviewStart) {
          confirmed.set(match.id, {...result, match});
        }
      }
    }
  }

  const results = {
    ...previous.results,
    endDate: today,
    fetchedAt,
    matches: [...matches.values()].sort(matchOrder),
  };
  report('讀取主客和及入球大細賠率…');
  const {snapshot: odds} = await fetchOdds(ODDS_QUERY, fetchImpl);
  report('重新計算賽果對照同 EV…');
  const generatedAt = new Date().toISOString();
  for (const result of confirmed.values()) {
    const match = result.match;
    if (!match) continue;
    const fixture = {
      matchId: match.id, matchCode: match.frontEndId, date: result.date,
      kickOffTime: match.kickOffTime, status: match.status,
      home: match.homeTeam, away: match.awayTeam, tournament: match.tournament,
    };
    const old = rows.get(match.id);
    const archives = old?.kind === 'saved' ? [{
      matchId: match.id, forecast: old.forecast,
      recordedAt: old.predictionAt, trainingCutoff: old.trainingCutoff,
    }] : [];
    rows.set(match.id, reviewMatch(fixture, result, results, archives, generatedAt));
  }
  const reviewRows = [...rows.values()].sort((a, b) =>
    b.fixture.date.localeCompare(a.fixture.date) ||
    a.fixture.kickOffTime.localeCompare(b.fixture.kickOffTime));
  const review = {
    ...previous.review, reviewStart, generatedAt, resultsFetchedAt: fetchedAt,
    rows: reviewRows, summary: summarizeReview(reviewRows),
  };
  return {...previous, odds, results, review};
}

function withSnapshot(mode, operate) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('football-observatory', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('snapshots');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const transaction = db.transaction('snapshots', mode);
      const store = transaction.objectStore('snapshots');
      let value;
      transaction.oncomplete = () => { db.close(); resolve(value); };
      transaction.onabort = () => { db.close(); reject(transaction.error); };
      const request = store.get('hkjc');
      request.onsuccess = () => { value = operate(store, request.result); };
    };
  });
}

export function newerSnapshot(candidate, baseline) {
  const candidateOdds = Date.parse(candidate?.odds?.fetchedAt);
  const baselineOdds = Date.parse(baseline?.odds?.fetchedAt);
  const candidateResults = Date.parse(candidate?.results?.fetchedAt);
  const baselineResults = Date.parse(baseline?.results?.fetchedAt);
  return candidateOdds > baselineOdds && candidateResults >= baselineResults &&
    candidate.results.endDate >= baseline.results.endDate;
}

export const readRefresh = () => withSnapshot('readonly', (_store, snapshot) => snapshot);
export const saveRefresh = snapshot => withSnapshot('readwrite', (store, existing) => {
  if (newerSnapshot(existing, snapshot)) return existing;
  store.put(snapshot, 'hkjc');
  return snapshot;
});
