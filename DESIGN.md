# Lumio Modern Gold Signature

MG-02 adotta la direzione D di MG-01. La fotografia resta il riferimento
visivo. Conservare il marchio originale, i rapporti delle immagini e la
struttura delle pagine. Evitare effetti decorativi e riservare l’oro ad
azioni, collegamenti e stati di interazione.

## Colori e contrasto

La fonte dei token è `apps/web/src/app/globals.css`. Le superfici, dalla
pagina al livello rialzato, sono `--canvas` #141517, `--surface` #25272B e
`--raised` #303238. I rapporti di luminanza sRGB sono calcolati sui colori
opachi. Verificare a parte trasparenze, immagini e stati composti.

| Token         | Valore  | Canvas | Surface | Raised |
| ------------- | ------- | -----: | ------: | -----: |
| `--ink`       | #F4F1EB |  16,21 |   13,27 |  11,37 |
| `--secondary` | #BBBCC2 |   9,64 |    7,90 |   6,76 |
| `--muted`     | #A1A3AB |   7,26 |    5,94 |   5,09 |
| `--accent`    | #FFC857 |  11,88 |    9,72 |   8,33 |
| `--success`   | #83C69B |   9,15 |    7,49 |   6,42 |
| `--error`     | #F0958D |   8,17 |    6,69 |   5,73 |
| `--info`      | #91BCE8 |   9,19 |    7,52 |   6,44 |
| `--control`   | #84868E |   5,03 |    4,12 |   3,53 |

Usare `--line` #414349 per separatori decorativi. Per delimitare campi
usare `--control` (il candidato #777980 scendeva a 2,95 su raised).
Sui pulsanti pieni usare testo canvas anche in hover (#FFD77F) e pressione
(#EBAF3E). Focus visibile di 3 px con offset di 3 px e `--focus`.
Pulsanti disabilitati con opacità 0,65 e campi disabilitati su raised.
Associare gli errori a messaggi testuali. Successo e informazione sono
disponibili per gli stati espliciti, senza riclassificare i badge esistenti.

## Caratteri e ritmo

Manrope per testo (1 rem, 500, interlinea 1,65), navigazione, controlli,
dashboard, sezioni (1,3 rem) e titoli (2–2,65 rem). Il titolo della homepage
usa peso 600 e segue queste regole in ordine di applicazione.

- La base mobile usa `clamp(2rem, 8.5vw, 2.625rem)`.
- Da 768 px si applica `--display-size`, pari a `clamp(2.625rem, 4.35vw, 4.75rem)`.
- Tra 768 e 950 px inclusi prevale la dimensione fissa di 2,375 rem.

Newsreader 450 è riservato al nome del concorso nelle schede pubbliche
(`clamp(1.75rem, 2.52vw, 2.4rem)`) e nel titolo del dettaglio pubblico
(`clamp(2.6rem, 5vw, 5.25rem)`, interlinea 1,04). Nel dettaglio il titolo
dell’edizione usa Manrope a 1,3 rem. Anche l’organizzatore resta in Manrope.

File variabili WOFF2 latini del prototipo D, da Fontsource Variable
(`manrope` e `newsreader`, serie 5), distribuiti localmente via
`next/font/local`. Manrope Project Authors © 2019 e Newsreader Project
Authors © 2020. Conservare le licenze SIL OFL 1.1 in
[manrope.txt](apps/web/src/app/fonts/manrope.txt) e
[newsreader.txt](apps/web/src/app/fonts/newsreader.txt).
Newsreader viene richiesto solo dove utilizzato. Verificare i glifi di
altre lingue prima di estendere il repertorio.

## Comportamento

- Scala `--space-1` … `--space-6` a passi di 4 px. Raggi di 7 px sui
  controlli e 12 px sulle superfici. Migrare le eccezioni per componente.
- Transizioni di 140 ms. Con movimento ridotto disattivare transizioni
  e scorrimento animato.
- Conservare le media query locali a 640, 900 e 1024 px e le eccezioni
  per schermi stretti. Verificare 320, 390, 768, 1024 e 1440 px, nomi
  lunghi, tastiera e ingrandimento prima di cambiare le griglie.
- In presenza di `.jury-area`, `jury/jury.css` ridefinisce i token alla
  radice, inclusi dialogo e controlli. Fondi #181818, #242424 e #323232,
  testo #EEEEEE e focus bianco. Nessun filtro sulle fotografie.
  Nel visualizzatore il riquadro fotografico ha un contorno di focus di
  2 px con offset zero. I pulsanti hanno un offset di −3 px e, quando
  disabilitati, mantengono opacità 1 con testo e icone in `--control` (#888888).

## Migrazione progressiva

Le vecchie radici della palette e il fallback globale Arial sono stati
consolidati. Restano regole stratificate per badge, tooltip, bordi dei
campi e riepiloghi di errore. Verificare la specificità e gli stati
prima di consolidarle durante le successive revisioni dei componenti.
