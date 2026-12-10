import assert from 'node:assert/strict';
import {normalizeFulksDashboard,reconcileDashboardSegments} from '../scripts/lib/dashboard-segments.mjs';
const headers=['PLAYER_ID','PLAYER_NAME','TEAM_ID','TEAM_ABBREVIATION','AGE','GP','MIN','PTS','FGM','FGA','FG_PCT','USG_PCT','GP_RANK'];
const body={parameters:{LeagueID:'20',PerMode:'Totals'},resultSets:[{headers,rowSet:[[7,'Player',9,'AUS',23,2,43.4,14,6,12,.5,.20,1],[7,'Player',9,'AUS',23,1,32.46,8,3,4,.75,.30,2]]}]};
const expected=new Map([[7,{GP:3}]]),merged=reconcileDashboardSegments(body,expected),row=Object.fromEntries(headers.map((h,i)=>[h,merged.resultSets[0].rowSet[0][i]]));
assert.equal(merged.resultSets[0].rowSet.length,1);assert.equal(row.GP,3);assert.equal(row.PTS,22);
assert.equal(row.MIN,75.86);assert.equal(row.FG_PCT,9/16);assert.equal(row.USG_PCT,null);assert.equal(row.GP_RANK,null);
assert.equal(body.resultSets[0].rowSet.length,2,'raw source is preserved');
assert.equal(merged.segmentCorrections[0].sourceRows,2);
assert.equal(reconcileDashboardSegments(merged,expected),merged,'normalization is idempotent');
assert.throws(()=>reconcileDashboardSegments(body,new Map([[7,{GP:2}]])),/exposure/);
const changed=structuredClone(body);changed.resultSets[0].rowSet[1][2]=10;
assert.throws(()=>reconcileDashboardSegments(changed,expected),/identity/);
assert.throws(()=>reconcileDashboardSegments({...body,parameters:{LeagueID:'20',PerMode:'PerGame'}},expected),/verify/);
const nba=structuredClone(body);nba.parameters.LeagueID='00';
assert.equal(reconcileDashboardSegments(nba,expected).resultSets[0].rowSet[0][headers.indexOf('GP')],3);
console.log('Dashboard segments: verified exposure, rates, overlap rejection, identity boundaries, source preservation and idempotence passed.');

const splitFulks = {
 parameters: {LeagueID:'20',Season:'2026-27',SeasonType:'Showcase',MeasureType:'Base',PerMode:'Totals'},
 resultSets: [{headers,rowSet:[
  [1643787,'Themus Fulks',1612709928,'CCG',25,2,26.415,2,1,4,.25,.2,1],
  [196700275,'Themus Fulks',1612709928,'CCG',31,1,11.465,2,1,1,1,.25,2],
 ]}],
};
const fulksGames = new Map([[1643787,{GP:3,games:[{GAME_ID:'2052600094',TEAM_ID:1612709928,PLAYER_NAME:'Themus Fulks',MIN:11,PTS:2}]}]]);
const identified = normalizeFulksDashboard(splitFulks,fulksGames);
const fulks = reconcileDashboardSegments(identified,fulksGames).resultSets[0].rowSet;
assert.deepEqual(fulks,[[1643787,'Themus Fulks',1612709928,'CCG',25,3,26.415+11.465,4,2,5,.4,null,null]]);
assert.equal(splitFulks.resultSets[0].rowSet[1][0],196700275);
assert.throws(()=>normalizeFulksDashboard(splitFulks,new Map()),/Cannot verify/);
assert.equal(normalizeFulksDashboard(splitFulks,new Map([[196700275,{GP:1}]])),splitFulks);

const roundedAdvanced = structuredClone(splitFulks);
roundedAdvanced.parameters.MeasureType = 'Advanced';
roundedAdvanced.resultSets[0].rowSet[1][headers.indexOf('MIN')] = 11.5;
assert.equal(normalizeFulksDashboard(roundedAdvanced,fulksGames).resultSets[0].rowSet[1][0],1643787);
