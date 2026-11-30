// injuries.json for the site's Injuries tab (mockup): per manager and week, games his Active players' teams played
// (possible), games lost by reason, and the players behind them.
const fs = require('fs'), path = require('path');
const dir = __dirname, THROUGH = process.argv[2] || '2026-11-28';
const inj = JSON.parse(fs.readFileSync(path.join(dir, 'injuries.json'), 'utf8'));
const possible = JSON.parse(fs.readFileSync(path.join(dir, 'possible.json'), 'utf8'));
const { inj_weeks: weeks } = JSON.parse(fs.readFileSync(path.join(dir, 'act.json'), 'utf8'));
const MGRS = ['Danny', 'Hallie', 'Jefe', 'Joe', 'Nick', 'Ronnie', 'Steve', 'Tim', 'Tom', 'Vin', 'Will', 'Zac'];
const out = { built: new Date().toISOString().slice(0, 10), season: '2026-27', through: THROUGH,
  weeks: weeks.map(w => ({ week: w.week, start: w.start, end: w.end < THROUGH ? w.end : THROUGH, partial: w.end > THROUGH })), managers: {} };
for (const m of MGRS) {
  out.managers[m] = {};
  for (const w of weeks) {
    const rows = inj.filter(x => x.mgr === m && x.week === w.week && (!x.goalie || ['Injury', 'Illness', 'Suspension'].includes(x.reason)));
    const lost = {}; for (const x of rows) lost[x.reason] = (lost[x.reason] || 0) + x.missed.length;
    out.managers[m][w.week] = { possible: possible[m + '|' + w.week] || 0, lost,
      players: rows.sort((a, b) => b.missed.length - a.missed.length).map(x => ({ name: x.name, nhl: x.team, pos: String(x.pos).replace(/,/g, '/'), reason: x.reason,
        missed: x.missed.length, teamGames: x.teamGames, dates: x.missed,
        // hurt in a game this week (not counted as missed); an earlier injury shows as "out since"
        hurtIn: x.hurtIn && x.hurtIn >= w.start && x.hurtIn <= w.end ? x.hurtIn : null,
        outSince: x.hurtIn && x.hurtIn < w.start ? x.hurtIn : null,
        // the kind of injury from the RotoWire tag: "Carlsson (upper body) was placed on IR" -> "upper body"
        type: x.reason === 'Injury' ? ((x.note.match(/^[^.(]{0,40}\(([^)]+)\)/) || [])[1] || null) : null })) };
  }
}
fs.writeFileSync(process.argv[3], JSON.stringify(out));
console.log('wrote', process.argv[3]);
