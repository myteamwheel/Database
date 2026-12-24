(() => {
  const card = document.getElementById('brooklynFinal');
  if (!card || location.hostname !== 'myteamwheel.github.io') return;

  const score = document.getElementById('brooklynFinalScore');
  const source = document.getElementById('brooklynFinalSource');
  const current = document.querySelector('[data-season-mode="current"]');
  const nba = document.querySelector('[data-league="NBA"]');
  if (!current || !nba) return;

  const labelFormat = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', month: 'short', day: 'numeric'
  });
  const schedule = 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams/bkn/schedule';
  let latest;
  let lastRequest = -Infinity;
  let inFlight = false;
  const isCurrentNBA = () => current.classList.contains('active') && nba.classList.contains('active');

  function render() {
    card.hidden = !isCurrentNBA() || !latest;
    if (card.hidden) return;
    const label = latest.date + ' final · ' + latest.away + ' at ' + latest.home;
    if (score.textContent !== label) score.textContent = label;
    source.href = 'https://www.espn.com/nba/boxscore/_/gameId/' + latest.id;
  }

  function result(event) {
    const [competition] = event.competitions ?? [];
    const status = competition?.status?.type;
    if (status?.name !== 'STATUS_FINAL' || !status.completed || !/^\d+$/.test(event.id)) return;
    const teams = competition.competitors ?? [];
    if (!teams.some(side => side.team?.abbreviation === 'BKN') || teams.length !== 2) return;
    const matchup = {};
    for (const side of teams) {
      const points = side.score?.value;
      if (!['away', 'home'].includes(side.homeAway) || !/^[A-Z]{2,3}$/.test(side.team?.abbreviation)
        || !Number.isSafeInteger(points) || points < 0) return;
      matchup[side.homeAway] = side.team.abbreviation + ' ' + points;
    }
    const start = Date.parse(event.date);
    if (matchup.away && matchup.home && Number.isFinite(start)) {
      return {...matchup, id: event.id, start, date: labelFormat.format(start)};
    }
  }

  async function refresh() {
    render();
    if (!isCurrentNBA() || document.hidden || inFlight || Date.now() - lastRequest < 55_000) return;
    lastRequest = Date.now();
    inFlight = true;
    try {
      const response = await fetch(schedule, {signal: AbortSignal.timeout(10000)});
      if (!response.ok) return;
      const payload = await response.json();
      const candidates = (payload.events ?? []).map(result).filter(Boolean);
      const newest = candidates.sort((a, b) => b.start - a.start)[0];
      if (newest && (!latest || newest.start >= latest.start)) latest = newest;
      render();
    } catch {
      // Keep the most recent verified final when the scoreboard is temporarily unavailable.
    } finally {
      inFlight = false;
    }
  }

  const observer = new MutationObserver(refresh);
  for (const tab of [current, nba]) observer.observe(tab, {attributeFilter: ['class']});
  document.addEventListener('visibilitychange', refresh);
  setInterval(refresh, 60_000);
  refresh();
})();
