# StravaFysiek

Broncode van het trainingsdashboard **Op weg naar Alpe d'HuZes**: een Claude-dashboard dat live uit Strava je voortgang richting Alpe d'HuZes (donderdag 3 juni 2027) laat zien.

## Wat erin staat

| Pad | Inhoud |
|---|---|
| `dashboard/index.html` | De pagina: opmaak, berekeningen en grafieken (d3). |
| `dashboard/datasets/*.json` | De Strava-aanroepen waar de cijfers vandaan komen. |
| `dashboard/meta.json` | Titel en taal van het dashboard. |
| `dashboard-oud/` | Het eerdere dashboard **Mijn trainingsvoortgang**, met dezelfde Strava-gegevens in de oorspronkelijke opmaak met kaarten. Live: https://claude.ai/code/artifact/4bb14588-a8cc-47a2-8df6-9015438f1aa8 |

De datasets bevatten alleen de vraag aan Strava, geen trainingsgegevens. Die worden pas opgehaald als iemand het dashboard opent, met diens eigen Strava-toegang.

## Gegevensbronnen

| Dataset | Strava-functie | Gebruikt voor |
|---|---|---|
| `acts` | `list_activities` | Alle activiteiten sinds 1 januari 2025: uren, kilometers, hoogtemeters, effort |
| `perf` | `list_activities` + `get_activity_performance` | Vermogen en hartslag van de laatste 40 ritten |
| `bikes` | `get_gear` + `search_activities` | Welke rit op welke fiets (Filante, Rave) |
| `best` | `get_athlete_best_efforts` | Beste vermogen per jaar |
| `zones` | `get_athlete_zones` | Huidige FTP |

## Draaien

De pagina is geen losse website: hij gebruikt de runtime van het Claude-dashboardtype (`dash.data`, `dash.calc`, `dash.draw`, `dash.loader`). Hij werkt dus alleen als dashboard-artifact in Claude, met de Strava-connector gekoppeld. Het live dashboard staat op https://claude.ai/artifact/L5r7SQTWfmR3wZCjsKPXUY (alleen zichtbaar voor de eigenaar).
