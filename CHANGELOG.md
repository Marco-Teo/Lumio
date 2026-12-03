# Stato di avanzamento Lumio

## 3 dicembre 2026 — Iscrizione definitiva gratuita, incrementi 1–5

Implementazione verificata localmente e salvata in commit fino a
`5d2fe4ff5c8f72681acad1c8e3b6b7a740d3073d`. Questa voce aggiorna lo stato corrente;
le voci sottostanti conservano integralmente le descrizioni delle fasi precedenti.

- Incremento 1: riepilogo proprietario di prontezza, con validità tecnica distinta
  dall'ammissione amministrativa e content token per rilevare contenuti obsoleti.
- Incremento 2: invio atomico e idempotente, ricevuta persistente, audit e blocco
  delle modifiche a dati, opere e fotografie inviate; profilo globale ancora
  modificabile. Nuove edizioni gratuite con policy esplicita `free-submission-v1`;
  nessuna abilitazione retroattiva delle edizioni storiche.
- Incremento 3A: pannello «Concludi la tua iscrizione», conferma esplicita,
  ricevuta server e contenuti in sola lettura dopo l'invio; gestione errori,
  token obsoleti e modalità storica senza pulsante utilizzabile.
- Incremento 3B: email definitiva tramite outbox transazionale, BullMQ e worker
  esistenti, con payload cifrato, unicità dell'evento logico e retry. Un errore
  SMTP successivo non annulla l'iscrizione. La consegna SMTP esattamente una volta
  non è garantita, anche con deduplicazione applicativa.
- Incremento 4: per nuovi manifest con policy gratuita supportata, un'opera
  tecnicamente pronta e ammessa è selezionabile soltanto con ricevuta della stessa
  iscrizione e organizzazione. Il congelamento ricontrolla il criterio sotto lock;
  validità tecnica, storico senza policy e manifest già congelati sono preservati.
  Nessuna dipendenza dalla consegna email.
- Incremento 5: test browser verticale sulla stessa iscrizione, da login/catalogo
  a compilazione, upload reale, verifica del worker, ammissione dall'interfaccia
  organizzatore, invio, ricevuta e sola lettura dopo ricaricamento. Verificata la
  conferma email in Mailpit isolato e la selezionabilità prima/dopo tramite SQL.
  Il congelamento dopo scadenza è coperto separatamente da SQL e integrazione,
  inclusa la concorrenza: non è attraversato nel test browser verticale.
- Stabilizzato il test del calendario giuria usando un unico `referenceTime`,
  senza tolleranze aggiuntive, attese artificiali o asserzioni indebolite.

Migrazioni incrementali: 24 prontezza; 25 invio/ricevuta e protezioni dei
contenuti; 26 conferma email; 27 RLS restrittiva sull'inserimento outbox;
28 selezionabilità giuria; 29 trigger di immutabilità dei nove campi identificativi
outbox, lasciando operativi stato e metadati di consegna. Nessuna riscrittura
delle migrazioni precedenti o dei dati storici.

Verifiche finali locali consolidate: **257/257 unitari, 181/181 integrazione/RLS
e 31/31 E2E senza esclusioni**, oltre a lint, formattazione, typecheck, build e
`git diff --check`. Email provata con **Mailpit isolato**, non con recapito reale
in produzione. Questo aggiornamento documentale non ripete le suite.

Rimane assente un selettore organizzatore dedicato per abilitare la policy
dall'interfaccia: le nuove bozze gratuite abilitate sono configurate tramite i
percorsi server esistenti. Voti, punteggi, finalizzazione delle valutazioni,
classifiche, premi e pubblicazione dei risultati richiedono ancora sviluppo.
Non è dichiarato completo l'intero concorso né pronto il lancio pubblico.

Stato operativo riferito alla chiusura dell'incremento 5: le migrazioni **26–29
non sono ancora applicate al database ordinario `lumio`**. Nessun accesso al
database in questa sessione documentale. Gli incrementi 1–5 sono salvati localmente;
non è stato eseguito alcun push o deployment di questo lavoro. Su un target
autorizzato l'ordine è migrazioni fino alla 29, aggiornamento completo dei worker,
poi web; vedere [DEPLOYMENT.md](DEPLOYMENT.md). Riferimenti funzionali:
[REGISTRATION-READINESS.md](REGISTRATION-READINESS.md),
[JURY-SUBMISSION.md](JURY-SUBMISSION.md) e [ROADMAP.md](ROADMAP.md).

## Rifiniture UX organizzatore e giuria

Concorsi esistenti prima del modulo di creazione, schede organizzazione
interamente cliccabili e collegamenti alle edizioni nella console già esistente.
Gestione giuria contestualizzata nell'edizione, feedback calendario vicino ai
campi dopo conferma server e protezione dai doppi invii. Inviti con righe separate
e stati tradotti; spaziature dei pulsanti di sicurezza account. Nell'Area giuria
la normale pausa di visibilità è distinta dagli errori di sessione/rete e dagli
stati di preparazione, rilascio o calendario. Nessuna modifica alle autorizzazioni,
al calendario operativo, ai manifest o alle API di business.

## B2.3b — area giuria e consultazione fotografica

Revisione finale: corretta la paginazione al confine dei blocchi API, annullate
le richieste obsolete, limitati i controlli discovery a uno alla volta con timeout,
esplicitata la pulizia del canvas e corretto il fullscreen usando un contenitore
interno al dialog. Gestiti errori fullscreen e perdita della cattura touch.
Aggiunte regressioni con 50, 200 e 500 fotografie, revoca sotto lock e scadenza
del calendario a visualizzatore aperto.

Panoramica delle sezioni assegnate con discovery protetta, disponibilità e fuso.
Griglia paginata, miniature temporanee nel browser e visualizzatore con zoom,
pan, tastiera, touch e fullscreen quando supportato. Rimozione dei blob su
perdita di accesso rilevata o pagina nascosta. Migrazione 21 di sola lettura,
senza nuove tabelle o modifiche a worker, originali, manifest o regole FIAF.
Nessuna votazione, stato osservata o pubblicazione dei risultati.

Questo registro descrive il lavoro fino a F3 locale e gli incrementi FIAF 2027. Le funzionalità future sono indicate separatamente.

## B2.3a — rilascio e consultazione server

Revisione finale: osservazione del fattore MFA prima della verifica e confronto
vincolante alla scrittura; controllo della sessione amministrativa dopo gli hash
prima del rilascio. Migrazione correttiva 20 con revoca dei vecchi ingressi SQL;
test di rotazione del fattore, sessione scaduta e modifiche durante attesa dei lock.

Rilascio amministrativo unico/idempotente con controllo reale di tutte le copie,
fingerprint, versione, lock e audit. Nuove route per elenco anonimo paginato e PNG
privati, senza URL di storage o identità. Prova MFA server-side della sessione
vincolata a TOTP/backup, controlli correnti su inviti/incarichi, conflitti, tenant,
calendario e rilascio. Hash e nuovo controllo autorizzativo prima della consegna;
streaming privato senza cache condivisa, con limiti e cancellazione.
Migrazione 19 additiva con RLS forzata e capability ristrette. Nessuna UI giuria,
votazione, classifica, pubblicazione risultati o modifica alle regole FIAF.

## Anonimato giuria — B2.2 copie private

Comando amministrativo esplicito sul manifest congelato, copie PNG B1 private
con ricetta e revisione immutabili, stato persistente e retry limitati. Coda
BullMQ dedicata, un rendering globale alla volta, processo figlio con deadline
e guardia RSS. Scrittura atomica senza sostituzione e controllo SHA-256.
Migrazione 18 additiva con RLS forzata e capability ristrette; nessun cambiamento
alle policy FIAF, agli originali o alle anteprime. Conteggi amministrativi e
reinvio esplicito delle elaborazioni fallite. Il completamento non rilascia
opere: accessi fotografici, autorizzazioni di consultazione e rilascio restano B2.3.

## Anonimato giuria — B2.1 preparazione server

Completati inviti nell'account per edizione e sezioni, accettazione verificata
con MFA e revoche auditate. Gli inviti pendenti non creano incarichi; l'attivazione
diretta è revocata. Nuovo journal di accettazione senza membership amministrativa
fittizia. Calendario operativo versionato con fuso IANA, proroga, riapertura
esplicita e blocchi di conclusione/finalizzazione per i flussi futuri.
UI minima con avviso concordato sempre visibile, date obbligatorie, conseguenze
delle modifiche e conservazione dei dati su errori/conflitti. Nessun invio email
degli inviti, endpoint fotografico, motore voto o finalizzazione dei risultati.

Assegnazioni revocabili per sezione ad account esistenti verificati con MFA,
incompatibilità con amministrazione del tenant e partecipazione nell'intera
edizione, inclusi controlli contrari e concorrenti su membership/iscrizioni.
Selezione esplicita delle opere complete dopo scadenza e manifest immutabile
delle revisioni correnti validate, senza modificare storico o originali.
Migrazioni 15 e 16 additive con FK composite, RLS forzata, capability ristrette e
audit atomico. Nessun accesso alle opere, derivato persistente o nuovo job.
`frozen` non equivale a opere disponibili per la valutazione. Documentazione e
test distinguono le fondamenta dai futuri accessi B2.2/B2.3.

## Anonimato giuria — B1 isolato

Aggiunto un generatore non integrato di PNG sRGB a risoluzione originale, con
orientamento applicato, conservazione della profondità a 16 bit quando supportata
e rifiuto esplicito di input non gestibili. Nessun accesso giuria, endpoint,
collegamento a worker/storage/database o cambiamento agli originali e alle policy
FIAF. Test per metadati, pixel, precisione, formati e limiti; benchmark sintetico
riproducibile e misure documentate in [ANONYMITY.md](ANONYMITY.md).
La revisione corregge la trasformazione non necessaria dei campioni RGB16 senza
ICC e aggiunge regressioni per fedeltà dei campioni, tutti gli orientamenti,
chunk testuali PNG e rifiuto dei profili ICC corrotti.

## Anonimato giuria — Fase A

Riutilizzato il codice anonimo stabile già presente per ogni opera. Aggiunti
contratto minimo strict/readonly e proiezione a campi espliciti: codice e posizioni,
senza dati personali, ID interni, testo libero, hash, date, storage key o URL.
Nessun endpoint, assegnazione, rilascio, migrazione o nuovo privilegio.
Test per minimizzazione, immutabilità della proiezione e stabilità del codice
attraverso retry, modifiche e revisioni; estesa la verifica delle anteprime a
EXIF/GPS, IPTC, XMP e ICC. Originali e pipeline produttiva non modificati.
Decisioni e funzionalità future distinte in [ANONYMITY.md](ANONYMITY.md).

Verificati lint, formattazione, typecheck, 195 test unitari, 59 integrazioni e
10 E2E, compresi i controlli esistenti di ownership, ID arbitrari, originali
negati a terzi e isolamento tenant. Nessuna autorizzazione giuria è ancora
implementata o dichiarata verificata da queste suite.

La revisione completa le decisioni future: pubblicazione per tutti dei soli nomi
dei vincitori autorizzati, senza mappatura completa per la giuria; premiazioni
nascoste/pubbliche controllate dall'organizzatore. Il contratto anonimo rifiuta
anche campi relativi a risultati e vincitori. Rafforzata la verifica del marcatore
identificativo nella fixture XMP; nessuna funzionalità risultati implementata.

## FIAF 2027 — policy fotografica ordinaria per sezione

Policy esplicita e versionata negli snapshot: Patrocinio DIG JPEG/sRGB, DIG/IS
lato maggiore esatto di 2.500 px. Bozze incomplete salvabili; conferma e compatibilità
richieste prima di pubblicare anche bozze precedenti. Nessuna estensione implicita
a Portfolio o Raccomandazione, nessuna modifica agli indipendenti o allo storico.
Risolutore browser-safe condiviso fra interfacce, upload e worker. Migrazione 14
aggiunge solo una capability normativa di lettura per il job, senza nuovi SELECT,
colonne o riscritture. Rimane il trigger delle regole globali in PhotoRevision.
Deroga internazionale e interpretazioni aperte restano esplicitamente rinviate.

Verifiche locali: lint, formatting check, typecheck, 190 test unitari,
57 test di integrazione e 10 E2E superati, incluse tastiera e larghezze
320/390 px. Build riuscita. Migrazione applicata solo a `lumio_test` e verificata
anche su database temporaneo vuoto; nessun aggiornamento del database ordinario.

La revisione aggiunge verifiche degli ACL della funzione, isolamento con due
tenant reali e compatibilità di una revisione FIAF storica senza policy. Chiariti
il confine fidato dei GUC worker e la sequenza migrazione → sostituzione completa
dei worker → nuovo web, con limiti di rollback dopo il primo salvataggio.
Nessuna modifica alla migrazione o al comportamento applicativo durante la review.

## Sicurezza Next.js — 17 novembre 2026

Aggiornamento mirato **16.4.2 → 16.4.5**, minima patch corretta per
[GHSA-mfr8-8qww-v76h / CVE-2026-119790](https://github.com/vercel/next.js/security/advisories/GHSA-mfr8-8qww-v76h),
identificato nell'audit npm come causa della segnalazione precedente.
Manifest e lockfile aggiornati soltanto per Next, `@next/env`, binari SWC associati
e riferimenti peer al nuovo Next. React/React DOM 19.3.1, Better Auth e tutte le
altre dipendenze dirette restano invariati. Nessun cambiamento al codice FIAF,
alle sessioni, ai permessi, ai media, al database o ai file ambiente.

Verifiche locali: installazione frozen/offline, lint, formatting check, typecheck,
177 test unitari, 55 integrazioni, 10 E2E e `pnpm build` superati. Login, sessioni,
MFA, flusso organizzatore e pubblicazione FIAF restano coperti dalle suite esistenti.
Build riuscita al primo tentativo senza il precedente avviso di vulnerabilità.
L'audit npm non rileva più advisory Next.js; restano sei advisory preesistenti
nelle catene di fast-uri, minimatch e picomatch, non aggiornate in questo intervento.

## FIAF 2027 — catalogo, configurazione e controlli di pubblicazione

I commit `03a50da`, `cd9fa88`, `45a6e96` e `1d1bf3a` introducono catalogo immutabile
versionato, scelta e persistenza del profilo, classificazione di sezioni/temi/TRAD
e anteprima informativa con focus, conteggi e gruppi richiudibili anche con 100 sezioni.

Il completamento del 17 novembre 2026 aggiunge controlli condivisi frontend/server
prima della pubblicazione: classificazione completa, tipo/intervallo Portfolio e
policy DIG applicabile al profilo. Le bozze restano salvabili incomplete, comprese
quelle precedenti. Nessun automatismo, migrazione o riscrittura di edizioni pubblicate
e snapshot. Non sono stati implementati anonimizzazione fotografica, giuria o voto.
Ambito e verifiche ancora manuali sono descritti in [FIAF-2027.md](FIAF-2027.md).

Verifiche locali del completamento: lint, `pnpm format`, formatting check,
typecheck, 177 test unitari, 55 integrazioni, 10 E2E e build eseguiti con successo.
Il test E2E organizzatore è stato rieseguito sulla politica finale, inclusa la
distinzione dei temi della Raccomandazione. Solo servizi locali e dati sintetici;
nessuna rigenerazione delle credenziali.

Next.js 16.4.2 ha segnalato una vulnerabilità nota e interrotto il primo avvio
dei comandi di build; le ripetizioni sono riuscite conservando l'avviso.
L'aggiornamento di sicurezza resta aperto e non è stato mescolato all'intervento FIAF.

## F0.1 — Repository eseguibile e controlli automatici

- Creato il workspace pnpm con Next.js e TypeScript strict, homepage Lumio e configurazione ambiente validata.
- Aggiunto l'endpoint di liveness `/api/health/live`.
- Configurati ESLint, Prettier, typecheck, Vitest, Playwright e GitHub Actions.
- Documentati architettura, database, sicurezza, multi-tenancy, deployment e contribuzione.

## F0.2 — Identità e isolamento delle organizzazioni

- Implementati registrazione, verifica email, login/logout e recupero password.
- Aggiunta MFA con autenticatore TOTP e codici di recupero.
- Introdotti PostgreSQL, Prisma e migrazioni versionate, con ruoli database distinti e isolamento RLS.
- Separati account, persone, organizzazioni, appartenenze e privilegi di piattaforma.
- Aggiunti controlli di disponibilità del database e test di isolamento tra organizzazioni.

## F0.3 — Console Lumio e provisioning asincrono

- Implementata la console Super Admin, protetta da email verificata e MFA.
- Aggiunte creazione organizzazioni, ricerca, sospensione/riattivazione con motivazione e audit.
- Implementati inviti agli amministratori delle organizzazioni, con scadenza, accettazione monouso e reinvio che invalida il precedente.
- Aggiunti outbox transazionale, Redis e worker con tentativi automatici e controlli di salute.
- Separati i privilegi del worker e cifrati i token necessari alla consegna degli inviti.
- Preparati configurazione locale Docker Compose e blueprint Render; nessuna infrastruttura cloud attivata.

## Verifica locale al completamento di F0.3

Superati installazione con lockfile, lint, formatting check, typecheck, 13 test unitari, 23 test di integrazione, 5 test E2E e build. Verificati anche health del web e del worker e completamento di un job tecnico. Questi risultati descrivono la verifica locale della fase; non attestano un'esecuzione remota di GitHub Actions.

Le email di sviluppo arrivano in Mailpit, non nelle caselle reali. Le configurazioni locali e i segreti sono esclusi dal repository.

## F1 — Configurazione delle competizioni

- Aggiunta l'area organizzatore, raggiungibile dall'account e dopo l'accettazione dell'invito.
- Implementati concorsi permanenti, più edizioni, sezioni singole/portfolio e ordinamento.
- Aggiunte configurazioni per date, documenti, regole immagini, quote e metodo di voto.
- Ogni salvataggio crea una revisione completa. Pubblicazione con controlli di completezza, blocco della configurazione e archiviazione successiva.
- Aggiunti RLS, FK composite, audit e protezioni contro aggiornamenti concorrenti; nessun nuovo servizio o package.
- Migliorate navigazione Account/Home, istruzioni del codice autenticatore e aiuti ai campi della console.

Verifiche locali F1: lint, formatting check, typecheck, 17 unit test, 32 test di integrazione, 6 E2E e build. Le migrazioni sono provate anche su database vuoto. GitHub Actions include gli stessi comandi; questi risultati non attestano una nuova esecuzione remota.

## Fix successivi a F1

- Corretto il riuso del client Prisma durante hot reload: una vecchia istanza senza il modello Contest viene sostituita. Aggiunti due test di regressione, per un totale di 19 unit test.
- Spostati i titoli dei gruppi dentro i riquadri dei moduli, evitando sovrapposizioni con i bordi.
- Disabilitata e resa grigia la valuta per le edizioni gratuite; torna modificabile con pagamento manuale. Verificato nel browser anche il mantenimento della scelta precedente.
- Verificata l'origine delle email in Mailpit: le email aggiuntive, inclusi i recuperi password, provenivano dalle fixture sintetiche dei test; nessun invito era rimasto in coda.

La separazione delle email e i blocchi preventivi, inizialmente pianificati dopo F1, sono ora implementati come descritto sotto.

## Isolamento test — completato

- Database dedicato lumio_test, Redis DB 15 e Mailpit dedicata sulle porte 1026/8026.
- Configurazione .env.test.local ignorata da Git, generata senza sovrascrivere file esistenti.
- Runner e preflight rifiutano produzione, destinazioni remote e servizi delle prove manuali. Il trasporto test rifiuta SES e destinatari reali.
- Bootstrap e CI allineati. Verificato che gli E2E aggiungano messaggi solo alla casella di test, lasciando invariata quella manuale.

## F2 — Profilo partecipante e bozze di iscrizione

- Profilo personale riutilizzabile e pagina pubblica delle edizioni pubblicate di organizzazioni attive.
- Inizio iscrizione con email verificata, accettazione del regolamento e lettura privacy nella versione pubblicata, entro le date configurate.
- Snapshot indipendenti di profilo e configurazione, timestamp documenti bloccati e audit delle modifiche.
- Una sola iscrizione per persona/edizione anche con richieste concorrenti; controllo della versione per i salvataggi.
- Stati derivati profile_incomplete / entries_incomplete, consultazione personale e lista delle ultime 100 bozze per gli amministratori del tenant con MFA.
- Chiusura, archiviazione e sospensione bloccano le modifiche; la lettura dei propri dati/documenti resta disponibile.

Verifiche locali: 37 unit test, 40 test di integrazione, 7 E2E, lint, formatting check, typecheck e build. Le migrazioni sono provate da database vuoto. Nessuna nuova dipendenza, risorsa cloud o invio email reale.

La console ora mostra i requisiti mancanti accanto a ogni bozza e la conferma di pubblicazione accanto all'edizione, con link alla pagina pubblica. Il test browser di pubblicazione verifica anche status, publishedAt e audit persistiti nel database e navigazione dal catalogo pubblico.

I moduli concorso/edizione mostrano errori in italiano accanto ai campi, con riepilogo navigabile da tastiera. Gli errori specificano sezione, formato dello slug/codice, ordine delle date, limiti immagini e quote incompatibili con la gratuità. Quattro nuovi test unitari (41 totali) e il test browser verificano errore, correzione e salvataggio.

La bozza ora mostra conferma di ricezione, organizzazione destinataria, contatto e prossimo passo, distinguendola dalla conferma definitiva. Le nuove iscrizioni accodano atomicamente una ricevuta email cifrata, senza duplicare eventi per richieste ripetute. Il worker la consegna con retry; la pagina mostra lo stato. Nessun invio retroattivo. Aggiunti test di ricevuta, retry, deduplicazione e rollback (42 test di integrazione totali); suite browser estesa alla consegna in Mailpit isolata.

## Interfaccia generale e copertine facoltative

- Applicato lo stile chiaro con verde petrolio: header globale, menu laterale organizzatore, schede iscrizione con stato/scadenza e moduli uniformi.
- Navigazione rapida nelle sezioni dell'edizione, salvataggio raggiungibile durante lo scorrimento e layout per telefono.
- Immagine del concorso facoltativa, caricabile/sostituibile/rimovibile. Anteprima, segnaposto neutro e visualizzazione nel catalogo e nelle iscrizioni.
- JPEG/PNG/WebP statici entro 3 MB e 12 megapixel; derivato WebP ridimensionato senza metadati, memorizzato nel database con digest. Nessun nuovo storage cloud né upload opere.
- Nona migrazione e accessi protetti: copertine di bozza private, copertine pubblicate visibili e accesso personale mantenuto dopo archiviazione.
- Verifiche locali: 47 unit test, 43 integrazioni, 7 E2E e build. Esaminate schermate desktop/mobile delle iscrizioni e dell'editor con dati sintetici; provati caricamento, rimozione e assenza di immagine.
- Stabilizzato il riuso del client database tra bundle delle pagine e delle API: il confronto usa la forma dei modelli generati anziché l'identità della funzione factory. Aggiunta regressione sulle richieste concorrenti autorizzate e tra tenant.

## Prossime funzionalità — non implementate

Non sono ancora disponibili opere, caricamento fotografie, revisioni fotografiche, anonimizzazione, giurie, pagamenti o conferma definitiva dell'iscrizione. Esistono bozze di iscrizione con dati e documenti versionati. Retention, portabilità, cancellazione/anonimizzazione e paginazione completa richiedono lavoro ulteriore prima del pilota. I principi architetturali approvati restano invariati.

## Carosello in scadenza e palette pubblicitaria

- Home ed Esplora mostrano fino a cinque concorsi distinti con iscrizioni aperte, per scadenza crescente; solo organizzazioni attive ed edizioni pubblicate.
- Copertina reale o segnaposto, nome, scadenza e collegamento all’edizione; un risultato fisso e stato vuoto esplicito. Rotazione, pausa, controlli touch/tastiera e rispetto delle preferenze di movimento.
- Palette globale aggiornata a fondo #101114, superficie #202126, oro #E4AC4F, crema #F5E6C8 e bianco #F7F7F5; inclusi form, feedback, account e console.
- Migrazione 10 con capability SQL ristretta; nessun servizio o dipendenza aggiuntivi. Test E2E per selezione, duplicati, ordine, esclusione bozze/future/scadute/archiviate, sospensione, pausa, rotazione e scadenza a pagina aperta.

## F3 — opere e fotografie locali

- Opere per sezione, fotografia singola e portfolio; titolo modificabile e rimozione logica.
- Originali privati create-only, SHA-256, revisioni append-only, download del proprietario, pipeline outbox/BullMQ e anteprime WebP senza metadati.
- Controlli formato, dimensioni file/pixel, orientamento, profilo, corruzione e limiti operativi; feedback, progresso e polling nella bozza mobile first.
- Migrazioni 11–12 con RLS, FK composite, quota e sequenza revisioni; package media condiviso da web/worker senza nuovi servizi cloud.
- Storage isolato dei test; fuori scope pagamento, conferma definitiva, riordino portfolio, viste ed export giuria. Hosting a servizi separati richiede storage privato condiviso prima del rilascio.

Verifiche F3: installazione frozen/offline, lint, formatting check, typecheck, 59 test unitari, 51 test di integrazione, 9 E2E e build completati. Suite fotografiche con soli dati sintetici e storage di test isolato; verificati portfolio, revisione di file corrotto e accessi negati ad altri utenti. Web e worker locali aggiornati.

## Caricamento multiplo delle fotografie

- Selezione multipla nei portfolio, con controllo preventivo dei posti disponibili; importazione multipla nelle sezioni single con un’opera separata per fotografia.
- Due upload concorrenti, progresso/esito per file e retry dei soli errori; la perdita della risposta dopo il salvataggio non duplica originali, revisioni o opere.
- Nessuna nuova dipendenza o migrazione. Nomi file mostrati solo nella coda browser; i titoli delle nuove opere sono generici e modificabili.

Verifiche aggiornate: 63 test unitari, 52 di integrazione e 9 E2E superati, oltre a lint, formattazione, typecheck e build. Il test browser simula una risposta persa dopo il salvataggio e verifica che il retry non aumenti il numero di opere o revisioni.

## Trascinamento, nomi e rimozione delle opere

- Riquadri drag/drop accessibili anche tramite selettore file, per aggiunte e sostituzioni; errori chiari per selezioni eccessive e cartelle intere.
- Scelta esplicita tra titoli individuali (uno per ogni foto) e nome comune con foto numerate, rispettando la distinzione tra foto singole e portfolio.
- Cestino nel titolo dell’opera per rimuovere tutto il riquadro; la rimozione della singola foto elimina soltanto la sua scheda. Originali e revisioni preservati.
- Migrazione 13 per il titolo fotografico facoltativo, aggiornabile come metadato senza riscrivere i file.

Verifiche: 63 unit test, 53 test di integrazione e 9 E2E superati, oltre a lint, formattazione, typecheck e build. Il browser verifica drag/drop, titoli mancanti, persistenza dei titoli Unicode, modalità gruppo, cestino e scomparsa delle schede, anche a 320 px.

## B2.4 — Modifiche locali

- Ammissione delle singole opere legata ai contenuti esaminati e ai relativi
  cambiamenti, con audit e conflitti di versione.
- Percorso organizzatore paginato, selezione e congelamento espliciti, checklist
  operativa e comando di rilascio delle copie private.
- Esiti proprietari, notifiche lette/non lette ed email aggregate ogni cinque
  minuti tramite outbox e worker esistenti, con preferenza dedicata.
- Navigazione contestuale e testi distinti per verifica tecnica e ammissione.
- Migrazione 22: nessuna ammissione retroattiva o modifica ai manifest storici.

## B2.4.1 — Modifiche locali

- Anteprime amministrative cliccabili in dialogo accessibile; motivazione del
  rifiuto validata in linea e conferma esplicita prima della richiesta.
- Notifica corrente per opera, ordinamento per ultima decisione e conteggi SQL
  coerenti; storico interno, email aggregate e audit conservati.
- Campanella autenticata, miniature proprietarie e distinzione esplicita tra
  verifica tecnica, ammissione e contenuti da riesaminare.
- Migrazione 23 limitata alle capability di lettura, senza nuove tabelle o colonne.
