// Haalt de gegevens op via de eigen worker (/api/...), die ze met jouw token bij Strava opvraagt.
// Levert dezelfde datasets als de Claude-versie: acts, bikes, perf, zones, profiel, best, plus power (voor TSS).
(() => {
  const SINCE = '2025-01-01';
  const CACHE_KEY = 'sf_acts_v2', CACHE_MIN = 10;           // activiteitenlijst 10 minuten op het toestel bewaren
  const BEST_KEY = 'sf_best_v1', STREAMS_PER_VISIT = 24;     // vermogensrecords stap voor stap opbouwen
  const year = new Date().getFullYear(), BEST_FROM = (year - 2) + '-01-01';

  class AuthError extends Error {}

  async function get(path, params = {}) {
    const res = await fetch('/api/' + path + '?' + new URLSearchParams(params), {credentials: 'same-origin'});
    if (res.status === 401) throw new AuthError('Niet ingelogd');
    if (res.status === 429) throw new Error('Strava-limiet bereikt. Probeer het over een kwartier opnieuw.');
    if (!res.ok) throw new Error('Strava gaf foutcode ' + res.status);
    return res.json();
  }

  function fromCache() {
    try {
      const c = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
      if (c && Date.now() - c.t < CACHE_MIN * 60e3) return c;
    } catch { /* leeg */ }
    return null;
  }

  // Eén keer per bezoek: profiel (FTP, fietsen) en alle activiteiten sinds BEST_FROM.
  const base = (async () => {
    const cached = fromCache();
    if (cached) return cached;
    const athlete = await get('athlete');
    const after = Math.floor(Date.parse(BEST_FROM + 'T00:00:00Z') / 1000);
    const list = []; let truncated = false;
    for (let page = 1; page <= 15; page++) {
      const batch = await get('athlete/activities', {after, per_page: 200, page});
      list.push(...batch);
      if (batch.length < 200) break;
      if (page === 15) truncated = true;
    }
    const acts = list.map(a => ({
      id: String(a.id), naam: a.name, sport: a.sport_type, datum: String(a.start_date_local).slice(0, 10),
      km: (a.distance || 0) / 1000, hm: a.total_elevation_gain || 0, seconden: a.moving_time || 0,
      effort: a.suffer_score == null ? null : Number(a.suffer_score),
      gear: a.gear_id || null, device_watts: !!a.device_watts,
      watt: a.average_watts || null, np: a.weighted_average_watts || null,
      hartslag: a.has_heartrate && a.average_heartrate ? a.average_heartrate : null,
    }));
    const out = {t: Date.now(), truncated, acts,
      ftp: athlete.ftp == null ? null : athlete.ftp,
      gewicht: athlete.weight == null ? null : +athlete.weight,
      bikes: (athlete.bikes || []).map(b => ({id: b.id, naam: b.name}))};
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(out)); } catch { /* vol */ }
    return out;
  })();

  base.then(b => setStatus(b.t), e => {
    if (e instanceof AuthError) showLogin();
    else setStatusText('Kon Strava niet bereiken: ' + e.message);
  });

  const ride = a => /Ride$/.test(a.sport);
  const recent = b => b.acts.filter(a => a.datum >= SINCE);

  dash.source('acts', async () => {
    const b = await base;
    return {rows: recent(b).map(({id, naam, sport, datum, km, hm, seconden, effort}) => ({id, naam, sport, datum, km, hm, seconden, effort})), truncated: b.truncated};
  });

  dash.source('bikes', async () => {
    const b = await base, names = new Map(b.bikes.map(x => [x.id, x.naam]));
    return recent(b).filter(a => names.has(a.gear)).map(a => ({id: a.id, fiets: names.get(a.gear)}));
  });

  dash.source('zones', async () => [{ftp: (await base).ftp}]);

  // Gewicht uit je Strava-profiel, voor watt per kilo en de klimvoorspelling.
  dash.source('profiel', async () => [{gewicht: (await base).gewicht || null}]);

  // De 40 nieuwste ritten: gemiddeld vermogen (alleen vermogensmeter) en hartslag.
  dash.source('perf', async () => {
    const rides = recent(await base).filter(ride).sort((a, b) => b.datum.localeCompare(a.datum)).slice(0, 40);
    return rides.map(a => {
      const watt = a.device_watts && a.watt ? Math.round(a.watt) : null;
      const hartslag = a.hartslag ? Math.round(a.hartslag) : null;
      return {id: a.id, datum: a.datum, naam: a.naam, watt, hartslag, per_slag: watt && hartslag ? +(watt / hartslag).toFixed(2) : null};
    }).sort((a, b) => a.datum.localeCompare(b.datum));
  });

  // Alle ritten met vermogensmeter: gewogen gemiddeld vermogen voor de TSS-schatting.
  dash.source('power', async () =>
    recent(await base).filter(a => ride(a) && a.device_watts && (a.np || a.watt)).map(a => ({id: a.id, np: a.np || a.watt})));

  // Beste vermogen per jaar voor 1, 5, 20 en 60 minuten, berekend uit de vermogensdata per rit.
  // Per bezoek worden hoogstens STREAMS_PER_VISIT nieuwe ritten opgehaald (Strava-limiet);
  // de uitkomst per rit (alleen vier getallen) blijft op het toestel bewaard.
  const DUR = [['GreatestPower1min', 60], ['GreatestPower5min', 300], ['GreatestPower20min', 1200], ['GreatestPower1hr', 3600]];
  dash.source('best', async () => {
    const b = await base;
    let cache = {};
    try { cache = JSON.parse(localStorage.getItem(BEST_KEY) || '{}'); } catch { /* leeg */ }
    const rides = b.acts.filter(a => (a.sport === 'Ride' || a.sport === 'GravelRide') && a.device_watts && a.datum >= BEST_FROM)
      .sort((x, y) => y.datum.localeCompare(x.datum));
    // Om en om per jaar, zodat elk jaar snel een eerste waarde heeft.
    const open = new Map(); rides.filter(a => !cache[a.id]).forEach(a => { const y = a.datum.slice(0, 4); open.set(y, [...(open.get(y) || []), a]); });
    const todo = [];
    while (todo.length < STREAMS_PER_VISIT && [...open.values()].some(l => l.length)) for (const l of open.values()) if (l.length && todo.length < STREAMS_PER_VISIT) todo.push(l.shift());
    for (let i = 0; i < todo.length; i += 3) {
      await Promise.all(todo.slice(i, i + 3).map(async a => {
        try {
          const s = await get('activities/' + a.id + '/streams', {keys: 'time,watts', key_by_type: true});
          cache[a.id] = s.watts && s.time ? DUR.map(([, sec]) => bestAvg(s.time.data, s.watts.data, sec)) : [null, null, null, null];
        } catch (e) { if (e instanceof AuthError) throw e; }
      }));
    }
    try { localStorage.setItem(BEST_KEY, JSON.stringify(cache)); } catch { /* vol */ }
    const done = rides.filter(a => cache[a.id]).length;
    window.sfBestStatus = {done, total: rides.length, todo: done < rides.length};
    const best = new Map();
    rides.filter(a => cache[a.id]).forEach(a => DUR.forEach(([type], k) => {
      const v = cache[a.id][k]; if (v == null) return;
      const key = a.sport + '|' + type + '|' + a.datum.slice(0, 4);
      if (!best.has(key) || best.get(key) < v) best.set(key, v);
    }));
    return [...best].map(([k, watt]) => { const [sport, type, jaar] = k.split('|'); return {sport, type, jaar: +jaar, watt}; });
  });

  // Hoogste gemiddelde over `sec` seconden. Gaten tot 5 s tellen mee met het vorige vermogen, langere pauzes als 0 W.
  function bestAvg(time, watts, sec) {
    const n = time.length; if (!n || time[n - 1] < sec) return null;
    const per = new Float64Array(time[n - 1] + 1);
    for (let i = 0; i < n; i++) {
      const end = i + 1 < n ? time[i + 1] : time[i] + 1, w = watts[i] || 0;
      for (let t = time[i]; t < end && t < per.length; t++) per[t] = t - time[i] < 5 ? w : 0;
    }
    let sum = 0, best = 0;
    for (let t = 0; t < per.length; t++) { sum += per[t]; if (t >= sec) sum -= per[t - sec]; if (t >= sec - 1 && sum > best) best = sum; }
    return Math.round(best / sec);
  }

  // ---------- balk bovenaan en inlogscherm ----------
  function setStatusText(t) { const el = document.getElementById('sf-status'); if (el) el.textContent = t; }
  function setStatus(t) {
    const time = new Date(t).toLocaleTimeString('nl-NL', {hour: '2-digit', minute: '2-digit'});
    setStatusText('Gegevens van Strava, opgehaald om ' + time);
  }
  function showLogin() {
    document.body.dataset.auth = 'uit';
    const login = document.getElementById('sf-login'); if (login) login.hidden = false;
    const fout = new URLSearchParams(location.search).get('fout');
    const msg = {rechten: 'Geef bij het inloggen toestemming voor al je activiteiten en je profiel; zonder die rechten werkt het dashboard niet.', geweigerd: 'Inloggen is geannuleerd.'}[fout];
    const el = document.getElementById('sf-login-error'); if (el && msg) { el.textContent = msg; el.hidden = false; }
  }
  document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('sf-refresh')?.addEventListener('click', () => { localStorage.removeItem(CACHE_KEY); location.reload(); });
    document.getElementById('sf-logout')?.addEventListener('click', () => { localStorage.removeItem(CACHE_KEY); localStorage.removeItem(BEST_KEY); });
  });
  window.sfBestAvg = bestAvg; // voor tests
})();
