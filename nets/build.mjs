// Run during Pages assembly against the same verified snapshot as the main site.
import fs from 'node:fs';
import {startLedger,updateFinals,combined,keyFor,publishedFeed,assertNoRollback} from './finals.mjs';
import {restore,splitSeason} from './competitions.mjs';
import {combinedGrades} from './combined-grades.mjs';
import {addWorksheets} from './worksheets.mjs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {longIslandCurrentStints} from '../scripts/lib/long-island-comparison-stints.mjs';
import {teamGames, planRoster} from '../scripts/lib/gleague-rotation.mjs';

const read = file => JSON.parse(fs.readFileSync(file));
const bytes = fs.readFileSync('public/data.json');
const status = read('public/data-status.json');
assert.equal(createHash('sha256').update(bytes).digest('hex'), status.dataSha256);
const data = JSON.parse(bytes);
const old = data.season, current = data.currentGradeMeta.season;
const cutoff = data.currentGradeMeta.completedThrough;
const gl = read('scripts/data/live/gleague-progress.json');
assert.equal(gl.completedThrough, cutoff);
const archive = read('scripts/data/long-island-comparison-stints.json');
assert.equal(old, archive.season);
const model = read('scripts/data/gleague-rotation/model.json');
const logs = JSON.parse(gunzipSync(fs.readFileSync('scripts/data/gleague-rotation/RegularSeason-2025-26.json.gz')));
const games = teamGames(logs, '2026-06-30').filter(g => g.team === archive.teamId);
const last = games.at(-1);
assert.ok(last.day > model.trainThrough);
const past = games.filter(g => g.day < last.day);
const replayIds = [...new Set(past.slice(-5).flatMap(g => [...g.lines.keys()]))].sort();
const replay = planRoster(past, replayIds, model);
assert.equal(Math.round([...replay.values()].reduce((a,b)=>a+b,0)*10),2400);
const metrics = Object.fromEntries(Object.entries(data.metricDefinitions).filter(([key])=>!['grade','rateGrade','reliabilityWeight'].includes(key)));
const forecasts = {};
for (const [league, lines] of Object.entries(data.savedForecastReview.leagues)) forecasts[league] = new Map(lines.map(r => [String(r.playerId), r.projection]));
const teamKeys = {NBA:'BKN', GLEAGUE:'LIN'};
const rows = [];
const round = value => Math.round(value*10)/10;
const teamLine = (gp, totals) => ({
  gp, mpg:totals.min/gp,
  ...Object.fromEntries(['pts','reb','ast','stl','blk','tov','fg3m'].map(k=>[k,Number.isFinite(totals[k]) ? totals[k]/gp : null]))
});
function score(p,g,league,year) {
  const historic = year===old;
  return {
    grade:g?.grade??null, rate:g?.rateGrade??null, magnitude:g?.magnitudeGrade??null,
    raw:g?.gradeRaw, shrunk:g?.gradeShrunk, magnitudeRaw:g?.magnitudeRaw,
    weight:historic?p.reliabilityWeight:g?.reliability, K:historic?data.gradeModel.shrinkage[league].K:g?.K,
    components:g?.components??{}, custom:Object.fromEntries(Object.keys(metrics).map(k=>[k,g?.custom?.[k]??null])),
    coverage:historic?p.gradeCoverage:g?.coverage?.pct
  };
}
function rotation(p,league,year,phase,listed) {
  if(year===old && league==='GLEAGUE'){
    const id=String(p.playerId);
    if(!replay.has(id)) return {reason:'Outside the five-game replay pool.'};
    const played=past.map(g=>g.lines.get(id)).filter(Boolean);
    const mpg=played.reduce((s,r)=>s+r.minutes,0)/played.length;
    return {score:round(replay.get(id)-mpg),baseline:mpg,planned:replay.get(id),basis:'Final regular-season game replay',date:last.day};
  }
  const historic=year===old, t=historic?p.tulipBeta:p.tulipRotation;
  if(!historic&&!listed) return {reason:'No current Nets roster allocation.'};
  if(historic && (t?.baselineTeam!=='BKN'||p.currentTeam!=='BKN'))return {reason:'No Brooklyn allocation with a Brooklyn workload baseline.'};
  if(!historic && league==='GLEAGUE' && t?.phase && t.phase!==phase)return {reason:'The current rotation plan covers a different competition.'};
  if(!Number.isFinite(t?.tulip)||t.abstain)return {reason:String(t?.reason||'Insufficient role or roster evidence.').replaceAll('_',' ')};
  return {score:t.tulip,baseline:t.currentMpg,planned:t.recommendedMpg,support:t.inputSupport||t.confidence,
    date:t.gameDate||t.asOf,basis:historic?'Historical workload · current roster':'Current rotation'};
}
function ledger(grade, league, phase) {
  const raw = grade?.stats||{};
  const keys = data.currentStatColumns[league+':'+phase];
  if(Array.isArray(raw)) assert.equal(raw.length,keys.length);
  const entries = Array.isArray(raw)?raw.map((v,i)=>[keys[i],v]):Object.entries(raw);
  return Object.fromEntries(entries.filter(([,v])=>Number.isFinite(v)));
}
function add(p,league,year,phase,line,listed,grade,seasonMpg,seasonGp) {
  if(!line&&!listed)return;
  const scores=score(p,grade,league,year);
  const rotationPlan=rotation(p,league,year,phase,listed);
  if(Number.isFinite(scores.grade)){
    const mapped=Math.min(1,Math.max(0,(scores.shrunk-30)/50))*9.9999;
    assert.ok(Math.abs(mapped-scores.grade)<0.001, 'Grade mapping: '+p.name);
  }
  if(Number.isFinite(rotationPlan.score))assert.ok(Math.abs(rotationPlan.planned-rotationPlan.baseline-rotationPlan.score)<0.16, 'TULIP arithmetic: '+p.name);
  rows.push({id:String(p.playerId),name:p.name,position:p.position||'—',team:teamKeys[league],year,phase,listed,
    line,seasonMpg,seasonGp,scores,rotation:rotationPlan,sourceStats:ledger(grade,league,phase),
    height:p.height,age:year===old?p.seasonAge:grade?.age,
    availability:year===current?(p.reportedAvailability||[]).filter(a=>a.team==='BKN'):[],
    transactions:year===current?(p.recentNbaTransactions||[]).filter(a=>a.teamId===1610612751):[], forecast:year===current?forecasts[league].get(String(p.playerId)):null,
    news:year===current?(p.recentNews||[]).slice(0,3).map(n=>({headline:n.headline,url:n.url,date:n.published})):[]});
}
for(const [league,team] of Object.entries(teamKeys)){
  for(const p of data.leagues[league]){
    const stint=p.teams.find(t=>t.team===team);
    if(stint?.gp>0)add(p,league,old,league==='NBA'?'Regular Season':'Showcase + Regular Season',stint,false,p,p.mpg,p.gp);
    if(league==='NBA'){
      const actual=p.seasonActual, local=actual?.byTeam?.BKN, listed=p.currentRoster&&p.currentTeam==='BKN';
      const totals=local?.gp===actual?.gp?actual?.totals:local?.totals;
      add(p,league,current,'Regular Season',local?.gp?teamLine(local.gp,totals):null,!!listed,p.currentGrades?.['Regular Season'],actual?.perGame?.mpg,actual?.gp);
    }
  }
}
for(const phase of gl.phases){
  const name=phase.apiSeasonType;
  const scoped=longIslandCurrentStints({phases:[phase]},data.leagues.GLEAGUE);
  for(const p of data.leagues.GLEAGUE){
    const a=p.gLeagueSeasonActual?.phases?.[name], t=scoped[String(p.nbaPersonId??p.playerId)];
    const total=t&&Object.fromEntries(Object.entries(t).map(([k,v])=>[k.toLowerCase(),v]));
    add(p,'GLEAGUE',current,name,t?teamLine(t.games[name],total):null,p.currentGLeagueRosterTeam==='LIN',p.currentGrades?.[name],a?.perGame?.mpg,a?.gp);
  }
  assert.equal(rows.filter(r=>r.year===current&&r.team==='LIN'&&r.phase===name&&r.line).length,Object.keys(scoped).length);
}
assert.equal(new Set(rows.map(r=>[r.year,r.team,r.phase,r.id].join('/'))).size,rows.length);
assert.deepEqual(new Set(rows.filter(r=>r.team==='LIN'&&r.year===old).map(r=>r.id)),new Set(Object.keys(archive.players)));
// Recompute the magnitude scale using the whole league/phase prior, before narrowing to Nets rows.
for (const [league,team] of Object.entries(teamKeys)) {
  const pool=data.leagues[league];
  for (const phase of new Set(rows.filter(r=>r.team===team&&r.year===current).map(r=>r.phase))) {
    let minutes=0, weighted=0;
    for(const p of pool) {
      const g=p.currentGrades?.[phase];
      const a=league==='NBA'?p.seasonActual:p.gLeagueSeasonActual?.phases?.[phase];
      if(!Number.isFinite(g?.magnitudeRaw)||!(a?.totals?.min>0))continue;
      weighted+=g.magnitudeRaw*a.totals.min;
      minutes+=a.totals.min;
    }
    for(const r of rows.filter(r=>r.team===team&&r.year===current&&r.phase===phase))checkMagnitude(r,weighted/minutes);
  }
  for(const r of rows.filter(r=>r.team===team&&r.year===old))checkMagnitude(r,data.gradeModel.shrinkage[league].magnitudeModel.prior);
}
function checkMagnitude(r,prior) {
  const s=r.scores;
  if(!Number.isFinite(s.magnitude))return;
  // Published percent reliability is rounded to one decimal. Use the original minutes for this check.
  const p=data.leagues[r.team==='BKN'?'NBA':'GLEAGUE'].find(p=>String(p.playerId)===r.id);
  const minutes=r.year===old?p.minutes:(r.team==='BKN'?p.seasonActual:p.gLeagueSeasonActual.phases[r.phase]).totals.min;
  const adjusted=(minutes*s.magnitudeRaw+s.K*prior)/(minutes+s.K);
  const {lo,hi}=data.gradeModel.magnitudeAnchors;
  const reconstructed=9.9999*Math.min(1,Math.max(0,(adjusted-lo)/(hi-lo)));
  assert.ok(Math.abs(reconstructed-s.magnitude)<0.005,'Magnitude mapping: '+r.name);
  s.magnitudePrior=prior;
  s.magnitudeAdjusted=adjusted;
}
addWorksheets(data,rows,gl);
const fieldNames={};
for(const [key,v] of Object.entries(data.fieldCatalog)){
  const [lg,field]=key.split(':'); const k=field?.replace(/^stats\./,'');
  if(k)fieldNames[teamKeys[lg]+':'+k]=v.label;
}
const output={fieldNames,old,current,cutoff,published:status.publishedAt,retained:data.dailyRefresh.retainedSources.map(r=>r.source),
  phase:data.gLeagueRotationMeta.phase,methods:data.gradeModel.dependencyTree,metrics,coefficients:model.coefficients,replayDate:last.day,
  forecastDate:data.savedForecastReview.publishedAt, rows};
const nba=read('scripts/data/live/season-progress.json');
startLedger(output,gl,nba);
combinedGrades(output,gl,read('scripts/data/live/current-grade-inputs.json'),
  read('scripts/data/live/current-specialist-inputs.json'),data.leagues.GLEAGUE);
output.releaseHash=status.dataSha256;
output.releaseCommit=process.env.GITHUB_SHA;
if(process.env.GITHUB_ACTIONS==='true'||process.env.NETS_UPDATE_FINALS==='1'){
  const [previous,{changes,errors}]=await Promise.all([publishedFeed(),updateFinals(output)]);
  console.log('Postgame additions',changes);
  for(const error of errors)console.warn('Team game awaiting verification:',error);
  restore(previous);
  assertNoRollback(previous,output);
}
console.log('Published Nets coverage:',output.teamCompletedThrough,
  output.appearances[keyFor(output,'LIN',combined)].length,'distinct LIN games');
await splitSeason(output,gl);
fs.writeFileSync(process.argv[2]||'public/nets-data.json',JSON.stringify(output));
for(const key of new Set(output.rows.map(r=>[r.year,r.team,r.phase].join('/')))){
  const cohort=output.rows.filter(r=>[r.year,r.team,r.phase].join('/')===key);
  console.log(key,cohort.length,'players,',cohort.filter(r=>r.line).length,'with team appearances');
}
