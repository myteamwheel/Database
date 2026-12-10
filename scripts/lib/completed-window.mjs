// Every source receives one Eastern date cutoff. Today qualifies only once
// all scheduled NBA and G League games for the date are final.
export function previousDay(date) {
  return new Date(Date.parse(date+'T12:00:00Z')-86400000).toISOString().slice(0,10);
}
export const scheduleUrls = Object.freeze({
  nba:'https://cdn.nba.com/static/json/staticData/scheduleLeagueV2_1.json',
  gleague:'https://cdn-gleague.nba.com/static/json/staticData/scheduleLeagueV2.json'
});
function scheduleGames(payload, league, season) {
  const s=payload?.leagueSchedule;
  if (String(s?.leagueId)!==league||s.seasonYear!==season||!Array.isArray(s.gameDates)) return null;
  const games=s.gameDates.flatMap(day=>day.games??[]);
  return games.length?games:null;
}
const gameDate = g => (g.gameDateEst||g.gameDateTimeEst||'').slice(0,10);
export function completedDay({now=new Date(),schedule=null,gLeagueSchedule=null,season='2026-27',gameLogs=[]}={}) {
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'})
    .formatToParts(now).map(p=>[p.type,p.value]));
  const date=`${parts.year}-${parts.month}-${parts.day}`;
  const nba=scheduleGames(schedule,'00',season), gleague=scheduleGames(gLeagueSchedule,'20',season);
  const today=nba&&gleague?[...nba,...gleague].filter(g=>gameDate(g)===date):[];
  let cutoff=today.length&&today.every(g=>g.gameStatus===3)?date:previousDay(date);
  // Keep an older date when a game remains in progress after midnight.
  const games=[...(nba??schedule?.leagueSchedule?.gameDates?.flatMap(day=>day.games??[])??[]),...(gleague??[])];
  for (const g of games) {
    const day=gameDate(g);
    if (g.gameStatus===2&&day&&day<=cutoff) cutoff=previousDay(day);
  }
  for (const payload of gameLogs) {
    const t=payload?.resultSets?.[0];
    const dateIndex=t?.headers.indexOf('GAME_DATE'), resultIndex=t?.headers.indexOf('WL');
    if (!t||dateIndex<0||resultIndex<0) throw Error('Missing completed-window team game log');
    for (const row of t.rowSet) {
      const day=String(row[dateIndex]).slice(0,10);
      if (!['W','L'].includes(row[resultIndex])&&/^\d{4}-\d{2}-\d{2}$/.test(day)&&day<=cutoff) {
        cutoff=previousDay(day);
      }
    }
  }
  return cutoff;
}
export function apiDate(date){if(!/^\d{4}-\d{2}-\d{2}$/.test(date))throw Error('Invalid statistics cutoff');const [y,m,d]=date.split('-');return `${m}/${d}/${y}`;}
export function gameInWindow(game,cutoff){return !cutoff||String(game.gameDateEst||game.gameDateTimeEst||game.gameDateTimeUTC).slice(0,10)<=cutoff;}
export function windowedUrl(value,cutoff){const u=new URL(value);u.searchParams.set('DateTo',apiDate(cutoff));return u.href;}
