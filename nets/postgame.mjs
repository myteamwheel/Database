// Postgame publication never runs the forecasting pipeline. Use the last
// signed-off release as the base, and replace just its verified team boxes.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {combined,combineTeam,keyFor,updateFinals} from './finals.mjs';
import {fetchJson} from '../scripts/lib/refresh.mjs';

const url='https://myteamwheel.github.io/Database/public/nets-data.json';
const read=path=>JSON.parse(fs.readFileSync(path));
const flag=key=>process.argv.includes('--'+key);
const out=(k,v)=>fs.appendFileSync(process.env.GITHUB_OUTPUT,k+'='+v+'\n');
const target='nets-update.json';
if (flag('verify')) {
  const payload=read(target),status=read('_site/public/data-status.json');
  assert.equal(payload.releaseHash,status.dataSha256);
  assert.equal(createHash('sha256').update(fs.readFileSync('_site/public/data.json')).digest('hex'),payload.releaseHash);
  assert.equal(payload.published,status.publishedAt);
  const old=JSON.stringify(payload.rows);
  combineTeam(payload);
  assert.equal(JSON.stringify(payload.rows),old,'The combined view must be reproducible');
} else {
  const live=await fetchJson(url+'?check='+Date.now(),{headers:{Accept:'application/json'},attempts:3});
  const key=keyFor(live,'LIN',combined);
  if(!live.releaseCommit || !live.appearances?.[key]){
    console.log('Waiting for the first publication with the game ledger.');
    out('changed','false');
  } else {
    assert.match(live.releaseCommit,/^[a-f0-9]{40}$/);
    const {changes,errors}=await updateFinals(live);
    console.log('Verified additional finals:',changes,'through',live.teamCompletedThrough);
    for(const e of errors)console.warn('Final pending verification:',e);
    if(!changes.length && errors.length)throw Error('Could not verify all team logs. The previous release is intact.');
    if(changes.length && !flag('probe')){
      fs.writeFileSync(target,JSON.stringify(live));
      out('base',live.releaseCommit);
    }
    out('changed',String(changes.length>0));
  }
}
