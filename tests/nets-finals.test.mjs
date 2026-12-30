import assert from 'node:assert/strict';
import {clock,combined,regular,combineTeam,updateFinals,line,applyFinal,finalLines,assertNoRollback} from '../nets/finals.mjs';
const teams=[1612709921,1612709919],id='2022600033',date='2026-12-27';
const zero={pts:0,fgm:0,fga:0,fg3m:0,fg3a:0,ftm:0,fta:0,oreb:0,dreb:0,reb:0,ast:0,stl:0,blk:0,tov:0,pf:0,plus_minus:0};
const stats={...zero,gp:1,pts:2,fgm:1,fga:2,min:48};
const tip=Array.from({length:5},(_,i)=>({team:'LIN',year:'2026-27',phase:'Showcase',id:String(100+i),
  name:'Player '+i,teamTotals:{...stats},line:line(stats)}));
const d={rows:tip,current:'2026-27',cutoff:'2026-12-18',appearances:{
  'LIN/2026-27/Showcase':[{id:'2052600001',date:'2026-11-06',players:tip.map(r=>[r.id,48])}],
  'LIN/2026-27/Regular Season':[], 'BKN/2026-27/Regular Season':[]
},teamCompletedThrough:{}};
const tally={PTS:15,FGM:5,FGA:10,FG3M:5,FG3A:10,FTM:0,FTA:0,REB:0,AST:0,STL:0,BLK:0};
const game={...tally,TEAM_ID:teams[0],GAME_ID:id,GAME_DATE:date,WL:'W'};
const other={...game,TEAM_ID:teams[1],PTS:13,WL:'L'};
function makeTable(name,rows) {
  const headers=Object.keys(rows[0]);
  return {name,headers,rowSet:rows.map(r=>headers.map(k=>r[k]))};
}
const players=Array.from({length:5},(_,i)=>({...game,PLAYER_ID:100+i,PLAYER_NAME:'Player '+i,COMMENT:'',MIN:'48:00',
  PTS:3,FGM:1,FGA:2,FG3M:1,FG3A:2,TO:0,PF:0,OREB:0,DREB:0,PLUS_MINUS:2}));
const box={parameters:{GameID:id},resultSets:[makeTable('TeamStats',[game,other].map((r,i)=>({...r,TEAM_ABBREVIATION:i?'WES':'LIN',MIN:'240:00'}))),makeTable('PlayerStats',players)]};
const options={day:date,get:async url=>{
  const q=new URL(url).searchParams;
  if(q.has('GameID'))return box;
  const parameters=Object.fromEntries(q);
  const rows=parameters.LeagueID==='20'&&parameters.SeasonType===regular?
    [game,other,{...game,GAME_ID:'2022600034',WL:null}]:[];
  return {parameters,resultSets:rows.length?[makeTable('LeagueGameLog',rows)]:[{headers:['TEAM_ID'],rowSet:[]}]};
}};
assert.equal(clock('18:60'),1140);
assert.throws(()=>clock('18:61'));
combineTeam(d);
const first=await updateFinals(d,options);
assert.deepEqual(first,{changes:[id],errors:[]});
const all=d.rows.filter(r=>r.phase===combined);
assert.equal(all.length,5);
assert.equal(all[0].line.gp,2);
assert.equal(all[0].line.pts,2.5);
assert.equal(all[0].teamTotals.fg3m/all[0].teamTotals.fg3a,0.5);
assert.equal(d.teamCompletedThrough['LIN/2026-27/'+combined],date);
const previous=structuredClone(d);
assertNoRollback(previous,d);
assert.throws(()=>assertNoRollback(previous,{...d,cutoff:'2026-12-17'}),/newer league data/);
assert.throws(()=>assertNoRollback(previous,{...d,appearances:{}}),/lose a published final/);
assert.deepEqual(await updateFinals(d,options),{changes:[],errors:[]});
assert.equal(applyFinal(d,'LIN',regular,game,box),false);
combineTeam(d);
assert.deepEqual(d,previous);
assert.throws(()=>finalLines('LIN',{...game,PTS:14},box));
assert.throws(()=>finalLines('LIN',{...game,WL:null},box));
const broken=structuredClone(box);broken.resultSets[1].rowSet.pop();
assert.throws(()=>finalLines('LIN',game,broken));
const duplicate=structuredClone(d);
duplicate.appearances['LIN/2026-27/Regular Season'][0].id='2052600001';
assert.throws(()=>combineTeam(duplicate),/both competitions/);
console.log('Nets: Tip-Off and regular finals combined once, invalid games rejected, reruns idempotent.');

// A final LiveData box is available before LeagueGameLog moves past halftime.
const actual=structuredClone(d);
actual.rows=actual.rows.filter(r=>r.phase==='Showcase');
actual.appearances['LIN/2026-27/Regular Season']=[];
actual.teamCompletedThrough['LIN/2026-27/Regular Season']=null;
combineTeam(actual);
const fixture={gameId:id,gameDateEst:date+'T00:00:00Z',awayTeam:{teamId:teams[0]},homeTeam:{teamId:teams[1]}};
const basic={points:3,fieldGoalsMade:1,fieldGoalsAttempted:2,threePointersMade:1,threePointersAttempted:2,
  freeThrowsMade:0,freeThrowsAttempted:0,assists:0,reboundsOffensive:0,reboundsDefensive:0,reboundsTotal:0,blocks:0,
  steals:0,turnovers:0,foulsPersonal:0,plusMinusPoints:2,minutes:'PT48M00.00S'};
const side=(i,points)=>({teamId:teams[i],teamTricode:i?'WES':'LIN',score:points,
  periods:[{score:4},{score:3},{score:3},{score:points-10}],
  statistics:{...basic,points,fieldGoalsMade:5,fieldGoalsAttempted:10,threePointersMade:5,threePointersAttempted:10,
    reboundsPersonal:0,reboundsTotal:4,minutes:'PT240M00.00S'},
  players:players.map(p=>({personId:p.PLAYER_ID+i*10,name:p.PLAYER_NAME,played:'1',statistics:basic}))});
const live={gameId:id,gameEt:date+'T19:00:00',gameCode:'20261227/LINWES',gameStatus:2,gameStatusText:'Q4',period:4,
  awayTeam:side(0,15),homeTeam:side(1,13)};
const opts={calendar:true,day:date,get:async url=>{
  if(url.includes('leaguegamelog'))throw Error('League log temporarily unavailable');
  if(url.includes('boxscore_'))return {game:live};
  const isG=url.includes('cdn-gleague');
  return {leagueSchedule:{leagueId:isG?'20':'00',seasonYear:actual.current,gameDates:[{games:isG?[fixture]:[]}]}};
}};
assert.deepEqual(await updateFinals(actual,opts),{changes:[],errors:[]});
live.gameStatus=3;live.gameStatusText='Final';live.awayTeam.periods[0].score=3;
const captured=JSON.stringify(actual);
assert.equal((await updateFinals(actual,opts)).errors.length,1);
assert.equal(JSON.stringify(actual),captured);
live.awayTeam.periods[0].score=4;
assert.deepEqual(await updateFinals(actual,opts),{changes:[id],errors:[]});
assert.equal(actual.rows.find(r=>r.phase===combined).line.gp,2);
assert.deepEqual(await updateFinals(actual,opts),{changes:[],errors:[]});
console.log('League LiveData fallback: incomplete and inconsistent games excluded. Final counted once.');

// The league calls Tip-Off 'Showcase'. Only December's Orlando games
// belong to the Showcase selector, and they count once in each union.
import {views,publishViews,restore} from '../nets/competitions.mjs';
const sample=structuredClone(previous);
const rs=sample.rows.filter(r=>r.phase===regular);
const eventBoxes=new Map();
for(const r of rs){
  eventBoxes.set(r.id,stats);
  const merged={};
  for(const k of Object.keys(stats))merged[k]=stats[k]+r.teamTotals[k];
  r.teamTotals=merged;r.line=line(merged);
}
sample.appearances['LIN/2026-27/Regular Season'].unshift({id:'2022600013',date:'2026-12-20',players:rs.map(r=>[r.id,48])});
combineTeam(sample);
publishViews(sample,null,eventBoxes);
assert.deepEqual([...new Set(sample.rows.map(r=>r.phase))],views);
assert(!views.includes(regular)&&!views.includes('Showcase'),'A raw API label would trigger a second postgame import');
assert.deepEqual(views.map(p=>sample.competitionGames['LIN/2026-27/'+p].length),[1,1,1,2,3]);
assert.deepEqual(views.map(p=>sample.rows.find(r=>r.phase===p).teamTotals.pts),[2,2,3,5,7]);
const snapshot=JSON.stringify(sample.rows);
const held=restore(sample);
combineTeam(sample);
publishViews(sample,held);
assert.equal(JSON.stringify(sample.rows),snapshot);
console.log('Competition slices and unions reproduce without duplicate appearances.');
