# Losse app: Op weg naar Alpe d'HuZes

Het dashboard uit `../dashboard/` als zelfstandige website en telefoonapp (PWA), buiten Claude.
Je logt in met Strava; een kleine Cloudflare Worker doet de inlog en haalt je gegevens op.

## Hoe het in elkaar zit

| Pad | Inhoud |
|---|---|
| `src/worker.js` | Strava-inlog (OAuth), versleutelde sessie in een cookie, doorgeven van leesaanvragen aan de Strava-API. |
| `public/index.html` | De dashboardpagina. Wordt gemaakt uit `../dashboard/index.html` met `python3 app/scripts/build-page.py`; niet met de hand aanpassen. |
| `page/head.html`, `page/tail.html` | Wat de app om de dashboardpagina heen zet: inlogscherm, balk bovenaan, scripts. |
| `scripts/build-page.py` | Zet de Claude-pagina om naar de app-pagina. Draai dit na elke wijziging in `dashboard/index.html`. |
| `public/runtime.js` | Vervangt de Claude-runtime (`dash.calc`, `dash.draw`, `dash.data`). |
| `public/strava.js` | Haalt de datasets op (activiteiten, fietsen, FTP, gewicht, vermogen) via `/api/...`. |
| `public/app.css` | Thema: donker met hoog contrast, licht als je telefoon op licht staat. |
| `public/manifest.webmanifest`, `public/sw.js`, `public/icons/` | Installeerbaar als app op je telefoon. |
| `scripts/demo-server.mjs` | Proefserver met verzonnen gegevens (`npm run demo`). |

**Geheimen staan nooit in deze repo.** De Strava Client Secret en de sessiesleutel staan alleen als versleutelde
geheimen in Cloudflare. Je inlog wordt versleuteld (AES-GCM) in een cookie op je eigen toestel bewaard; er is geen database.

Verschillen met de Claude-versie:
- TSS gebruikt nu bij alle ritten met vermogensmeter het *gewogen gemiddelde vermogen* van Strava (benadering van genormaliseerd vermogen).
- "Beste vermogen per jaar" bestaat niet in de openbare Strava-API. De app berekent het zelf uit de vermogensdata van je ritten,
  per bezoek hoogstens 24 ritten (vanwege de Strava-limiet van 100 aanvragen per kwartier). De uitkomst per rit blijft op je toestel bewaard,
  zodat de grafiek na een paar bezoeken compleet is.
- De activiteitenlijst wordt 10 minuten op je toestel bewaard; de knop *Vernieuwen* haalt hem direct opnieuw op.

## Eenmalig instellen

1. **Cloudflare** – maak een gratis account op [dash.cloudflare.com](https://dash.cloudflare.com).
   Ga naar *Workers & Pages* → *Create* → *Import a repository*, koppel GitHub en kies `Webmees/StravaFysiek`.
   Zet bij de build-instellingen **Root directory** op `app` en **Deploy command** op `npx wrangler deploy`.
   Na de eerste deploy krijg je een adres als `https://strava-fysiek.<jouw-naam>.workers.dev`.
2. **Strava** – ga naar [strava.com/settings/api](https://www.strava.com/settings/api) en maak een API-app.
   - *Website*: het adres uit stap 1.
   - *Authorization Callback Domain*: alleen het domein, dus `strava-fysiek.<jouw-naam>.workers.dev` (zonder `https://`).
   - Noteer de **Client ID** en de **Client Secret**.
3. **Geheimen in Cloudflare** – open de worker → *Settings* → *Variables and Secrets* en voeg toe, elk als type *Secret*:
   - `STRAVA_CLIENT_ID` – de Client ID uit stap 2
   - `STRAVA_CLIENT_SECRET` – de Client Secret uit stap 2
   - `SESSION_KEY` – een lange willekeurige tekst (40+ tekens, bijvoorbeeld uit je wachtwoordmanager)
   - `ALLOWED_ATHLETE_ID` (optioneel) – je Strava-sporternummer (het getal in de link van je Strava-profiel); dan kan niemand anders inloggen.
4. **Telefoon** – open het adres in Chrome op je telefoon, log in met Strava en kies in het menu *App installeren* (of *Toevoegen aan startscherm*).

Elke merge naar `main` zet Cloudflare daarna automatisch live.

## Lokaal proberen

```sh
cd app
npm install
npm run demo          # verzonnen gegevens op http://localhost:8787
cp .dev.vars.example .dev.vars   # vul in voor echte Strava-inlog, dan:
npm run dev
```

Strava staat `localhost` altijd toe als callback-domein, dus lokaal inloggen werkt zonder extra instelling.

## Strava-regels

Een Strava-API-app voor één sporter (jijzelf) heeft geen goedkeuring nodig, maar wel een Strava-abonnement.
Op 4 januari 2027 komt er een nieuw basisadres voor de Strava-API; dat kun je zonder codewijziging instellen met de variabele `STRAVA_API_BASE`.
