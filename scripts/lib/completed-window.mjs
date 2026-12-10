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
export function easternDate(now=new Date()) {
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'})
    .formatToParts(now).map(p=>[p.type,p.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}
export function gLeagueTeamLogUrls(base,date) {
  return ['Showcase','Regular Season'].map(type=>{
    const url=new URL(windowedUrl(base,date));
    url.searchParams.set('DateFrom',apiDate(previousDay(date)));
    url.searchParams.set('LeagueID','20');
    url.searchParams.set('PlayerOrTeam','T');
    url.searchParams.set('SeasonType',type);
    return url.href;
  });
}

function finalGLeagueGames(gameLogs,season) {
  const sides=new Map();
  for(const payload of gameLogs){
    const p=payload?.parameters;
    if(String(p?.LeagueID)!=='20'||p.Season!==season||p.PlayerOrTeam!=='T'||!['Showcase','Regular Season'].includes(p.SeasonType)) continue;
    const t=payload.resultSets?.[0];
    const [id,date,team,result]=['GAME_ID','GAME_DATE','TEAM_ID','WL'].map(k=>t?.headers?.indexOf(k)??-1);
    if(!Array.isArray(t?.rowSet)||[id,date,team,result].some(index=>index<0)) continue;
    for(const row of t.rowSet){
      const key=row[id]+':'+String(row[date]).slice(0,10);
      if(!sides.has(key)) sides.set(key,[]);
      sides.get(key).push({team:row[team],result:row[result]});
    }
  }
  return sides;
}

export function needsGLeagueFinals({now=new Date(),schedule,gLeagueSchedule,season}) {
  const date=easternDate(now);
  const nba=scheduleGames(schedule,'00',season);
  const gleague=scheduleGames(gLeagueSchedule,'20',season);
  return Boolean(nba && gleague && !nba.some(g=>gameDate(g)===date&&g.gameStatus!==3)
    && gleague.some(g=>gameDate(g)===date&&g.gameStatus!==3));
}

export function completedDay({now=new Date(),schedule=null,gLeagueSchedule=null,season='2026-27',gameLogs=[]}={}) {
  const date=easternDate(now);
  const nba=scheduleGames(schedule,'00',season), gleague=scheduleGames(gLeagueSchedule,'20',season);
  const finals=finalGLeagueGames(gameLogs,season);
  const verifiedGLeagueGame = game => {
    const sides=finals.get(game.gameId+':'+gameDate(game));
    const home=sides?.find(side=>side.team===game.homeTeam?.teamId)?.result;
    const away=sides?.find(side=>side.team===game.awayTeam?.teamId)?.result;
    return sides?.length===2 && ((home==='W'&&away==='L')||(home==='L'&&away==='W'));
  };
  const today=nba&&gleague?[...nba,...gleague].filter(g=>gameDate(g)===date):[];
  let cutoff=today.length&&today.every(g=>g.gameStatus===3||gleague.includes(g)&&verifiedGLeagueGame(g))?date:previousDay(date);
  // Keep an older date when a game remains in progress after midnight.
  const games=[...(nba??schedule?.leagueSchedule?.gameDates?.flatMap(day=>day.games??[])??[]),...(gleague??[])];
  for (const g of games) {
    const day=gameDate(g);
    if (g.gameStatus===2&&day&&day<=cutoff&&!(gleague?.includes(g)&&verifiedGLeagueGame(g))) cutoff=previousDay(day);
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
