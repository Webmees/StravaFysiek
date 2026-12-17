"""Maakt app/public/index.html uit dashboard/index.html (de Claude-versie).

Gebruik, vanuit de hoofdmap van de repo:  python3 app/scripts/build-page.py

- haalt de Claude-loaders (dash.loader) weg; de gegevens komen in de app uit public/strava.js
- past een paar teksten en berekeningen aan die in de app anders werken (zie REPLACEMENTS)
- zet er app/page/head.html (inloggen, balk, scripts) en app/page/tail.html omheen

Faalt met een duidelijke melding als een aan te passen stuk niet (precies één keer) wordt gevonden,
zodat je na een wijziging in het dashboard ziet wat hier moet worden bijgewerkt.
"""
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parents[2]
SRC = ROOT / 'dashboard' / 'index.html'
DST = ROOT / 'app' / 'public' / 'index.html'
HEAD = ROOT / 'app' / 'page' / 'head.html'
TAIL = ROOT / 'app' / 'page' / 'tail.html'

REPLACEMENTS = [
    # Claude levert --ap-small zelf; hier verwijzen we naar het thema.
    ("--ap-small:max(13px,var(--ap-small))", "--ap-small:max(13px,var(--cds-font-size-small))"),
    # TSS: gewogen gemiddeld vermogen van alle ritten met vermogensmeter (dataset 'power' uit strava.js).
    ("description: 'TSS per activiteit. Met vermogensmeter: uren x (gemiddeld vermogen / FTP)^2 x 100.",
     "description: 'TSS per activiteit. Met vermogensmeter: uren x (gewogen gemiddeld vermogen / FTP)^2 x 100."),
    ("inputs: ['acts', 'perf', 'zones'], fn: (acts, perf, zones) => {", "inputs: ['acts', 'power', 'zones'], fn: (acts, power, zones) => {"),
    ("const watts = new Map(perf.filter(p => p.watt).map(p => [p.id, p.watt]));", "const watts = new Map(power.filter(p => p.np).map(p => [p.id, p.np]));"),
    ("<p>Bij ritten met een vermogensmeter (de laatste 40 ritten) wordt TSS berekend uit de beweegtijd en het gemiddelde vermogen. Strava geeft geen genormaliseerd vermogen, dus bij ritten met veel wisselingen valt de schatting wat lager uit.</p>",
     "<p>Bij alle ritten met een vermogensmeter wordt TSS berekend uit de beweegtijd en het gewogen gemiddelde vermogen van Strava. Dat is Strava's benadering van genormaliseerd vermogen, dus de schatting volgt wisselende ritten beter dan het gewone gemiddelde.</p>"),
    ("<p>Bij oudere ritten en andere activiteiten", "<p>Bij ritten zonder vermogensmeter en andere activiteiten"),
    # Vermogensrecords: de openbare API heeft geen records, strava.js berekent ze uit streams.
    ('<p class="ap-muted">Records uit Strava per duur. Elke staaf is een jaar; tik op een groep voor de waarden.</p>',
     '<p class="ap-muted">Zelf berekend uit de vermogensdata van je ritten (de openbare Strava-API geeft geen records). Elke staaf is een jaar; tik op een groep voor de waarden. <span data-draw="pw-status"></span></p>'),
    # Klimgrafiek: labels als '2 uur 20 min' passen niet in 64 px marge op een smal scherm.
    ("m.l = 64; m.b = 40; m.r = 16;", "m.l = 88; m.b = 40; m.r = 16;"),
    # Label bij je FTP valt rechts buiten beeld op een smal scherm: dan linksonder de stip zetten (de lijn loopt daar boven).
    (".attr('x', x(ftpRow.watt) + 8).attr('y', y(ftpRow.minuten) - 8)",
     ".attr('x', x(ftpRow.watt) > w / 2 ? x(ftpRow.watt) - 8 : x(ftpRow.watt) + 8).attr('text-anchor', x(ftpRow.watt) > w / 2 ? 'end' : 'start').attr('y', y(ftpRow.minuten) + (x(ftpRow.watt) > w / 2 ? 20 : -8))"),
    ("PW_YEARS = [2024, 2025, 2026];", "PW_YEARS = [new Date().getFullYear() - 2, new Date().getFullYear() - 1, new Date().getFullYear()];"),
    ("const pwColor = yr =>",
     "dash.draw('pw-status', el => { const s = window.sfBestStatus; el.textContent = !s ? '' : s.todo ? 'Verwerkt: ' + s.done + ' van ' + s.total + ' ritten; de rest volgt bij je volgende bezoeken.' : 'Alle ' + s.total + ' ritten met vermogen zijn verwerkt.'; });\nconst pwColor = yr =>"),
]


def main():
    lines = SRC.read_text(encoding='utf-8').split('\n')
    out, skipping = [], False
    for line in lines:
        if line.startswith('<meta name="dash-'):
            continue
        if line.startswith('dash.loader('):
            # een loader kan over meerdere regels lopen: overslaan tot de regel die met '}});' of '})});' eindigt
            skipping = not (line.rstrip().endswith('}});') or line.rstrip().endswith('})});') or line.rstrip().endswith('});'))
            continue
        if skipping:
            if line.startswith('}});') or line.startswith('}})'):
                skipping = False
            continue
        if line.startswith('const ARGS_NOTE'):
            continue
        out.append(line)
    body = '\n'.join(out)
    if 'dash.loader(' in body:
        sys.exit('Er staat nog een dash.loader in de pagina; pas build-page.py aan.')
    for old, new in REPLACEMENTS:
        n = body.count(old)
        if n != 1:
            sys.exit(f'Verwacht precies 1 keer, gevonden {n} keer:\n  {old[:100]}')
        body = body.replace(old, new)
    page = HEAD.read_text(encoding='utf-8') + body.rstrip('\n') + '\n' + TAIL.read_text(encoding='utf-8')
    DST.write_text(page, encoding='utf-8')
    print(f'{DST.relative_to(ROOT)} bijgewerkt ({page.count(chr(10))} regels)')


if __name__ == '__main__':
    main()
