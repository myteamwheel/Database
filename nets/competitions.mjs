import assert from 'node:assert/strict';
import {combined,regular,keyFor,line,sumBoxes,emptyRow} from './finals.mjs';
import {scorePool} from './score-pool.mjs';
import {officialRows} from '../scripts/lib/official-table.mjs';
import {fetchJson} from '../scripts/lib/refresh.mjs';
import {apiDate} from '../scripts/lib/completed-window.mjs';
import {combineHalves} from '../scripts/lib/combine.mjs';

// The statistics API's SeasonType=Showcase is the Tip-Off Tournament.
// Orlando is a subset of SeasonType=Regular Season, Dec 19–22 in 2026.
// https://gleague.nba.com/wintershowcase
// The downstream site independently appends boxes to raw API phase
// names. Keep already-verified slices distinct from BOTH raw names.
export const views=['Tip-Off Tournament','Winter Showcase','Regular Season only','Regular Season + Showcase','All Games'];
const [tip,winter,other,inclusive,all]=views;
const sources=[['Showcase',tip],[regular,inclusive],[combined,all]];
const event=g=>g.date>='2026-12-19'&&g.date<='2026-12-22';
const scope=(d,r)=>r.year===d.current&&r.team==='LIN';
const key=(d,phase)=>keyFor(d,'LIN',phase);
const fields='PTS FGM FGA FG3M FG3A FTM FTA OREB DREB REB AST STL BLK TOV PF PLUS_MINUS'.split(' ');

// Unwrap only the three disjoint-source / derived ledgers used by the
// existing official game importer. Do not let it count overlapping rows.
export function restore(d){
  if(!d.competitionGames)return null;
  if(d.competitionGames[key(d,regular)]){
    for(const r of d.rows)if(scope(d,r)&&r.phase===regular)r.phase=other;
  }
  const saved=d.rows.filter(r=>scope(d,r)&&[winter,other].includes(r.phase));
  const names=new Map(sources.map(([from,to])=>[to,from]));
  d.rows=d.rows.filter(r=>!scope(d,r)||names.has(r.phase));
  for(const row of d.rows)if(scope(d,row))row.phase=names.get(row.phase);
  const games=d.competitionGames;
  for(const phase of views){
    delete d.appearances[key(d,phase)];
    delete d.teamCompletedThrough[key(d,phase)];
  }
  for(const [from,to] of sources){
    const list=games[key(d,to)];
    d.appearances[key(d,from)]=list;
    d.teamCompletedThrough[key(d,from)]=list.at(-1)?.date??null;
  }
  delete d.competitionGames;
  d.phase=combined;
  return saved;
}
function aggregate(log){
  const groups=new Map();
  for(const r of log){
    const id=String(r.PLAYER_ID),t=groups.get(id)??{GP:0,MIN:0,W:0,L:0};
    t.GP++;t.MIN+=r.MIN;t[r.WL]++;
    for(const k of fields){
      assert(Number.isFinite(r[k]),'Missing '+k);
      t[k]=(t[k]??0)+r[k];
    }
    groups.set(id,t);
  }
  return groups;
}
async function measures(url,from,to,get){
  const maps={};
  await Promise.all(['Base','Advanced','Misc','Usage','Defense','Scoring'].map(async measure=>{
    const u=new URL(url);
    assert.equal(u.hostname,'stats.gleague.nba.com');
    const mode=['Misc','Usage','Scoring'].includes(measure)?'PerGame':'Totals';
    const params={DateFrom:apiDate(from),DateTo:apiDate(to),MeasureType:measure,PerMode:mode,Season:'2026-27',SeasonType:regular,LeagueID:'20'};
    for(const [k,v] of Object.entries(params))u.searchParams.set(k,v);
    try{
      const doc=await get(u.href);
      for(const [k,v] of Object.entries(params))assert.equal(String(doc.parameters[k]),v);
      const rows=officialRows(doc);
      const map=new Map(rows.map(r=>[String(r.PLAYER_ID),r]));
      assert.equal(rows.length,map.size);
      maps[measure.toLowerCase()]=map;
    }catch(e){console.warn('Missing scoped '+measure+' for '+from+': '+e.message);}
  }));
  return maps;
}
function prepareScores(rows,log,maps){
  const byId=new Map(rows.filter(r=>r.line).map(r=>[r.id,r]));
  const pool=[],targets=[];
  for(const [id,t] of aggregate(log)){
    const base=maps.base?.get(id);
    const match=base?.GP===t.GP&&fields.every(k=>base[k]===t[k]);
    const totals=match?{...t,MIN:base.MIN,PFD:base.PFD,BLKA:base.BLKA}:t;
    const obj=combineHalves({totals},{});
    for(const k of ['advanced','scoring','defense','usage','misc']){
      const a=maps[k]?.get(id);
      obj[k]=match&&a?.GP===t.GP?a:{};
    }
    obj.exact.TS_PCT=obj.advanced.TS_PCT??null;
    obj.exact.FT_POINTS=t.PTS-2*t.FGM-t.FG3M;
    for(const k of ['PFD','BLKA'])if(!Number.isFinite(totals[k]))obj.totals[k]=null;
    pool.push(obj);targets.push(byId.get(id));
  }
  scorePool(pool,targets);
}
function onlyWinter(log,maps){
  const totals=new Map();
  for(const [id,t] of aggregate(log.filter(r=>r.TEAM_ID===1612709921))){
    const base=maps.base?.get(id);
    const exact=base?.GP===t.GP&&fields.every(k=>base[k]===t[k])&&Number.isFinite(base.MIN);
    const box={gp:t.GP,min:exact?base.MIN:t.MIN};
    for(const k of fields)box[k.toLowerCase()]=t[k];
    totals.set(id,box);
  }
  return totals;
}
function subtract(t,w){
  if(!w)return t;
  assert(t&&t.gp>=w.gp);
  const result={};
  for(const k of Object.keys(w))result[k]=t[k]-w[k];
  if(!result.gp){
    for(const k of Object.keys(result))if(k!=='min')assert.equal(result[k],0,k);
    return null;
  }
  return sumBoxes([result]);
}
export function publishViews(d,saved,boxes){
  const base=d.rows.filter(r=>scope(d,r));
  const byPhase=new Map(views.map(p=>[p,[]])),ledgers={};
  for(const [src,dest] of sources){
    const group=base.filter(r=>r.phase===src);
    for(const row of group)row.phase=dest;
    byPhase.set(dest,group);
    ledgers[key(d,dest)]=d.appearances[key(d,src)];
    delete d.appearances[key(d,src)];
    delete d.teamCompletedThrough[key(d,src)];
  }
  for(const phase of [winter,other]){
    const prior=new Map((saved??[]).filter(r=>r.phase===phase).map(r=>[r.id,r]));
    const games=ledgers[key(d,inclusive)].filter(g=>event(g)===(phase===winter));
    ledgers[key(d,phase)]=games;
    for(const original of byPhase.get(inclusive)){
      const id=original.id;
      const w=phase===winter?(boxes?.get(id)??prior.get(id)?.teamTotals):byPhase.get(winter).find(r=>r.id===id)?.teamTotals;
      const total=phase===winter?w:subtract(original.teamTotals,w);
      if(!total&&!original.listed)continue;
      const row=prior.get(id)??emptyRow(original,phase);
      if(total){
        row.teamTotals=sumBoxes([total]);
        row.line=line(row.teamTotals);
      }
      byPhase.get(phase).push(row);
    }
  }
  d.rows=d.rows.filter(r=>!scope(d,r)).concat(...byPhase.values());
  d.competitionGames=ledgers;
  d.phase=all;
  for(const phase of views){
    const k=key(d,phase),games=ledgers[k],rows=byPhase.get(phase);
    d.appearances[k]=games;
    d.teamCompletedThrough[k]=games.at(-1)?.date??null;
    assert.equal(new Set(games.map(g=>g.id)).size,games.length);
    assert.equal(new Set(rows.map(r=>r.id)).size,rows.length);
    const appearances=games.flatMap(g=>g.players.map(([id])=>String(id)));
    assert.equal(rows.reduce((s,r)=>s+(r.line?.gp||0),0),appearances.length,phase+' missing player');
    for(const r of rows)assert.equal(r.line?.gp??0,appearances.filter(id=>id===r.id).length,phase+' GP '+r.name);
  }
}
export async function splitSeason(d,gl,get=url=>fetchJson(url,{attempts:2,timeoutMs:14000})){
  if(d.current!=='2026-27')return;
  assert.equal(gl.completedThrough,d.cutoff);
  const p=gl.phases.find(x=>x.apiSeasonType===regular);
  const log=officialRows(p.gameLog);
  const groups=[log.filter(r=>event({date:r.GAME_DATE.slice(0,10)})),log.filter(r=>!event({date:r.GAME_DATE.slice(0,10)}))];
  assert(groups[1].every(r=>r.GAME_DATE.slice(0,10)>'2026-12-22'));
  const maps=await Promise.all(groups.map((rows,i)=>!rows.length?{}:measures(p.source,i?'2026-12-23':'2026-12-19',i?d.cutoff:'2026-12-22',get)));
  publishViews(d,null,onlyWinter(groups[0],maps[0]));
  for(const [i,phase] of [winter,other].entries()){
    prepareScores(d.rows.filter(r=>scope(d,r)&&r.phase===phase),groups[i],maps[i]);
  }
}
