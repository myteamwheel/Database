import {normalize,computeCustom} from '../scripts/lib/metrics.mjs';
import {buildGrade} from '../scripts/lib/grades.mjs';

export function scorePool(pool,targets){
  if(!pool.length)return;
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
