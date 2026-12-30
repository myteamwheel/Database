import {combined,regular} from './finals.mjs';
import {parseGLeagueProgress} from '../scripts/lib/gleague-progress.mjs';
import {officialRows} from '../scripts/lib/official-table.mjs';
import {combineHalves} from '../scripts/lib/combine.mjs';
import {specialistMaps} from '../scripts/lib/current-specialists.mjs';
import {normalize,computeCustom} from '../scripts/lib/metrics.mjs';
import {buildGrade} from '../scripts/lib/grades.mjs';

// Build one league-wide distribution. Adding phase grades would give a
// two-game performance the same influence as a fourteen-game performance.
export function combinedGrades(d,gl,advanced,specialists,players) {
  const actual=parseGLeagueProgress(gl);
  const ids=new Map(players.map(p=>[Number(p.nbaPersonId??p.playerId),String(p.playerId)]));
  const byId=new Map(d.rows.filter(r=>r.phase===combined&&r.year===d.current&&r.team==='LIN').map(r=>[r.id,r]));
  const index=p=>new Map(officialRows(p).map(row=>[row.PLAYER_ID,row]));
  const cohorts=new Map();
  for (const phase of gl.phases) {
    const type=phase.apiSeasonType;
    const stats=index(phase.stats);
    const supplement=specialistMaps(specialists,'20',type,gl.completedThrough);
    const rates=index(advanced.records.find(r=>r.leagueId==='20'&&r.seasonType===type).payload);
    for (const [id,p] of Object.entries(actual.phases[type].players)) {
      const pid=Number(id), base=stats.get(pid), a=rates.get(pid);
      const totals={GP:p.gp};
      for (const [k,n] of Object.entries(p.totals)) totals[k.toUpperCase()]=n;
      if (base?.GP===p.gp) for(const k of ['W','L','PFD','PF','BLKA','PLUS_MINUS']) totals[k]=base[k];
      const half={totals,advanced:a?.GP===p.gp?a:{}};
      for(const field of ['defense','misc','scoring','usage']) {
        const row=supplement[field]?.get(pid);
        if(row?.GP===p.gp)half[field]=row;
      }
      if(!cohorts.has(pid))cohorts.set(pid,{});
      cohorts.get(pid)[type]=half;
    }
  }
  const pool=[],targets=[];
  for (const [id,halves] of cohorts) {
    const o=combineHalves(halves[regular]??{},halves.Showcase??{});
    const t=o.totals;
    o.exact.FT_POINTS=t.PTS-2*t.FGM-t.FG3M;
    for(const field of ['defense','misc','scoring','usage','advanced']) {
      for (const k of Object.keys(o[field])) {
        if(Object.values(halves).some(h=>!Number.isFinite(h[field]?.[k]))) o[field][k]=null;
      }
    }
    for (const k of ['PFD','PF','BLKA','PLUS_MINUS']) {
      if(Object.values(halves).some(h=>!Number.isFinite(h.totals[k]))) t[k]=null;
    }
    pool.push(o);targets.push(byId.get(ids.get(id)??String(id)));
  }
  const norm=pool.map(normalize);
  const explain=(row,sheet)=>{
    if(!row)return;
    const key=sheet.mode==='robust'?'magnitude':sheet.basis==='per36'?'rate':'grade';
    (row.gradeSheets??={})[key]=sheet;
  };
  const g=buildGrade(targets,norm,{explain});
  const per36=buildGrade(targets,norm,{basis:'per36',explain});
  const mag=buildGrade(targets,norm,{mode:'robust',explain});
  const {custom}=computeCustom(pool,{K:g.model.K,explain:(i,sheet)=>{if(targets[i])targets[i].worksheet=sheet;}});
  targets.forEach((r,i)=>{
    if(!r)return;
    const obj=pool[i],t=obj.totals;
    r.seasonGp=t.GP;
    r.seasonMpg=t.MIN/t.GP;
    r.scores={grade:g.grade[i],rate:per36.grade[i],magnitude:mag.grade[i],raw:g.raw[i],shrunk:g.shrunk[i],
      weight:g.reliability[i],K:g.model.K,components:g.components[i],custom:custom[i],coverage:g.overallCoverage[i].pct,
      magnitudeRaw:mag.raw[i],magnitudePrior:r.gradeSheets.magnitude.prior,magnitudeAdjusted:r.gradeSheets.magnitude.adjusted};
    for(const [key,fields] of Object.entries({selfCreatedPts36:['pctUast2pm','pctUast3pm'],creationLoad36:['pctUastFgm'],shotLocationValue:['pctPtsPaint','pctPts3pt','pctPtsFt','pctPts2ptMr']})) {
      if(fields.some(k=>!Number.isFinite(norm[i][k])))r.scores.custom[key]=null;
    }
    for (const [prefix,fields] of [['off',{...t,...obj.exact}],['oadv',obj.advanced],['oscore',obj.scoring]]) {
      for (const [k,v] of Object.entries(fields))if(Number.isFinite(v))r.sourceStats[prefix+'_'+k.toLowerCase()]=v;
    }
  });
}
