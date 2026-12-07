import fs from 'node:fs';

const workspace = new URL('../../', import.meta.url);
const dist = new URL('./dist/', import.meta.url);
const read = file => fs.readFileSync(new URL(file, workspace), 'utf8');
const write = (file, contents) => fs.writeFileSync(new URL(file, dist), contents);

write('hkjc-feed.js', read('hkjc-feed.mjs').replace("'./totals.mjs'", "'./totals.js'"));
write('hkjc-queries.js', [
  ['ODDS_QUERY', 'queries/odds.graphql'],
  ['RESULTS_QUERY', 'queries/results.graphql'],
].map(([name, file]) => `export const ${name} = ${JSON.stringify(read(file))};`).join('\n') + '\n');
