# Injuries tab (site/injuries.json)

Games lost by players in each manager's Active lineup spots, Fantrax seasons only. Built 2026-11-29.

1. In the Fantrax tab (signed in), pull every week's rosters with `getTeamRosterInfo` (teamId, period) for weeks 1..N and save
   `act.json` = `{ inj_weeks: [{week, start, end}], inj_act: [[week, mgr, statusId, scorerId, name, nhlTeam, pos]] }` (statusId 1 = Active).
2. `node missed.js <through YYYY-MM-DD>` -> missed.json (Active players' team games vs games played, from NHL schedules and game logs)
   and possible.json (games available per manager-week). Matches NHL ids by name + position group + team (two Elias Petterssons in VAN).
3. For each scorerId in missed.json, fetch Fantrax news (`getPlayerProfile` {playerId, tab: 'NEWS_NOTES'}, ~1 request/sec, it rate-limits)
   into `news.json` = `{ news: { scorerId: [[isoTime, headline, analysis]] } }`.
4. `node classify.js` -> injuries.json (reason from the RotoWire headline tag: "Name (lower body)"; goalies only count for injury/illness/suspension).
5. `node build_site.js <through> <RRDJ/site/injuries.json>`.
