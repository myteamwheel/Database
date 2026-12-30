import {reconcileDashboardExposure,traditionalBoxUrl,verifyMissingDashboardMinutes} from './lib/gleague-exposure.mjs';
import {normalizeFulksDashboard,reconcileDashboardSegments} from './lib/dashboard-segments.mjs';
import {reconcileSpears} from './lib/gleague-spears.mjs';
import {setTimeout as delay} from 'node:timers/promises';
import fs from 'node:fs';import {parseGLeagueProgress,reconcileGLeagueLogs,incompleteDashboardPlayers} from './lib/gleague-progress.mjs';
import {windowedUrl} from './lib/completed-window.mjs';
import {fetchJson} from './lib/refresh.mjs';
const completedThrough=JSON.parse(fs.readFileSync(new URL('./data/live/season-progress.json',import.meta.url))).completedThrough;
if(!completedThrough)throw Error('Fetch the shared completed-game window before G League statistics');
const phases=[];
const headers={ 'User-Agent':'Mozilla/5.0',Referer:'https://stats.gleague.nba.com/',Origin:'https://stats.gleague.nba.com','x-nba-stats-origin':'stats','x-nba-stats-token':'true' };
const boxes = new Map();
function loadBox(id) {
 if (!boxes.has(id)) boxes.set(id,fetchJson(traditionalBoxUrl(id),{headers}));
 return boxes.get(id);
}
async function fetchReconciledGameLogs(phase) {
 for (let attempt=1; ; attempt++) {
  const [gameLog,teamGameLog]=await Promise.all([fetchJson(phase.gameLogSource),fetchJson(phase.teamGameLogSource)]);
  phase.gameLog=gameLog;
  phase.teamGameLog=teamGameLog;
  try {
   return reconcileGLeagueLogs(phase,completedThrough);
  } catch (error) {
   if (attempt===3) throw error;
   console.warn('G League '+phase.apiSeasonType+' logs disagree; retrying both feeds: '+error.message);
   await delay(15000*attempt);
  }
 }
}
async function fetchPhase(apiSeasonType) {
 const params=new URLSearchParams({College:'',Conference:'',Country:'',DateFrom:'',DateTo:'',Division:'',DraftPick:'',DraftYear:'',GameScope:'',GameSegment:'',Height:'',LastNGames:'0',LeagueID:'20',Location:'',MeasureType:'Base',Month:'0',OpponentTeamID:'0',Outcome:'',PORound:'0',PaceAdjust:'N',PerMode:'Totals',Period:'0',PlayerExperience:'',PlayerPosition:'',PlusMinus:'N',Rank:'N',Season:'2026-27',SeasonSegment:'',SeasonType:apiSeasonType,ShotClockRange:'',StarterBench:'',TeamID:'0',TwoWay:'0',VsConference:'',VsDivision:'',Weight:''});
 const source=windowedUrl('https://stats.gleague.nba.com/stats/leaguedashplayerstats?'+params,completedThrough);
 // Retry transient endpoint failures just like the player and team game logs.
 const stats=await fetchJson(source,{headers});
 const log=new URL(JSON.parse(fs.readFileSync(new URL('./data/live/season-progress.json',import.meta.url))).sourceUrls.gameLog);log.searchParams.set('LeagueID','20');log.searchParams.set('SeasonType',apiSeasonType);
 const gameLogSource=log.href;log.searchParams.set('PlayerOrTeam','T');const teamGameLogSource=log.href;
 const phase={apiSeasonType,source,stats:reconcileSpears(stats),gameLogSource,teamGameLogSource};
 const logged=await fetchReconciledGameLogs(phase);
 phase.stats=reconcileDashboardSegments(normalizeFulksDashboard(phase.stats,logged),logged);
 phase.stats=await reconcileDashboardExposure(phase,logged,loadBox);
 const unresolved = incompleteDashboardPlayers(phase,logged);
 if (unresolved.size) {
  phase.verifiedBoxMinutes = await verifyMissingDashboardMinutes(phase,logged,unresolved,loadBox,
    id=>fetchJson(traditionalBoxUrl(id).replace('traditionalv2','traditionalv3'),{headers}));
  const removed = new Set(phase.verifiedBoxMinutes.flatMap(r=>r.excluded.map(id=>r.playerId+':'+id)));
  const table = phase.gameLog.resultSets[0];
  const player = table.headers.indexOf('PLAYER_ID'), game = table.headers.indexOf('GAME_ID');
  table.rowSet = table.rowSet.filter(row=>!removed.has(row[player]+':'+row[game]));
 }
 return phase;
}
// Dashboard rows and game logs can roll forward at different times. Retrying
// only the logs reuses the stale player list or a stale box from the first try.
for (const type of ['Showcase','Regular Season']) {
 for (let attempt = 1; ; attempt++) {
  try {
   phases.push(await fetchPhase(type));
   break;
  } catch (error) {
   if (attempt >= 3 || !/Split dashboard|absent from the final game logs|DNP evidence|dashboard exceeds|team result disagree|missing G League dashboard minutes/i.test(error.message)) throw error;
   console.warn('Retrying all ' + type + ' sources after mismatch: ' + error.message);
   boxes.clear();
   await delay(15000 * attempt);
  }
 }
}
const snapshot={version:1,season:'2026-27',fetchedAt:new Date().toISOString(),completedThrough,phases},checked=parseGLeagueProgress(snapshot);
const file=new URL('./data/live/gleague-progress.json',import.meta.url),tmp=new URL('./data/live/gleague-progress.json.tmp-'+process.pid,import.meta.url);
if(fs.existsSync(file)){const previous=parseGLeagueProgress(JSON.parse(fs.readFileSync(file)));if(previous.asOf>checked.asOf)throw new Error('G League progress moved backwards');for(const type of Object.keys(previous.phases))if(Object.keys(previous.phases[type].players).length>0&&Object.keys(checked.phases[type].players).length===0)throw new Error('G League published phase unexpectedly empty; retain prior snapshot');}
try{fs.writeFileSync(tmp,JSON.stringify(snapshot)+'\n');fs.renameSync(tmp,file);}finally{if(fs.existsSync(tmp))fs.rmSync(tmp);}
console.log(JSON.stringify(Object.fromEntries(Object.entries(checked.phases).map(([k,v])=>[k,{players:Object.keys(v.players).length,status:v.status}]))));
