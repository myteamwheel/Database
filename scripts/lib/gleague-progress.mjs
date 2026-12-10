const COUNTS={pts:'PTS',oreb:'OREB',dreb:'DREB',reb:'REB',ast:'AST',stl:'STL',blk:'BLK',tov:'TOV',fgm:'FGM',fga:'FGA',fg3m:'FG3M',fg3a:'FG3A',ftm:'FTM',fta:'FTA'};
function rows(payload,required){const t=payload?.resultSets?.[0];if(!t||!Array.isArray(t.headers)||!Array.isArray(t.rowSet)||required.some(k=>!t.headers.includes(k)))throw Error('Invalid G League final-game schema');return t.rowSet.map(r=>{if(r.length!==t.headers.length)throw Error('Invalid G League game row');return Object.fromEntries(t.headers.map((k,i)=>[k,r[i]]));});}
export function reconcileGLeagueLogs(phase,cutoff){
 if(!phase.gameLog&&!phase.teamGameLog)return null;
 for(const p of [phase.gameLog,phase.teamGameLog])if(p?.parameters?.Season!=='2026-27'||String(p.parameters.LeagueID)!=='20'||p.parameters.SeasonType!==phase.apiSeasonType||p.parameters.DateTo!==phase.stats.parameters.DateTo)throw Error('G League game-log scope/window mismatch');
 const teams=rows(phase.teamGameLog,['TEAM_ID','GAME_ID','GAME_DATE','WL','PTS']),games=new Map(),totals=new Map(),seen=new Set(),points=new Map(),counts=new Map();
 for(const t of teams){const key=t.GAME_ID+':'+t.TEAM_ID;if(!['W','L'].includes(t.WL)||String(t.GAME_DATE).slice(0,10)>cutoff||games.has(key))throw Error('Incomplete/duplicate G League final team game');games.set(key,t);}
 for(const r of rows(phase.gameLog,['PLAYER_ID','TEAM_ID','GAME_ID','GAME_DATE','WL',...Object.values(COUNTS)])){
  const key=r.GAME_ID+':'+r.PLAYER_ID,team=r.GAME_ID+':'+r.TEAM_ID;if(!Number.isSafeInteger(r.PLAYER_ID)||seen.has(key)||!games.has(team)||r.WL!==games.get(team).WL||String(r.GAME_DATE).slice(0,10)>cutoff)throw Error('Invalid/duplicate G League final player game');seen.add(key);
  if(Object.values(COUNTS).some(k=>!Number.isSafeInteger(r[k])||r[k]<0))throw Error('Invalid G League game counts');
  const sum=totals.get(r.PLAYER_ID)||{GP:0,games:[],...Object.fromEntries(Object.values(COUNTS).map(k=>[k,0]))};sum.GP++;sum.games.push(r);for(const k of Object.values(COUNTS))sum[k]+=r[k];totals.set(r.PLAYER_ID,sum);points.set(team,(points.get(team)||0)+r.PTS);counts.set(team,(counts.get(team)||0)+1);
 }
 for(const [key,t]of games)if(points.get(key)!==t.PTS||counts.get(key)<5||counts.get(key)>20)throw Error('Incomplete G League final player/team points for '+key+': expected '+t.PTS+', player sum '+(points.get(key)??0)+', player rows '+(counts.get(key)??0));
 return totals;
}

// Identify games absent from the dashboard by matching every player's appearance
// deficit. Shooting revisions must not change which complete games are included.
function dashboardGameGaps(dashboard, logged, teamLog, unresolved = new Set()){
 const gaps=new Map();
 if(!logged)return gaps;
 const finalMinutes=new Map(rows(teamLog,['TEAM_ID','GAME_ID','MIN']).map(t=>[t.GAME_ID+':'+t.TEAM_ID,t.MIN]));
 const deficits=new Map(),byGame=new Map();
 for(const id of dashboard.keys())if(!logged.has(id))throw Error('G League dashboard contains a player absent from the final game logs: '+id);
 for(const [id,record] of logged){
  const deficit=record.GP-(dashboard.get(id)?.gp??0);
  if(deficit<0)throw Error('G League dashboard exceeds logged appearances: '+id);
  deficits.set(id,deficit);
  for(const game of record.games){
   if(!byGame.has(game.GAME_ID))byGame.set(game.GAME_ID,[]);
   byGame.get(game.GAME_ID).push(game);
  }
 }
 for(const [id,games] of byGame){
  if(!games.every(game=>deficits.get(game.PLAYER_ID)>0))continue;
  const teams=Map.groupBy(games,g=>g.TEAM_ID);
  if(teams.size!==2)throw Error('G League dashboard gap is not a whole final game: '+id);
  const teamTotals=[...teams.keys()].map(team=>finalMinutes.get(id+':'+team));
  if(!Number.isInteger(teamTotals[0])||teamTotals[0]<240||teamTotals[0]!==teamTotals[1])throw Error('Invalid final team minutes for '+id);
  const teamMinutes=teamTotals[0];
  for(const group of teams.values()){
   if(group.some(g=>!Number.isInteger(g.MIN)||g.MIN<0||g.MIN>Math.ceil(teamMinutes/5)))throw Error('Invalid G League rounded player minutes for '+id);
   const minutes=group.reduce((total,g)=>total+g.MIN,0);
   if(Math.abs(minutes-teamMinutes)>(group.length+1)/2)throw Error('G League rounded minutes do not reconcile to the final team total: '+id);
  }
  for(const game of games){
   if(!gaps.has(game.PLAYER_ID))gaps.set(game.PLAYER_ID,[]);
   gaps.get(game.PLAYER_ID).push(game);
  }
 }
 for(const [id,count] of deficits){
  if((gaps.get(id)?.length??0)!==count)unresolved.add(id);
 }
 return gaps;
}

export function incompleteDashboardPlayers(phase, logged) {
  const table = phase.stats.resultSets[0], id = table.headers.indexOf('PLAYER_ID'), gp = table.headers.indexOf('GP');
  const dashboard = new Map(table.rowSet.map(row => [row[id], { gp: row[gp] }]));
  const unresolved = new Set();
  dashboardGameGaps(dashboard, logged, phase.teamGameLog, unresolved);
  return unresolved;
}

export function parseGLeagueProgress(snapshot){
  if(snapshot?.version!==1||snapshot.season!=='2026-27'||!Number.isFinite(Date.parse(snapshot.fetchedAt))||!Array.isArray(snapshot.phases)||snapshot.phases.length!==2)throw new Error('Invalid G League progress snapshot');
  const phases={};
  for(const phase of snapshot.phases){
    if(!['Regular Season','Showcase'].includes(phase.apiSeasonType)||phases[phase.apiSeasonType])throw new Error('Invalid/duplicate G League competition phase');
    if(phase.stats?.parameters&&(phase.stats.parameters.Season!==snapshot.season||String(phase.stats.parameters.LeagueID)!=='20'||phase.stats.parameters.SeasonType!==phase.apiSeasonType||phase.stats.parameters.PerMode!=='Totals'))throw new Error('G League phase source scope mismatch');
    const table=phase.stats?.resultSets?.find(t=>t.name==='LeagueDashPlayerStats')||phase.stats?.resultSets?.[0];
    if(!Array.isArray(table?.headers)||!Array.isArray(table?.rowSet)||new Set(table.headers).size!==table.headers.length||['PLAYER_ID','GP','MIN',...Object.values(COUNTS)].some(k=>!table.headers.includes(k)))throw new Error('Invalid G League current-stat schema');
    const ix=Object.fromEntries(table.headers.map((k,i)=>[k,i])),players={},reconciled=reconcileGLeagueLogs(phase,snapshot.completedThrough),corrections=[];
    const revised=new Set((phase.stats.exposureCorrections??[]).map(c=>c.playerId));
    const dashboard=new Map();
    for(const row of table.rowSet){
      const id=row[ix.PLAYER_ID],gp=row[ix.GP],min=row[ix.MIN];
      if(row.length!==table.headers.length||!Number.isSafeInteger(id)||id<=0||dashboard.has(id)||!Number.isSafeInteger(gp)||gp<=0||!Number.isFinite(min)||min<0)throw new Error('Invalid G League current-stat identity/exposure');
      dashboard.set(id,{row,gp,min});
    }
    const unresolved = new Set();
    const gaps=dashboardGameGaps(dashboard,reconciled,phase.teamGameLog,unresolved);
    const verified = new Map();
    for (const entry of phase.verifiedBoxMinutes ?? []) {
      const { playerId, games } = entry, log = reconciled?.get(playerId);
      const removed = entry.excluded ?? [];
      const verifiedRemoval = removed.length > 0 && removed.every(gameId =>
        !log?.games.some(r => r.GAME_ID === gameId) && phase.teamGameLog.resultSets[0].rowSet.some(r => r.includes(gameId)));
      if ((!unresolved.has(playerId) && !verifiedRemoval) || verified.has(playerId) || games.length !== log?.GP
        || new Set(games.map(g => g.gameId)).size !== games.length
        || !games.every(g => Number.isSafeInteger(g.seconds) && g.seconds > 0 && log.games.some(r => r.GAME_ID === g.gameId))) {
        throw Error('Invalid verified G League box minutes for ' + playerId);
      }
      verified.set(playerId, games.reduce((seconds, game) => seconds + game.seconds, 0) / 60);
    }
    for (const id of unresolved) if (!verified.has(id)) throw Error('G League dashboard gap is not a whole final game for player '+id);
    for(const id of reconciled?.keys()??dashboard.keys()){
      const original=dashboard.get(id),row=original?.row??[];
      const missing=gaps.get(id)??[],log=reconciled?.get(id);
      const gp=log?.GP??original.gp;
      const min=verified.get(id) ?? ((original?.min??0)+missing.reduce((total,game)=>total+game.MIN,0));
      if(missing.length || verified.has(id))corrections.push({playerId:id,field:'GP',dashboard:original?.gp??0,gameLog:gp});
      const totals=Object.fromEntries(Object.entries(COUNTS).map(([k,c])=>{if(log&&log[c]!==row[ix[c]])corrections.push({playerId:id,field:c,dashboard:row[ix[c]]??null,gameLog:log[c]});return [k,log?log[c]:row[ix[c]]];}));
      if(Object.values(totals).some(v=>!Number.isSafeInteger(v)||v<0)||totals.fgm>totals.fga||totals.fg3m>totals.fg3a||totals.ftm>totals.fta||totals.fg3a>totals.fga||totals.fg3m>totals.fgm||totals.reb!==totals.oreb+totals.dreb)throw new Error('Invalid G League current count accounting');
      const freeThrowPoints=totals.pts-2*totals.fgm-totals.fg3m;
      // A made G League free throw can be worth 1, 2 or 3 points. Never apply NBA's
      // one-point-per-make identity or fabricate a free-throw-trip conversion.
      if(freeThrowPoints<totals.ftm||freeThrowPoints>3*totals.ftm)throw new Error('Invalid G League free-throw scoring');
      players[id]={gp,...((revised.has(id)||verified.has(id))?{revisedDashboardExposure:true}:{}),...(missing.length&&!verified.has(id)?{roundedMinutesGame:missing[0].GAME_ID}:{}),totals:{min,...totals,freeThrowPoints},perGame:{mpg:min/gp,...Object.fromEntries(Object.entries(totals).map(([k,v])=>[k,v/gp]))}};
    }
    phases[phase.apiSeasonType]={label:phase.apiSeasonType==='Showcase'?'Tip-Off Tournament / Showcase':'Regular season',status:Object.keys(players).length?'results-available':'no-published-player-results',source:phase.source,gameLogSource:phase.gameLogSource||null,sourceCorrections:corrections,roundedMinutesGames:[...new Set([...gaps.values()].flatMap(list=>list.map(g=>g.GAME_ID)))],players};
  }
  return {season:snapshot.season,asOf:snapshot.fetchedAt,completedThrough:snapshot.completedThrough||null,phases,note:'Competition phases remain separate; zero source rows mean no published results, not measured zero performance. G League free-throw points are derived from official scoring totals and can differ from free throws made.'};
}
