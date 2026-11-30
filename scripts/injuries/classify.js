// Label each stretch of missed games with a reason from the player's Fantrax news, and flag "hurt in a game".
// in: missed.json, news.json ({ news: { scorerId: [[isoTime, headline, analysis]] } })  out: report to stdout + injuries.json
const fs = require('fs'), path = require('path');
const dir = __dirname;
const missed = JSON.parse(fs.readFileSync(path.join(dir, 'missed.json'), 'utf8'));
const news = JSON.parse(fs.readFileSync(path.join(dir, 'news.json'), 'utf8')).news;
const addDays = (d, n) => new Date(Date.parse(d + 'T12:00Z') + n * 864e5).toISOString().slice(0, 10);
// news times are UTC; a 1 AM UTC note is the evening before in North America
const day = iso => new Date(Date.parse(iso + 'Z') - 6 * 3600e3).toISOString().slice(0, 10);
// RotoWire headlines tag the reason in brackets right after the name: "Hagel (lower body) was placed on IR", "Hellebuyck
// (suspension) ...", "Keller (illness) ...". Read the reason from the headline only: the longer analysis mentions other players.
const tag = h => { const m = h.match(/^[^.(]{0,40}\(([^)]+)\)/); return m ? m[1].toLowerCase() : null; };
const reasonOf = h => {
  const t = tag(h);
  if (t) { if (/suspen/.test(t)) return 'Suspension'; if (/illness|sick|flu/.test(t)) return 'Illness'; if (/personal|family|paternity|bereave/.test(t)) return 'Personal'; if (/coach|rest|maintenance/.test(t)) return 'Rest'; return 'Injury'; }
  if (/suspend/i.test(h)) return 'Suspension';
  if (/injured reserve|injur|hurt|day-to-day|week-to-week/i.test(h)) return 'Injury';
  if (/ill|illness|sick/i.test(h)) return 'Illness';
  if (/healthy scratch|scratched|won't be in the lineup|out of the lineup|press box/i.test(h)) return 'Healthy scratch';
  return null;
};
const RULES = [['Suspension'], ['Injury'], ['Illness'], ['Personal'], ['Rest'], ['Healthy scratch']];
const HURT = /(injured|hurt) (during|in|on|versus|vs\.?|against|late in|early in)|left .{0,60}(game|contest|matchup|loss|win)|exited|didn't return|did not return|won't return|will not return|unlikely to return|before exiting|unable to finish|blocking a shot/i;
const out = [];
for (const r of missed) {
  const items = (news[r.sid] || []).map(([t, h, a]) => ({ d: day(t), head: h, text: h + ' ' + a }));
  // stretches of consecutive missed team games inside this week
  const from = r.lastGame ? r.lastGame.d : addDays(r.missed[0], -3), to = r.missed[r.missed.length - 1];
  const win = items.filter(x => x.d >= from && x.d <= to);
  // the most serious reason any headline in the window gives (order of RULES)
  const found = win.map(x => reasonOf(x.head)).filter(Boolean);
  let reason = RULES.map(([l]) => l).find(l => found.includes(l)) || 'Unknown';
  // goalies: only absences the news ties to injury/illness/suspension count (backup nights are normal)
  const goalie = /G/.test(r.pos);
  // hurt in a game: the news right after his last game says he left it / got hurt, or a short TOI
  const after = r.lastGame ? items.filter(x => x.d >= r.lastGame.d && x.d <= addDays(r.lastGame.d, 2)) : [];
  const hurtIn = r.lastGame && reason === 'Injury' && after.some(x => HURT.test(x.text)) ? r.lastGame.d : null;
  const note = (win.find(x => reasonOf(x.head) === reason) || {}).head || '';
  out.push(Object.assign({}, r, { reason, goalie, hurtIn, note: note.slice(0, 220), newsReach: items.length ? items[items.length - 1].d : null }));
}
fs.writeFileSync(path.join(dir, 'injuries.json'), JSON.stringify(out, null, 1));
const count = out.filter(o => !o.goalie || ['Injury', 'Illness', 'Suspension'].includes(o.reason));
const by = {}; for (const o of count) by[o.reason] = (by[o.reason] || 0) + o.missed.length;
console.log('player-weeks kept', count.length, 'games by reason', JSON.stringify(by));
for (const o of count.sort((a, b) => a.mgr.localeCompare(b.mgr) || a.week - b.week))
  console.log([o.mgr, 'wk' + o.week, o.name, o.team, o.pos, o.missed.length + '/' + o.teamGames + ' missed', o.reason, o.hurtIn ? 'hurt in game ' + o.hurtIn : '', (o.newsReach && o.newsReach > o.missed[0] ? '(news only from ' + o.newsReach + ')' : '')].join(' | '));
