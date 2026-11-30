// Aktualisiert alle Daten: Spiele/Tipps exportieren, Quoten holen (mit ODDS_LEAGUE), erneut exportieren und zusammenführen.
// Aufruf: node update.mjs [slug]   (sonst KICKTIPP_SLUG)
import { spawnSync } from 'node:child_process';
import { oddsLeague } from './export/config.mjs';

const slug = process.argv.slice(2);
const steps = oddsLeague() ? ['export/export.mjs', 'export/fetch-odds.mjs', 'export/export.mjs'] : ['export/export.mjs'];
if (!oddsLeague()) console.error('ODDS_LEAGUE nicht gesetzt, keine Quoten');
for (const script of steps) {
  const { status } = spawnSync(process.execPath, [script, ...slug], { stdio: 'inherit' });
  if (status !== 0) process.exit(status ?? 1);
}
