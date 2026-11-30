// Holt die Wettquoten (1/X/2) gespielter Spiele von football-data.co.uk und schreibt odds.json ins Datenverzeichnis.
// Braucht data.json (Anstoßzeiten und Teams, also vorher export.mjs) und ODDS_LEAGUE (Liga-Kürzel, z. B. D1).
// Aufruf: node export/fetch-odds.mjs
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { DATA_DIR, DATA_FILE, ODDS_FILE, USER_AGENT, oddsLeague } from './config.mjs';

const LEAGUE = oddsLeague();
if (!LEAGUE) {
  console.error('FEHLER: ODDS_LEAGUE fehlt (Liga-Kürzel von football-data.co.uk, z. B. D1 für die Bundesliga)');
  process.exit(1);
}

const readJson = async (file, fallback) => {
  try { return JSON.parse(await readFile(file, 'utf8')); }
  catch (e) { if (e.code === 'ENOENT') return fallback; throw e; }
};
const data = await readJson(DATA_FILE, null);
if (!data) {
  console.error(`FEHLER: ${DATA_FILE} fehlt, zuerst export.mjs ausführen`);
  process.exit(1);
}
const matches = data.matches.filter(m => m.kickoff);

// Saison aus dem ersten Anstoß (Berliner Ortszeit als Text, daher ohne Date): ab Juli beginnt eine neue Saison
const first = matches.map(m => m.kickoff).sort()[0];
const start = Number(first.slice(0, 4)) - (Number(first.slice(5, 7)) < 7 ? 1 : 0);
const yy = n => String(n % 100).padStart(2, '0');
const url = `https://www.football-data.co.uk/mmz4281/${yy(start)}${yy(start + 1)}/${LEAGUE}.csv`;

const res = await fetch(url, { headers: { 'user-agent': USER_AGENT } });
if (!res.ok) throw new Error(`${res.status} ${url}`);
const [head, ...rows] = (await res.text()).replace(/^﻿/, '').trim().split(/\r?\n/).map(l => l.split(','));
const col = Object.fromEntries(head.map((k, i) => [k, i]));

// Bevorzugt bwin (dieselben Quoten, die Kicktipp anzeigt), Schlussquote vor Eröffnungsquote, sonst Durchschnitt
const SOURCES = ['BWC', 'BW', 'AvgC', 'Avg'];
const oddsOf = r => {
  for (const s of SOURCES) {
    const [h, d, a] = ['H', 'D', 'A'].map(x => parseFloat(r[col[s + x]]));
    if ([h, d, a].every(x => x > 1)) return { h, d, a };
  }
  return null;
};
const isoDate = s => {                                   // dd/mm/yyyy (ältere Dateien: dd/mm/yy)
  const [d, m, y] = s.split('/');
  return `${y.length === 2 ? '20' + y : y}-${m}-${d}`;
};

// Teamnamen unterscheiden sich (z. B. "Bor. Mönchengladbach" / "M'gladbach"): Ähnlichkeit über Buchstabenpaare
const norm = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss').toLowerCase().replace(/[^a-z0-9]/g, '');
const pairs = s => new Set([...s].slice(1).map((c, i) => s[i] + c));
const similar = (a, b) => {
  const [pa, pb] = [pairs(norm(a)), pairs(norm(b))];
  return pa.size + pb.size ? 2 * [...pa].filter(p => pb.has(p)).length / (pa.size + pb.size) : 0;
};
const MIN_SIMILAR = 0.25;

// Je Tag die Spiele aus Kicktipp und CSV paarweise zuordnen, die ähnlichsten zuerst
const byDay = new Map();
for (const m of matches) byDay.set(m.kickoff.slice(0, 10), [...(byDay.get(m.kickoff.slice(0, 10)) ?? []), m]);
const found = [];
let unmatched = 0;
const rowsByDay = new Map();
for (const r of rows) {
  if (!r[col.Date] || !oddsOf(r)) continue;
  const day = isoDate(r[col.Date]);
  rowsByDay.set(day, [...(rowsByDay.get(day) ?? []), r]);
}
for (const [day, rs] of rowsByDay) {
  const cand = [];
  for (const r of rs) for (const m of byDay.get(day) ?? []) {
    const sh = similar(m.home, r[col.HomeTeam]), sa = similar(m.away, r[col.AwayTeam]);
    if (sh >= MIN_SIMILAR && sa >= MIN_SIMILAR) cand.push({ r, m, score: sh + sa });
  }
  const usedR = new Set(), usedM = new Set();
  for (const { r, m } of cand.sort((a, b) => b.score - a.score)) {
    if (usedR.has(r) || usedM.has(m)) continue;
    usedR.add(r); usedM.add(m);
    found.push({ matchday: m.matchday, home: m.home, away: m.away, ...oddsOf(r) });
  }
  for (const r of rs.filter(r => !usedR.has(r))) {
    unmatched++;
    console.error(`Keine Zuordnung: ${day} ${r[col.HomeTeam]} – ${r[col.AwayTeam]}`);
  }
}

// Bisherige Einträge behalten (z. B. Spiele, die noch nicht in der CSV stehen), neue Werte haben Vorrang
const key = o => `${o.matchday}|${o.home}|${o.away}`;
const all = new Map((await readJson(ODDS_FILE, [])).map(o => [key(o), o]));
for (const o of found) all.set(key(o), o);
const merged = [...all.values()].sort((a, b) => a.matchday - b.matchday);
await mkdir(DATA_DIR, { recursive: true });
await writeFile(ODDS_FILE, JSON.stringify(merged, null, 1));
console.error(`Quoten von ${url}: ${found.length} Spiele zugeordnet${unmatched ? `, ${unmatched} ohne Zuordnung` : ''}`);
console.error(`OK: ${merged.length} Spiele mit Quoten in ${ODDS_FILE}`);
