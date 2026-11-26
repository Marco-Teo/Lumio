# Architettura

## B2.3b — presentazione giuria

`server/jury/discovery.ts` espone solo un DTO strict di edizione/sezione,
calendario e stato tramite `jury_assignments`. GET/HEAD `/api/jury/assignments`
usa sessione e header privati B2.3a. `/jury` è una pagina autenticata;
`jury-area`, `private-image` e `photo-viewer` separano elenco, ciclo dei blob e
interazioni. Nessun nuovo design system o pipeline server per miniature.
Caricamento immagini sequenziale nella scheda, al massimo sei miniature montate;
il visualizzatore le smonta e carica una sola copia piena. Limiti B2.3a invariati.

La griglia avanza per offset di sei fotografie. Quando una pagina attraversa il
confine dei 50 elementi API, carica prima il successivo blocco di soli metadata,
evitando sovrapposizioni o salti. La discovery è single-flight nella scheda:
timeout 10 secondi; elenco opere 30 secondi; download PNG 60 secondi. Richieste
obsolete sono annullate e i risultati tardivi ignorati con la generazione locale.
Il canvas delle miniature è azzerato dopo la codifica e l'ImageBitmap chiuso.
La decodifica nativa del browser non è interrompibile con AbortSignal: un risultato
obsoleto viene scartato al termine, senza creare un nuovo object URL.

## B2.3a — accesso giuria lato server

`server/jury/access.ts` separa rilascio amministrativo, proiezione minima e file.
Il rilascio usa un piano SQL delle copie congelate, hash dei file fuori da una
transazione lunga e conferma atomica/versionata con audit. Il manifest rimane
immutabile; una tabella append-only distinta registra la disponibilità rilasciata.

Un hook di autenticazione conserva una prova MFA della singola sessione dopo
TOTP/backup, senza modificare i controlli delle API amministrative esistenti.
Le capability di consultazione verificano sessione e prova, invito/incarico,
conflitti, sezione/tenant, rilascio e finestra sotto lock condivisi. Ripetono la
verifica dopo le letture; i file hanno un ulteriore controllo dopo l'hash.
Questo è il punto di ammissione, non un lock mantenuto per l'intero download.

La consegna HTTP è streaming, senza cache condivisa né chiavi/identità nel DTO.
HEAD autorizzata non apre un trasferimento del corpo; cancellazione ed errori
chiudono il descriptor. Limiti per replica: due trasferimenti per account e otto
globali, massimo cinque minuti di streaming. La pagina B2.3b riusa questo server;
nessuna votazione è implementata.

## B2.2 — copie private giuria

Il comando amministrativo esplicito avvia task `JuryImage` per le sole revisioni
del manifest congelato. `jury_image` funge da outbox persistente per una coda
BullMQ dedicata; nessuna modifica all'outbox email/anteprime o a `photo_policy_context`.
Il worker usa capability SQL ristrette per dispatch, claim con lease/token e
conferma dell'esito. Un solo claim globale in elaborazione; rendering B1 in un
processo figlio separato dal worker a concorrenza tre delle anteprime.

`jury-storage` riusa `mediaRoot`, separando le copie in un namespace privato
non supportato dalle letture dei file partecipante. Pubblicazione atomica sul
filesystem con hash, file finali non sostituibili e recupero dei retry. La ricetta
e la revisione sorgente sono persistite, non seguono modifiche ai puntatori correnti.
La UI restituisce solo conteggi e mantiene distinto il completamento dal rilascio.
Nessuna consultazione giuria, voto o cambiamento alle regole FIAF.

## FIAF: catalogo, anteprima e pubblicazione

Il catalogo browser-safe `regulatory-profiles` è immutabile e usa ID esatti, distinti
per obiettivo e versione, senza fallback. Profilo e mappatura sono nel JSON delle
revisioni. `fiaf-preview` è una funzione pura; `fiaf-publication` riutilizza i suoi
risultati tramite una lista esplicita dei controlli applicabili alla pubblicazione.
Non converte genericamente tutte le segnalazioni in blocchi. `publicationIssues`
è condivisa tra checklist e transizione server; `editionWriteSchema` non applica
questi requisiti alle bozze. Nessuna nuova dipendenza, tabella o modifica worker.
Gli import della configurazione nei valutatori sono solo tipi, senza dipendenza
runtime circolare. Ambito verificato e parti manuali: [FIAF 2027](FIAF-2027.md).

## Implementato fino a F3 locale

Monorepo pnpm con apps/web (Next.js App Router, React, TypeScript strict) e tre package condivisi: packages/database, packages/jobs e packages/media. Il confine database esiste perché schema e client sono consumati dal web, dalle migrazioni e dai comandi operativi.

Moduli server del web: auth (Better Auth), authorization, tenancy e adapter email. Interfaccia minimale con CSS e font di sistema. Nessun package UI, contracts o config.

Prisma **7.10.1** con adapter PostgreSQL: si evita la release candidata indicata dal tag latest della CLI. Il client è generato prima di dev, build e typecheck, non tracciato. TypeScript **6.0.3** resta compatibile con il parser di lint. Nessun any applicativo.

Auth usa sessioni persistenti senza cookie cache. La persona distinta dall'account viene creata da trigger transazionale quando nasce un utente. Le email identità usano il trasporto condiviso SMTP locale/SES; gli inviti passano invece da outbox PostgreSQL e BullMQ con worker dedicato.

withOrganization imposta utente e organizzazione in una transazione, verifica membership e stato active, e passa il solo client transazionale al caso d'uso. L'endpoint organizzazione richiede anche MFA; non espone un elenco globale.

## Fondamenta giuria e sviluppi successivi

B2.1 aggiunge servizi amministrativi server in `server/jury/preparation.ts` e
quattro tabelle private per incarichi per sezione e manifest immutabili delle
revisioni selezionate dopo la scadenza. Le mutazioni usano capability SQL
ristrette, transazionali e auditate; i controlli contrari impediscono conflitti
con nuove membership/iscrizioni. Nessun endpoint fotografico o lettura opere,
derivato persistente, job o integrazione di B1. Lo stato frozen non è un rilascio.
Dettagli e limiti: [ANONYMITY.md](ANONYMITY.md).

Il completamento B2.1 (migrazione 16) aggiunge inviti nell'account per edizione
con elenco esatto di sezioni, accettazione esplicita e incarichi separati solo
dopo accettazione. Non si inviano email né si ereditano permessi. L'accettazione
ha un journal append-only dedicato: il destinatario non ha una membership admin
da associare all'audit amministrativo. Il vecchio grant di attivazione diretta
è revocato. Il calendario operativo ha fuso IANA, versione, audit e riapertura
esplicita, separati dagli snapshot. Il calcolo temporale usa clock_timestamp
dopo i lock. Gli orari locali ambigui/inesistenti al cambio d'ora sono rifiutati.
La UI minima è nella scheda edizione e nell'account; le API verificano sessione,
Origin e MFA per mutazioni amministrative/accettazione. La consultazione futura
sarà limitata alla finestra e richiederà anche copie pronte/rilascio: nessun
fatto temporale concede da solo accesso. Nessun motore voto o risultati.

La Fase A dell'anonimato riutilizza `Entry.anonymousCode` senza migrazioni. Un
contratto puro in `lib/anonymous-work.ts` e una proiezione in `server/jury` limitano
i dati a codice e posizioni. Non ci sono query o percorsi HTTP nuovi; proiettare
dati non concede accesso. Copie fotografiche dedicate e distribuzione autorizzata
restano successive, come descritto in [ANONYMITY.md](ANONYMITY.md).

La console /platform e il worker sono implementati. packages/jobs condivide contratti, protezione payload e trasporto email, effettivamente usati da web e worker. Il rate limiting attuale è in memoria e il deployment è limitato a una replica; prima di scalare occorre uno store condiviso.

Concorso permanente e più edizioni sono implementati in F1; Account, Persona e Iscrizione restano entità distinte in F2, con dati iscrizione locali. F3 implementa Opera, Fotografia e Revisioni distinte, originali immutabili e pipeline asincrona locale idempotente con anteprime prive di metadati. Accessi e copie dedicati alla giuria ed export separati rimangono pianificati.

## Pipeline di provisioning

La richiesta HTTP verifica sessione, origine, ruolo piattaforma e MFA. Una sola transazione crea organizzazione, invito con hash SHA-256, outbox con token cifrato AES-256-GCM e audit. Nessuna chiamata Redis o SMTP nella richiesta di provisioning.

Il dispatcher del worker legge l'outbox ogni secondo, aggiunge job con ID uguale all'evento e riconcilia eventi queued dopo 30 secondi. Redis contiene solo outboxId. Il worker usa il ruolo lumio_worker: orchestrazione globale dell'outbox, letture organizzative limitate al tenant del job, nessun accesso alle tabelle credenziali.

Il worker blocca la singola riga outbox durante la consegna SMTP/SES, con transazione limitata a 25 secondi e timeout SMTP. Questo evita consegne concorrenti del medesimo evento; il crash dopo l'accettazione SMTP ma prima del commit può comunque produrre email duplicate. Il collegamento resta monouso.

Cinque tentativi con backoff esponenziale, stato failed persistente e visibile. Il reinvio crea un nuovo evento/token e revoca quello precedente. I job completed sono rimossi da Redis; quelli falliti sono conservati fino al limite di 1000. PostgreSQL resta la fonte dello stato operativo.

BullMQ 6.3.17 usa esplicitamente ioredis 6.0.0; non si dipende dal caricamento implicito del driver opzionale in ESM. Tutti i log operativi sono JSON con ID evento e codici generici; errori di connessione ripetuti vengono limitati nel log.

## Configurazione competizioni — F1

Il modulo server competitions vive nel web, senza nuovi package. Contest è il contenitore permanente; Edition appartiene a un contest; Section è una riga distinta dell'edizione. EditionRevision conserva uno snapshot JSON validato con Zod di metadati, documenti, date, sezioni e regole. Il salvataggio aggiorna le righe operative e inserisce revisione e audit before/after nella stessa transazione.

Scelta iniziale: versionare l'intera configurazione insieme, invece di introdurre cataloghi separati per documenti e regole. Le revisioni restano immutabili per il runtime. Le sezioni di bozza sono sostituite atomicamente al salvataggio; i loro ID non sono ancora usati da iscrizioni o opere. Prima di aggiungere tali relazioni bisognerà preservare gli identificatori o legarle alla configurazione pubblicata.

State machine persistita: draft → published → archived. Da F2, l'apertura delle bozze di iscrizione è derivata dalle date UTC della configurazione pubblicata, con intervallo apertura inclusa / chiusura esclusa; non sono introdotti job che modificano lo stato dell'edizione. jury e results richiedono i moduli futuri. Pagamento manuale, valuta e metodo di voto restano configurazioni.

Lock organizzazione condiviso e poi lock edizione serializzano salvataggio/pubblicazione con sospensione. La versione attesa impedisce aggiornamenti persi. L'elenco attuale carica concorsi, edizioni e revisioni dell'organizzazione senza paginazione: da paginare prima di gestire grandi archivi. Nessuna nuova infrastruttura.

## Profilo e iscrizioni — F2

Il modulo participants vive nel web. Person conserva il profilo personale riutilizzabile e una versione per gli aggiornamenti concorrenti. Registration appartiene a una persona e a una revisione di edizione dello stesso tenant; conserva snapshot indipendenti di profilo/configurazione e timestamp di accettazione del regolamento e lettura privacy. RegistrationEvent registra creazione e modifica con before/after nella stessa transazione.

Una sola iscrizione per persona/edizione, anche con richieste concorrenti. Lock organizzazione → edizione → persona e versione attesa proteggono finestra temporale, sospensione, archiviazione e aggiornamenti persi. Gli stati iniziali derivati sono profile_incomplete ed entries_incomplete: non anticipano opere, pagamenti o conferma definitiva.

Il catalogo pubblico e la discovery delle proprie iscrizioni usano capability SQL ristrette, senza accesso generico ai dati protetti. L'organizzatore consulta esclusivamente gli snapshot delle iscrizioni del proprio tenant; non accede al profilo globale della persona.

La creazione della bozza inserisce anche un evento outbox registration.started nella stessa transazione. Il payload minimo della ricevuta (destinatario, nomi, contatto e riferimento) è cifrato con JOB_PAYLOAD_KEY; il worker costruisce il link e invia senza leggere le tabelle delle iscrizioni. Una richiesta ripetuta restituisce la stessa bozza senza nuovi eventi. Retry e limite exactly-once SMTP restano quelli del provisioning. Nessun invio retroattivo per iscrizioni già esistenti.

## Isolamento delle verifiche

I runner caricano soltanto .env.test.local, validano destinazioni locali note e usano lumio_test, Redis DB 15 e Mailpit SMTP 1026 / HTTP 8026. La CI esegue lo stesso bootstrap. Web e worker manuali restano su lumio, Redis DB 0 e Mailpit 1025/8025. Non sono necessari nuovi package o servizi cloud.

## Interfaccia e copertine del concorso

Componenti locali nel web per header, navigazione organizzativa, icone SVG e copertine; nessun package UI o libreria icone aggiuntivi. Colori e spaziature sono definiti nel CSS globale, con layout responsive. I collegamenti dell'editor spostano il focus visivo tra sezioni senza nascondere campi o perdere dati non salvati.

La copertina amministrativa è facoltativa e distinta dai media delle opere. Sharp 0.35.5 (già presente indirettamente con Next, ora dipendenza diretta esplicita) valida e ridimensiona l'immagine entro limiti stretti. Per il bootstrap, il solo derivato WebP è conservato in Contest.coverData (massimo 1 MB), con SHA-256 per cache e audit. Non si conserva l'originale di questa copertina modificabile; il requisito di originali immutabili continua a valere per le fotografie dei partecipanti implementate in F3.

La scelta bytea evita un servizio di storage anticipato e rende la copertina persistente anche su hosting senza disco durevole. Prima di grandi volumi sarà da valutare object storage dedicato. Liste e audit contengono solo il digest, mai il contenuto binario. Creazione concorso e caricamento facoltativo sono richieste distinte: se l'immagine fallisce, il concorso resta salvato e il modulo permette il retry senza duplicarlo.

La cache globale del client database confronta la forma degli enum scalari generati, stabile tra bundle server diversi. Evita di disconnettere pool ancora in uso quando una pagina e una API importano factory equivalenti con identità JavaScript diverse, mantenendo l'invalidazione quando cambiano modelli o campi.

Home ed Esplora sono dinamiche e leggono la capability `closing_edition_catalog()` prima del rendering. Il carosello riceve esclusivamente riepiloghi pubblici serializzabili; non carica immagini di concorsi nascosti e non richiede dipendenze aggiuntive. I timestamp sono confrontati in PostgreSQL; le date sono visualizzate in Europe/Rome. Il client rimuove le slide scadute, mette in pausa al focus/hover e non ruota con riduzione del movimento. Con un solo concorso non presenta controlli di rotazione. L’immagine illustrativa precedente non è più usata nell’introduzione.

## Media condivisi — F3

`packages/media` è un confine reale condiviso dal web (storage create-only e sniff del formato) e dal worker (decodifica e derivati); usa Sharp già fissato a 0.35.5 e Zod esistente. Entry usa il codice sezione della configurazione congelata dell’iscrizione, non l’ID di una sezione di bozza. Photo è lo slot logico, PhotoRevision conserva il riferimento immutabile a originale, SHA-256, dimensione e regole. PhotoProcessing separa lo stato operativo dai dati immutabili. Un codice UUID casuale dell’opera prepara la futura mappatura anonima, che non viene esposta al client o a una giuria in questa fase.

L’upload verifica ownership e finestra delle iscrizioni, limita lo stream prima di decodificarlo, serializza le modifiche dell’iscrizione e scrive lo storage con creazione esclusiva. Salvataggio revisione, stato pending, evento `photo.process` e audit sono transazionali. Un ID di upload rende i retry degli stessi byte idempotenti; Redis contiene esclusivamente l’ID outbox. Il worker accede alla sola revisione del job, verifica SHA-256, valida le regole e scrive un derivato WebP distinto. Retry con originale/derivato già presenti non li sovrascrivono.

Se il processo termina dopo la scrittura e prima del commit possono restare file orfani non consultabili dalle API: vanno riconciliati in manutenzione confrontando le chiavi DB, senza cancellare originali referenziati. La cancellazione utente è logica; retention e cancellazione definitiva richiedono una futura procedura esplicita. Nessuna promessa di scansione antivirus: file non validati restano privati, gli originali vengono serviti solo in download al proprietario e le anteprime solo dopo decodifica riuscita.

Il caricamento multiplo usa richieste individuali limitate a due trasferimenti concorrenti, con stato/progresso per file. Un portfolio assegna la selezione alle sole posizioni libere; una sezione single crea un’opera distinta per ogni file, con titolo scelto prima dell’upload oppure composto da nome comune e numero. Nome file e File restano nella coda browser, non nei dati persistiti. L’ID client della creazione opera rende idempotenti anche i retry con risposta persa prima di ricevere il parent ID; ownership e sezione sono verificate sul record esistente. Le revisioni mantengono il proprio ID di upload durante i retry. Non viene ritrasmesso ciò che la coda ha già confermato come salvato.

## Trascinamento e titoli delle fotografie

La selezione multipla viene preparata nel browser prima dell’upload: titoli individuali richiesti per tutte le nuove foto oppure un nome comune con numerazione. Le sezioni single restano opere distinte; i portfolio conservano un solo contenitore. La migrazione 13 aggiunge Photo.title nullable (max 200 caratteri) come metadato logico modificabile dal proprietario durante la finestra aperta: non modifica PhotoRevision o i byte originali. La sostituzione mantiene il titolo, salvo una nuova scelta esplicita. Il titolo non viene copiato nei derivati o nei job. Rimozione foto e opera aggiornano la vista e la coda browser; le righe originali/revisioni restano conservate. Drag/drop accetta file dal dispositivo, senza scaricare URL o percorrere cartelle ricorsivamente.

## Policy fotografica FIAF per sezione

Il risolutore puro `@lumio/media/photo-policy` è condiviso da browser, upload e
worker. L'ID della policy ordinaria 2027 è distinto dal profilo; il JSON revisionato
la associa al profilo esatto e usa la classificazione per codice locale.
Le regole effettive non cambiano i campi globali. Il worker combina le regole
globali di PhotoRevision con il contesto normativo dello snapshot immutabile
dell'iscrizione, proiettato da `photo_policy_context` per il solo job pending.
Nessun lookup dell'edizione corrente o rivalutazione dello storico senza policy.
Migrazione 14 prima del nuovo worker; nessun cambiamento a Prisma o ai trigger.
Il nuovo worker deve sostituire tutte le vecchie istanze prima del nuovo web:
quelle precedenti ignorano la policy nello snapshot e applicano solo le regole
globali. Sequenza e limiti di rollback sono descritti in DEPLOYMENT.md.

## B2.4 — Percorso organizzatore e ammissioni

Le decisioni amministrative sono separate dagli esiti tecnici e dal manifest.
Un contatore SQL dei contenuti rende obsolete le decisioni anche se l'utente
ripristina un vecchio titolo. Il congelamento verifica l'ammissione corrente
sotto lock, senza modificare i manifest già esistenti. Le proiezioni per la
valutazione amministrativa sono distinte da quelle anonime della giuria.

Notifiche e batch email condividono la transazione della decisione; la consegna
riutilizza outbox, BullMQ e trasporto esistenti. Vedere
[WORK-ADMISSION.md](WORK-ADMISSION.md) per contratti e limiti operativi.
