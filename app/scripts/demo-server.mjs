// Lokale proefserver met verzonnen gegevens: `npm run demo`, dan http://localhost:8787
// Bedoeld om de opmaak te testen zonder Strava-account. Gebruikt geen geheimen.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {extname, join, normalize} from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT = fileURLToPath(new URL('../public/', import.meta.url));
const PORT = +(process.env.PORT || 8787);
const TYPES = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json'};

let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const acts = [];
for (let d = Date.UTC(2024, 0, 1), id = 1000; d < Date.now(); d += 864e5) {
  const day = new Date(d).getUTCDay();
  if (![0, 2, 4, 6].includes(day) || rnd() < .2) continue;
  const kind = day === 2 ? 'WeightTraining' : day === 6 && rnd() < .4 ? 'GravelRide' : 'Ride';
  const hours = kind === 'WeightTraining' ? .75 : 1 + rnd() * (day === 0 ? 3 : 1.5);
  const watt = 115 + rnd() * 40 + (d - Date.UTC(2024, 0, 1)) / 864e5 / 40;
  const ride = kind !== 'WeightTraining';
  acts.push({
    id: id++, name: ride ? (kind === 'GravelRide' ? 'Gravelrondje' : 'Rit') + ' ' + new Date(d).toISOString().slice(5, 10) : 'Kracht',
    sport_type: kind, start_date_local: new Date(d + 9 * 36e5).toISOString().replace('.000', ''),
    distance: ride ? hours * (24 + rnd() * 6) * 1000 : 0, total_elevation_gain: ride ? hours * (80 + rnd() * 300) : 0,
    moving_time: Math.round(hours * 3600), suffer_score: Math.round(hours * (30 + rnd() * 40)),
    gear_id: ride ? (kind === 'GravelRide' ? 'b2' : 'b1') : null, device_watts: ride, average_watts: ride ? watt : null,
    weighted_average_watts: ride ? watt * 1.08 : null, has_heartrate: true, average_heartrate: 125 + rnd() * 20,
  });
}
acts.reverse();

function api(path, q) {
  if (path === 'athlete') return {id: 1, ftp: 153, weight: 78, bikes: [{id: 'b1', name: 'Filante'}, {id: 'b2', name: 'Rave'}]};
  if (path === 'athlete/activities') {
    const after = +q.get('after') || 0, per = +q.get('per_page') || 30, page = +q.get('page') || 1;
    return acts.filter(a => Date.parse(a.start_date_local) / 1000 > after).slice((page - 1) * per, page * per);
  }
  const m = path.match(/^activities\/(\d+)\/streams$/);
  if (m) {
    const a = acts.find(x => x.id === +m[1]); if (!a) return null;
    const time = [], watts = [];
    for (let t = 0; t < a.moving_time; t += 1) { time.push(t); watts.push(Math.max(0, Math.round(a.average_watts * (0.7 + rnd() * 0.6) + (t % 1800 < 300 ? 60 : 0)))); }
    return {time: {data: time}, watts: {data: watts}};
  }
  return null;
}

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname.startsWith('/api/')) {
    if (process.env.DEMO_LOGGED_OUT) { res.writeHead(401, {'Content-Type': 'application/json'}); return res.end('{"error":"Niet ingelogd"}'); }
    const out = api(url.pathname.slice(5), url.searchParams);
    res.writeHead(out ? 200 : 404, {'Content-Type': 'application/json'});
    return res.end(JSON.stringify(out || {error: 'onbekend'}));
  }
  const file = normalize(join(ROOT, url.pathname === '/' ? 'index.html' : url.pathname));
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  try { const body = await readFile(file); res.writeHead(200, {'Content-Type': TYPES[extname(file)] || 'application/octet-stream'}); res.end(body); }
  catch { res.writeHead(404); res.end('Niet gevonden'); }
}).listen(PORT, () => console.log('Demo op http://localhost:' + PORT));
