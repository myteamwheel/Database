const $ = id => document.getElementById(id);
const esc = value => String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num = (v,n=1) => Number.isFinite(v)?v.toFixed(n):'—';
const signed = v => Number.isFinite(v)?(v>0?'+':'')+num(v):'—';
const label = key => key.replace(/([a-z])([A-Z])/g,'$1 $2').replace(/36/g,' / 36').replace(/^./,c=>c.toUpperCase());
const phaseName = p => p==='Showcase'?'Tip-Off Tournament / Showcase':p;
const teamName = t => t==='BKN'?'Brooklyn Nets':'Long Island Nets';
const date = iso => iso ? iso.slice(0,10) : '—';
const metrics = {selfCreatedPts36:'Self-created points / 36',situationalPts36:'Situational scoring / 36',possessionSwing36:'Possession swing / 36',defensiveSwing36:'Defensive swing / 36',whistleDiff36:'Fouls drawn minus committed / 36',disruptionPerFoul:'Disruptions per foul',creationLoad36:'Creation load / 36',paintPts36:'Paint points / 36',efficiencyOverExpected:'Efficiency over expected',impactOverExpected:'Impact over expected',shotLocationValue:'Shot location value',versatilityIndex:'Versatility',twoWayIndex:'Two-way index',selfSufficiencyIndex:'Self-sufficiency',defensiveDisruptionIndex:'Defensive disruption'};
const extraFormula = {
 shotLocationValue:'100 × (paint + three-point + free-throw scoring shares) / (those three shares + midrange two-point share).',
 versatilityIndex:'Fifth root of the product of five stabilized percentiles: points/36, rebounds/36, assists/36, steals + blocks/36, and true shooting. Each percentile has a floor of 0.5.',
 selfSufficiencyIndex:'Square root of (percentile of unassisted field-goal share × percentile of usage), with each percentile floored at 0.5.',
 defensiveDisruptionIndex:'Average of available percentiles for steals + blocks/36, defensive rebound rate, inverse defensive rating and defensive win shares/36.',
 twoWayIndex:'Half the mean of the available offensive percentiles plus half the mean of the available defensive percentiles. Each side needs at least one input.'
};
const state={team:'BKN',year:null,phase:null,view:'board',sort:'grade',dir:-1,search:''};
let data;
const scoreField = (r,key) => key==='name'?r.name:key==='pos'?r.position:key==='plan'?r.rotation.planned:key==='baseline'?r.rotation.baseline:key==='tulip'?r.rotation.score:key==='support'?r.rotation.support:key==='role'?r.rotation.basis:r.scores[key]??r.line?.[key];
const shownRows = () => data.rows.filter(r=>r.team===state.team&&r.year===state.year&&r.phase===state.phase);
const phaseList = () => [...new Set(data.rows.filter(r=>r.team===state.team&&r.year===state.year).map(r=>r.phase))];
function sync(){
  const phases=phaseList();
  if(!phases.includes(state.phase))state.phase=phases.includes(data.phase)?data.phase:phases[0];
  $('phase').innerHTML=phases.map(p=>`<option value="${esc(p)}">${esc(phaseName(p))}</option>`).join('');
  $('phase').value=state.phase;
  $('phaseLabel').hidden=phases.length<2;
  $('year').value=state.year;
  document.querySelectorAll('[data-team],[data-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.team===state.team||b.dataset.view===state.view)));
  $('title').textContent=teamName(state.team);
}
const colNames={name:'Player',pos:'Pos',gp:'GP',mpg:'MPG',grade:'Grade',magnitude:'Magnitude',rate:'Per-36 grade',tulip:'TULIP Δ',pts:'PTS',reb:'REB',ast:'AST',plan:'Planned MPG',baseline:'Baseline MPG',support:'Support',role:'Model'};
function formValue(r,key){
  if(key==='name')return `<button class="player-link" data-player="${esc(r.id)}">${esc(r.name)}</button>`;
  const v=scoreField(r,key);
  if(key==='tulip')return signed(v);
  if(['pos','support','role'].includes(key))return esc(v??'—');
  return num(v,key==='gp'?0:['grade','magnitude','rate'].includes(key)?2:1);
}
function table(){
  const cols=state.view==='rotation'?['name','pos','baseline','plan','tulip','support','role']:['name','pos','gp','mpg','grade','magnitude','rate','tulip','pts','reb','ast'];
  const rows=shownRows().filter(r=>r.name.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().includes(state.search.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase()));
  rows.sort((a,b)=>{
    const x=scoreField(a,state.sort),y=scoreField(b,state.sort);
    if(x==null||y==null)return (x==null)-(y==null)||a.name.localeCompare(b.name);
    return state.dir*(typeof x==='number'?x-y:String(x).localeCompare(String(y)))||a.name.localeCompare(b.name);
  });
  $('table').innerHTML=`<table><thead><tr>${cols.map(k=>`<th scope="col" aria-sort="${k!==state.sort?'none':state.dir===1?'ascending':'descending'}"><button class="sort" data-key="${k}">${colNames[k]}${k===state.sort?(state.dir===1?' ↑':' ↓'):''}</button></th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${cols.map(k=>`<td class="${k==='grade'?'grade':''}">${formValue(r,k)}</td>`).join('')}</tr>`).join('')||`<tr><td colspan="${cols.length}">No matching players.</td></tr>`}</tbody></table>`;
}
function box(title,text){return `<div class="detailbox"><h3>${title}</h3>${text}</div>`;}
function guide(){
 const weights=Object.entries(data.methods).map(([name,c])=>`<dt>${label(name)} · ${Math.round(c.weight*100)}%</dt><dd>${c.ingredients.map(i=>`${esc(i.id)} ${Math.round(i.shareOfComponent*100)}%${i.invert?' (lower is better)':''}`).join(' · ')}. Minimum ${c.minCoverage} inputs.</dd>`).join('');
 return `<h2>Model guide</h2><p class="note">Grades describe production. Rotation TULIP estimates a change in minutes per game. Players are benchmarked within their league and competition.</p>
 <details class="guide" open><summary>Grade and per-36 grade</summary><p>Rank each ingredient against the season cohort, reversing the direction where lower is better. Combine the percentiles with the weights below. Missing ingredients redistribute their weight within the component. A component below its minimum drops out and the other components share its weight.</p><dl>${weights}</dl>
 <p>Multiply the raw composite by the player’s evidence weight and blend the rest with the minutes-weighted cohort average. K is 0.8 times the cohort’s median minutes, rounded. Per-36 grade repeats the calculation using per-36 production for volume inputs.</p><p class="formula">w = minutes / (minutes + K)<br>adjusted = w × raw + (1 − w) × cohort average<br>grade = 9.9999 × clamp((adjusted − 30) / 50, 0, 1)</p></details>
 <details class="guide"><summary>Magnitude grade</summary><p>A percentile tells you who ranks higher. Magnitude measures how far each ingredient sits from the middle. Clip each input to its cohort’s 1st and 99th percentiles, subtract the median, and divide by 1.4826 times the median absolute deviation. Use the same component weights and minutes adjustment, with the magnitude cohort’s own average.</p><p class="formula">magnitude = 9.9999 × clamp((adjusted robust score + 2.2) / 4.6, 0, 1)</p></details>
 <details class="guide"><summary>Rotation TULIP and historical baselines</summary><p class="formula">TULIP = planned MPG − baseline MPG</p><p>Brooklyn’s current model starts from projected workload and observed team role, incorporates the historical value signal, then budgets 48 minutes per position and up to 40 per player. Dated availability can remove an unavailable player from the plan.</p>
 <p>Long Island’s model estimates a minutes target from the last game, the last five team games, season workload, appearance frequency and production. Production equals points + rebounds + assists + steals + blocks − turnovers − missed field goals. A missed team game contributes zero to the five-game average. Targets are allocated proportionally to 240 minutes in tenths with a 40-minute cap.</p>
 <p class="formula">Long Island target = ${num(data.coefficients[0],3)} + ${num(data.coefficients[1],3)} × last minutes + ${num(data.coefficients[2],3)} × five-game MPG + ${num(data.coefficients[3],3)} × appearance MPG + ${num(data.coefficients[4],3)} × five-game appearance fraction + (${num(data.coefficients[5],4)}) × five-game production</p>
 <p>Brooklyn’s historical number uses the published beta allocation for players with a Brooklyn workload baseline and a current Brooklyn roster slot. It adjusts minutes using team-relative, minutes-adjusted BPM, evidence for a larger role and roster balancing. Long Island’s historical number is a replay for ${esc(data.replayDate)} using only earlier regular-season games. Its candidate pool is everyone appearing in the previous five team games. The model was trained through February 28, 2026. The replay can differ from the roster actually available on game day.</p></details>
 <details class="guide"><summary>Custom advanced metrics · ${Object.keys(data.metrics).length}</summary><p>For reliability-adjusted metrics, clip values at the cohort’s 1st and 99th percentiles and blend each with the minutes-weighted clipped mean using the same minutes weight. A per-36 rate equals the total divided by minutes and multiplied by 36.</p><dl>${Object.entries(data.metrics).map(([k,v])=>`<dt>${esc(metrics[k]||label(k))}</dt><dd>${esc(v)} ${esc(extraFormula[k]||'')}</dd>`).join('')}</dl></details>
 <details class="guide"><summary>Team scope and updates</summary><p>Box scores use games played for the selected Nets team. Model grades and custom metrics use the player’s whole league season or selected phase, including other clubs. Brooklyn’s archive covers the regular season. Long Island’s archived grades combine Showcase and regular season. Current roster listings include players awaiting their first appearance. A dash means unavailable. Each successful database publication rebuilds this page’s data from the same verified snapshot.</p></details>`;
}
function render(){
 sync();
 if(state.view==='methods'){ $('view').innerHTML=guide();return; }
 const rows=shownRows(),games=rows.filter(r=>r.line?.gp>0).length,graded=rows.filter(r=>Number.isFinite(r.scores.grade)).length;
 const summary=[[rows.length,'Players in view'],[games,'With team appearances'],[graded,'With a league grade'],[rows.filter(r=>Number.isFinite(r.rotation.score)).length,'With a TULIP score']];
 $('view').innerHTML=`<div class="summary">${summary.map(([v,k])=>`<div><b>${v}</b><span>${k}</span></div>`).join('')}</div><div class="toolbar"><h2>${state.view==='rotation'?'Minutes allocation':'Player board'}</h2><input id="search" type="search" aria-label="Search players" placeholder="Find a player" value="${esc(state.search)}"></div><p class="note">${state.view==='rotation'?(state.year===data.old?(state.team==='LIN'?'Historical replay before the final regular-season game.':'2025–26 workload baseline with current-roster beta allocations.'):'Planned minutes and the difference from observed minutes per appearance.'):'Box scores cover the team stint. Grades use the full league season or competition. Select a player for the calculation and development history.'}</p><div id="table" class="table-wrap" tabindex="0" aria-label="Scrollable player table"></div>`;
 table();$('search').oninput=e=>{state.search=e.target.value;table();};
}
function supplemental(r){
 const stats=Object.entries(r.sourceStats||{});
 return `<details class="guide"><summary>League-season source ledger · ${stats.length} fields</summary><p>Published dashboard values for this season and competition, in the original units. Only fields with a numeric value appear.</p><input id="fieldSearch" type="search" aria-label="Find a source statistic" placeholder="Find a statistic"><div id="ledgerRows" class="ledger"></div></details>
 ${r.year===data.current?box('Dated roster context',r.availability.map(a=>`<p>${esc(a.gameDate)} · ${esc(a.matchup)} · ${esc(a.status)} · ${esc(a.reason)}</p>`).join('')+r.transactions.map(a=>`<p>${esc(a.date)} · ${esc(a.description)}</p>`).join('')||'<p>No matched Brooklyn injury report or transaction in the current snapshot.</p>'):''}`;
}
function fillLedger(r,query=''){
 const text=query.toLowerCase();
 const stats=Object.entries(r.sourceStats).map(([k,v])=>[data.fieldNames[r.team+':'+k]||k.replaceAll('_',' '),v]).filter(([k])=>k.toLowerCase().includes(text));
 $('ledgerRows').innerHTML=stats.map(([k,v])=>`<div><span>${esc(k)}</span><b>${esc(Number(v.toFixed(4)))}</b></div>`).join('')||'<p>No matching source statistics.</p>';
}
function report(r){
 const g=r.scores,t=r.rotation;
 const card=(v,k)=>`<div><strong>${v}</strong><span>${k}</span></div>`;
 const history=data.rows.filter(v=>v.id===r.id&&(v.line||v===r));
 const other=history.map(v=>`<tr><td>${v.team} · ${esc(v.year)}</td><td>${esc(phaseName(v.phase))}</td><td>${num(v.line?.gp,0)}</td><td>${num(v.line?.mpg)}</td><td>${num(v.scores.grade,2)}</td></tr>`).join('');
 const components=Object.entries(g.components).map(([k,v])=>`<div class="component"><span>${label(k)}</span><meter min="0" max="100" value="${Number(v)||0}"></meter><b>${num(v)}</b></div>`).join('');
 $('report').innerHTML=`<p class="eyebrow">${esc(r.team)} · ${esc(r.year)} · ${esc(r.position)}</p><h2>${esc(r.name)}</h2><p class="note">${esc(phaseName(r.phase))} · ${r.year===data.old?'Historical team appearance':r.listed?'Listed on current team roster':'Earlier team stint'}${r.line?` · ${r.line.gp} team appearances`:''}</p>
 <div class="metrics">${card(num(g.grade,2),'Grade')}${card(num(g.magnitude,2),'Magnitude')}${card(num(g.rate,2),'Per-36 grade')}${card(signed(t.score),'TULIP Δ MPG')}</div>
 ${box('Grade breakdown',components+`<p class="note">League-season appearances: ${num(r.seasonGp,0)} · Evidence weight: ${num(g.weight)}% · Ingredient coverage: ${num(g.coverage,0)}%</p>`+(Number.isFinite(g.grade)?`<p class="formula">Raw composite ${num(g.raw,3)} → minutes-adjusted ${num(g.shrunk,3)} (K = ${num(g.K,0)}) → grade ${num(g.grade,4)}.<br>Raw magnitude composite: ${num(g.magnitudeRaw,3)} → minutes-adjusted ${num(g.magnitudeAdjusted,3)} (cohort mean ${num(g.magnitudePrior,3)}) → magnitude grade ${num(g.magnitude,4)}.</p>`:'<p>No eligible grade in this selection.</p>'))}
 ${box('Rotation decision',Number.isFinite(t.score)?`<p>${esc(t.basis)}${t.date?' · '+esc(date(t.date)):''}.</p><p class="formula">${num(t.planned)} planned − ${num(t.baseline)} baseline ≈ ${signed(t.score)} MPG</p>${t.support?`<p>Input support: ${esc(t.support)}</p>`:''}`:`<p>${esc(t.reason)}</p>`)}
 ${box('Organization history',`<div class="table-wrap"><table><thead><tr><th>Team / year</th><th>Competition</th><th>GP</th><th>MPG</th><th>Grade</th></tr></thead><tbody>${other}</tbody></table></div>`)}
 <details class="guide"><summary>Custom advanced metrics</summary><dl>${Object.entries(g.custom).map(([k,v])=>`<dt>${esc(metrics[k]||label(k))} · ${num(v,2)}</dt><dd>${esc(data.metrics[k])} ${esc(extraFormula[k]||'')}</dd>`).join('')}</dl></details>
 ${supplemental(r)}
 ${r.forecast?`<details class="guide"><summary>Saved preseason forecast</summary><p>${num(r.forecast.mpg)} MPG · ${num(r.forecast.pts)} PTS · ${num(r.forecast.reb)} REB · ${num(r.forecast.ast)} AST per game. Forecast archive: ${esc(date(data.forecastDate))}.</p></details>`:''}
 ${r.news.length?`<details class="guide"><summary>Recent player news</summary>${r.news.filter(n=>/^https:\/\//.test(n.url)).map(n=>`<p><a href="${esc(n.url)}">${esc(n.headline)}</a> · ${esc(date(n.date))}</p>`).join('')}</details>`:''}`;
 const panel=$('ledgerRows').closest('details');
 panel.ontoggle=()=>{if(panel.open)fillLedger(r,$('fieldSearch').value);};
 $('fieldSearch').oninput=e=>fillLedger(r,e.target.value);
 $('player').showModal();
}
document.addEventListener('click',e=>{
 const b=e.target.closest('button');if(!b||!data)return;
 if(b.dataset.player){const r=shownRows().find(p=>p.id===b.dataset.player);if(r)report(r);return;}
 if(b.dataset.key){const k=b.dataset.key;state.dir=state.sort===k?-state.dir:['name','pos','role','support'].includes(k)?1:-1;state.sort=k;table();return;}
 if(b.dataset.team){state.team=b.dataset.team;state.phase=null;state.search='';render();}
 if(b.dataset.view){state.view=b.dataset.view;state.sort=state.view==='rotation'?'tulip':'grade';state.dir=-1;render();}
});
$('year').onchange=e=>{state.year=e.target.value;state.phase=null;render();};
$('phase').onchange=e=>{state.phase=e.target.value;render();};
try{
 const response=await fetch('public/nets-data.json',{cache:'no-cache'});if(!response.ok)throw Error('HTTP '+response.status);
 data=await response.json();state.year=data.current;
 $('year').innerHTML=[data.current,data.old].map(y=>`<option>${esc(y)}</option>`).join('');
 $('fresh').innerHTML=`Completed games through <b>${esc(data.cutoff)}</b><br>Source checked ${esc(date(data.published))}${data.retained.length?'<br>Prior snapshot retained: '+esc(data.retained.map(s=>s.replace(/^fetch-/, '')).join(', ')):''}`;
 render();
}catch(error){$('fresh').textContent='Data unavailable';$('view').innerHTML='<p>The verified Nets data could not be loaded. <a href="nets.html">Reload the page</a>.</p>';console.error(error);}
