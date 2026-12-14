// Prototype: games missed by players in an Active lineup spot, per manager and week (Fantrax 2026-27).
// in: act.json { inj_weeks, inj_act: [week, mgr, statusId, scorerId, name, nhlTeam, pos] }
// out: missed.json [{ week, mgr, name, scorerId, nhlId, pos, team, missed: [dates], played: [dates], stretch info }]
const fs = require('fs'), path = require('path');
const dir = __dirname, THROUGH = process.argv[2] || '2026-11-28';
const { inj_weeks: weeks, inj_act: act } = JSON.parse(fs.readFileSync(path.join(dir, 'act.json'), 'utf8'));
const pool = JSON.parse(fs.readFileSync(process.env.NHL_POOL || path.join(__dirname, '..', 'drafts', 'nhl', '2026-27.json'), 'utf8'));
const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]/g, '');
const byName = {}; for (const [id, p] of Object.entries(pool)) (byName[norm(p.name)] = byName[norm(p.name)] || []).push(Object.assign({ id }, p));
const cacheF = path.join(dir, 'cache.json'); const cache = fs.existsSync(cacheF) ? JSON.parse(fs.readFileSync(cacheF, 'utf8')) : {};
// Current-season game logs and team schedules change every week: never reuse a cached copy (a stale log made every
// player look like they missed the new week's games, 2026-12-14). Player searches and past seasons stay cached.
for (const u of Object.keys(cache)) if (/\/(game-log|club-schedule-season)\//.test(u) && /20262027/.test(u)) delete cache[u];
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function get(u) {
  if (cache[u]) return cache[u];
  for (let i = 0; i < 8; i++) {
    try { const r = await fetch(u); if (r.ok) { const j = await r.json(); cache[u] = j; await sleep(250); return j; } if (r.status === 429) await sleep(((+r.headers.get('retry-after')) || 20) * 1000); } catch (e) {}
    await sleep(1500 * (i + 1));
  }
  throw new Error('fail ' + u);
}
const ALIAS = { danielvladar: 'danvladar' };
async function nhlId(name, team, pos) {
  const c = byName[norm(name)] || byName[ALIAS[norm(name)]];
  // same name twice (two Elias Petterssons in Vancouver: a C and a D): match the position group, then the team
  const grp = x => /G/.test(x) ? 'G' : /^D$|^D,|,D$/.test(x) || x === 'D' ? 'D' : 'F';
  if (c) { const want = grp(String(pos || '')), score = p => (grp(String(p.pos)) === want ? 2 : 0) + (team && String(p.team).includes(team) ? 1 : 0);
    return c.slice().sort((a, b) => score(b) - score(a))[0].id; }
  const s = await get('https://search.d3.nhle.com/api/v1/search/player?culture=en-us&limit=5&q=' + encodeURIComponent(name));
  const hit = s.find(p => norm(p.name) === norm(name)); return hit ? String(hit.playerId) : null;
}
(async () => {
  const active = act.filter(a => a[2] === '1');
  const ids = {}, logs = {}, scheds = {}, out = [], unmatched = new Set(), possible = {};
  for (const [, , , sid, name, team, pos] of active) if (!(sid in ids)) { ids[sid] = await nhlId(name, team, pos); if (!ids[sid]) unmatched.add(name); }
  const log = async id => logs[id] || (logs[id] = ((await get(`https://api-web.nhle.com/v1/player/${id}/game-log/20262027/2`)).gameLog || []).map(g => ({ d: g.gameDate, team: g.teamAbbrev, toi: g.toi })).sort((a, b) => a.d.localeCompare(b.d)));
  const sched = async t => scheds[t] || (scheds[t] = ((await get(`https://api-web.nhle.com/v1/club-schedule-season/${t}/20262027`)).games || []).filter(g => g.gameType === 2).map(g => g.gameDate));
  for (const [wk, mgr, , sid, name, fxTeam, pos] of active) {
    const id = ids[sid]; if (!id) continue;
    const w = weeks.find(x => x.week === wk), end = w.end < THROUGH ? w.end : THROUGH;
    if (w.start > end) continue;
    const gl = await log(id);
    // his NHL team on a date: the team of his last game on or before it (else his next game, else Fantrax's team)
    const teamOn = d => { const before = gl.filter(g => g.d <= d).pop(), after = gl.find(g => g.d > d); return (before || after || { team: fxTeam }).team; };
    const days = []; for (let t = Date.parse(w.start + 'T12:00Z'); t <= Date.parse(end + 'T12:00Z'); t += 864e5) days.push(new Date(t).toISOString().slice(0, 10));
    const played = gl.filter(g => g.d >= w.start && g.d <= end).map(g => g.d);
    const teamGames = [];
    for (const d of days) { const t = teamOn(d); if ((await sched(t)).includes(d)) teamGames.push(d); }
    // games his team played that week while he sat in an Active spot: the base for the manager's % of games lost
    const pk = mgr + '|' + wk; possible[pk] = (possible[pk] || 0) + teamGames.length;
    const missed = teamGames.filter(d => !played.includes(d));
    if (!missed.length) continue;
    const lastPlayed = gl.filter(g => g.d < missed[0]).pop();
    out.push({ week: wk, mgr, name, sid, id, pos, team: teamOn(missed[0]), teamGames: teamGames.length, played, missed, lastGame: lastPlayed || null });
  }
  fs.writeFileSync(cacheF, JSON.stringify(cache));
  fs.writeFileSync(path.join(dir, 'missed.json'), JSON.stringify(out, null, 1));
  fs.writeFileSync(path.join(dir, 'possible.json'), JSON.stringify(possible));
  console.log('active player-weeks', active.length, '| with missed games', out.length, '| unmatched', [...unmatched].join(', ') || 'none');
  const goalies = out.filter(o => /G/.test(o.pos)).length; console.log('of which goalies', goalies);
})();
