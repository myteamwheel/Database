export async function combinedPlayerRows(payload,url,fetchTable,{overall=true,expectedGames}={}){
  const t=payload.resultSets?.[0];
  if(!t?.headers.includes('PLAYER_ID')) return payload;
  const ix=Object.fromEntries(t.headers.map((k,i)=>[k,i])), groups=Map.groupBy(t.rowSet,r=>r[ix.PLAYER_ID]);
  const merged=new Map(),omitted=[];
  for(const [id,parts] of groups){
    if(parts.length===1)continue;
    const games=parts.reduce((n,r)=>n+r[ix.GP],0);
    if(!Number.isSafeInteger(id)||parts.some(r=>r[ix.PLAYER_NAME]!==parts[0][ix.PLAYER_NAME]||!(r[ix.GP]>0)))throw Error('Invalid split player identity: '+id);
    if(overall){
      const u=new URL(url);u.pathname='/stats/playerdashboardbygeneralsplits';u.searchParams.set('PlayerID',String(id));
      const p=await fetchTable(u);
      const params=p?.parameters,table=p?.resultSets?.find(s=>s.name==='OverallPlayerDashboard');
      if(String(params?.PlayerID)===String(id)&&String(params.LeagueID)===u.searchParams.get('LeagueID')&&
        ['Season','SeasonType','DateTo','MeasureType','PerMode'].every(k=>params[k]===u.searchParams.get(k))&&table?.rowSet.length===1){
        const row=Object.fromEntries(table.headers.map((k,i)=>[k,table.rowSet[0][i]]));
        if(row.GP===games && (!expectedGames||expectedGames.get(id)?.GP===games)){
          merged.set(id,t.headers.map((k,i)=>k==='TEAM_ID'?0:k==='TEAM_ABBREVIATION'?'TOT':k==='TEAM_COUNT'?new Set(parts.map(r=>r[ix.TEAM_ID])).size:['PLAYER_ID','PLAYER_NAME','NICKNAME','AGE'].includes(k)?parts[0][i]:row[k]??null));
          continue;
        }
      }
    }
    omitted.push(id);
  }
  if(!merged.size&&!omitted.length)return payload;
  const rowSet=[...groups].flatMap(([id,parts])=>parts.length===1?parts:merged.has(id)?[merged.get(id)]:[]);
  return {...payload,resultSets:[{...t,rowSet},...payload.resultSets.slice(1)],combinedPlayerIds:[...merged.keys()],unavailablePlayerIds:omitted};
}
