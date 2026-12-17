// Cloudflare Worker voor het dashboard "Op weg naar Alpe d'HuZes".
//
// - /auth/login     stuurt je naar Strava om in te loggen
// - /auth/callback  ruilt de code van Strava om voor tokens (met de geheime sleutel)
// - /auth/logout    wist je sessie
// - /api/...        haalt gegevens uit de Strava-API met jouw token
// - de rest         statische bestanden uit public/
//
// Geheimen (nooit in de repo): STRAVA_CLIENT_ID, STRAVA_CLIENT_SECRET, SESSION_KEY.
// Optioneel: ALLOWED_ATHLETE_ID (alleen dit Strava-account mag inloggen), STRAVA_API_BASE.

const STRAVA_OAUTH = 'https://www.strava.com/oauth';
const DEFAULT_API = 'https://www.strava.com/api/v3';
const SCOPE = 'read,activity:read_all,profile:read_all';
const SESSION_COOKIE = 'sf_session';
const STATE_COOKIE = 'sf_state';
const SESSION_DAYS = 180;

// Alleen deze leesaanroepen worden doorgegeven aan Strava.
const ALLOWED_API = [
  /^athlete$/,
  /^athlete\/activities$/,
  /^activities\/\d+\/streams$/,
];

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (url.pathname === '/auth/login') return login(url, env);
      if (url.pathname === '/auth/callback') return await callback(request, url, env);
      if (url.pathname === '/auth/logout') return logout(url);
      if (url.pathname.startsWith('/api/')) return await api(request, url, env);
    } catch (e) {
      return json({error: 'Er ging iets mis: ' + (e && e.message ? e.message : String(e))}, 500);
    }
    return env.ASSETS.fetch(request);
  },
};

function missingConfig(env) {
  return ['STRAVA_CLIENT_ID', 'STRAVA_CLIENT_SECRET', 'SESSION_KEY'].filter(k => !env[k]);
}

function login(url, env) {
  const missing = missingConfig(env);
  if (missing.length) return text('Nog niet ingesteld in Cloudflare: ' + missing.join(', '), 500);
  const state = randomHex(16);
  const auth = new URL(STRAVA_OAUTH + '/authorize');
  auth.searchParams.set('client_id', env.STRAVA_CLIENT_ID);
  auth.searchParams.set('redirect_uri', url.origin + '/auth/callback');
  auth.searchParams.set('response_type', 'code');
  auth.searchParams.set('approval_prompt', 'auto');
  auth.searchParams.set('scope', SCOPE);
  auth.searchParams.set('state', state);
  return new Response(null, {status: 302, headers: {
    Location: auth.toString(),
    'Set-Cookie': cookie(STATE_COOKIE, state, 600, url),
  }});
}

async function callback(request, url, env) {
  const missing = missingConfig(env);
  if (missing.length) return text('Nog niet ingesteld in Cloudflare: ' + missing.join(', '), 500);
  const state = url.searchParams.get('state');
  if (!state || state !== readCookie(request, STATE_COOKIE)) return text('Inloggen verlopen of ongeldig. Probeer het opnieuw.', 400);
  if (url.searchParams.get('error')) return redirect(url.origin + '/?fout=geweigerd', clearCookie(STATE_COOKIE, url));
  const granted = (url.searchParams.get('scope') || '').split(',');
  if (!granted.includes('activity:read_all') || !granted.includes('profile:read_all')) {
    return redirect(url.origin + '/?fout=rechten', clearCookie(STATE_COOKIE, url));
  }
  const res = await fetch(STRAVA_OAUTH + '/token', {
    method: 'POST',
    headers: {'Content-Type': 'application/x-www-form-urlencoded'},
    body: new URLSearchParams({
      client_id: env.STRAVA_CLIENT_ID,
      client_secret: env.STRAVA_CLIENT_SECRET,
      code: url.searchParams.get('code') || '',
      grant_type: 'authorization_code',
    }),
  });
  if (!res.ok) return text('Strava weigerde de inlog (' + res.status + ').', 502);
  const t = await res.json();
  const athlete = t.athlete && t.athlete.id;
  if (env.ALLOWED_ATHLETE_ID && String(athlete) !== String(env.ALLOWED_ATHLETE_ID)) {
    return text('Dit Strava-account heeft geen toegang tot dit dashboard.', 403);
  }
  const session = {a: t.access_token, r: t.refresh_token, e: t.expires_at, id: athlete};
  const headers = new Headers({Location: url.origin + '/'});
  headers.append('Set-Cookie', cookie(SESSION_COOKIE, await seal(session, env.SESSION_KEY), SESSION_DAYS * 86400, url));
  headers.append('Set-Cookie', clearCookie(STATE_COOKIE, url));
  return new Response(null, {status: 302, headers});
}

function logout(url) {
  return redirect(url.origin + '/', clearCookie(SESSION_COOKIE, url));
}

async function api(request, url, env) {
  if (request.method !== 'GET') return json({error: 'Alleen lezen'}, 405);
  const path = url.pathname.slice('/api/'.length);
  if (!ALLOWED_API.some(r => r.test(path))) return json({error: 'Onbekende aanvraag'}, 404);
  const raw = readCookie(request, SESSION_COOKIE);
  let session = raw && env.SESSION_KEY ? await unseal(raw, env.SESSION_KEY) : null;
  if (!session) return json({error: 'Niet ingelogd'}, 401);

  let setCookie = null;
  if (!session.e || session.e - 300 < Date.now() / 1000) {
    const res = await fetch(STRAVA_OAUTH + '/token', {
      method: 'POST',
      headers: {'Content-Type': 'application/x-www-form-urlencoded'},
      body: new URLSearchParams({
        client_id: env.STRAVA_CLIENT_ID,
        client_secret: env.STRAVA_CLIENT_SECRET,
        grant_type: 'refresh_token',
        refresh_token: session.r,
      }),
    });
    if (!res.ok) return json({error: 'Niet ingelogd'}, 401, {'Set-Cookie': clearCookie(SESSION_COOKIE, url)});
    const t = await res.json();
    session = {...session, a: t.access_token, r: t.refresh_token, e: t.expires_at};
    setCookie = cookie(SESSION_COOKIE, await seal(session, env.SESSION_KEY), SESSION_DAYS * 86400, url);
  }

  const base = (env.STRAVA_API_BASE || DEFAULT_API).replace(/\/$/, '');
  const res = await fetch(base + '/' + path + url.search, {headers: {Authorization: 'Bearer ' + session.a}});
  const headers = {'Cache-Control': 'no-store', 'Content-Type': 'application/json; charset=utf-8'};
  for (const h of ['x-ratelimit-limit', 'x-ratelimit-usage', 'x-readratelimit-limit', 'x-readratelimit-usage']) {
    const v = res.headers.get(h); if (v) headers[h] = v;
  }
  if (setCookie) headers['Set-Cookie'] = setCookie;
  if (res.status === 401) headers['Set-Cookie'] = clearCookie(SESSION_COOKIE, url);
  return new Response(res.body, {status: res.status, headers});
}

// ---------- sessie versleutelen (AES-GCM met SESSION_KEY) ----------

async function key(secret) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  return crypto.subtle.importKey('raw', hash, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
async function seal(obj, secret) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({name: 'AES-GCM', iv}, await key(secret), new TextEncoder().encode(JSON.stringify(obj)));
  return b64(iv) + '.' + b64(new Uint8Array(data));
}
async function unseal(value, secret) {
  try {
    const [iv, data] = value.split('.').map(unb64);
    const plain = await crypto.subtle.decrypt({name: 'AES-GCM', iv}, await key(secret), data);
    return JSON.parse(new TextDecoder().decode(plain));
  } catch { return null; }
}
function b64(bytes) { let s = ''; bytes.forEach(b => { s += String.fromCharCode(b); }); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function unb64(s) { const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(bin, c => c.charCodeAt(0)); }
function randomHex(n) { return [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join(''); }

// ---------- kleine hulpjes ----------

function cookie(name, value, maxAge, url) {
  const secure = url.protocol === 'https:' ? '; Secure' : '';
  return `${name}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${secure}`;
}
function clearCookie(name, url) { return cookie(name, '', 0, url); }
function readCookie(request, name) {
  const m = (request.headers.get('Cookie') || '').match(new RegExp('(?:^|;\\s*)' + name + '=([^;]*)'));
  return m ? m[1] : null;
}
function redirect(location, setCookie) { return new Response(null, {status: 302, headers: {Location: location, 'Set-Cookie': setCookie}}); }
function json(obj, status = 200, extra = {}) { return new Response(JSON.stringify(obj), {status, headers: {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra}}); }
function text(msg, status) { return new Response(msg, {status, headers: {'Content-Type': 'text/plain; charset=utf-8'}}); }
