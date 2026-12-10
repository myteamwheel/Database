import { readFile, appendFile } from 'node:fs/promises';
import { completedDay, easternDate, gLeagueTeamLogUrls, needsGLeagueFinals, scheduleUrls } from './lib/completed-window.mjs';
import { fetchJson } from './lib/refresh.mjs';

const snapshot=JSON.parse(await readFile('scripts/data/live/season-progress.json','utf8'));
const source = async url => {
  const response=await fetch(url,{signal:AbortSignal.timeout(12000),headers:{'User-Agent':'Mozilla/5.0'}});
  if(!response.ok)throw Error('HTTP '+response.status+' for '+new URL(url).hostname);
  return response.json();
};
let mode='refresh';
try {
  const schedules=Object.values(scheduleUrls).map(url=>fetchJson(url,{timeoutMs:12000,attempts:1}));
  const [schedule,gLeagueSchedule]=await Promise.all(schedules);
  const window={now:new Date(),schedule,gLeagueSchedule,season:snapshot.season};
  const gameLogs=needsGLeagueFinals(window)
    ? await Promise.all(gLeagueTeamLogUrls(snapshot.sourceUrls.gameLog,easternDate(window.now))
      .map(url=>fetchJson(url,{timeoutMs:12000,attempts:1})))
    : [];
  const next=completedDay({...window,gameLogs});
  if (next<=snapshot.completedThrough) {
    const published=await source('https://myteamwheel.github.io/Database/public/nets-data.json').catch(()=>null);
    mode=published?.cutoff && published.cutoff<snapshot.completedThrough?'pages':'skip';
  }
  console.log('Next complete window:',next,'repository:',snapshot.completedThrough,'action:',mode);
} catch (error) {
  console.log('Schedule check unavailable; use the guarded refresh:',error.message);
}
await appendFile(process.env.GITHUB_OUTPUT,'mode='+mode+'\n');
