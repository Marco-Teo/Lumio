# Lumio

Piattaforma per concorsi fotografici. Stato: **invio definitivo delle iscrizioni gratuite e consultazione giuria implementati e verificati localmente**. Voti, punteggi, classifiche, premi e pubblicazione dei risultati restano da sviluppare; il concorso completo e la prontezza per la produzione non sono ancora verificati.

## Implementato

Il [registro di avanzamento](CHANGELOG.md) riepiloga le fasi completate, le verifiche locali e le funzionalità ancora pianificate.

Le [fondamenta dell'anonimato verso la giuria](ANONYMITY.md) riutilizzano il codice
anonimo delle opere e preparano un contratto separato, senza dati personali o ID
interni. Sono ora disponibili inviti per edizione/sezione, copie private e
consultazione protetta: **Account → Area giuria** (`/jury`). Servono invito
accettato, prova MFA della sessione, rilascio esplicito e finestra aperta.
La griglia e il visualizzatore non permettono ancora di votare.

Homepage, registrazione, verifica email, login/logout, recupero password con revoca sessioni, MFA TOTP e codici di recupero. PostgreSQL, Prisma e isolamento RLS. Console Lumio per provisioning, inviti amministrativi asincroni, sospensione/riattivazione e audit. Area organizzatore per configurare competizioni e consultare bozze di iscrizione. Catalogo pubblico delle edizioni pubblicate, profilo personale e dati dell'iscrizione indipendenti con documenti versionati.

## Requisiti e avvio da clone pulito

Git, Node **24.22.0**, pnpm **12.14.0**, Docker con Compose.

```sh
npm install --global pnpm@12.14.0
pnpm install --frozen-lockfile
pnpm env:local
docker compose up -d
pnpm db:generate
pnpm db:provision
pnpm db:migrate
pnpm db:seed
pnpm dev
```

Aprire http://127.0.0.1:3000. Le email di sviluppo sono consultabili su http://127.0.0.1:8025 (Mailpit); non vengono inviate a destinatari reali. Usare 127.0.0.1 anche nel browser, coerentemente con APP_URL.

env:local genera credenziali casuali, senza mostrarle, in .env e apps/web/.env.local; rifiuta di sovrascrivere file esistenti. env:worker prepara anche apps/worker/.env.local, senza credenziali admin, migrator o secret auth. Il web contiene solo le proprie credenziali runtime e la chiave cifratura inviti condivisa. .env.example contiene esclusivamente esempi. Non copiarlo come configurazione funzionante.

Il seed è idempotente: due organizzazioni e due identità sintetiche senza password. Non crea account demo accessibili. Registrare il proprio account dalla UI e usare Mailpit per verificarlo. Il primo Super Admin si abilita solo tramite comando operatore; gli amministratori organizzativi vengono invitati dalla console.

## Verifiche

I test usano un database e una casella email dedicati, separati dalle prove manuali. Con PostgreSQL e Redis avviati:

```sh
pnpm lint
pnpm format:check
pnpm typecheck
pnpm test
pnpm env:test
docker compose up -d mailpit-test
pnpm test:setup
pnpm test:integration
pnpm exec playwright install chromium
pnpm test:e2e
pnpm build
```

env:test si esegue una sola volta e crea .env.test.local ignorato da Git; non sovrascrive configurazioni esistenti. test:setup crea/migra/semina lumio_test senza ruotare le password dei ruoli di sviluppo esistenti. Il database delle prove manuali resta lumio. Redis usa DB 15 nei test e DB 0 nelle prove manuali. Mailpit manuale è su http://127.0.0.1:8025 (SMTP 1025), Mailpit test su http://127.0.0.1:8026 (SMTP 1026). Senza Docker avviare una seconda istanza Mailpit con `mailpit --listen 127.0.0.1:8026 --smtp 127.0.0.1:1026`.

Su Linux usare playwright install --with-deps chromium. Gli E2E generano una build e avviano/arrestano web sulla porta 3100 e worker con health sulla 3102. Entrambe devono essere libere. Integrazione ed E2E restano sequenziali tra loro; il worker manuale può restare acceso perché usa database e Redis separati. Le credenziali CI sono sintetiche e valide solo nei servizi effimeri. I runner rifiutano database remoti, lumio, trasporti reali, porte email manuali e NODE_ENV=production prima di avviare le suite. Il trasporto email in modalità test accetta solo destinatari @example.invalid.

Il test migrazioni crea ed elimina un database temporaneo con prefisso lumio_verify_; richiede ADMIN_DATABASE_URL e non deve essere eseguito contro produzione. Gli altri test usano il seed e account sintetici.

pnpm start avvia la build locale; pnpm format corregge lo stile. pnpm db:migrate applica le migrazioni versionate e non genera modifiche automatiche allo schema.

## Endpoint

- GET /api/health/live: HTTP 200, {"status":"ok"}.
- GET /api/health/ready: 200 quando PostgreSQL risponde, altrimenti 503 senza dettagli di connessione.
- /api/auth/*: flussi Better Auth.
- GET /api/v1/organizations/:id: dati minimi della propria organizzazione, sessione verificata e MFA amministrativa obbligatorie.

## Struttura e documentazione

apps/web contiene UI e moduli server. packages/database possiede schema, migrazioni e client condiviso da web e CLI. scripts contiene setup e seed; tests separa unit, integrazione ed E2E.

[Architettura](ARCHITECTURE.md) · [Database](DATABASE.md) · [Sicurezza](SECURITY.md) · [Tenancy](MULTITENANCY.md) · [Deployment](DEPLOYMENT.md) · [Contribuire](CONTRIBUTING.md).

F0.3 e F1 sono implementate. F2 aggiunge profili, catalogo e bozze di iscrizione; F3 aggiunge opere e fotografie con elaborazione asincrona locale. B2.3b aggiunge la consultazione giuria. Gli incrementi 1–5 aggiungono prontezza, invio definitivo, ricevuta, email e collegamento alla selezionabilità per la giuria delle nuove edizioni gratuite abilitate. Pagamenti, votazione e risultati restano successivi. Vedere [ROADMAP.md](ROADMAP.md) per dipendenze e limiti del pilota; nessuna infrastruttura cloud è stata attivata.

## Console Lumio e inviti

In un secondo terminale avviare il worker:

```sh
pnpm worker
```

Per un ambiente F0.2 già esistente, senza rigenerare credenziali:

```sh
pnpm env:worker
docker compose up -d
pnpm db:provision
pnpm db:migrate
pnpm db:generate
```

Registrare e verificare l'account da usare come Super Admin; poi, da terminale operativo:

```sh
pnpm platform:grant-admin nome@example.invalid
```

Il comando è idempotente e produce audit. Sostituire l'esempio con l'email già verificata. Dal proprio account attivare MFA; quindi aprire /platform, disponibile anche tramite il link Console Lumio nell'account.

La console crea organizzazione e primo invito, cerca per nome/slug, mostra amministratori e stato invio, reinvia invalidando il token precedente, sospende/riattiva con motivo e mostra gli ultimi 50 eventi audit per organizzazione. Slug immutabile; nessun billing, impersonificazione o cancellazione definitiva.

Gli inviti locali arrivano in Mailpit. Il destinatario deve usare un account con email verificata corrispondente. Il token scade in 72 ore, è monouso e non compare nelle API della console. Se occorre registrarsi, verificare l'account e poi riaprire l'invito. L'accettazione assegna solo il ruolo admin dell'organizzazione; non privilegi Lumio.

pnpm worker:ping accoda un job tecnico verificabile. La salute del worker locale è su http://127.0.0.1:3103/health; indica connettività PostgreSQL/Redis. Il numero di porta può essere configurato.

## Area organizzatore — F1

### Integrazione FIAF 2027

Sono presenti profili versionati Patrocinio/Raccomandazione, selezione e persistenza
nel JSON dell'edizione, mappatura di sezioni/temi/TRAD e anteprima guidata accessibile.
Le bozze FIAF incomplete restano salvabili. La pubblicazione richiede classificazione
completa e controlla tipo/intervallo Portfolio e impostazioni JPEG/sRGB DIG quando
associati al profilo. Si applica anche alle bozze esistenti, senza cambiare edizioni
pubblicate o snapshot. Nessun preset applicato automaticamente o riconoscimento FIAF.
La Raccomandazione non eredita automaticamente gli obblighi sui temi del Patrocinio.
La policy fotografica ordinaria versionata, da confermare prima della pubblicazione,
applica JPEG/sRGB a DIG e lato maggiore esatto di 2.500 px a DIG/IS per Patrocinio.
Non modifica snapshot precedenti o concorsi indipendenti. Deroga internazionale,
verifiche documentali e contenuto delle opere restano non supportati o manuali: [matrice di copertura e limiti](FIAF-2027.md).

Dopo l'accettazione dell'invito, attivare l'autenticatore e aprire **Account → Le tue organizzazioni → nome organizzazione**. La Console Lumio resta dedicata al provisioning: un Super Admin senza membership non gestisce i concorsi dell'organizzazione.

Creare il concorso permanente e poi una o più edizioni. La bozza può essere incompleta. Configurare date (ora locale del dispositivo, salvate in UTC), sezioni singole o portfolio e relativo ordine, quote in centesimi, documenti testuali, formati/dimensioni/profilo colore e metodo di voto. L'elaborazione fotografica asincrona è operativa localmente; quote e metodo di voto sono ancora soltanto impostazioni, senza pagamenti o motore di voto.

Ogni salvataggio dell'edizione crea una revisione completa, consultabile da **Versioni salvate**. La pubblicazione richiede descrizione, quattro date ordinate, regolamento, privacy e almeno una sezione valida; congela la configurazione. Dopo la pubblicazione è disponibile soltanto l'archiviazione. Da F2, le edizioni pubblicate e attive compaiono nel catalogo pubblico e accettano bozze di iscrizione soltanto tra apertura inclusa e chiusura esclusa.

Il concorso può avere un'immagine **facoltativa**, caricabile anche da **Modifica concorso**. Formati JPEG/PNG/WebP statici, fino a 3 MB e 12 megapixel. La copertina viene ridimensionata (massimo 1200×800), convertita in WebP e ripulita dai metadati; è salvata nel database, senza storage cloud aggiuntivo. È sostituibile o rimovibile e appare nel catalogo e in **Le mie iscrizioni**. Senza immagine viene mostrato un segnaposto neutro. La copertina è un elemento del concorso, distinto dalle fotografie delle opere: le fotografie dei partecipanti hanno ora uno storage privato separato, descritto in F3.

Per aggiornare un ambiente F0.3 già configurato: `pnpm db:migrate`, poi riavviare il web. Non rigenerare i file ambiente. Non sono necessarie dipendenze o servizi nuovi.

## Partecipanti e iscrizioni — F2

Aprire **Account → Il tuo profilo** per salvare i dati personali riutilizzabili. Da **Edizioni pubblicate**, scegliere un'edizione aperta, accettare il regolamento e confermare la lettura della privacy per iniziare una bozza. Servono login ed email verificata; MFA resta obbligatoria per gli amministratori, non per questo flusso partecipante.

La bozza copia il profilo e conserva versione e testo dei documenti dell'edizione insieme ai timestamp. Modificare il profilo non modifica le iscrizioni esistenti e viceversa. **Usa i dati del profilo** copia esplicitamente i valori nel modulo; occorre salvarli. Nome, cognome e paese completano i dati minimi; gli altri campi sono facoltativi.

Gli stati della bozza distinguono dati personali da completare e dati personali compilati; non rappresentano la verifica delle fotografie né l'invio definitivo. Quest'ultimo ha una ricevuta persistente separata per le edizioni abilitate, come descritto sotto. Dopo invio definitivo, chiusura, archiviazione o sospensione non si possono modificare i contenuti dell'iscrizione; il partecipante può ancora consultare i propri dati e documenti e modificare il profilo personale globale. L'organizzatore con MFA consulta iscrizioni e opere paginate dal server, con esiti tecnici, ammissioni per singola opera e stato dell'invio. Il catalogo e le liste personali mostrano fino a 100 record; la lettura diretta di una propria iscrizione non ha questo limite.

La pagina della bozza conferma il salvataggio, identifica concorso/edizione/organizzazione e indica il contatto organizzatore e il prossimo passo. Le singole opere richiedono un'ammissione amministrativa prima di un nuovo congelamento per la giuria. Per le nuove iscrizioni viene preparata nella stessa transazione una email di riepilogo asincrona, con link alla bozza; lo stato di invio è visibile nella pagina. Questa email conferma l'apertura della bozza, non l'invio definitivo, che ha una ricevuta e una comunicazione separate. Le bozze precedenti mostrano il riepilogo ma non generano invii retroattivi. Le decisioni sulle opere producono notifiche proprietarie e riepiloghi email raggruppati ogni cinque minuti, disattivabili con una preferenza dedicata. In locale queste email arrivano in Mailpit manuale, mentre quelle dei test restano nella Mailpit dedicata. Vedere [WORK-ADMISSION.md](WORK-ADMISSION.md).

### Invio definitivo gratuito — incrementi 1–5

Il percorso è implementato per le nuove edizioni gratuite con policy esplicita
`free-submission-v1`. Non viene abilitato retroattivamente: le edizioni storiche
conservano la precedente modalità. Non esiste ancora un selettore organizzatore
dedicato per attivare la policy dall'interfaccia; la configurazione usa i percorsi
server esistenti prima della pubblicazione.

Il riepilogo server controlla dati personali, opere attive e revisioni correnti
tecnicamente pronte. Nella sezione **Concludi la tua iscrizione**, il partecipante
conferma esplicitamente l'invio; il server ricontrolla proprietà, contenuti,
sessione e scadenza sotto lock. Ricevuta persistente, audit ed evento email sono
atomici, con invio idempotente. Dopo la conferma dati, opere e fotografie restano
in sola lettura; il profilo personale globale resta modificabile.

La validità tecnica, l'ammissione amministrativa e l'invio sono distinti.
Per un nuovo manifest con la policy supportata, un'opera deve essere tecnicamente
pronta, ammessa e appartenere a un'iscrizione inviata. La ricevuta viene
ricontrollata durante il congelamento; manifest già congelati e modalità storica
rimangono invariati. Vedere [REGISTRATION-READINESS.md](REGISTRATION-READINESS.md)
e [JURY-SUBMISSION.md](JURY-SUBMISSION.md).

L'email definitiva usa outbox, BullMQ e worker esistenti; un errore SMTP non
annulla l'iscrizione. Un solo evento logico non garantisce consegna SMTP
esattamente una volta. È stata verificata con **Mailpit isolato**, non con
recapito reale di produzione.

Verifiche locali consolidate: **257 unitari, 181 integrazione/RLS e 31 E2E**,
oltre a lint, formattazione, typecheck e build. Il test browser verticale
`tests/e2e/registration-journey.spec.ts` attraversa il percorso partecipante fino
alla ricevuta e alla conferma email in Mailpit, con ammissione dall'interfaccia
organizzatore. La selezionabilità è controllata anche tramite SQL nello stesso
scenario. Il congelamento dopo scadenza è verificato separatamente tramite SQL
e integrazione, inclusa la concorrenza: **non è attraversato nel test browser
verticale**.

Alla chiusura dell'incremento 5, il 3 dicembre 2026, le migrazioni **26–29 non
sono ancora applicate al database ordinario `lumio`**. Questo stato operativo
è riportato dalle verifiche precedenti, senza nuovi accessi al database in questo
aggiornamento documentale. Gli incrementi sono salvati in commit locali, fino a
`5d2fe4f`; non è stato eseguito alcun push o deployment di questo lavoro.
Per aggiornare un target autorizzato seguire [DEPLOYMENT.md](DEPLOYMENT.md):
migrazioni richieste fino alla 29, aggiornamento completo dei worker, poi web.
Queste istruzioni non autorizzano nuove migrazioni o un rilascio.

## Interfaccia

Palette scura con oro, crema e bianco caldo, navigazione globale e menu laterale dell'organizzazione. Le iscrizioni sono schede con immagine, concorso, edizione, scadenza e stato; l'editor offre collegamenti rapidi alle sezioni e salvataggio sempre raggiungibile. Layout adattato a desktop e telefono, focus da tastiera e riepiloghi degli errori mantenuti. Nomi e fotografie delle anteprime grafiche non sono dati precaricati nel prodotto.

### Pagine pubbliche mobile first

Home ed Esplora presentano i concorsi reali in scadenza e una guida in tre passi. La palette condivisa con i materiali pubblicitari usa fondo #101114, superfici #202126, oro #E4AC4F, crema #F5E6C8 e bianco caldo #F7F7F5. I testi chiari mantengono il contrasto sui fondi scuri. Layout a una colonna su telefono, due schede da 640 px, tre da 900 px; test E2E a 320, 390, 768 e 1440 px. Il carosello mostra al massimo cinque concorsi con iscrizioni aperte, ordinati per scadenza: una sola edizione per concorso, la più prossima. Un risultato resta fisso, nessuno mostra un collegamento al catalogo. Con più risultati sono disponibili rotazione ogni 7 secondi, pausa, frecce, swipe e rispetto della riduzione del movimento. La selezione viene aggiornata a ogni apertura della pagina; il client rimuove i risultati alla scadenza anche a pagina aperta. Le fotografie dei partecipanti sono gestite nella bozza di iscrizione, come descritto in F3.

## Opere e fotografie — F3 locale

Da **Le mie iscrizioni → Apri bozza → Le tue opere**, scegliere una sezione e creare l’opera. Una fotografia singola contiene un’immagine; un portfolio rispetta min/max della sezione. È possibile trascinare una o più immagini dalla cartella nei riquadri dedicati, oppure selezionarle dal dispositivo. Nei portfolio occupano le posizioni libere della stessa opera; nelle sezioni singole **Carica più fotografie** crea un’opera per file. Prima del caricamento multiplo si sceglie **Un titolo per ogni foto** (tutti obbligatori) oppure **Nome comune e foto numerate**: nel portfolio basta il nome del gruppo e le foto sono numerate; nelle sezioni singole i titoli diventano “Nome — Foto 1”, “Nome — Foto 2”. La coda trasferisce al massimo due file contemporaneamente e mostra progresso ed errori individuali; **Riprova file non riusciti** conserva gli upload riusciti, senza duplicare opere o revisioni. Se la selezione supera i posti disponibili viene rifiutata prima dell’upload, senza scartare file silenziosamente. L’esito del trasferimento è distinto dai controlli fotografici del worker. Il cestino accanto al titolo rimuove l’intera opera con tutte le sue schede; rimuovere una foto fa sparire soltanto la relativa scheda. La cancellazione resta logica e conserva originali e revisioni. È possibile correggere titoli e sostituire immagini: ogni sostituzione aggiunge una revisione senza modificare gli originali precedenti.

Sono accettati JPEG/PNG/TIFF se consentiti dal regolamento. Limiti operativi iniziali: 25 MiB per file (o il limite più restrittivo dell’edizione), 40 megapixel, una sola pagina/fotogramma, 100 opere, 20 revisioni per fotografia e 1 GB complessivo per iscrizione. Le anteprime WebP sono generate dal worker e prive di EXIF/GPS/ICC. L’originale conserva esattamente i byte ricevuti. Gli errori di formato/dimensioni/leggibilità/profilo sono mostrati nella bozza; una revisione rifiutata non cancella quella precedente.

**Storage locale:** `.data/media`, fuori da `public` e ignorato da Git. Web e worker devono usare lo stesso disco. I test usano esclusivamente `.data/media-test` e ignorano eventuale `MEDIA_ROOT` di sviluppo/produzione. Servono PostgreSQL, Redis e worker accesi; senza worker l’originale è salvato e l’anteprima rimane in attesa. Nessun nuovo servizio cloud. Prima del rilascio su servizi separati è necessario uno storage privato condiviso: il Blueprint Render esistente non è pronto per i file F3.

La conformità delle fotografie non equivale all'invio definitivo o all'ammissione amministrativa. Pagamenti, riordino portfolio, esportazione giuria, votazione, classifiche, premi e pubblicazione dei risultati restano pianificati. La consultazione delle copie anonime è disponibile soltanto ai giurati autorizzati, tramite l'area B2.3b. Gli organizzatori autorizzati consultano anteprime amministrative private per esaminare le opere, senza accesso generalizzato agli originali.
