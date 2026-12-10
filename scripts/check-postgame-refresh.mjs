import { readFile, appendFile } from 'node:fs/promises';
import { completedDay, scheduleUrls } from './lib/completed-window.mjs';

const snapshot=JSON.parse(await readFile('scripts/data/live/season-progress.json','utf8'));
const source = async url => {
  const response=await fetch(url,{signal:AbortSignal.timeout(12000),headers:{'User-Agent':'Mozilla/5.0'}});
  if(!response.ok)throw Error('HTTP '+response.status+' for '+new URL(url).hostname);
  return response.json();
};
let mode='refresh';
try {
  const [schedule,gLeagueSchedule]=await Promise.all([source(scheduleUrls.nba),source(scheduleUrls.gleague)]);
  const next=completedDay({schedule,gLeagueSchedule,season:snapshot.season});
  if (next<=snapshot.completedThrough) {
    const published=await source('https://myteamwheel.github.io/Database/public/nets-data.json').catch(()=>null);
    mode=published?.cutoff && published.cutoff<snapshot.completedThrough?'pages':'skip';
  }
  console.log('Next complete window:',next,'repository:',snapshot.completedThrough,'action:',mode);
} catch (error) {
  console.log('Schedule check unavailable; use the guarded refresh:',error.message);
}
await appendFile(process.env.GITHUB_OUTPUT,'mode='+mode+'\n');
