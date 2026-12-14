// All-Star lineup cards for past (Yahoo) seasons: one at mid-season and one after the final regular-season week (the user,
// 2026-12-14). Usage: node allstars.js <league-site dir>    (run after legacy_weeks.js, which rewrites the sheet seasons)
// - Mid-season = the bigger half: week ceil(N/2) of N regular-season weeks (21 weeks -> after week 11, with 10 to go).
// - Points: every NHL player's season stats from NHL.com through that week's last day (stats API, aggregated by date),
//   scored with that season's league scoring (drafts/scoring.json), the same way draft_build.js scores the draft board.
//   These are season fantasy points, not lineup points, like the 2026-27 card (Fantrax season totals).
// - Fantasy team: rebuilt from the draft (site drafts.json) plus every week's moves and trades (yahoo_weeks.json)
//   through that week. A player on no roster shows "Free agent".
// - Eligibility: Yahoo positions from the draft, moves and trades that season (e.g. "C/LW"); otherwise NHL.com's.
// - Lineup: the best 3 C, 3 LW, 3 RW by eligibility (exact search), 4 D in two pairs, 2 G.
// Writes allStars into those week entries of reports.json and puts the card at the top of the recap. Re-running is safe.
// NHL.com responses are cached in allstars_cache.json.
const fs = require('fs'), path = require('path');
const site = process.argv[2];
const reportsFile = path.join(site, 'reports.json');
const R = JSON.parse(fs.readFileSync(reportsFile, 'utf8'));
const drafts = JSON.parse(fs.readFileSync(path.join(site, 'drafts.json'), 'utf8'));
const scoring = JSON.parse(fs.readFileSync(path.join(__dirname, 'drafts', 'scoring.json'), 'utf8'));
const weekDates = JSON.parse(fs.readFileSync(path.join(__dirname, 'week_dates.json'), 'utf8'));
const yw = JSON.parse(fs.readFileSync(path.join(__dirname, 'yahoo_weeks.json'), 'utf8'));
const cacheFile = path.join(__dirname, 'allstars_cache.json');
const cache = fs.existsSync(cacheFile) ? JSON.parse(fs.readFileSync(cacheFile, 'utf8')) : {};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const r1 = n => Math.round(n * 10) / 10;
const norm = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]/g, '');

async function getJSON(u) {
  if (cache[u]) return cache[u];
  for (let i = 0; i < 7; i++) {
    try {
      const r = await fetch(u);
      if (r.ok) { const j = await r.json(); cache[u] = j; return j; }
      if (r.status === 404) return null;
      if (r.status === 429) await sleep(((+r.headers.get('retry-after')) || 20) * 1000);
    } catch (e) {}
    await sleep(1500 * (i + 1));
  }
  throw new Error('failed ' + u);
}
// one NHL stats report, summed from the season's first game through `to`, every page
async function report(kind, rep, sid, to) {
  const rows = [];
  for (let start = 0; ; start += 100) {
    const exp = encodeURIComponent(`seasonId=${sid} and gameTypeId=2 and gameDate<="${to} 23:59:59"`);
    const page = await getJSON(`https://api.nhle.com/stats/rest/en/${kind}/${rep}?isAggregate=true&isGame=true&limit=100&start=${start}&sort=playerId&cayenneExp=${exp}`);
    rows.push(...page.data);
    if (!page.data.length || rows.length >= page.total) return rows;
    await sleep(250);
  }
}
async function statsThrough(sid, to) {
  const out = {};
  for (const p of await report('skater', 'summary', sid, to)) out[p.playerId] = {
    name: p.skaterFullName, pos: p.positionCode, gp: p.gamesPlayed, g: p.goals, a: p.assists, pm: p.plusMinus, ppg: p.ppGoals, ppp: p.ppPoints,
    shg: p.shGoals, shp: p.shPoints, gwg: p.gameWinningGoals, sog: p.shots, pim: p.penaltyMinutes };
  for (const p of await report('skater', 'realtime', sid, to)) if (out[p.playerId]) Object.assign(out[p.playerId], { hit: p.hits || 0, blk: p.blockedShots || 0 });
  for (const p of await report('skater', 'faceoffwins', sid, to)) if (out[p.playerId]) out[p.playerId].fow = p.totalFaceoffWins || 0;
  for (const p of await report('goalie', 'summary', sid, to)) out[p.playerId] = {
    name: p.goalieFullName, pos: 'G', gp: p.gamesPlayed, w: p.wins, otl: p.otLosses, ga: p.goalsAgainst, sv: p.saves, so: p.shutouts, g: p.goals || 0, a: p.assists || 0 };
  return out;
}
// the same formula as draft_build.js
function fpts(p, S) {
  if (p.pos === 'G') return (S.w || 0) * (p.w || 0) + (S.otl || 0) * (p.otl || 0) + (S.ga || 0) * (p.ga || 0) + (S.sv || 0) * (p.sv || 0) + (S.so || 0) * (p.so || 0);
  const ppa = (p.ppp || 0) - (p.ppg || 0), sha = (p.shp || 0) - (p.shg || 0);
  return (S.g || 0) * p.g + (S.a || 0) * p.a + (S.pm || 0) * p.pm + (S.ppg || 0) * p.ppg + (S.ppa || 0) * ppa + (S.shg || 0) * p.shg + (S.sha || 0) * sha +
    (S.gwg || 0) * p.gwg + (S.sog || 0) * p.sog + (S.fow || 0) * (p.fow || 0) + (S.hit || 0) * (p.hit || 0) + (S.blk || 0) * (p.blk || 0) + (S.pim || 0) * (p.pim || 0);
}
// NHL team on the last game day on or before `to` (for the logo)
async function teamAt(pid, sid, to) {
  const j = await getJSON(`https://api-web.nhle.com/v1/player/${pid}/game-log/${sid}/2`);
  const games = ((j && j.gameLog) || []).filter(g => g.gameDate <= to).sort((a, b) => a.gameDate < b.gameDate ? 1 : -1);
  return games.length ? games[0].teamAbbrev : null;
}
// owners and Yahoo eligibility through week `upTo`
function owners(season, upTo) {
  const ds = drafts.seasons.find(x => x.id === season);
  const own = {}, elig = {};
  const setPos = (name, pos) => { if (pos) elig[norm(name)] = pos.split('/'); };
  for (const p of ds.picks) { own[norm(p[1])] = p[0]; setPos(p[1], p[2]); }
  const S = yw[season] || { weeks: {} };
  // eligibility from anywhere in the season (Yahoo positions rarely change mid-season)
  for (const w of Object.values(S.weeks)) {
    for (const m of w.moves || []) { if (m.add) setPos(m.add.name, m.add.pos); if (m.drop) setPos(m.drop.name, m.drop.pos); }
    for (const t of w.trades || []) for (const sd of t.sides) for (const g of sd.gets) setPos(g.name, g.pos);
  }
  for (let wk = 1; wk <= upTo; wk++) {
    const w = S.weeks[wk]; if (!w) continue;
    for (const m of w.moves || []) {
      if (m.drop && own[norm(m.drop.name)] === m.mgr) delete own[norm(m.drop.name)];
      if (m.add) own[norm(m.add.name)] = m.mgr;
    }
    for (const t of w.trades || []) for (const sd of t.sides) for (const g of sd.gets) own[norm(g.name)] = sd.mgr;
  }
  return { own, elig };
}
// best 3 C / 3 LW / 3 RW: exact search over the top forwards, state = slots filled at each position
function bestForwards(fw) {
  const SL = ['C', 'LW', 'RW'];
  let best = { sum: -1e9, pick: [] };
  const top = fw.slice(0, 80);
  const go = (i, cnt, sum, pick) => {
    if (cnt.every(c => c === 3)) { if (sum > best.sum) best = { sum, pick: pick.slice() }; return; }
    if (i >= top.length) return;
    const need = cnt.reduce((a, c) => a + 3 - c, 0);
    if (sum + top.slice(i, i + need).reduce((a, p) => a + p.pts, 0) <= best.sum) return; // can't beat the best so far
    for (let s = 0; s < 3; s++) if (cnt[s] < 3 && top[i].elig.includes(SL[s])) {
      cnt[s]++; pick.push([top[i], SL[s]]); go(i + 1, cnt, sum + top[i].pts, pick); pick.pop(); cnt[s]--;
    }
    go(i + 1, cnt, sum, pick);
  };
  go(0, [0, 0, 0], 0, []);
  const by = s => best.pick.filter(x => x[1] === s).map(x => x[0]).sort((a, b) => b.pts - a.pts);
  const [c, lw, rw] = SL.map(by);
  return [0, 1, 2].map(i => [lw[i], c[i], rw[i]]);
}
const NHLPOS = { C: 'C', L: 'LW', R: 'RW', D: 'D', G: 'G' };
// The card's two stat lines (the user, 2026-12-14). Skaters: "GP · G · A · P", then the three other categories that earned
// him the most fantasy points under that season's scoring (+/-, hits, blocks, FOW, PPP, SHP, PIM, GWG; unscored ones
// skipped). Goalies: "GP · W · OTL · SO" (OTL counts shootout losses), then "SV · GA · SV%" plus G and A when he has any.
// p = NHL.com totals as nhl_season_stats.js stores them; S = the season's scoring from drafts/scoring.json.
function statLines(p, S) {
  if (p.pos === 'G') {
    const pct = p.sv + p.ga ? (p.sv / (p.sv + p.ga)).toFixed(3).replace(/^0/, '') : '-';
    // goalie goals and assists only when he has any
    const ga2 = [p.g ? p.g + ' G' : '', p.a ? p.a + ' A' : ''].filter(Boolean);
    return { line: `${p.gp} GP · ${p.w} W · ${p.otl || 0} OTL · ${p.so} SO`, line2: [`${p.sv} SV`, `${p.ga} GA`, `${pct} SV%`, ...ga2].join(' · ') };
  }
  const ppa = (p.ppp || 0) - (p.ppg || 0), sha = (p.shp || 0) - (p.shg || 0);
  const cats = [
    ['+/-', p.pm, (S.pm || 0) * p.pm, (p.pm > 0 ? '+' : '') + p.pm],
    ['HIT', p.hit || 0, (S.hit || 0) * (p.hit || 0)],
    ['BLK', p.blk || 0, (S.blk || 0) * (p.blk || 0)],
    ['FOW', p.fow || 0, (S.fow || 0) * (p.fow || 0)],
    ['PPP', p.ppp || 0, (S.ppg || 0) * (p.ppg || 0) + (S.ppa || 0) * ppa, null, S.ppg || S.ppa],
    ['SHP', p.shp || 0, (S.shg || 0) * (p.shg || 0) + (S.sha || 0) * sha, null, S.shg || S.sha],
    ['PIM', p.pim || 0, (S.pim || 0) * (p.pim || 0)],
    ['GWG', p.gwg || 0, (S.gwg || 0) * (p.gwg || 0)]
  ].filter(c => c[2] > 0).sort((a, b) => b[2] - a[2]).slice(0, 3);
  return { line: `${p.gp} GP · ${p.g} G · ${p.a} A · ${p.g + p.a} P`, line2: cats.map(c => (c[3] != null ? c[3] : c[1]) + ' ' + c[0]).join(' · ') };
}

module.exports = { statLines };
if (require.main === module) (async () => {
  for (const s of R.seasons) {
    if (s.source !== 'sheet' || s.scoring === 'categories' || !scoring[s.id.slice(0, 4)] || !drafts.seasons.some(x => x.id === s.id)) continue;
    const S = scoring[s.id.slice(0, 4)], sid = s.id.slice(0, 4) + (+s.id.slice(0, 4) + 1);
    const reg = s.weeks.filter(w => w.week < 100), N = reg.length;
    for (const kind of ['mid', 'end']) {
      const wk = kind === 'mid' ? Math.ceil(N / 2) : N;
      const w = s.weeks.find(x => x.week === wk), to = weekDates[s.id] && weekDates[s.id][wk] && weekDates[s.id][wk][1];
      if (!w || !to) { console.log(s.id, kind, 'no week dates, skipped'); continue; }
      const st = await statsThrough(sid, to);
      const { own, elig } = owners(s.id, wk);
      const all = Object.entries(st).map(([pid, p]) => ({ pid, ...p, pts: r1(fpts(p, S)), mgr: own[norm(p.name)] || null,
        elig: p.pos === 'G' ? ['G'] : p.pos === 'D' ? ['D'] : (elig[norm(p.name)] || [NHLPOS[p.pos]]).filter(x => x !== 'D' && x !== 'G') }))
        .filter(p => p.gp > 0).sort((a, b) => b.pts - a.pts);
      const fw = all.filter(p => p.pos !== 'D' && p.pos !== 'G' && p.elig.length), d = all.filter(p => p.pos === 'D').slice(0, 4), g = all.filter(p => p.pos === 'G').slice(0, 2);
      const lines = bestForwards(fw);
      const card = async p => ({ name: p.name, nhl: await teamAt(p.pid, sid, to), pid: p.pid, pts: p.pts, mgr: p.mgr || 'Free agent',
        ...statLines(p, S) });
      const A = {
        title: kind === 'mid' ? 'Mid-season All-Stars' : 'Regular-season All-Stars',
        note: 'Season fantasy points through week ' + wk + ' · fantasy team at the time',
        lines: [], d: [], g: []
      };
      for (const l of lines) A.lines.push(await Promise.all(l.map(card)));
      A.d = [await Promise.all(d.slice(0, 2).map(card)), await Promise.all(d.slice(2, 4).map(card))];
      A.g = await Promise.all(g.map(card));
      fs.writeFileSync(cacheFile, JSON.stringify(cache));

      // recap: take out a card put in by an earlier run, then put this one at the top
      if (w.allStars && w.allStars.recapN) { w.recap.splice(0, w.allStars.recapN); if (w.recap[0]) w.recap[0] = w.recap[0].replace(/^Now, the week\. /, ''); }
      const everyone = [...A.lines.flat(), ...A.d.flat(), ...A.g];
      const lead = everyone.slice().sort((a, b) => b.pts - a.pts), cnt = {};
      for (const p of everyone) if (p.mgr !== 'Free agent') cnt[p.mgr] = (cnt[p.mgr] || 0) + 1;
      const most = Object.entries(cnt).sort((a, b) => b[1] - a[1]), top = most.filter(x => x[1] === most[0][1]).map(x => x[0]);
      const fa = everyone.filter(p => p.mgr === 'Free agent').map(p => p.name);
      const none = [...new Set(s.weeks.flatMap(x => (x.standings || []).map(r => r.mgr)))].filter(m => !cnt[m]).sort();
      const list = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
      const open = kind === 'mid'
        ? `Halfway home. With ${N} regular-season weeks on the schedule, week ${wk} is the midpoint` + (N % 2 ? ` (the bigger half: ${wk} weeks down, ${N - wk} to go)` : '') + `, so before the weekly roundup, here's the mid-season All-Star team: the best fantasy seasons in the whole league at every lineup spot through week ${wk}.`
        : `That's a wrap on the regular season. Before the weekly roundup, here's the regular-season All-Star team: the best fantasy seasons in the whole league at every lineup spot across all ${N} weeks.`;
      const facts = `${lead[0].name} (${lead[0].mgr}) leads everybody with ${lead[0].pts.toFixed(1)} points, with ${lead[1].name} (${lead[1].mgr}) next at ${lead[1].pts.toFixed(1)}. `
        + (top.length === 1 ? `${top[0]} has the most All-Stars with ${most[0][1]}.` : `${list(top)} have the most All-Stars, ${most[0][1]} each.`)
        + (fa.length ? ` ${fa.length === 1 ? fa[0] + ' was' : list(fa) + ' were'} on nobody's roster.` : '')
        + (none.length ? ` ${none.length === 1 ? none[0] + ' is the only team' : list(none) + ' are the teams'} without one.` : '');
      A.recapN = 3;
      w.allStars = A;
      if (w.recap && w.recap[0]) w.recap[0] = 'Now, the week. ' + w.recap[0];
      w.recap = [open, '[[allstars]]', facts, ...(w.recap || [])];
      console.log(s.id, kind, 'week ' + wk + '/' + N, '| ' + lead.slice(0, 3).map(p => p.name + ' ' + p.pts + ' ' + p.mgr).join(', ') + (fa.length ? ' | FA: ' + fa.join(', ') : ''));
    }
  }
  fs.writeFileSync(reportsFile, JSON.stringify(R));
  fs.writeFileSync(cacheFile, JSON.stringify(cache));
})().catch(e => { console.error(e); process.exit(1); });
