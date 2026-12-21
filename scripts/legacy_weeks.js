// Weekly-report entries for past seasons, rebuilt from the sheet (no Fantrax data: no player cards, moves or trades).
// Usage: node legacy_weeks.js <master.csv> <reports.json>   (Master tab: gid=771004; regular-season rows and week 100 only,
// categories seasons like 2014-15 included, scored in categories won)
// For every season in the sheet that reports.json doesn't already hold as a Fantrax season, (re)writes
// seasons[] = { id, label, source: "sheet", logos, schedule, weeks: [...] } with matchups, standings (sheet rank,
// cumulative W-L-T/PF/PA, streak), 3+ streaks, high-score tally, the next week's pairings and a short recap
// written from the numbers. Week 100 is the final-standings entry. Seasons stay sorted by id, so the newest
// (Fantrax) season stays last, which the site treats as the current season.
const fs = require('fs');
const [csvFile, reportsFile, teamsFile] = process.argv.slice(2); // teamsFile (optional): Teams tab CSV, gid=771005 (Season, Manager, Team name)
const rows = fs.readFileSync(csvFile, 'utf8').split(/\r?\n/).filter(Boolean).map(line => {
  const out = []; let cur = '', q = false;
  for (const ch of line) {
    if (ch === '"') q = !q;
    else if (ch === ',' && !q) { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur); return out;
}).slice(1);
const num = s => parseFloat(String(s).replace(/,/g, ''));
const r = JSON.parse(fs.readFileSync(reportsFile, 'utf8'));
const odd = (r.history && r.history.odd) || {};
const fantrax = new Set(r.seasons.filter(s => s.source !== 'sheet').map(s => s.id));
const logos = (r.seasons.find(s => s.logos) || {}).logos || {};
// Each Yahoo season's own team logos (yahoo_logos.json, from yahoo_logos.js); the current logos fill any gaps
const yLogosFile = require('path').join(__dirname, 'yahoo_logos.json');
const yLogos = fs.existsSync(yLogosFile) ? JSON.parse(fs.readFileSync(yLogosFile, 'utf8')) : {};
// Top & bottom players, movement and trades rebuilt from Yahoo (yahoo_weeks.json, from yahoo_players.js)
const yWeeksFile = require('path').join(__dirname, 'yahoo_weeks.json');
const yWeeks = fs.existsSync(yWeeksFile) ? JSON.parse(fs.readFileSync(yWeeksFile, 'utf8')) : {};
const ord = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
// Categories seasons (2014-15) score each week in categories won, so their numbers print as whole numbers
let CAT = false;
const f1 = n => CAT ? String(Math.round(n)) : (Math.round(n * 10) / 10).toFixed(1);
const catSeasons = new Set();

// Team names per season from the Teams tab (quoted CSV fields are allowed)
const teamNames = {};
if (teamsFile) for (const line of fs.readFileSync(teamsFile, 'utf8').split(/\r?\n/).slice(1).filter(Boolean)) {
  const c = []; let cur = '', q = false;
  for (const ch of line) { if (ch === '"') q = !q; else if (ch === ',' && !q) { c.push(cur); cur = ''; } else cur += ch; }
  c.push(cur);
  if (c[0] && c[1]) (teamNames[c[0]] = teamNames[c[0]] || {})[c[1]] = c[2];
}

// Week dates (week end = the Monday Yahoo applies stat corrections, minus a day), from week_dates.json next to this file
const datesFile = require('path').join(__dirname, 'week_dates.json');
const weekDates = fs.existsSync(datesFile) ? JSON.parse(fs.readFileSync(datesFile, 'utf8')) : {};
const allFinals = {};
const series = []; // [season, week, a, aPts, b, bPts], each game once
{
  const seen = new Set();
  for (const [season, team, week, opp, , , pf, pa, , , , , , , , type, scoring] of rows) {
    if (scoring === 'Categories' || (type && type !== 'Regular') || Number(week) === 100 || !opp || pf === '' || pa === '') continue;
    const k = season + '|' + week + '|' + [team, opp].sort().join('|');
    if (seen.has(k)) continue;
    seen.add(k); series.push([season, Number(week), team, num(pf), opp, num(pa)]);
  }
  series.sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : x[1] - y[1]));
}
const bySeason = {};
for (const [season, team, week, opp, place, , pf, pa, , , , , , , , type, scoring] of rows) {
  if (Number(week) === 100) (allFinals[season] = allFinals[season] || {})[team] = Number(place);
  if (scoring === 'Categories') catSeasons.add(season);
  const S = bySeason[season] = bySeason[season] || { rank: {}, games: {}, finals: {}, post: {} };
  const wk = Number(week);
  if (type === 'Playoffs' || type === 'Consolation') {
    // consolation games can be known without their scores (null): the bracket takes the winner from the final places
    if (opp && (type === 'Consolation' || (pf !== '' && pa !== ''))) (S.post[wk] = S.post[wk] || {})[team] = { opp, p: pf === '' ? null : num(pf), q: pa === '' ? null : num(pa), type };
    continue;
  }
  if (type && type !== 'Regular' && type !== 'Final') continue;
  if (wk === 100) { S.finals[team] = Number(place); continue; }
  if (!opp || pf === '' || pa === '') continue;
  (S.rank[wk] = S.rank[wk] || {})[team] = Number(place);
  (S.games[wk] = S.games[wk] || {})[team] = { opp, p: num(pf), q: num(pa) };
}

const seasonIds = [...new Set([...Object.keys(teamNames), ...Object.keys(allFinals), ...Object.keys(bySeason)])].sort();
const champOf = y => { const f = allFinals[y] || {}; return Object.keys(f).find(m => f[m] === 1) || null; };
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const md = iso => { const [, m, d] = iso.split('-').map(Number); return MON[m - 1] + ' ' + d; };
const covers = (dw, mmdd) => { if (!dw) return false; const [a, b] = dw; const y = a.slice(0, 4), y2 = b.slice(0, 4); return [y, y2].some(Y => a <= Y + '-' + mmdd && Y + '-' + mmdd <= b); };
const words = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
// Fourth Thursday of November, for the Thanksgiving hook
const thanksgiving = y => { const d = new Date(Date.UTC(y, 10, 1)); return `11-${String(1 + ((4 - d.getUTCDay() + 7) % 7) + 21).padStart(2, '0')}`; };
// What the February break was each year (any other long winter week is the All-Star break)
const FEB_BREAK = { '2013-14': 'Sochi Olympic', '2021-22': 'All-Star and Olympic', '2024-25': '4 Nations Face-Off', '2025-26': 'Milan-Cortina Olympic' };
const recStr = x => x.w + '-' + x.l + (x.t ? '-' + x.t : '');
// Same phrase every rebuild: the pick is a hash of the key (season + week + slot), not random
const { V, an } = require("./voice"); // announcer phrasing, rotated so lines don't repeat back to back
const seasonsIn = (m, id) => seasonIds.filter(y => y <= id && (teamNames[y] || {})[m]).length;
const prevOf = id => seasonIds[seasonIds.indexOf(id) - 1];
const titlesBefore = (m, id) => seasonIds.filter(y => y < id && champOf(y) === m);
const placeIn = (y, m) => (allFinals[y] || {})[m];
const lastPlaceOf = y => { const f = allFinals[y] || {}; const n = Math.max(0, ...Object.values(f)); return Object.keys(f).find(m => f[m] === n) || null; };
// Playoff teams per season (seasons without playoffs, like 2019-20, are skipped rather than breaking a streak)
const playoffTeams = y => bySeason[y] && Object.keys(bySeason[y].post).length ? new Set(bracketOf(bySeason[y]).teams) : null;
function playoffRun(m, id) {
  let n = 0;
  for (const y of seasonIds.filter(y => y <= id).reverse()) { const t = playoffTeams(y); if (!t) continue; if (!t.has(m)) break; n++; }
  return n;
}
// Season-opening win streaks, for "best start in league history"
const openRun = {};
for (const [y, S] of Object.entries(bySeason)) {
  const wks = Object.keys(S.games).map(Number).sort((a, b) => a - b);
  openRun[y] = {};
  for (const m of Object.keys(S.games[wks[0]] || {})) { let n = 0; for (const w of wks) { const g = S.games[w][m]; if (g && g.p > g.q) n++; else break; } openRun[y][m] = n; }
}
// Every in-season streak as it stood each week, for "longest win/losing streak in league history"
const streakLog = [];
for (const [y, S] of Object.entries(bySeason)) {
  const run = {};
  for (const w of Object.keys(S.games).map(Number).sort((a, b) => a - b)) for (const [m, g] of Object.entries(S.games[w])) {
    const k = g.p > g.q ? 'W' : g.p < g.q ? 'L' : 'T', r = run[m];
    run[m] = r && r.k === k ? { k, n: r.n + 1 } : { k, n: 1 };
    if (k !== 'T') streakLog.push({ y, w, m, k, n: run[m].n });
  }
}
// best streak of kind k before this week, leaving out the streak m is on right now (it covers the last n weeks)
const bestStreakBefore = (k, id, wk, m, n) => streakLog.reduce((best, x) => x.k === k && (x.y < id || (x.y === id && x.w < wk && !(x.m === m && x.w > wk - n))) && x.n > best.n ? x : best, { n: 0 });
const bestOpenBefore = id => { let best = { n: 0 }; for (const [y, o] of Object.entries(openRun)) if (y < id) for (const [m, n] of Object.entries(o)) if (n > best.n) best = { n, m, y }; return best; };
// League single-week records before season y, week wk (points seasons, normal-length weeks only)
const normalWeek = (y, w) => !(odd[y] && odd[y][w]) && !(w === 1 && (weekDates[y] || {})[1] && (Date.parse(weekDates[y][1][1]) - Date.parse(weekDates[y][1][0])) / 864e5 > 7);
function recordBefore(y, wk) {
  let hi = null, lo = null;
  for (const x of series) {
    if (!(x[0] < y || (x[0] === y && x[1] < wk)) || !normalWeek(x[0], x[1])) continue;
    if (!hi || x[3] > hi.pts) hi = { pts: x[3], m: x[2], y: x[0] };
    if (!lo || x[3] < lo.pts) lo = { pts: x[3], m: x[2], y: x[0] };
  }
  return { hi, lo };
}

function welcome(id, mgrs) {
  const i = seasonIds.indexOf(id), prev = seasonIds[i - 1];
  const prevM = prev ? Object.keys(teamNames[prev] || {}) : [];
  const ins = prev ? mgrs.filter(m => !prevM.includes(m)) : [], outs = prev ? prevM.filter(m => !mgrs.includes(m)) : [];
  const parts = [V.welcome(id, i + 1)];
  if (!prev) parts.push('Twelve managers, one trophy, and a long winter ahead.');
  else if (prev === '2019-20') parts.push('Nobody lifted the trophy after the pandemic cut 2019-20 short, so the title is wide open.');
  else if (champOf(prev)) parts.push(V.defending(champOf(prev)));
  const prevS = prev && bySeason[prev], c = prev && champOf(prev);
  if (prevS && c && Object.keys(prevS.post).length) {
    const pw = bracketOf(prevS).pw, g = (prevS.post[pw[pw.length - 1]] || {})[c];
    const fp = n => catSeasons.has(prev) ? String(Math.round(n)) : (Math.round(n * 10) / 10).toFixed(1);
    const r = Object.keys(allFinals[prev]).find(m => allFinals[prev][m] === 2), last = lastPlaceOf(prev);
    if (g && r && g.opp === r && last) parts.push(V.lastSeason(c, r, fp(g.p), fp(g.q), last));
    if (mgrs.includes(c)) parts.push(V.summerChamp(c, (teamNames[prev] || {})[c], r));
  } else if (prevS && !c) {
    // a season that never finished (2019-20): who was on top when it stopped
    const lw = Math.max(...Object.keys(prevS.rank).map(Number)), top = Object.keys(prevS.rank[lw]).find(m => prevS.rank[lw][m] === 1);
    if (top) parts.push(`When the music stopped last March, ${top} had the best record in the league. ${top} would like everyone to remember that.`);
  }
  if (catSeasons.has(id)) parts.push(`This one is different: a ${words[mgrs.length] || mgrs.length}-team head-to-head categories league, so each week is scored in categories won. A 7-5 win means seven categories to five.`);
  if (id === '2020-21') parts.push('Hockey is back in January with a 56-game NHL schedule, so this one is a sprint.');
  if (prev === '2014-15') parts.push('After a year of categories scoring, the league is back to points and back to 12 teams.');
  if (ins.length === 1 && outs.length === 1) {
    const nm = (teamNames[id] || {})[ins[0]];
    parts.push(`Front-office news: ${ins[0]} takes over the franchise ${outs[0]} ran${nm ? ' and relocates it as ' + nm : ''}. Welcome to your rookie season.` + V.takeoverStory(ins[0], outs[0]));
  } else {
    const back = ins.filter(m => seasonIds.slice(0, i).some(y => (teamNames[y] || {})[m])), rookies = ins.filter(m => !back.includes(m));
    if (back.length) parts.push(`${back.join(' and ')} ${back.length > 1 ? 'are' : 'is'} back after a year away.` + V.returnStory(back.join(' and '), back.length > 1));
    if (rookies.length) parts.push(`${rookies.join(' and ')} ${rookies.length > 1 ? 'join for their rookie seasons' : 'joins for a rookie season'}.` + V.rookieStory(rookies.join(' and '), rookies.length > 1));
    if (outs.length && !back.length && !rookies.length) parts.push(`${outs.join(' and ')} ${outs.length > 1 ? "aren't" : "isn't"} back this year.` + V.departStory(outs.join(' and '), outs.length > 1));
  }
  return parts.join(' ');
}
function seedsOf(standings) { return Object.fromEntries(standings.map(x => [x.mgr, x.rank])); }
function bracketOf(S) {
  const pw = Object.keys(S.post).map(Number).sort((a, b) => a - b);
  const teams = new Set(); pw.forEach(w => Object.entries(S.post[w]).forEach(([m, g]) => { if (g.type === 'Playoffs') teams.add(m); }));
  const firstPlaying = new Set(Object.entries(S.post[pw[0]] || {}).filter(([, g]) => g.type === 'Playoffs').map(([m]) => m));
  return { pw, teams: [...teams], byes: [...teams].filter(m => !firstPlaying.has(m)) };
}
// Every playoff and consolation game once, for the bracket on the Final page (the page lays out the tree)
function bracketGames(S) {
  const { pw } = bracketOf(S), games = [];
  for (const w of pw) for (const [m, g] of Object.entries(S.post[w])) {
    if (m > g.opp && S.post[w][g.opp]) continue;
    games.push({ w, type: g.type, a: m, b: g.opp, ap: g.p, bp: g.q });
  }
  return { weeks: pw, games };
}
function playoffPicture(S, standings) {
  const { teams, byes } = bracketOf(S), seed = seedsOf(standings);
  const field = teams.slice().sort((a, b) => seed[a] - seed[b]);
  const miss = standings.find(x => x.rank === field.length + 1);
  const leader = standings[0];
  let t = V.playoffField(leader.mgr, recStr(leader), words[field.length] || field.length, field.map(m => m + ' (' + seed[m] + ')').join(', '));
  if (byes.length) t += V.byes(byes.join(' and '), byes.length > 1);
  if (miss) t += V.justMissed(miss.mgr, recStr(miss));
  const id = Object.keys(bySeason).find(y => bySeason[y] === S), prevY = prevOf(id), lastT = prevY && playoffTeams(prevY), oldChamp = prevY && champOf(prevY);
  if (oldChamp && standings.some(x => x.mgr === oldChamp) && !field.includes(oldChamp)) t += V.champMisses(oldChamp);
  const back = lastT ? field.filter(m => !lastT.has(m) && standings.some(x => x.mgr === m)) : [];
  if (back.length && back.length <= 2) t += V.backIn(back.join(' and '), back.length > 1);
  const run = field.map(m => ({ m, n: playoffRun(m, id) })).sort((a, b) => b.n - a.n)[0];
  if (run && run.n >= 4) t += V.playoffRun(run.m, ord(run.n));
  return t;
}
// The season in review for the Final page: high scores, the best week, the longest streak, and (Yahoo seasons)
// the MVP, best pickup, trade of the year and busiest manager on the wire
function seasonReview(id, S, weeks, yw) {
  if (catSeasons.has(id)) return '';
  const regular = weeks.filter(x => x.week !== 100), lastW = regular[regular.length - 1];
  const tally = (lastW.highScoreTally || [])[0], hsM = tally ? tally.entries.map(e => e.mgr).join(' and ') : null;
  let hi = null;
  for (const [w, g] of Object.entries(S.games)) for (const [m, x] of Object.entries(g)) if (normalWeek(id, +w) && (!hi || x.p > hi.p)) hi = { m, p: x.p, w };
  let st = { n: 0 };
  for (const m of Object.keys(lastW.standings.reduce((o, r) => (o[r.mgr] = 1, o), {}))) {
    let run = 0;
    for (const w of Object.keys(S.games).map(Number).sort((a, b) => a - b)) { const g = S.games[w][m]; if (g && g.p > g.q) { run++; if (run > st.n) st = { n: run, m }; } else run = 0; }
  }
  let out = hsM && hi ? V.reviewRecords(hsM, tally.count, hi.m, f1(hi.p), hi.w, st.m, st.n) : '';
  if (yw && yw.season) {
    const se = yw.season;
    if (se.top && se.top[0]) out += ' ' + V.reviewPlayers(se.top[0], se.top[1]);
    if (se.pickups && se.pickups[0] && se.pickups[0].pts >= 100) out += V.reviewPickup(se.pickups[0]);
    const trades = (yw.tradeTracker && yw.tradeTracker.trades || []).map(t => t.sides.map(sd => ({ mgr: sd.mgr, pts: sd.gets.reduce((a, g) => a + Object.values(g.byWeek || {}).reduce((x, y) => x + y, 0), 0) }))).filter(t => t.length === 2);
    const big = trades.map(t => t.slice().sort((a, b) => b.pts - a.pts)).sort((a, b) => (b[0].pts - b[1].pts) - (a[0].pts - a[1].pts))[0];
    if (big && big[0].pts - big[1].pts >= 20) out += V.reviewTrade(big[0].mgr, f1(big[0].pts), big[1].mgr, f1(big[1].pts));
    const busy = Object.entries(se.moves || {}).sort((a, b) => b[1] - a[1])[0];
    if (busy && busy[1] >= 15) out += V.reviewWire(busy[0], busy[1]);
  }
  return out.trim();
}
function cancelledFinish(id, leader) {
  if (id === '2019-20') return `Nobody knew it yet, but this was the last week of the season. The NHL paused on March 12, 2020, and the league never crowned a champion. ${leader.mgr} finishes on top at ${recStr(leader)}.`;
  return `That wraps the regular season, with ${leader.mgr} on top at ${recStr(leader)}.`;
}
function championStory(id, S, regStandings, fin) {
  const seed = seedsOf(regStandings), { pw } = bracketOf(S);
  const champ = fin[0], second = fin[1], third = fin[2], reg1 = regStandings[0];
  const rounds = ['quarterfinals', 'semifinals', 'final'];
  const roundOf = w => rounds[rounds.length - (pw.length - pw.indexOf(w))] || 'playoffs';
  const games = m => pw.map(w => ({ w, g: (S.post[w] || {})[m] })).filter(x => x.g && x.g.type === 'Playoffs');
  const out = [];
  const path = games(champ);
  const finalG = path[path.length - 1];
  const steps = path.map(x => 'beat ' + x.g.opp + ' (' + seed[x.g.opp] + ') in the ' + roundOf(x.w) + (x === finalG ? ', ' + f1(x.g.p) + ' to ' + f1(x.g.q) : ''));
  const lead = seed[champ] >= 4 ? V.champLow(champ, seed[champ], id) : V.champTop(champ, seed[champ], id);
  out.push(lead + (path.length ? (path.length < pw.length ? ' After a first-round bye, ' + champ : ' ' + champ) + ' ' + (steps.length > 1 ? steps.slice(0, -1).join(', ') + ' and ' + steps[steps.length - 1] : steps[0]) + '.' : '') + V.flourish());
  const before = titlesBefore(champ, id), prevY = prevOf(id);
  const firstRepeat = !seasonIds.some(y => y < id && champOf(y) && champOf(y) === champOf(prevOf(y)));
  let hist;
  if (prevY && champOf(prevY) === champ) hist = V.repeat(champ, firstRepeat, before.length + 1);
  else if (before.length) { const lastT = before[before.length - 1], gap = seasonIds.indexOf(id) - seasonIds.indexOf(lastT); hist = gap >= 4 ? V.titleSince(champ, before.length + 1, lastT) : V.titleN(champ, before.length + 1, before.length > 1 ? before.slice(0, -1).join(', ') + ' and ' + before[before.length - 1] : before[0]); }
  else hist = V.firstTitle(champ, seasonsIn(champ, id));
  const was = prevY && placeIn(prevY, champ);
  if (was && was >= 7) hist += V.turnaround(champ, ord(was));
  if (prevY && placeIn(prevY, second) === 2) hist += V.runnerAgain(second);
  out.push(hist);
  const third3 = games(third).find(x => roundOf(x.w) === 'final' && x.g.p > x.g.q);
  out.push(third3 ? V.podium(second, third, third3.g.opp, f1(third3.g.p), f1(third3.g.q)) : V.podiumNoGame(second, third));
  // biggest seed upset of the bracket
  // only games between two teams that were both still alive for the title (not the 3rd/5th/7th place games)
  const out_ = {}; pw.forEach(w => Object.entries(S.post[w] || {}).forEach(([m, g]) => { if (g.type === 'Playoffs' && g.p < g.q) out_[m] = out_[m] ?? w; }));
  const alive = (m, w) => out_[m] === undefined || out_[m] >= w;
  const ups = []; pw.forEach(w => Object.entries(S.post[w] || {}).forEach(([m, g]) => { if (g.type === 'Playoffs' && g.p > g.q && alive(m, w) && alive(g.opp, w) && seed[m] - seed[g.opp] >= 3) ups.push({ w, m, g, gap: seed[m] - seed[g.opp] }); }));
  const up = ups.sort((a, b) => b.gap - a.gap)[0];
  const extra = [];
  if (up && up.m !== champ) extra.push(V.playoffUpset(up.m, seed[up.m], up.g.opp, seed[up.g.opp], roundOf(up.w)));
  if (reg1.mgr === champ) extra.push(V.didItAll(champ, recStr(reg1)));
  else {
    const exit = games(reg1.mgr).find(x => x.g.p < x.g.q);
    if (exit && up && up.m === exit.g.opp && up.w === exit.w && up.m !== champ) extra.push(V.regStings(reg1.mgr, recStr(reg1)));
    else extra.push(exit ? V.regExit(reg1.mgr, recStr(reg1), exit.g.opp, roundOf(exit.w)) : V.regPlace(reg1.mgr, recStr(reg1), ord(S.finals[reg1.mgr])));
  }
  out.push(extra.join(' '));
  const lastM = fin[fin.length - 1];
  out.push(V.seasonEnd(lastM, ord(fin.length), id));
  return out;
}

// All-time series between two managers through season y, week wk (inclusive)
function seriesOf(a, b, y, wk) {
  const g = series.filter(x => ((x[2] === a && x[4] === b) || (x[2] === b && x[4] === a)) && (x[0] < y || (x[0] === y && x[1] <= wk)));
  let aw = 0, bw = 0, t = 0, run = 0, runBy = null, prevRun = 0, prevBy = null;
  g.forEach((x, i) => {
    const [pa, pb] = x[2] === a ? [x[3], x[5]] : [x[5], x[3]];
    const w = pa > pb ? a : pb > pa ? b : null;
    if (w === a) aw++; else if (w === b) bw++; else t++;
    if (i === g.length - 1) { prevRun = run; prevBy = runBy; }
    if (w && w === runBy) run++; else { runBy = w; run = w ? 1 : 0; }
  });
  return { aw, bw, t, n: g.length, run, runBy, prevRun, prevBy };
}
// Flashback for the look-ahead: the most recent playoff game between a and b before season y
function flashback(a, b, y) {
  for (const py of seasonIds.filter(x => x < y).reverse()) {
    const P = (bySeason[py] || {}).post || {};
    for (const w of Object.keys(P).map(Number).sort((p, q) => q - p)) {
      const g = P[w][a];
      if (!g || g.opp !== b || g.type !== 'Playoffs' || g.p == null || g.q == null || g.p === g.q) continue;
      const [win, lose, wp, lp] = g.p > g.q ? [a, b, g.p, g.q] : [b, a, g.q, g.p];
      const fp = n => (Math.round(n * 10) / 10).toFixed(1);
      return ' ' + V.flashback(win, lose, fp(wp), fp(lp), py);
    }
  }
  return '';
}
// One all-time series note for the week, if anything stands out
function seriesNote(decided, y, wk) {
  const notes = [];
  for (const x of decided) {
    const r = seriesOf(x.w, x.l, y, wk);
    if (r.prevBy === x.l && r.prevRun >= 5) notes.push({ pri: 4, t: () => V.seriesSnap(x.w, x.l, r.prevRun) });
    else if (r.bw === 0 && r.aw >= 6) notes.push({ pri: 3, t: () => V.seriesPerfect(x.w, x.l, r.aw) });
    else if (r.runBy === x.w && r.run >= 6) notes.push({ pri: 2, t: () => V.seriesRun(x.w, x.l, r.run) });
    else if (r.n >= 10 && r.aw === r.bw) notes.push({ pri: 1, t: () => V.seriesEven(x.w, x.l, r.aw + '-' + r.bw + (r.t ? '-' + r.t : '')) });
  }
  notes.sort((a, b) => b.pri - a.pri);
  const top = notes[0];
  if (!top) return '';
  return top.pri >= 3 || wk % 3 === 0 ? top.t() : ''; // the big ones always, the rest here and there
}
// Real hockey news by date ('offseason' = before week 1); only well-documented events
const NEWS = {
  '2013-14': [['2014-02-15', 'T.J. Oshie turned Sochi into his stage, scoring on four of six shootout tries to beat Russia.'], ['2014-02-23', 'Canada took Olympic gold in Sochi, shutting out Sweden 3-0 in the final.'], ['2014-03-05', 'The Rangers and Lightning swapped captains at the deadline: Martin St. Louis for Ryan Callahan.']],
  '2014-15': [['offseason', 'The Kings are the defending Stanley Cup champions, crowned in June on Alec Martinez\'s double-overtime winner against the Rangers.'], ['2014-12-14', 'The mumps tore through NHL locker rooms, and even Sidney Crosby caught it.'], ['2015-01-25', 'The All-Star Game in Columbus finished 17-12, the highest-scoring All-Star Game ever.'], ['2015-01-29', 'Martin Brodeur retired after a short final stop in St. Louis, the NHL\'s all-time leader in wins and shutouts.'], ['2015-02-11', 'Winnipeg and Buffalo made a blockbuster: Evander Kane and Zach Bogosian to the Sabres in a package built around Tyler Myers and Drew Stafford.'], ['2015-03-01', 'The Rangers landed Keith Yandle from Arizona at the deadline.']],
  '2015-16': [['2016-01-06', 'Columbus and Nashville made a one-for-one blockbuster, Ryan Johansen for Seth Jones.'], ['2016-01-31', 'John Scott, the enforcer the league tried to keep out of the All-Star Game, captained the Pacific to the title and took home MVP.']],
  '2016-17': [['offseason', 'The summer brought two jaw-droppers on the same afternoon: Taylor Hall to New Jersey for Adam Larsson, and P.K. Subban to Nashville for Shea Weber.'], ['2017-01-29', 'The NHL celebrated its 100 greatest players at All-Star weekend in Los Angeles.']],
  '2017-18': [['offseason', 'The Vegas Golden Knights play their first season.'], ['2017-11-05', 'Matt Duchene finally moved, going to Ottawa in a three-team blockbuster with Colorado and Nashville.'], ['2018-02-25', 'With no NHL players in PyeongChang, the Olympic Athletes from Russia beat Germany in overtime for gold.']],
  '2018-19': [['offseason', 'Erik Karlsson was traded from Ottawa to San Jose right before the season.']],
  '2020-21': [['offseason', 'The NHL realigned for one season, with all seven Canadian teams in an all-Canadian North Division.']],
  '2021-22': [['offseason', 'The Seattle Kraken joined the league as team number 32.'], ['2021-11-04', 'Buffalo finally traded Jack Eichel, sending him to Vegas.'], ['2021-12-22', 'With COVID cases piling up, the NHL pulled its players out of the Beijing Olympics.']],
  '2022-23': [['2023-01-30', 'The Islanders landed Bo Horvat from Vancouver.'], ['2023-02-26', 'New Jersey added Timo Meier from San Jose ahead of the deadline.']],
  '2023-24': [['offseason', 'Connor Bedard made his NHL debut in Chicago.']],
  '2024-25': [['2025-01-24', 'Carolina stunned everyone, landing Mikko Rantanen from Colorado in a three-team deal.'], ['2025-02-15', 'Three fights in the first nine seconds of Canada vs. USA set the tone at the 4 Nations Face-Off.'], ['2025-02-20', 'Connor McDavid scored in overtime as Canada beat the USA 3-2 to win the 4 Nations Face-Off.'], ['2025-03-07', 'Carolina flipped Rantanen to Dallas only weeks after getting him.'], ['2025-04-06', 'Alex Ovechkin scored goal 895, passing Wayne Gretzky for the most in NHL history.']],
  '2025-26': [['2026-02-10', 'NHL players are back on Olympic ice for the first time since 2014.']],
  '2026-27': [
    ['2026-10-01', 'Aleksander Barkov is out 10 to 12 weeks, a big early blow for Florida.'],
    ['2026-10-01', "Igor Shesterkin scored a goal in the Rangers' home opener. A goalie. A goal."],
    ['2026-10-02', 'Detroit fans booed Dylan Larkin at the home opener, with his summer trade request still hanging over everything.'],
    ['2026-10-05', 'Alex Ovechkin announced 2026-27 will be his final NHL season, with plans to finish his career back home with Dynamo Moscow.'],
    ['2026-10-23', 'The Connor Hellebuyck saga is finally over: after sitting out without pay, he was shipped from Winnipeg to New Jersey for Dawson Mercer, Alexander Command, Nick Bjugstad, Nico Daws and two picks.'],
    ['2026-10-30', "Nikita Kucherov asked the Lightning for a trade. Tampa says it isn't moving him."],
    ['2026-10-31', 'Patrick Kane became the first American-born player to reach 900 assists, and Sidney Crosby passed Ray Bourque for the most assists with one franchise.'],
    ['2026-10-31', 'Tristan Jarry blanked the Islanders for his second straight shutout, the same day Danny plucked him off the wire.'],
    ['2026-11-01', 'Pyotr Kochetkov shut out the Jets 7-0 for his 10th straight win, a Hurricanes record. Winnipeg, life after Hellebuyck, is winless in nine.'],
    ['2026-11-01', 'Connor McDavid stretched his season-opening point streak to 15 games and became the fastest player ever to 30 assists.'],
    ['2026-11-01', 'Bad news for Vin: Devin Cooley, his new goalie as of Tuesday, is out week to week for Calgary.'],
    ['2026-11-02', "Nikita Kucherov finally spoke up: he won't sign an extension in Tampa and wants out. The Lightning still say they aren't trading him."],
    ['2026-11-03', "Zac's Miro Heiskanen left Dallas's 6-5 win over Washington with an upper-body injury and was held out of Saturday's game."],
    ['2026-11-03', "Will's Pyotr Kochetkov saw his season-opening win streak end at 10 in a 4-1 loss in Nashville."],
    ['2026-11-07', "Danny's new pieces delivered: Zach Werenski tied Thursday's game for Columbus late, and Andrei Svechnikov scored twice in Carolina's 9-2 rout of Chicago. Meanwhile Sidney Crosby moved into sixth on the NHL's all-time points list."],
    ['2026-11-07', 'Connor McDavid ran his season-opening point streak to 18 games.'],
    ['2026-11-08', "Tom's Cutter Gauthier is on another planet: three hat tricks in five games, and the first player in NHL history with three hat tricks in the first ten days of a month."],
    ['2026-11-08', "Tim's Connor Hellebuyck blanked Toronto 4-0 and is 5-0 as a Devil, but New Jersey won't start him in his return to Winnipeg on Tuesday."],
    ['2026-11-11', "Ronnie's John Carlson put up two goals and three assists in Tampa's 8-3 win over Buffalo and reached 800 career points, the fifth American-born defenseman to get there. Steve's Nikita Kucherov added a natural hat trick in the same game, trade request and all."],
    ['2026-11-12', "Chris Kreider left Montreal's win over Boston with a leg injury and is out six to eight weeks. Vin cut him the next morning."],
    ['2026-11-14', "Nick's Mark Scheifele passed Dale Hawerchuk to become the Jets' all-time leading scorer, with a goal and three assists against Chicago. Tim's Connor Hellebuyck made 43 saves against Washington and is 7-0 as a Devil."],
    ['2026-11-15', "Tim's Connor McDavid stretched his season-opening point streak to 22 games, and Hallie's Leon Draisaitl became the first player to 20 goals. Tom's Cutter Gauthier scored again too: nine straight games with a goal."],
    ['2026-11-15', "The Rangers put Igor Shesterkin on season-ending long-term injured reserve."],
    ['2026-11-17', "Tim's Connor McDavid ran his season-opening point streak to 23 games, tying Wayne Gretzky's 1988-89 run for the third-longest ever. Tom's Cutter Gauthier added a hat trick in a loss to St. Louis: his fourth of the month, an NHL first for one calendar month. Will's Matthew Schaefer scored three too, joining Phil Housley and Hannu Virta as the only teenage defensemen with an NHL hat trick."],
    ['2026-11-19', "Both streaks ended the same night: Tampa held Edmonton to one goal and McDavid's run stopped at 23, and Gauthier's goal streak ended at 10, one shy of Teemu Selanne's Ducks record. The Lightning put Jefe's Brandon Hagel on injured reserve."],
    ['2026-11-21', "Rough day for the injury list: Ronnie's Nathan MacKinnon is out 12 weeks, and Jefe's Connor Bedard needs surgery on his right shoulder and could miss three months. On the ice, Joe's Elias Lindholm had four goals and an assist in Boston's 7-5 win over Washington, Tom's Sam Bennett had a hat trick, and Tom's Jake Neighbours tied the Blues record with five assists."],
    ['2026-11-22', "Danny's Jake Oettinger blanked Pittsburgh 1-0, his fifth shutout of the season. Hallie's Leon Draisaitl reached 1,100 career points. And the big one: Detroit traded Vin's Dylan Larkin to Montreal for Samuel Montembeault, Kirby Dach, prospect Michael Hage and picks."],
    ['2026-11-23', "Vin's Dylan Larkin made his Canadiens debut the day after the trade and picked up an assist in a 2-1 loss to the Kings. Jefe's Connor Bedard had his shoulder surgery the same day and is expected back in about four months."],
    ['2026-11-25', "Zac's Mackenzie Blackwood made 28 saves in a 6-0 shutout of Montreal."],
    ['2026-11-27', "Will's Leo Carlsson went on injured reserve with an upper-body injury, and Vin's Jimmy Snuggerud landed on IR the same day. A day later Vancouver put Will's Elias Pettersson on IR too."],
    ['2026-12-18', "Jefe's Zach Benson is rolling: a shorthanded goal and two assists in Monday's overtime win over Ottawa, then the winner 13 seconds into overtime against Montreal on Friday, making Buffalo the first team with four straight wins all in extra time."],
    ['2026-12-20', "Ronnie's Nathan MacKinnon came back weeks early from an injury that was supposed to cost him 12 weeks and scored twice in a 5-4 overtime win over Seattle, with Jefe's Cale Makar setting up three. Will's Matthew Schaefer scored twice against the Rangers, overtime winner included, and became the first teenager in NHL history with four overtime goals; Ronnie's Ilya Sorokin left that game in the third period with an injury. And Michal Postava, picked up by Vin that morning, beat Tampa to stay unbeaten in regulation (4-0-1)."],
  ]
};
// The user's own storyline for a week's headline game, by season and week; it prints right after the high-score lead
const GAME_NOTES = {
  '2026-27': [[8, "It was the highest-scoring game of the week, 354.9 combined, and it went right down to the final day before Danny pulled it out."]]
};
// Extra color for a specific trade, by season and the trade's date (the user's own jokes and context go here)
const TRADE_NOTES = {
  '2026-27': [['2026-11-02', "Hellebuyck finally got his ticket out of Winnipeg and Larkin is still waiting on his from Detroit, so this league handled it in-house: three moves in four days. Werenski recommitted to Columbus this summer and gets moved anyway. This league is now the official processing center for disgruntled Americans, and somewhere USA Hockey is asking for a group chat invite."]]
};
// The standings paragraph: the leader and the cushion (or the tie), the chase pack, the big movers, the basement,
// and a points-for flag when the league's top scorer is stuck in the bottom half
function standingsRead(standings, prev, isNew, newBottom) {
  const wk = standings[0].w + standings[0].l + standings[0].t, wpts = x => x.w + x.t / 2;
  const and = a => a.length > 1 ? a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1] : a[0];
  const [l, s] = standings, tied = standings.filter(x => wpts(x) === wpts(l) && x.l === l.l);
  let t;
  if (tied.length >= 2) t = V.standTie(l.mgr, recStr(l), and(tied.slice(1).map(x => x.mgr)), isNew, tied.length > 2);
  else { const g = wpts(l) - wpts(s); t = V.standLead(l.mgr, recStr(l), g === 0.5 ? 'half a game' : g === 1 ? 'a game' : g % 1 ? (words[Math.floor(g)] || Math.floor(g)) + ' and a half games' : (words[g] || g) + ' games', s.mgr, recStr(s), isNew); }
  // the lead line already names the runner-up, so the chase pack lists only the others a game back
  const back = standings.filter(x => wpts(l) - wpts(x) === 1 && !(tied.length < 2 && x === s));
  if (back.length && back.length <= 4 && back.every(x => recStr(x) === recStr(back[0]))) t += V.chasers(and(back.map(x => x.mgr)), recStr(back[0]));
  const moves = standings.filter(x => prev[x.mgr]).map(x => ({ m: x.mgr, d: prev[x.mgr] - x.rank, r: x.rank }));
  const up = moves.sort((a, b) => b.d - a.d)[0];
  if (up && up.d >= 3) t += V.climber(up.m, up.d, ord(up.r));
  const down = moves.sort((a, b) => a.d - b.d)[0];
  if (down && down.d <= -3 && down.r !== standings.length) t += V.faller(down.m, -down.d, ord(down.r));
  const b = standings[standings.length - 1];
  if (newBottom || wk % 3 === 0) t += V.basement(b.mgr, recStr(b), newBottom);
  const pf = standings.slice().sort((a, c) => c.pf - a.pf)[0];
  if (!CAT && wk >= 3 && pf.rank > standings.length / 2) t += V.pfLuck(pf.mgr, f1(pf.pf), ord(pf.rank));
  return t;
}
function newsFor(y, wk, dw) {
  const items = (NEWS[y] || []).filter(([d]) => (d === 'offseason' && wk === 1) || (dw && d !== 'offseason' && dw[0] <= d && d <= dw[1]));
  return items.length ? 'Around the league: ' + items.map(x => x[1]).join(' ') : '';
}
function newsAfter(y, lastEnd) {
  const items = (NEWS[y] || []).filter(([d]) => d !== 'offseason' && lastEnd && d > lastEnd);
  return items.length ? 'Around the league: ' + items.map(x => x[1]).join(' ') : '';
}

const seasonsOut = [];
for (const [id, S] of Object.entries(bySeason)) {
  CAT = catSeasons.has(id);
  const weeksNo = Object.keys(S.games).map(Number).sort((a, b) => a - b);
  const mgrs = Object.keys(S.games[weeksNo[0]]);
  const tot = Object.fromEntries(mgrs.map(m => [m, { w: 0, l: 0, t: 0, pf: 0, pa: 0, res: [] }]));
  const hs = Object.fromEntries(mgrs.map(m => [m, []]));
  const schedule = [], weeks = [];
  let prevLeader = null, prevLast = null;
  // the current season comes from Fantrax: its dates, schedule length and next-week pairings live in reports.json
  const fx = r.seasons.find(x => x.id === id && x.source !== 'sheet');
  const fxWeek = wk => fx && fx.weeks.find(x => x.week === wk);
  const seasonLen = fx && fx.schedule && fx.schedule.length ? Math.max(...fx.schedule.map(x => x[0])) : null;
  for (const wk of weeksNo) {
    const G = S.games[wk], seen = new Set(), matchups = [];
    for (const m of mgrs) {
      const g = G[m]; if (!g || seen.has(m)) continue;
      seen.add(m); seen.add(g.opp);
      matchups.push({ a: m, ap: g.p, b: g.opp, bp: g.q });
      schedule.push([wk, m, g.opp]);
    }
    matchups.sort((x, y) => Math.max(y.ap, y.bp) - Math.max(x.ap, x.bp));
    for (const m of mgrs) {
      const g = G[m], t = tot[m], k = g.p > g.q ? 'W' : g.p < g.q ? 'L' : 'T';
      t[k.toLowerCase()]++; t.pf += g.p; t.pa += g.q; t.res.push(k);
    }
    const top = Math.max(...mgrs.map(m => G[m].p)), hsMgr = mgrs.find(m => G[m].p === top);
    mgrs.filter(m => G[m].p === top).forEach(m => hs[m].push(wk));
    const streakOf = m => { const a = tot[m].res; let n = 0; while (n < a.length && a[a.length - 1 - n] === a[a.length - 1]) n++; return { k: a[a.length - 1], n }; };
    const prevStreak = m => { const a = tot[m].res.slice(0, -1); let n = 0; while (n < a.length && a[a.length - 1 - n] === a[a.length - 1]) n++; return { k: a[a.length - 1], n }; };
    const rank = S.rank[wk], prev = S.rank[wk - 1] || {};
    const standings = mgrs.slice().sort((a, b) => rank[a] - rank[b]).map(m => ({
      rank: rank[m], prev: prev[m] || null, mgr: m, w: tot[m].w, l: tot[m].l, t: tot[m].t,
      pf: Math.round(tot[m].pf * 10) / 10, pa: Math.round(tot[m].pa * 10) / 10, streak: (s => s.k + s.n)(streakOf(m)) }));
    const groups = {};
    for (const m of mgrs) { const s = streakOf(m); if (s.n >= 3 && s.k !== 'T') ((groups[s.k + s.n] = groups[s.k + s.n] || { kind: s.k, n: s.n, mgrs: [] })).mgrs.push(m); }
    const streaks = Object.values(groups).sort((a, b) => (a.kind === b.kind ? b.n - a.n : a.kind === 'W' ? -1 : 1));
    const tallyMap = {};
    for (const m of mgrs) if (hs[m].length) (tallyMap[hs[m].length] = tallyMap[hs[m].length] || []).push({ mgr: m, weeks: hs[m].slice() });
    const highScoreTally = Object.entries(tallyMap).sort((a, b) => b[0] - a[0]).map(([count, entries]) => ({ count: Number(count), entries }));
    const nextG = S.games[wk + 1], next = [];
    if (nextG) { const s2 = new Set(); for (const m of mgrs) if (!s2.has(m)) { s2.add(m); s2.add(nextG[m].opp); next.push([m, nextG[m].opp]); } }
    else if (fxWeek(wk) && fxWeek(wk).next) next.push(...fxWeek(wk).next);

    // Recap, written from the numbers only
    const recap = [], kind = odd[id] && odd[id][wk], dw = (weekDates[id] || {})[wk] || (fxWeek(wk) && fxWeek(wk).start ? [fxWeek(wk).start, fxWeek(wk).end] : undefined);
    const days = dw ? Math.round((Date.parse(dw[1]) - Date.parse(dw[0])) / 86400000) + 1 : 7;
    const regWeeks = seasonLen || weeksNo[weeksNo.length - 1];
    if (wk === 1) recap.push(welcome(id, mgrs));
    let context = '';
    const nWeeks = words[Math.round(days / 7)] || Math.round(days / 7);
    if (dw && days > 8 && wk > 1 && covers(dw, '12-25')) context = V.holidayLong(nWeeks, md(dw[0]), md(dw[1]));
    else if (dw && days > 8 && wk > 1) {
      const feb = dw[0].slice(5, 7) === '02' || dw[1].slice(5, 7) === '02';
      context = V.breakLong(nWeeks, md(dw[0]), md(dw[1]), feb && FEB_BREAK[id] ? FEB_BREAK[id] : 'All-Star', kind === 'long');
    } else if (covers(dw, '12-25')) context = (days < 7 || kind === 'short') ? V.christmasShort() : V.christmas();
    else if (covers(dw, '01-01')) context = V.newYear(dw[0].slice(0, 4), dw[1].slice(0, 4));
    else if (kind === 'long' && wk > 1) context = V.longWeek();
    else if (kind === 'short') context = V.shortWeek();
    // How good a score was: how many teams it would have beaten, and the manager's earlier best this season
    const beats = m => mgrs.filter(o => o !== m && G[o].p < G[m].p).length;
    const scoreRank = m => 1 + mgrs.filter(o => G[o].p > G[m].p).length;
    const earlierWeeks = Object.keys(S.games).map(Number).filter(w => w < wk && normalWeek(id, w));
    const bestBefore = m => Math.max(-Infinity, ...earlierWeeks.map(w => S.games[w][m] ? S.games[w][m].p : -Infinity));
    const decided = matchups.filter(x => x.ap !== x.bp).map(x => ({ w: x.ap > x.bp ? x.a : x.b, l: x.ap > x.bp ? x.b : x.a, wp: Math.max(x.ap, x.bp), lp: Math.min(x.ap, x.bp), d: Math.abs(x.ap - x.bp) }));
    const ups = wk > 1 ? decided.filter(x => prev[x.w] && prev[x.l] && prev[x.w] - prev[x.l] >= 4).sort((a, b) => (prev[b.w] - prev[b.l]) - (prev[a.w] - prev[a.l])) : [];
    const recOf = x => recStr(x);
    const leaders = standings.filter(x => x.w === standings[0].w && x.l === standings[0].l && x.t === standings[0].t);

    // Intro (every week after the first): where we are, a calendar hook, then the headline story
    if (wk > 1) {
      const intro = [V.intro(wk)];
      if (context) intro.push(context.trim());
      else if (covers(dw, '10-31')) intro.push(V.halloween());
      else if (dw && covers(dw, thanksgiving(+dw[0].slice(0, 4)))) intro.push(V.thanksgiving());
      else if (covers(dw, '02-14')) intro.push(V.valentine());
      else if (covers(dw, '03-17')) intro.push(V.stPat());
      if (leaders.length >= 3) intro.push(V.topTie(words[leaders.length], recOf(leaders[0]), leaders.map(x => x.mgr).join(', ').replace(/, ([^,]*)$/, ' and $1')));
      else if (prevLeader && standings[0].mgr !== prevLeader) intro.push(V.newTop(standings[0].mgr));
      else if (ups.length >= 3) intro.push(V.upsetWeek(words[ups.length]));
      if (!CAT && normalWeek(id, wk) && earlierWeeks.length >= 2) {
        const avgOf = w => { const v = Object.values(S.games[w]).map(g => g.p); return v.reduce((a, b) => a + b, 0) / v.length; };
        const now = avgOf(wk), past = earlierWeeks.map(avgOf);
        if (now > Math.max(...past)) intro.push(V.scoringHigh(f1(now)));
        else if (now < Math.min(...past)) intro.push(V.scoringLow(f1(now)));
      }
      const tw = ((yWeeks[id] && yWeeks[id].weeks[wk]) || fxWeek(wk) || {}).trades || [];
      if (tw.length) intro.push(V.tradeTease(tw.length, tw.some(t => t.date && dw && t.date > dw[1])));
      recap.push(intro.join(' '));
    }

    const hsG = G[hsMgr];
    let lead = (wk === 1 ? context : '') + (CAT
      ? (hsG.p > hsG.q ? V.catWin(hsMgr, f1(top), hsG.opp, f1(hsG.q)) : V.catTie(hsMgr, f1(top), hsG.opp))
      : hsG.p > hsG.q ? V.hsWin(hsMgr, f1(top), hsG.opp, f1(hsG.p - hsG.q), hsG.p - hsG.q) : V.hsTie(hsMgr, f1(top), hsG.opp));
    if (!CAT) {
      const k = beats(hsMgr), loserBest = hsG.p > hsG.q && wk >= 3 && hsG.q > bestBefore(hsG.opp);
      if (wk >= 3 && earlierWeeks.length && top > bestBefore(hsMgr) && bestBefore(hsMgr) > 0) lead += V.mgrBest(hsMgr, f1(top - bestBefore(hsMgr)));
      else if (k === mgrs.length - 1 && wk % 2 === 1) lead += V.allPlay(hsMgr, k, mgrs.length - 1);
      if (loserBest) lead += V.loserBest(hsG.opp, f1(hsG.q));
    }
    for (const [w, text] of GAME_NOTES[id] || []) if (w === wk) lead += ' ' + text;
    recap.push(lead);
    if (!CAT && normalWeek(id, wk) && seasonIds.indexOf(id) > 0) {
      const rec = recordBefore(id, wk), low = Math.min(...mgrs.map(m => G[m].p)), lowM = mgrs.find(m => G[m].p === low);
      const when = y => y === id ? 'earlier this season' : 'in ' + y;
      if (rec.hi && top > rec.hi.pts) recap[recap.length - 1] += ' ' + V.record(rec.hi.m, f1(rec.hi.pts), when(rec.hi.y));
      else if (wk >= 6 && Object.keys(S.games).map(Number).filter(w => w < wk && normalWeek(id, w)).every(w => Math.max(...Object.values(S.games[w]).map(g => g.p)) < top)) recap[recap.length - 1] += V.seasonBest();
      if (rec.lo && low < rec.lo.pts) recap[recap.length - 1] += ' ' + V.recordLow(lowM, f1(low), rec.lo.m, f1(rec.lo.pts), when(rec.lo.y));
      else if (wk >= 4) {
        const prevLow = Math.min(...Object.keys(S.games).map(Number).filter(w => w < wk && normalWeek(id, w)).flatMap(w => Object.values(S.games[w]).map(g => g.p)));
        if (low < prevLow) recap[recap.length - 1] += V.seasonLow(lowM, f1(low));
      }
    }
    const ywk = (yWeeks[id] && yWeeks[id].weeks[wk]) || fxWeek(wk);
    if (!CAT) {
      const tally = mgrs.map(m => [m, hs[m].length]).sort((a, b) => b[1] - a[1]), n = hs[hsMgr].length;
      const tied = tally.filter(t => t[0] !== hsMgr && t[1] === n).map(t => t[0]);
      if (n >= 2) recap[recap.length - 1] += V.hsCount(hsMgr, n, tied.length ? tied.join(' and ') : null, tally[0][0], tally[0][1]);
    }
    // the lead already covers the high scorer's game, so the blowout line goes to a different game
    const close = decided.slice().sort((a, b) => a.d - b.d)[0], blow = decided.filter(x => x.w !== hsMgr && x.l !== hsMgr).sort((a, b) => b.d - a.d)[0];
    // One analyst note per featured game: a season-high in a loss, or how many teams the loser's score would have beaten
    const noted = new Set([hsMgr, hsG.opp]);
    const gameNote = x => {
      if (CAT) return '';
      noted.add(x.w); noted.add(x.l);
      if (wk >= 3 && x.lp > bestBefore(x.l) && bestBefore(x.l) > 0) return V.loserBest(x.l, f1(x.lp));
      const k = beats(x.l);
      if (k >= mgrs.length / 2) return V.allPlay(x.l, k, mgrs.length - 1).replace(/^ That/, ` ${x.l}'s ${f1(x.lp)}`).replace(/^ Play it/, ` Play ${x.l}'s number`);
      return '';
    };
    const p2 = [];
    if (close) p2.push((close.d < (CAT ? 2 : 5)
      ? V.photo('', close.w, close.l, f1(close.wp), f1(close.lp)) + (!CAT && close.d < 1 ? V.inches(f1(close.d)) : '')
      : V.closest('', close.w, close.l, f1(close.wp), f1(close.lp))) + gameNote(close));
    if (blow && blow !== close) { noted.add(blow.w); noted.add(blow.l); p2.push(V.blowout('', blow.w, blow.l, f1(blow.d) + (CAT ? ' categories' : '')) + (!CAT && blow.d >= 80 ? V.pullGoalie() : '')); }
    if (wk > 1) {
      if (ups.length >= 2) p2.push(V.upsets(ups.map(x => `${x.w} (${ord(prev[x.w])}) over ${x.l} (${ord(prev[x.l])})`).join(', ')));
      else if (ups.length && prev[ups[0].w] - prev[ups[0].l] >= 5) p2.push(V.upset(ups[0].w, ord(prev[ups[0].w]), ups[0].l, ord(prev[ups[0].l])));
    }
    const others = decided.filter(x => x !== close && x !== blow && x.d < (CAT ? 2 : 10)).sort((a, b) => a.d - b.d).slice(0, 3);
    if (others.length) p2.splice(1, 0, V.closeCalls(others.map(x => `${x.w} over ${x.l} by ${f1(x.d)}`).join(', ')));
    if (!CAT) {
      // tough-luck loser (a big score that lost) and the win that came with a small one, if no featured game covered them
      const tough = decided.filter(x => !noted.has(x.l) && beats(x.l) >= Math.ceil((mgrs.length - 1) * 0.6)).sort((a, b) => b.lp - a.lp)[0];
      if (tough) { p2.push(V.toughLuck(tough.l, f1(tough.lp), beats(tough.l), tough.w)); noted.add(tough.w); }
      const ugly = decided.filter(x => !noted.has(x.w) && scoreRank(x.w) >= mgrs.length - 3).sort((a, b) => a.wp - b.wp)[0];
      if (ugly) p2.push(V.wonUgly(ugly.w, f1(ugly.wp), ord(scoreRank(ugly.w))));
    }
    recap.push(p2.join(' '));
    // The week's best and worst players, with what they meant for their manager's result
    if (ywk && ywk.players) {
      const pp = [];
      const star = ['F', 'D', 'G'].map(k => ywk.players.high[k]).filter(Boolean).sort((a, b) => b.pts - a.pts)[0];
      if (star) {
        const g = G[star.mgr];
        pp.push(V.playerOfWeek(star.name, star.nhl, f1(star.pts), star.mgr) + (g && g.p !== g.q ? V.starResult(star.mgr, g.p > g.q, g.opp, Math.abs(g.p - g.q) < 10) : ''));
      }
      const dud = ['F', 'D', 'G'].map(k => (ywk.players.low || {})[k]).filter(Boolean).sort((a, b) => a.pts - b.pts)[0];
      if (dud && dud.pts <= 0) {
        // acquired in a trade earlier this season? Say so (the analyst always brings up the trade)
        const tt = (fx && fx.tradeTracker) || (yWeeks[id] && yWeeks[id].tradeTracker);
        const t = tt && (tt.trades || []).find(t => t.date && dw && t.date <= dw[1] && t.sides.some(sd => sd.mgr === dud.mgr && sd.gets.some(g => g.name === dud.name)));
        const from = t && t.sides.find(sd => sd.mgr !== dud.mgr);
        pp.push(V.worstPlayer(dud.name, dud.nhl, f1(dud.pts), dud.mgr, from ? ', the ' + (/G/.test((t.sides.find(sd => sd.mgr === dud.mgr).gets.find(g => g.name === dud.name) || {}).pos || '') ? 'goalie' : 'player') + ' ' + dud.mgr + ' got from ' + from.mgr + ' in a trade' : ''));
      }
      if (pp.length) recap.push(pp.join(' '));
    }
    const p3 = [];
    const hot = mgrs.map(m => ({ m, s: streakOf(m) })).filter(x => x.s.k === 'W' && x.s.n >= 3).sort((a, b) => b.s.n - a.s.n)[0];
    const cold = mgrs.map(m => ({ m, s: streakOf(m) })).filter(x => x.s.k === 'L' && x.s.n >= 3).sort((a, b) => b.s.n - a.s.n)[0];
    const snap = mgrs.map(m => ({ m, s: prevStreak(m), now: streakOf(m) })).filter(x => x.s.n >= 4 && x.now.n === 1 && x.s.k !== x.now.k && x.s.k !== 'T').sort((a, b) => b.s.n - a.s.n)[0];
    const perfect = mgrs.filter(m => tot[m].w === wk && wk >= 5), winless = mgrs.filter(m => tot[m].l === wk && wk >= 5);
    const bo = bestOpenBefore(id);
    // perfect starts: say so when it ties or breaks the league's best opening run, otherwise only now and then
    for (const m of perfect) p3.push(bo.n && wk === bo.n + 1 ? `${m} is ${wk}-0, the best start in league history, passing ${bo.m}'s ${bo.n}-0 in ${bo.y}.` : bo.n && wk === bo.n ? `${m} is ${wk}-0, matching ${bo.m}'s ${bo.y} start for the best in league history.` : wk === 5 || wk % 3 === 0 ? V.perfect(m, wk) : '');
    if (winless.length) p3.push(V.winless(winless.join(' and '), winless.length > 1, wk));
    // streak milestones (6, 8, then every other week from 10) and league-record streaks
    const miles = [];
    for (const m of mgrs) {
      const st = streakOf(m);
      if (st.k === 'T' || st.n < 6 || perfect.includes(m) || winless.includes(m)) continue;
      const best = seasonIds.indexOf(id) > 0 ? bestStreakBefore(st.k, id, wk, m, st.n) : { n: 0 }, kind = st.k === 'W' ? 'win' : 'losing';
      const rec = best.n && st.n === best.n + 1 ? V.streakRecord(kind, true, best.m, best.n, best.y) : best.n && st.n === best.n ? V.streakRecord(kind, false, best.m, best.n, best.y) : '';
      const mile = st.n === 6 || st.n === 8 || (st.n >= 10 && st.n % 2 === 0);
      if (!mile && !rec) continue;
      miles.push(m);
      p3.push((mile ? (st.k === 'W' ? V.winMile(m, st.n) : V.lossMile(m, st.n)) : (st.k === 'W' ? V.hot(m, st.n) : V.cold(m, st.n)))
        + (rec || (mile && best.n && st.n > best.n + 1 ? " It's the longest in league history." : '')));
    }
    if (hot && !perfect.includes(hot.m) && !miles.includes(hot.m)) p3.push(V.hot(hot.m, hot.s.n));
    if (snap) p3.push(snap.s.k === 'L' ? V.snapSkid(snap.m, snap.s.n) : V.snapWin(snap.m, snap.s.n));
    if (cold && (!snap || cold.m !== snap.m) && !winless.includes(cold.m) && !miles.includes(cold.m)) p3.push(V.cold(cold.m, cold.s.n));
    const prevY = prevOf(id), oldChamp = prevY && champOf(prevY);
    if (wk === 1 && oldChamp && G[oldChamp]) p3.push(G[oldChamp].p > G[oldChamp].q ? V.defenseWin(oldChamp, G[oldChamp].opp) : G[oldChamp].p < G[oldChamp].q ? V.defenseLoss(oldChamp, G[oldChamp].opp) : `The defending champ ${oldChamp} opens with a tie.`);
    const runner = prevY && Object.keys(allFinals[prevY] || {}).find(m => allFinals[prevY][m] === 2);
    if (oldChamp && runner && G[oldChamp] && G[oldChamp].opp === runner && !weeksNo.some(w => w < wk && S.games[w][oldChamp] && S.games[w][oldChamp].opp === runner)) {
      const g = G[oldChamp];
      p3.push(g.p > g.q ? V.rematchAgain(oldChamp, runner, f1(g.p), f1(g.q)) : g.p < g.q ? V.rematchRevenge(oldChamp, runner, f1(g.q), f1(g.p)) : `A rematch of last year's final ends in a tie.`);
    }
    if (wk === Math.ceil(regWeeks / 2) && prevY) {
      const lastM = lastPlaceOf(prevY), r1 = rank[lastM];
      if (lastM && r1 && r1 <= 4) p3.push(V.lastToTop(lastM, ord(r1)));
      if (oldChamp && rank[oldChamp] >= mgrs.length - 3) p3.push(V.champTrouble(oldChamp, ord(rank[oldChamp])));
    }
    if (!CAT && (wk === 9 || wk === 15) && wk < regWeeks) {
      const byPf = standings.slice().sort((a, b) => b.pf - a.pf), byPa = standings.slice().sort((a, b) => b.pa - a.pa), pr = x => [x.mgr, f1(x.pf)], pa = x => [x.mgr, f1(x.pa)];
      p3.push(V.pointsRace(pr(byPf[0]), pr(byPf[1]), pr(byPf[2]), pa(byPa[0]), pa(byPa[1]), pa(byPa[2])));
    }
    const fieldN = Object.keys(S.post).length ? bracketOf(S).teams.length : 0, left = regWeeks - wk;
    if (fieldN && left >= 1 && left <= 3) {
      const inn = standings.find(x => x.rank === fieldN), out = standings.find(x => x.rank === fieldN + 1);
      if (inn && out) {
        const g = (inn.w + inn.t / 2) - (out.w + out.t / 2);
        if (g <= left) p3.push(V.bubble(inn.mgr, ord(fieldN), recStr(inn), out.mgr, recStr(out), g, left === 1 ? 'one week' : words[left] + ' weeks'));
      }
    }
    const sn = CAT ? '' : seriesNote(decided, id, wk);
    if (sn) p3.push(sn);
    if (p3.filter(Boolean).length) recap.push(p3.filter(Boolean).join(' '));
    if (ywk) {
      const p4 = [];
      const mv = ywk.moves || [];
      const names = gets => gets.map(g => g.name).join(' and ');
      for (const t of ywk.trades || []) {
        if (t.sides.length !== 2) continue;
        const [A, B] = t.sides;
        // a trade made after Sunday but before the next puck drop still belongs to this week (the user's cutoff rule)
        let line = V.tradeLead(A.mgr, names(A.gets), B.mgr, names(B.gets), !!(t.date && dw && t.date > dw[1]));
        // players who changed hands on the wire earlier in the same week
        for (const sd of t.sides) for (const g of sd.gets) {
          const dropBy = mv.find(m => m.drop && m.drop.name === g.name), addBy = mv.find(m => m.add && m.add.name === g.name);
          if (!addBy) continue;
          const steps = [dropBy && dropBy.mgr !== addBy.mgr ? 'dropped by ' + dropBy.mgr : null, (addBy.add.note === 'waivers' ? 'claimed off waivers by ' : 'picked up by ') + addBy.mgr, 'then flipped to ' + sd.mgr].filter(Boolean);
          line += V.tradeTrail(g.name, steps.join(', '));
        }
        for (const [d, text] of TRADE_NOTES[id] || []) if (d === t.date) line += ' ' + text;
        p4.push(line);
      }
      if (mv.length) {
        const by = {}; mv.forEach(m => (by[m.mgr] = by[m.mgr] || []).push(m));
        const busiest = Object.entries(by).sort((a, b) => b[1].length - a[1].length)[0];
        let line = V.wire(mv.length, busiest[0], 0);
        const goalies = mv.filter(m => m.add && /(^|\/)G($|\/)/.test(m.add.pos || ''));
        if (new Set(goalies.map(m => m.mgr)).size >= 3) line += V.goalieShop(goalies.map(m => `${m.mgr} (${m.add.name})`).join(', ').replace(/, ([^,]*)$/, ' and $1'));
        const busyAdds = busiest[1].filter(m => m.add).map(m => m.add.name);
        if (busiest[1].length >= 3 && busyAdds.length) line += V.busiest(busiest[0], busiest[1].length, busyAdds.join(', ').replace(/, ([^,]*)$/, ' and $1'));
        const pick = mv.filter(m => m.add && m.add.next4 != null).sort((a, b) => b.add.next4 - a.add.next4)[0];
        if (pick && pick.add.next4 >= 25) line += V.bestPickup(pick.mgr, pick.add.name, pick.add.nhl, f1(pick.add.next4));
        p4.push(line);
      }
      if (p4.length) recap.push(p4.join(' '));
    }
    const news = newsFor(id, wk, dw);
    if (news) recap.push(news);
    const leader = standings[0], bottom = standings[standings.length - 1].mgr;
    const lastWk = wk === regWeeks;
    const half = wk === Math.ceil(regWeeks / 2);
    recap.push(lastWk ? (Object.keys(S.post).length ? playoffPicture(S, standings) : cancelledFinish(id, leader))
      : half ? V.halfway(leader.mgr, recStr(leader), standings[1].mgr, recStr(standings[1]), bottom)
      : wk === 1 ? V.leaderStill(leader.mgr, recStr(leader))
      : standingsRead(standings, prev, leader.mgr !== prevLeader, bottom !== prevLast));
    prevLeader = leader.mgr; prevLast = bottom;
    if (!lastWk && next.length) {
      const h2hOf = (a, b) => { const r0 = seriesOf(a, b, id, wk); return CAT ? '' : r0.n ? ' All-time, ' + (r0.aw === r0.bw ? 'the series is tied ' + r0.aw + '-' + r0.bw : (r0.aw > r0.bw ? a : b) + ' leads ' + Math.max(r0.aw, r0.bw) + '-' + Math.min(r0.aw, r0.bw)) + (r0.t ? '-' + r0.t : '') + '.' : ' Their first ever meeting.'; };
      const pairs = next.map(([a, b]) => rank[a] <= rank[b] ? [a, b] : [b, a]).sort((x, y) => (rank[x[0]] + rank[x[1]]) - (rank[y[0]] + rank[y[1]]));
      const [a, b] = pairs[0];
      let look = V.preview(a, ord(rank[a]), b, ord(rank[b]), h2hOf(a, b));
      const used = new Set([a, b]);
      // Undercard: the game with the best history behind it (a playoff flashback, a long run in the series, a lopsided series)
      const story = ([x, y]) => {
        const fb = flashback(x, y, id);
        if (fb) return { pri: 3, t: fb };
        const r = seriesOf(x, y, id, wk);
        if (r.runBy && r.run >= 4) return { pri: 2, t: ' ' + V.seriesRun(r.runBy, r.runBy === x ? y : x, r.run) };
        if (r.n >= 8 && Math.abs(r.aw - r.bw) >= 5) return { pri: 1, t: h2hOf(x, y) };
        return null;
      };
      const under = pairs.slice(1).map(p => ({ p, s: story(p) })).filter(x => x.s).sort((a, b) => b.s.pri - a.s.pri)[0];
      if (under) { look += V.undercard(under.p[0], under.p[1], '', under.s.t); used.add(under.p[0]); used.add(under.p[1]); }
      const opp = Object.fromEntries(next.flatMap(([x, y]) => [[x, y], [y, x]]));
      const st = mgrs.filter(m => !used.has(m) && opp[m]).map(m => ({ m, s: streakOf(m) })).filter(x => x.s.n >= 3 && x.s.k !== 'T').sort((p, q) => q.s.n - p.s.n)[0];
      if (st) look += V.streakLine(st.m, st.s.n, st.s.k, opp[st.m]);
      recap.push(look + V.signoff());
    }

    weeks.push({ week: wk, start: dw ? dw[0] : undefined, end: dw ? dw[1] : undefined, days: dw ? days : undefined, recap: recap.filter(Boolean), matchups, highScore: CAT ? null : { mgr: hsMgr, pts: top }, standings, streaks, highScoreTally: CAT ? [] : highScoreTally, next });
  }

  // Final standings (week 100)
  const last = weeks[weeks.length - 1];
  if (Object.keys(S.finals).length) {
    const fin = mgrs.slice().sort((a, b) => S.finals[a] - S.finals[b]);
    const regRank = Object.fromEntries(last.standings.map(x => [x.mgr, x.rank]));
    const standings = fin.map(m => Object.assign({}, last.standings.find(x => x.mgr === m), { rank: S.finals[m], prev: regRank[m] }));
    const recap = championStory(id, S, last.standings, fin);
    const review = seasonReview(id, S, weeks, yWeeks[id]);
    if (review) recap.splice(recap.length - 1, 0, review);
    const late = newsAfter(id, last.end);
    if (late) recap.splice(recap.length - 1, 0, late);
    weeks.push({ week: 100, recap, matchups: [], highScore: null, standings, streaks: last.streaks, highScoreTally: last.highScoreTally, next: [], bracket: bracketGames(S) });
  }
  if (fx) {
    for (const w of weeks) { const x = fxWeek(w.week); if (x) x.recap = w.recap; }
    continue;
  }
  const yw = yWeeks[id];
  if (yw) for (const w of weeks) { const x = yw.weeks[w.week]; if (x) Object.assign(w, { players: x.players, moves: x.moves, trades: x.trades }); }
  seasonsOut.push({ id, label: id, source: 'sheet', scoring: CAT ? 'categories' : undefined, teams: teamNames[id] || {}, logos: Object.assign({}, logos, yLogos[id] || {}), schedule, weeks, tradeTracker: yw ? yw.tradeTracker : undefined });
}

r.seasons = r.seasons.filter(s => s.source !== 'sheet').concat(seasonsOut).sort((a, b) => (a.id < b.id ? -1 : 1));
fs.writeFileSync(reportsFile, JSON.stringify(r, null, 1));
console.log('seasons', r.seasons.map(s => s.id + (s.source === 'sheet' ? ' (sheet, ' + s.weeks.length + ' entries)' : '')).join(', '));
// The rebuild above drops the past seasons' All-Star cards (mid-season + end of regular season): put them back (allstars.js, cached NHL stats)
if (fs.existsSync(require('path').join(require('path').dirname(reportsFile), 'drafts.json'))) require('child_process').spawnSync(process.execPath, [require('path').join(__dirname, 'allstars.js'), require('path').dirname(reportsFile)], { stdio: 'inherit' });
