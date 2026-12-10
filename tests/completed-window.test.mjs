import assert from 'node:assert/strict';
import {completedDay,apiDate,windowedUrl,gameInWindow} from '../scripts/lib/completed-window.mjs';
const schedule={leagueSchedule:{gameDates:[{games:[{gameStatus:2,gameDateEst:'2026-11-11T00:00:00Z'}]}]}};
assert.equal(completedDay({now:new Date('2026-11-12T02:00:00Z'),schedule}),'2026-11-10');
assert.equal(completedDay({now:new Date('2026-11-12T05:30:00Z'),schedule}),'2026-11-10','Yesterday game still live after midnight must be excluded');
assert.equal(completedDay({now:new Date('2026-11-12T12:17:00Z')}),'2026-11-11');
assert.equal(completedDay({now:new Date('2026-03-09T11:17:00Z')}),'2026-03-08','DST must use New York calendar dates');
assert.equal(completedDay({now:new Date('2026-11-12T05:30:00Z'),gameLogs:[{resultSets:[{headers:['GAME_DATE','WL'],rowSet:[['2026-11-11',null]]}]}]}),'2026-11-10');
assert.equal(new URL(windowedUrl('https://stats.gleague.nba.com/stats/leaguegamelog?LeagueID=20','2026-11-10')).searchParams.get('DateTo'),'11/10/2026');
assert.equal(apiDate('2026-11-10'),'11/10/2026');assert.equal(gameInWindow({gameDateEst:'2026-11-11T00:00:00Z'},'2026-11-10'),false);
console.log('Completed-day cutoff: both leagues, live games after midnight, DST and shared DateTo passed');

const now=new Date('2026-12-10T23:59:00Z');
const localDate='2026-12-10';
const official=(leagueId,games)=>({leagueSchedule:{leagueId,seasonYear:'2026-27',gameDates:[{games}]}});
const finalGame={gameDateEst:localDate+'T00:00:00Z',gameStatus:3};
const nba=official('00',[finalGame]);
const gl=official('20',[finalGame]);
assert.equal(completedDay({now,schedule:nba,gLeagueSchedule:gl}),'2026-12-10','Both leagues final allows same-day publication');
assert.equal(completedDay({now,schedule:nba,gLeagueSchedule:official('20',[{...finalGame,gameStatus:1}])}),'2026-12-09');
assert.equal(completedDay({now,schedule:nba,gLeagueSchedule:official('00',[])}),'2026-12-09','Wrong G League scope cannot prove a complete day');
assert.equal(completedDay({now,schedule:nba,gLeagueSchedule:gl,gameLogs:[{resultSets:[{headers:['GAME_DATE','WL'],rowSet:[[localDate,null]]}]}]}),'2026-12-09','A non-final official team log vetoes promotion');

const gLeagueGame={...finalGame,gameId:'2052600169',gameStatus:1,homeTeam:{teamId:20},awayTeam:{teamId:21}};
const staleSchedule=official('20',[gLeagueGame]);
const finalLogs={
  parameters:{LeagueID:'20',Season:'2026-27',SeasonType:'Showcase',PlayerOrTeam:'T'},
  resultSets:[{headers:['GAME_ID','GAME_DATE','TEAM_ID','WL'],rowSet:[
    ['2052600169',localDate,20,'L'],
    ['2052600169',localDate,21,'W'],
  ]}],
};
const window={now,schedule:nba,gLeagueSchedule:staleSchedule};
assert.equal(completedDay({...window,gameLogs:[finalLogs]}),localDate,'The official result can close a game on a stale schedule');
const wrongTeam=structuredClone(finalLogs);
wrongTeam.resultSets[0].rowSet[1][2]=22;
assert.equal(completedDay({...window,gameLogs:[wrongTeam]}),'2026-12-09','A final must match both scheduled teams');
const incomplete=structuredClone(finalLogs);
incomplete.resultSets[0].rowSet.pop();
assert.equal(completedDay({...window,gameLogs:[incomplete]}),'2026-12-09','One team result cannot close a game');
const wrongScope=structuredClone(finalLogs);
wrongScope.parameters.LeagueID='00';
assert.equal(completedDay({...window,gameLogs:[wrongScope]}),'2026-12-09','The official result must come from G League team logs');
