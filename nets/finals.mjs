import assert from 'node:assert/strict';
import {fetchJson} from '../scripts/lib/refresh.mjs';
import {apiDate,easternDate} from '../scripts/lib/completed-window.mjs';
import {traditionalBoxUrl} from '../scripts/lib/gleague-exposure.mjs';
import {calendarGames,confirmedBox,liveBoxUrl} from './live-box.mjs';

export const combined = 'Combined (Tip-Off + Regular Season)';
export const regular = 'Regular Season';
const clubs = {LIN:1612709921,BKN:1610612751};
const counts = 'pts fgm fga fg3m fg3a ftm fta oreb dreb reb ast stl blk tov pf plus_minus'.split(' ');
const required = ['gp','min',...counts];
const table = t => {
  assert(t?.headers && t.rowSet && new Set(t.headers).size === t.headers.length, 'Missing or duplicate box fields');
  return t.rowSet.map(row => {
    assert.equal(row.length,t.headers.length);
    return Object.fromEntries(t.headers.map((k,i)=>[k,row[i]]));
  });
};
export function clock(value) {
  // The official v2 and v3 feeds can round seconds to 60 (LIN 2022600033).
  const m = /^(\d{1,3}):([0-5]\d|60)$/.exec(value);
  assert(m,'Invalid official clock: '+value);
  return Number(m[1])*60 + Number(m[2]);
}
function validateTotals(t) {
  for (const k of required) {
    assert(Number.isFinite(t[k]) && (k==='min' || Number.isInteger(t[k])) && (k==='plus_minus' || t[k]>=0), 'Invalid '+k);
  }
  assert(t.gp>0 && t.reb===t.oreb+t.dreb && t.fgm<=t.fga && t.fg3m<=t.fg3a && t.fg3m<=t.fgm &&
    t.fgm-t.fg3m<=t.fga-t.fg3a && t.ftm<=t.fta,'Inconsistent box totals');
  const ftPoints=t.pts-2*t.fgm-t.fg3m;
  assert(ftPoints>=t.ftm && ftPoints<=3*t.ftm,'Inconsistent scoring');
}
export function finalLines(team,game,box) {
  const id=game.GAME_ID;
  assert.equal(box.parameters.GameID,id);
  const sides=table(box.resultSets.find(t=>t.name==='TeamStats'));
  const home=sides.find(t=>t.TEAM_ID===clubs[team]), other=sides.find(t=>t.TEAM_ID!==clubs[team]);
  assert(sides.length===2 && home && other && sides.every(s=>s.GAME_ID===id && Number.isInteger(s.PTS)));
  assert.equal(home.PTS,game.PTS);
  assert.equal(home.TEAM_ID,game.TEAM_ID);
  assert.equal(home.TEAM_ABBREVIATION,team);
  assert(['W','L'].includes(game.WL) && home.PTS!==other.PTS && (home.PTS>other.PTS)===(game.WL==='W'));
  const players=table(box.resultSets.find(t=>t.name==='PlayerStats')).filter(r=>r.TEAM_ID===clubs[team]&&r.MIN);
  assert(players.length>=5 && players.length<=20 && new Set(players.map(p=>p.PLAYER_ID)).size===players.length);
  const lines=players.map(p=>{
    assert(p.GAME_ID===id && !p.COMMENT && Number.isSafeInteger(p.PLAYER_ID) && p.PLAYER_ID>0 && p.PLAYER_NAME);
    const totals={gp:1,min:clock(p.MIN)/60};
    for(const k of counts) totals[k]=p[k==='tov'?'TO':k.toUpperCase()];
    validateTotals(totals);
    if(team==='BKN')assert.equal(totals.pts,totals.fgm*2+totals.fg3m+totals.ftm);
    assert(totals.min<=clock(home.MIN)/300+1/60);
    return {id:String(p.PLAYER_ID),name:p.PLAYER_NAME,totals};
  });
  assert(clock(home.MIN)>=240*60 && clock(home.MIN)===clock(other.MIN));
  assert(Math.abs(lines.reduce((n,l)=>n+Math.round(l.totals.min*60),0)-clock(home.MIN))<=Math.ceil(lines.length/2),'Unreconciled team minutes');
  for(const k of ['pts','fgm','fga','fg3m','fg3a','ftm','fta','reb','ast','stl','blk']) {
    const field=k.toUpperCase();
    assert.equal(lines.reduce((s,l)=>s+l.totals[k],0),home[field],id+' '+k);
    assert.equal(game[field],home[field],id+' team log '+k);
  }
  return lines;
}
export function sumBoxes(boxes) {
  const out={};
  for(const t of boxes)validateTotals(t);
  for(const k of new Set(boxes.flatMap(t=>Object.keys(t)))) {
    // Never pass off partial coverage, e.g. fouls drawn, as a full total.
    if(boxes.every(t=>Number.isFinite(t[k])))out[k]=boxes.reduce((n,t)=>n+t[k],0);
  }
  validateTotals(out);
  return out;
}
export function line(t) {
  return {gp:t.gp,min:t.min,mpg:t.min/t.gp,...Object.fromEntries(
    ['pts','reb','ast','stl','blk','tov','fg3m'].map(k=>[k,t[k]/t.gp]))};
}
export function emptyRow(base,phase) {
  const {id,name,team,year,position,listed,height,age,availability=[],news=[],transactions=[],forecast}=base;
  return {id,name,team,year,phase,position:position||'—',listed:!!listed,height,age,availability,news,transactions,forecast,
    line:null,seasonGp:0,scores:{grade:null,rate:null,magnitude:null,components:{},custom:{}},
    rotation:{reason:'Awaiting verified league measurements.'},sourceStats:{}};
}
export const keyFor=(d,team,phase)=>[team,d.current,phase].join('/');
export const publishedUrl='https://myteamwheel.github.io/Database/public/nets-data.json';
export async function publishedFeed(){
  return fetchJson(publishedUrl+'?check='+Date.now(),{headers:{Accept:'application/json'},attempts:2,timeoutMs:65000});
}
// Full builds and team-only updates share the Pages lock. A later build
// can have an earlier league cutoff if the night is still in progress.
export function assertNoRollback(previous,next) {
  if(previous.current!==next.current)return;
  assert(next.cutoff>=previous.cutoff,'Refusing to replace newer league data');
  for (const [key,old] of Object.entries(previous.appearances??{})) {
    if(!key.includes('/'+next.current+'/'))continue;
    const games=new Set((next.appearances[key]??[]).map(g=>g.id));
    for(const game of old)assert(games.has(game.id),'Refusing to lose a published final: '+game.id);
  }
}
const currentRows=(d,team,phase)=>d.rows.filter(r=>r.team===team&&r.year===d.current&&r.phase===phase);
export function combineTeam(d) {
  const grouped=new Map();
  const prior=new Map(currentRows(d,'LIN',combined).map(r=>[r.id,r]));
  const seen=new Set(), games=[];
  for (const phase of ['Showcase',regular]) {
    for (const g of d.appearances[keyFor(d,'LIN',phase)]??[]) {
      assert(!seen.has(g.id),'A final occurs in both competitions: '+g.id);
      seen.add(g.id);games.push(g);
    }
    for (const row of currentRows(d,'LIN',phase)) {
      if(!grouped.has(row.id))grouped.set(row.id,[]);
      const parts=grouped.get(row.id);
      assert(!parts.some(r=>r.phase===phase),'Duplicate player in phase');
      parts.push(row);
    }
  }
  const all=[];
  for (const [id,parts] of grouped) {
    const active=parts.filter(r=>r.line?.gp>0);
    const row=prior.get(id)??emptyRow(parts.at(-1),combined);
    if(active.length) {
      row.teamTotals=sumBoxes(active.map(r=>r.teamTotals));
      row.line=line(row.teamTotals);
      assert.equal(row.line.gp,games.filter(g=>g.players.some(([pid])=>String(pid)===id)).length,'Combined games for '+row.name);
    }
    all.push(row);
  }
  const key=keyFor(d,'LIN',combined);
  d.rows=d.rows.filter(r=>!(r.team==='LIN'&&r.year===d.current&&r.phase===combined)).concat(all);
  d.appearances[key]=games.sort((a,b)=>a.date.localeCompare(b.date));
  d.teamCompletedThrough[key]=games.at(-1)?.date??null;
  d.phase=combined;
}
export function startLedger(d,gl,nba) {
  d.appearances??={}; d.teamCompletedThrough??={};
  for(const [team,phase,log] of [['BKN',regular,nba.gameLog],...gl.phases.map(p=>['LIN',p.apiSeasonType,p.gameLog])]) {
    const key=keyFor(d,team,phase), byGame=new Map();
    for(const r of table(log.resultSets[0])) {
      if(r.TEAM_ID!==clubs[team])continue;
      const day=r.GAME_DATE.slice(0,10);
      assert(['W','L'].includes(r.WL) && day<=d.cutoff);
      if(!byGame.has(r.GAME_ID))byGame.set(r.GAME_ID,{id:r.GAME_ID,date:day,players:[]});
      byGame.get(r.GAME_ID).players.push([String(r.PLAYER_ID),r.MIN]);
    }
    d.appearances[key]=[...byGame.values()].sort((a,b)=>a.date.localeCompare(b.date));
    d.teamCompletedThrough[key]=d.appearances[key].at(-1)?.date??null;
  }
  combineTeam(d);
}
export function applyFinal(d,team,phase,g,box) {
  const key=keyFor(d,team,phase), games=d.appearances[key];
  if(games.some(x=>x.id===g.GAME_ID))return false;
  const day=g.GAME_DATE.slice(0,10);
  assert(day>d.cutoff && (!games.length||day>=games.at(-1).date),'Final out of order');
  const lines=finalLines(team,g,box);
  const existing=new Map(currentRows(d,team,phase).map(r=>[r.id,r]));
  const updates=lines.map(({id,name,totals})=>{
    const original=existing.get(id);
    const base=d.rows.find(r=>r.team===team&&r.year===d.current&&r.id===id)??{id,name,team,year:d.current};
    const row=original??emptyRow(base,phase);
    const next=row.line?sumBoxes([row.teamTotals,totals]):totals;
    return {row,next,insert:!original};
  });
  for(const {row,next,insert} of updates){
    if(insert)d.rows.push(row);
    row.teamTotals=next; row.line=line(next);
  }
  games.push({id:g.GAME_ID,date:day,players:lines.map(l=>[l.id,l.totals.min])});
  d.teamCompletedThrough[key]=day;
  if(team==='LIN')combineTeam(d);
  return true;
}
export function pendingGames(d,team,phase,log,day) {
  const league=team==='LIN'?'20':'00',prefix=team==='BKN'?'002':phase==='Showcase'?'205':'202';
  const p=log.parameters;
  assert(p.Season===d.current && p.SeasonType===phase && String(p.LeagueID)===league && p.PlayerOrTeam==='T' && p.DateTo===apiDate(day),'Incorrect game-log scope');
  const rows=table(log.resultSets[0]);
  const games=d.appearances[keyFor(d,team,phase)];
  const finals=rows.filter(r=>r.TEAM_ID===clubs[team] && r.GAME_DATE.slice(0,10)>d.cutoff &&
    r.GAME_DATE.slice(0,10)<=day && ['W','L'].includes(r.WL) && !games.some(g=>g.id===r.GAME_ID));
  for (const r of finals) {
    const pair=rows.filter(t=>t.GAME_ID===r.GAME_ID);
    assert(new RegExp('^'+prefix+d.current.slice(2,4)+'[0-9]{5}$').test(r.GAME_ID));
    assert(pair.length===2 && pair.every(t=>t.GAME_DATE===r.GAME_DATE) &&
      pair.some(t=>t.TEAM_ID!==r.TEAM_ID && t.WL===(r.WL==='W'?'L':'W')),'Unconfirmed final '+r.GAME_ID);
  }
  return finals.sort((a,b)=>a.GAME_DATE.localeCompare(b.GAME_DATE));
}
const request=url=>fetchJson(url,{attempts:2,timeoutMs:17000,
  ...(url.startsWith('https://cdn')?{headers:{'User-Agent':'Mozilla/5.0',Accept:'application/json'}}:{})});
export async function updateFinals(d,{day=easternDate(),get=request,calendar=get===request}={}) {
  const changes=[],errors=[];
  for(const [team,phase] of [['LIN','Showcase'],['LIN',regular],['BKN',regular]]) {
    if(day<=d.cutoff || (phase==='Showcase' && d.appearances[keyFor(d,team,phase)].length===14))continue;
    try {
      const from=new Date(Date.parse(d.cutoff+'T12:00:00Z')+86400000).toISOString().slice(0,10);
      const params=new URLSearchParams({Counter:'0',DateFrom:apiDate(from),DateTo:apiDate(day),Direction:'ASC',LeagueID:team==='LIN'?'20':'00',PlayerOrTeam:'T',Season:d.current,SeasonType:phase,Sorter:'DATE'});
      const [log,schedule]=await Promise.allSettled([
        get('https://stats.gleague.nba.com/stats/leaguegamelog?'+params),
        calendar?calendarGames(d,team,clubs[team],phase,day,get):Promise.resolve(null)
      ]);
      if(log.status==='rejected'&&!schedule.value)throw log.reason;
      const finals=log.value?pendingGames(d,team,phase,log.value,day):[];
      const listed=new Map((schedule.value??[]).map(g=>[g.gameId,g]));
      const byId=new Map(finals.map(g=>[g.GAME_ID,g]));
      const ids=[...new Set([...listed.keys(),...byId.keys()])];
      const when=id=>byId.get(id)?.GAME_DATE??listed.get(id).gameDateEst;
      for(const id of ids.sort((a,b)=>when(a).localeCompare(when(b)))) {
        const record=byId.get(id);
        let game=record,box;
        if(record){
          try { box=await get(traditionalBoxUrl(id));finalLines(team,record,box); }
          catch(e){ if(!listed.has(id))throw e;box=null; }
        }
        if(!box){
          const {game:live}=await get(liveBoxUrl(team,id));
          const verified=confirmedBox(listed.get(id),live,clubs[team]);
          if(!verified){
            assert(!record,'Conflicting final status '+id);
            continue;
          }
          box=verified.box;
          game=record??verified.game;
        }
        if(applyFinal(d,team,phase,game,box))changes.push(id);
      }
    } catch (e) {
      errors.push(team+' '+phase+': '+e.message);
    }
  }
  return {changes,errors};
}
