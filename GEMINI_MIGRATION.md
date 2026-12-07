# Gemini handoff — HKJC football prediction project

This project downloads publicly available Hong Kong Jockey Club football fixtures, odds, and confirmed results, then estimates 1X2 probabilities, scorelines, expected value, and Asian totals. It also includes a static dashboard. Use this note as the working context when continuing development in Gemini.

## Start here

1. Read `AGENTS.md` for the project's working rules.
2. Read `README.md` for commands, data formats, model details, and limitations.
3. Read `ENRICHMENT.md` before changing xG, injury, or lineup handling.
4. The code archive deliberately excludes downloaded HKJC data, snapshots, and credentials. To populate local data, use Node.js 18+ and run `node hkjc.mjs odds`, then download results for a chosen date range with `node hkjc.mjs results YYYY-MM-DD YYYY-MM-DD`.
5. To prepare the website data, run `node sites/football-ev/sync-data.mjs` from the project root after the relevant input data files have been downloaded. This creates `sites/football-ev/dist/data.json`, which is excluded from the archive because it contains user-specific live and historical data.

## Project layout

- `hkjc.mjs`, `hkjc-feed.mjs`: HKJC query, download, validation, CSV and EV commands.
- `model.mjs`: shared Poisson match prediction used by CLI and browser.
- `cross-league-model.mjs`, `uefa-model.mjs`, `uefa-data.mjs`: cross-league and UEFA strength inputs.
- `totals.mjs`: goal-line parsing, probabilities, settlement and EV for totals.
- `predict.mjs`: manual CSV prediction and backtest commands.
- `enrich.mjs`: optional free-source player, xG, availability, and lineup enrichment.
- `backfill.mjs`, `compare-history.mjs`, `backtest-*.mjs`, `validate-model.mjs`: history and evaluation utilities.
- `sites/football-ev/dist/`: static website code. Its generated `data.json` is intentionally absent. Regenerate it locally with `node sites/football-ev/sync-data.mjs`.
- `queries/`: GraphQL query documents used by the HKJC fetcher.

## Preserve these constraints

- Use only information available before the fixture's Hong Kong kickoff date in predictions and forward-chaining backtests. Same-day results must not enter training.
- Clearly label reconstructed historical predictions. Never present them as saved pre-match predictions.
- The HKJC GraphQL endpoint is an internal website service without a stability guarantee. Keep response checks, pagination validation, and failure handling.
- Totals settlement must handle whole-number pushes and quarter/half lines as split stakes. Do not use a simple binary win/loss formula for every line.
- EV and uncalibrated probabilities are estimates, not profit guarantees. Do not claim historical ROI without verified historical pre-match odds.
- Keep the CLI and site on the same shared model logic. Preserve the Traditional Chinese interface unless asked otherwise.
- Avoid new dependencies unless necessary. When changing fields or calculation definitions, update related docs and exports.

## Local commands

```powershell
node hkjc.mjs odds
node hkjc.mjs results 2026-10-01 2026-11-01
node hkjc.mjs ev MATCH_ID
node sites/football-ev/sync-data.mjs
node sites/football-ev/preview.mjs
```

The dates above are examples only. Review `README.md` before running commands that replace current JSON/CSV data. The website preview uses `http://127.0.0.1:4173`.

## Gemini continuation prompt

You are continuing this existing project. Read `AGENTS.md`, `README.md`, and, when relevant, `ENRICHMENT.md` before editing. Preserve the established data integrity, time-split backtesting, shared CLI/browser model, settlement math, and Traditional Chinese UI. Make the smallest relevant change, protect existing user data, and report checks actually performed. Do not claim unrun tests passed or claim ROI without verified historical odds.
