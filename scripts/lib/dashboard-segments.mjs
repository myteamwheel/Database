// Some official league dashboards split one person's totals into multiple
// same-team rows. Only combine them when completed-game exposure reconciles.
const additive=new Set('GP G W L MIN POSS FGM FGA FG3M FG3A FTM FTA OREB DREB REB AST TOV STL BLK BLKA PF PFD PTS PLUS_MINUS DD2 TD3 NBA_FANTASY_PTS WNBA_FANTASY_PTS'.split(' '));
const identity=new Set('PLAYER_ID PLAYER_NAME NICKNAME TEAM_ID TEAM_ABBREVIATION TEAM_COUNT AGE'.split(' '));
export function dashboardAppearances(payload){
 const table=payload?.resultSets?.[0];
 const id=table?.headers?.indexOf('PLAYER_ID'),gp=table?.headers?.indexOf('GP');
 if(!(id>=0&&gp>=0)||!Array.isArray(table.rowSet))throw Error('Missing dashboard appearance columns');
 return new Map(table.rowSet.map(row=>[row[id],{GP:row[gp]}]));
}
export function reconcileDashboardSegments(payload,logged){
 const table=payload?.resultSets?.[0],ix=Object.fromEntries((table?.headers||[]).map((k,i)=>[k,i]));
 if(!table?.rowSet||ix.PLAYER_ID==null)return payload;
 const groups=new Map();for(const row of table.rowSet){const id=row[ix.PLAYER_ID];groups.set(id,[...(groups.get(id)||[]),row]);}
 if([...groups.values()].every(rows=>rows.length===1))return payload;
 if(payload.parameters?.PerMode!=='Totals'||!['00','20'].includes(String(payload.parameters?.LeagueID))||!logged)throw Error('Cannot verify split dashboard rows');
 const corrections=[];
 const rows=[...groups].map(([id,parts])=>{
  if(parts.length===1)return parts[0];
  const first=parts[0],expected=logged.get(id)?.GP;
  if(parts.some(r=>r.length!==table.headers.length||!Number.isSafeInteger(r[ix.GP])||r[ix.GP]<=0)||!Number.isSafeInteger(expected)||parts.reduce((sum,r)=>sum+r[ix.GP],0)!==expected)throw Error('Split dashboard exposure does not match completed games: '+id);
  const teams=new Set(parts.map(r=>r[ix.TEAM_ID]));
  if(teams.size>1){
   const games=logged.get(id)?.games??[];
   const counts=new Map();
   for(const g of games)counts.set(g.TEAM_ID,(counts.get(g.TEAM_ID)??0)+1);
   for(const team of teams){
    const teamRows=parts.filter(r=>r[ix.TEAM_ID]===team);
    if(counts.get(team)!==teamRows.reduce((n,r)=>n+r[ix.GP],0))throw Error('Split dashboard identity/team exposure mismatch: '+id);
   }
  }
  for(const key of ['PLAYER_NAME','AGE',...(teams.size===1?['TEAM_ABBREVIATION']:[])])if(ix[key]!=null&&parts.some(r=>r[ix[key]]!==first[ix[key]]))throw Error('Split dashboard identity/team mismatch: '+id);
  const merged=table.headers.map((key,i)=>identity.has(key)?first[i]:additive.has(key)&&parts.every(r=>Number.isFinite(r[i]))?parts.reduce((sum,r)=>sum+r[i],0):null);
  if(teams.size>1){
   merged[ix.TEAM_ID]=0;
   if(ix.TEAM_ABBREVIATION!=null)merged[ix.TEAM_ABBREVIATION]='TOT';
   if(ix.TEAM_COUNT!=null)merged[ix.TEAM_COUNT]=teams.size;
  }
  // Rates and ranks cannot be summed or simply averaged. Recompute only those
  // with published count denominators; leave unsupported advanced rates missing.
  for(const [rate,numerator,denominator] of [['FG_PCT','FGM','FGA'],['FG3_PCT','FG3M','FG3A'],['FT_PCT','FTM','FTA'],['W_PCT','W','GP']]){
   if(ix[rate]!=null&&ix[numerator]!=null&&ix[denominator]!=null)merged[ix[rate]]=merged[ix[denominator]]>0?merged[ix[numerator]]/merged[ix[denominator]]:null;
  }
  corrections.push({playerId:id,sourceRows:parts.length,games:expected,reason:'Player team segments reconciled to completed-game appearances; unsupported rates omitted'});
  return merged;
 });
 return {...payload,resultSets:[{...table,rowSet:rows},...payload.resultSets.slice(1)],segmentCorrections:corrections};
}

// The 2026-11-22 final box identifies Capital City's one split appearance as
// 1643787; the season dashboard may still keep that game under 196700275.
// https://gleague.nba.com/game/ccg-vs-mne-2052600094
export function normalizeFulksDashboard(payload, logged) {
 const { parameters, resultSets } = payload;
 if (String(parameters?.LeagueID) !== '20' || parameters.Season !== '2026-27' || parameters.SeasonType !== 'Showcase') return payload;
 const table = resultSets[0], ix = Object.fromEntries(table.headers.map((key, i) => [key, i]));
 const canonical = 1643787, alias = 196700275, capitalCity = 1612709928;
 const aliasRows = table.rowSet.filter(row => row[ix.PLAYER_ID] === alias);
 if (!aliasRows.length || logged.has(alias)) return payload;
 const knownGames = logged.get(canonical)?.games ?? [];
 const verifiedGame = knownGames.find(game => game.GAME_ID === '2052600094' && game.TEAM_ID === capitalCity
   && game.PLAYER_NAME === 'Themus Fulks' && game.MIN === 11 && game.PTS === 2);
 const [older] = aliasRows;
 const minuteTolerance = parameters.MeasureType === 'Base' ? 0.02 : 0.05;
 if (!verifiedGame || aliasRows.length !== 1 || older[ix.PLAYER_NAME] !== 'Themus Fulks'
   || older[ix.TEAM_ID] !== capitalCity || older[ix.GP] !== 1 || !Number.isFinite(older[ix.MIN]) || Math.abs(older[ix.MIN] - (11 + 28 / 60)) > minuteTolerance
   || (parameters.MeasureType === 'Base' && older[ix.PTS] !== verifiedGame.PTS)) {
  throw Error('Cannot verify the split G League identity for Themus Fulks');
 }
 const main = table.rowSet.find(row => row[ix.PLAYER_ID] === canonical);
 if (main && main[ix.PLAYER_NAME] !== 'Themus Fulks') throw Error('Unexpected canonical identity for Themus Fulks');
 const corrected = older.slice();
 corrected[ix.PLAYER_ID] = canonical;
 if (ix.AGE != null) corrected[ix.AGE] = main?.[ix.AGE] ?? null;
 return {...payload,resultSets:[{...table,rowSet:table.rowSet.map(row=>row===older?corrected:row)},...resultSets.slice(1)],
  verifiedIdentityCorrection:{sourceId:alias,canonicalId:canonical,gameId:verifiedGame.GAME_ID}};
}
