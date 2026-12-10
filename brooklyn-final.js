(() => {
  const card = document.getElementById('brooklynFinal');
  if (!card || location.hostname !== 'myteamwheel.github.io') return;

  const score = document.getElementById('brooklynFinalScore');
  const source = document.getElementById('brooklynFinalSource');
  const current = document.querySelector('[data-season-mode="current"]');
  const nba = document.querySelector('[data-league="NBA"]');
  if (!current || !nba) return;

  const dayFormat = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit'
  });
  const labelFormat = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', month: 'short', day: 'numeric'
  });
  const scoreboard = 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard';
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
      if (!['away', 'home'].includes(side.homeAway) || !/^[A-Z]{2,3}$/.test(side.team?.abbreviation)
        || !/^\d{1,3}$/.test(side.score)) return;
      matchup[side.homeAway] = side.team.abbreviation + ' ' + side.score;
    }
    const start = Date.parse(event.date);
    if (matchup.away && matchup.home && Number.isFinite(start)) {
      return {...matchup, id: event.id, start, date: labelFormat.format(start)};
    }
  }

  function scoreboardDay(time) {
    const parts = Object.fromEntries(dayFormat.formatToParts(time).map(({type, value}) => [type, value]));
    return parts.year + parts.month + parts.day;
  }

  async function refresh() {
    render();
    if (!isCurrentNBA() || document.hidden || inFlight || Date.now() - lastRequest < 55_000) return;
    lastRequest = Date.now();
    inFlight = true;
    const from = scoreboardDay(lastRequest - 7 * 86_400_000);
    const to = scoreboardDay(lastRequest);
    const params = new URLSearchParams({ dates: from + '-' + to, limit: '200' });
    try {
      const response = await fetch(scoreboard + '?' + params, {signal: AbortSignal.timeout(10000)});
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
