import assert from 'node:assert/strict';
import {scheduleUrls} from '../scripts/lib/completed-window.mjs';

const asTable=(name,rows)=>{
  const headers=Object.keys(rows[0]);
  return {name,headers,rowSet:rows.map(r=>headers.map(k=>r[k]))};
};
const minutes=value=>{
  const m=/^PT(\d+)M(\d{1,2})(?:\.0+)?S$/.exec(value);
  assert(m,'Unrecognized live box minutes');
  return m[1]+':'+m[2].padStart(2,'0');
};
function values(s,team){
  return {MIN:minutes(s.minutes),PTS:s.points,FGM:s.fieldGoalsMade,FGA:s.fieldGoalsAttempted,
    FG3M:s.threePointersMade,FG3A:s.threePointersAttempted,FTM:s.freeThrowsMade,FTA:s.freeThrowsAttempted,
    OREB:s.reboundsOffensive,DREB:s.reboundsDefensive,REB:team?s.reboundsPersonal:s.reboundsTotal,
    AST:s.assists,STL:s.steals,BLK:s.blocks,TO:s.turnovers,PF:s.foulsPersonal,PLUS_MINUS:s.plusMinusPoints};
}
// Official live box scores can be final well before LeagueGameLog receives
// the result. Cross-check the schedule, both scores and the period totals.
export function confirmedBox(scheduled,live,teamId){
  const id=scheduled.gameId, date=scheduled.gameDateEst.slice(0,10);
  assert.equal(live.gameId,id);
  if(live.gameStatus!==3)return null;
  assert(/^Final\b/i.test(live.gameStatusText)&&live.period>=4);
  assert.equal(live.gameEt.slice(0,10),date);
  assert.equal(live.awayTeam.teamId,scheduled.awayTeam.teamId);
  assert.equal(live.homeTeam.teamId,scheduled.homeTeam.teamId);
  assert.equal(live.gameCode,date.replaceAll('-','')+'/'+live.awayTeam.teamTricode+live.homeTeam.teamTricode);
  const players=[], sides=[];
  for(const team of [live.homeTeam,live.awayTeam]){
    assert.equal(team.score,team.statistics.points);
    assert.equal(team.periods.length,live.period);
    assert.equal(team.periods.reduce((n,p)=>n+p.score,0),team.score);
    const common={GAME_ID:id,TEAM_ID:team.teamId,TEAM_ABBREVIATION:team.teamTricode};
    sides.push({...common,...values(team.statistics,true)});
    for(const p of team.players.filter(p=>String(p.played)==='1')){
      players.push({...common,PLAYER_ID:p.personId,PLAYER_NAME:p.name,COMMENT:'',...values(p.statistics,false)});
    }
  }
  const side=sides.find(t=>t.TEAM_ID===teamId), other=sides.find(t=>t.TEAM_ID!==teamId);
  assert(side&&other&&side.PTS!==other.PTS);
  const game={...side,GAME_DATE:date,WL:side.PTS>other.PTS?'W':'L'};
  const box={parameters:{GameID:id},resultSets:[asTable('TeamStats',sides),asTable('PlayerStats',players)]};
  return {game,box};
}
export async function calendarGames(d,team,teamId,phase,day,get) {
  const gl=team==='LIN', prefix=gl?(phase==='Showcase'?'205':'202'):'002';
  const url=gl?scheduleUrls.gleague:scheduleUrls.nba;
  const {leagueSchedule:s}=await get(url);
  assert(s.seasonYear===d.current&&String(s.leagueId)===(gl?'20':'00')&&s.gameDates.length);
  const included=new Set(d.appearances[[team,d.current,phase].join('/')].map(g=>g.id));
  const pattern=new RegExp('^'+prefix+d.current.slice(2,4)+'[0-9]{5}$');
  return s.gameDates.flatMap(g=>g.games??[]).filter(g=>pattern.test(g.gameId)&&!included.has(g.gameId)
    &&(g.homeTeam?.teamId===teamId||g.awayTeam?.teamId===teamId)
    &&g.gameDateEst.slice(0,10)>d.cutoff&&g.gameDateEst.slice(0,10)<=day)
    .sort((a,b)=>a.gameDateEst.localeCompare(b.gameDateEst));
}
export function liveBoxUrl(team,id){
  assert(/^\d{10}$/.test(id));
  return 'https://'+(team==='LIN'?'cdn-gleague':'cdn')+'.nba.com/static/json/liveData/boxscore/boxscore_'+id+'.json';
}
