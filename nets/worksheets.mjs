import fs from 'node:fs';
import assert from 'node:assert/strict';
import {canonicalStatistic} from './serialized-statistic.mjs';
import {halvesFor} from '../scripts/lib/sources.mjs';
import {combineHalves} from '../scripts/lib/combine.mjs';
import {buildGrade} from '../scripts/lib/grades.mjs';
import {computeCustom} from '../scripts/lib/metrics.mjs';
import {advancedTable,gradeCurrentRows} from '../scripts/lib/current-season-grades.mjs';
import {specialistMaps} from '../scripts/lib/current-specialists.mjs';
import {parseSeasonProgress} from '../scripts/lib/season-progress.mjs';
import {parseGLeagueProgress} from '../scripts/lib/gleague-progress.mjs';

const read = file => JSON.parse(fs.readFileSync('scripts/data/'+file+'.json'));
const fields = 'MIN PTS FGM FGA FG3M FG3A FTM FTA OREB DREB REB AST TOV STL BLK PF PFD BLKA PLUS_MINUS'.split(' ');
function teamTotals(records, teamId, logs=false) {
  const result = new Map();
  for (const record of records) {
    if ((record.QUERIED_TEAM_ID ?? record.TEAM_ID) !== teamId) continue;
    const key=String(record.PLAYER_ID), totals=result.get(key) ?? {gp:0};
    totals.gp+=logs ? 1 : record.GP;
    for(const field of fields) {
      if(Number.isFinite(record[field])) {
        const k=field.toLowerCase();
        totals[k]=(totals[k]??0)+record[field];
      }
    }
    result.set(key,totals);
  }
  return result;
}
function logRows(log) {
  const {headers,rowSet}=log.resultSets[0];
  return rowSet.map(r=>Object.fromEntries(headers.map((k,i)=>[k,r[i]])));
}
export function addWorksheets(data,rows,gl) {
  const nba=read('live/season-progress'), inputs=read('live/current-grade-inputs');
  const specialists=read('live/current-specialist-inputs');
  const actualNba=parseSeasonProgress(nba.schedule,nba.stats,nba);
  const actualGl=parseGLeagueProgress(gl);
  for(const [league,team,teamId] of [['NBA','BKN',1610612751],['GLEAGUE','LIN',1612709921]]) {
    const isNba=league==='NBA',pool=data.leagues[league];
    const rs=halvesFor(isNba?'official_nba':'official_gleague_regular');
    const sc=isNba?new Map():halvesFor('official_gleague_showcase');
    const ids=[...new Set([...rs.keys(),...sc.keys()])];
    const teamRows=rows.filter(r=>r.team===team);
    const index=(group)=>new Map(group.map(r=>[r.id,r]));
    const old=index(teamRows.filter(r=>r.year===data.season));
    const attach=(r,sheet)=>{
      if(!r)return;
      r.worksheet=sheet;
    };
    const historicalPlayers=new Map(pool.map(p=>[p.nbaPersonId,p]));
    const originals=ids.map(id=>historicalPlayers.get(id));
    const historical=computeCustom(ids.map(id=>combineHalves(rs.get(id)||{},sc.get(id)||{})),{
      explain(i,sheet,scores){
        const p=originals[i];
        const r=p&&old.get(String(p.playerId));
        if(!r)return;
        for(const [key,v] of Object.entries(r.scores.custom))assert.equal(canonicalStatistic(scores[key]??null),canonicalStatistic(v),r.name+' '+key);
        attach(r,sheet);
      }
    });
    function gradeRecorder(group) {
      return (p,sheet)=>{
        const r=p&&group.get(String(p.playerId));
        if(!r)return;
        const key=sheet.mode==='robust'?'magnitude':sheet.basis==='per36'?'rate':'grade';
        assert.equal(sheet.result,r.scores[key],r.name+' '+key);
        (r.gradeSheets??={})[key]=sheet;
      };
    }
    for(const opts of [{},{basis:'per36'},{mode:'robust'}])
      buildGrade(originals,historical.norm,{...opts,explain:gradeRecorder(old)});
    const archived=teamTotals(isNba?read('stints_nba'):[...read('stints_gleague_regular'),...read('stints_gleague_showcase')],teamId);
    function addBox(group,totals) {
      for(const r of group.values()){
        if(!r.line)continue;
        const p=pool.find(p=>String(p.playerId)===r.id);
        const t=totals.get(String(p.nbaPersonId??p.playerId));
        assert.equal(t?.gp,r.line.gp,'Team games: '+r.name);
        r.teamTotals={...t,min:r.year===data.season?t.min:(r.line.min??r.line.mpg*r.line.gp)};
        const b=r.teamTotals;
        if(r.year!==data.season && r.seasonGp===b.gp && r.worksheet) {
          const n=r.worksheet.inputs;
          for(const [key,rate] of [['pfd','pfd36'],['blka','blka36']])
            if(b[key]==null && Number.isFinite(n[rate]))b[key]=Math.round(n[rate]*n.min/36);
        }
        for(const k of ['pts','reb','ast','stl','blk','tov','fg3m'])r.line[k]=b[k]/b.gp;
        r.line.min=b.min;r.line.mpg=b.min/b.gp;
      }
    }
    addBox(old,archived);
    const leagueId=isNba?'00':'20';
    for(const {seasonType:type,payload} of inputs.records.filter(x=>x.leagueId===leagueId)){
      const current=index(teamRows.filter(r=>r.year!==data.season&&r.phase===type));
      const phase=isNba?nba:gl.phases.find(p=>p.apiSeasonType===type);
      const actual=isNba?actualNba.players:actualGl.phases[type].players;
      const grades=gradeCurrentRows(pool,actual,phase.stats.resultSets[0],advancedTable(payload,{leagueId,seasonType:type}),{
        specialists:specialistMaps(specialists,leagueId,type,nba.completedThrough),
        explain:(p,sheet)=>attach(current.get(String(p.playerId)),sheet),explainGrade:gradeRecorder(current)
      });
      for(const r of current.values()){
        for(const [k,v] of Object.entries(r.scores.custom))assert.equal(canonicalStatistic(grades.get(r.id)?.custom[k]??null),canonicalStatistic(v),r.name+' '+k);
      }
      addBox(current,teamTotals(logRows(phase.gameLog),teamId,true));
    }
  }
}
