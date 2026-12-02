# Deployment

## Upgrade 3B — email di invio definitivo

Su un target autorizzato, dopo backup verificato:

1. Applicare `202612020026_submission_confirmation` e poi
   `202612020027_submission_outbox_rls`, quindi la 28 e
   `202612020029_outbox_event_integrity`, rispettando l'ordine versionato.
2. Aggiornare completamente tutti i worker.
3. Solo dopo aggiornare il web, che inizierà a produrre il nuovo evento.

Non lasciare vecchi worker a consumare `registration.submission-confirmed`:
lo tratterebbero come evento non valido. Nessun backfill degli invii esistenti.
La migrazione conserva indici univoci e FK, senza nuovi privilegi di tabella.
Un rollback del web non rimuove eventi o invii; finché esistono eventi nuovi
da elaborare mantenere worker capaci di gestirli. Non cancellare ricevute.

Il fallimento email non revoca l'invio definitivo. Dopo cinque tentativi un
evento rimane `failed`: il recupero operativo deve riutilizzare lo stesso evento
in modo controllato, non duplicarlo. Dopo accettazione SMTP e crash prima del
commit sono possibili email duplicate. Non è promessa consegna esattamente una volta.
Verificare trasporto reale e monitoraggio prima del lancio; Mailpit è solo locale.

La 27 aggiunge un guard RLS RESTRICTIVE solo per INSERT delle conferme definitive:
anche la policy permissiva Super Admin deve rispettare proprietà, tenant e ricevuta
persistita. Nessun nuovo grant o accesso diretto alla tabella delle ricevute.
Non abilitare il produttore web con la sola 26; applicare anche la 27.

La 29 aggiunge un trigger BEFORE UPDATE senza SECURITY DEFINER: ID, tipo,
associazioni, payload e data di creazione non possono essere riscritti, anche
dal contesto Super Admin o dal worker. Non modifica righe esistenti, RLS o grant.
Stato, tentativi, ultimo errore, updatedAt e availableAt restano aggiornabili
secondo i permessi esistenti. Il recupero operativo riusa l'evento originale:
non correggere payload o destinatario tramite UPDATE. Non disabilitare il trigger
per aggirare gli errori. Un rollback applicativo mantiene attiva l'immutabilità.

## Upgrade B2.3b — area giuria

Dopo 19→20, applicare `202611250021_jury_discovery` sul database autorizzato
prima del web B2.3b. Worker invariato, nessun backfill o rilascio automatico.
Senza la funzione, il nuovo elenco fallisce chiuso. Rollback a B2.3a lascia solo
una funzione di lettura inutilizzata: non cancellare manifest, copie o audit.
La migrazione è verificata soltanto sui database di test, senza deployment.

La griglia scarica PNG completi per creare miniature temporanee nel browser:
non sostituisce una futura ottimizzazione protetta della banda. Mantenere volumi
privati e proxy no-store B2.3a; non aggiungere route statiche o CDN pubbliche.

## Upgrade B2.3a — rilascio e consultazione

Applicare prima `202611190019_jury_access` e poi
`202611190020_jury_access_hardening`, dopo 15→16→17→18, sul database
autorizzato, verificare RLS e privilegi, generare Prisma e distribuire insieme
hook MFA e nuove route web. Il worker B2.2 non cambia e non riceve nuovi grant.
La migrazione 20 revoca i vecchi ingressi di attestazione/conferma: distribuire
gli hook before/after e il servizio di conferma aggiornati insieme. Non lasciare
la sola 19 come versione definitiva di B2.3a. Il nuovo web senza 20 fallisce
chiuso; un vecchio hook può continuare l'autenticazione ma non attestare la giuria.
La migrazione è additiva, senza backfill delle sessioni o modifiche ai manifest:
le sessioni esistenti devono completare MFA per i soli nuovi accessi giuria.
Un dispositivo ricordato non sostituisce questa prova; usare TOTP/backup nei
flussi esistenti. Nessuna revoca globale delle sessioni amministrative.

Nessun deployment automatico. In questa sessione soltanto lumio_test e database
temporanei di verifica, nessuna migrazione di sviluppo o produzione. Riutilizzati
PostgreSQL, Redis e volume privato; nessun servizio, segreto o abbonamento nuovo.
L'hash di tutti i PNG al rilascio e di ogni file richiesto aggiunge IO/CPU locali.
La consegna non decodifica immagini né alloca un PNG completo in memoria.
Per replica sono ammessi due trasferimenti per utente e otto globali, con deadline
streaming cinque minuti; un eventuale scaling richiederà limiti condivisi.

Il rilascio usa `releaseImages` nella POST amministrativa giuria esistente con
`data: { editionVersion }`. Nessuna UI giuria o azione automatica in questa fase.
I file restano sul volume privato: non configurare route statiche/CDN verso di esso.
Le risposte devono mantenere no-store/private e Vary Cookie anche dietro proxy;
non introdurre cache, redirect o fallback degli originali.

Rollback applicativo: tornare al web precedente rimuove le nuove route ma lascia
rilasci e copie private. Non cancellare tabelle, audit o manifest per annullare un
rilascio. La sessione senza prova rimane non autorizzata dalla nuova versione;
se la scrittura della prova fallisce l'autenticazione ordinaria può continuare,
ma la giuria resta negata. Nessuna rettifica/sospensione del rilascio disponibile.
B2.3b aggiunge ora UI e scoperta delle edizioni/sezioni assegnate, riusando
questi contratti di consultazione. Voto e risultati restano incrementi separati.

## Upgrade B2.2 — ordine operativo

Nessun deployment è eseguito automaticamente. Sul database autorizzato applicare
prima le migrazioni 15→16→17→`202611190018_jury_images`, verificare RLS/privilegi,
generare il client Prisma e distribuire il nuovo worker; verificarne la health
prima del web che espone il comando esplicito di preparazione. La migrazione 18
è stata applicata soltanto al database isolato di test e a database temporanei
di verifica, mai a sviluppo/produzione.

Si riusano PostgreSQL, Redis e MEDIA_ROOT locali. La coda giuria ha nome derivato
dalla coda esistente con suffisso `-jury-images`, concurrency uno e slot globale
nel database. Il processo figlio deve poter eseguire Node/tsx e accedere al volume
privato. Il filesystem deve supportare hard link sullo stesso volume (provati
localmente su NTFS); in caso contrario la scrittura fallisce senza fallback che
esponga file parziali. Non montare MEDIA_ROOT come directory HTTP statica.

Concorrenza anteprime invariata (tre); il rendering giuria non usa quei tre slot.
Dimensionare la RAM per entrambi: guardia soft del figlio 768 MiB, campionamento
100 ms, timeout 30 s e kill del genitore a 35 s; lease SQL 120 s. Questi controlli
non costituiscono un hard limit del processo o dell'host. Un host da 512 MiB non
è adeguato al caso peggiore. Il limite upload resta 25 MiB/40 MP. Un PNG da 40 MP
può occupare circa 120 MB a 8 bit RGB e 320 MB a 16 bit RGBA, oltre a overhead;
durante la scrittura il partial e il finale sono hard link agli stessi dati,
non una duplicazione del contenuto. Servono spazio per copie, originali e backup.

La supervisione attende l'esito della terminazione dell'albero prima di confermare
il risultato: taskkill /T /F su Windows, gruppo dedicato su POSIX. Serve il diritto
di terminare i processi avviati dallo stesso account. Testati timeout, risposta
valida, limite risorse, risposta malformata e crash su Windows; la soglia RSS è
anche verificata con una lettura simulata, senza provocare un vero OOM dell'host.
Lo slot globale è un limite ai claim validi, non una quota OS distribuita in caso
di processi sospesi o perdita di connettività oltre il lease. Non dimensionare la
macchina assumendo che questo sostituisca un limite fisico della memoria.

Benchmark riproducibile in un processo nuovo per scenario, solo fixture sintetiche
nel media-test, nessun database o Redis:
`node --import tsx apps/worker/src/jury.benchmark.ts noise` oppure `40mp16`.
La RSS comprende anche la creazione della fixture, non è una garanzia di picco
in produzione. Nessun nuovo servizio/abbonamento obbligatorio: i costi incrementali
sono RAM, CPU, disco e backup già ospitati; richiedere esplicitamente la preparazione
evita elaborazioni automatiche al congelamento.

Misure locali B2.2 del 19 novembre 2026, processo nuovo per scenario:

| Scenario                       | Input byte |    PNG byte | Preparazione e storage | Picco RSS KiB |
| ------------------------------ | ---------: | ----------: | ---------------------: | ------------: |
| JPEG rumoroso 8000×5000, 8 bit | 17.778.437 | 117.364.844 |                1801 ms |       473.904 |
| PNG uniforme 8000×5000, 16 bit |  1.071.738 |   1.071.738 |                 102 ms |       244.228 |

Queste prove includono lettura, controllo hash e scrittura, ma non misurano il
carico con tre anteprime contemporanee né tutti i casi RGBA/16 bit. Un arresto
forzato può lasciare un partial aggiuntivo per tentativo fino alla pulizia.

Retry automatici fino a cinque tentativi, poi comando amministrativo esplicito.
Dopo crash, attesa fino a due minuti per recuperare il claim; partial privati
oltre dieci minuti vengono ripuliti al prossimo write nella stessa directory.
Non cancellare copie finali per forzare un retry e non modificare la ricetta v1
in place. Storage corrotto/conflitto immutabile richiede manutenzione verificata.
Per crash dell'host/interruzioni elettriche sono necessari volume durevole,
backup e verifica di integrità; il solo stato ready nel DB non prova che il file
esista ancora. B2.3 dovrà verificarlo prima di un rilascio consultabile.

Rollback: fermare il consumer giuria e lasciare tabelle, manifest e copie private.
Il vecchio worker ignora questa coda, i task restano persistenti e non diventano
accessibili. Non rimuovere la migrazione con task presenti né ripristinare un web
nuovo su schema vecchio. Nessun rollback altera originali o snapshot. Il rilascio
esplicito, le API fotografiche giuria e il voto non sono parte di B2.2.

## Implementato e verificato localmente

Docker Compose definisce PostgreSQL 18.6, Redis 8.10.2 e Mailpit 1.31.6 su loopback, con volume database persistente. Le credenziali sono generate da pnpm env:local. Sul PC di sviluppo privo di Docker i test sono stati eseguiti con PostgreSQL/Mailpit portabili e un port Redis per Windows della stessa versione, riservato allo sviluppo; questi strumenti sono esclusi da Git in .tools.

pnpm dev ascolta su 127.0.0.1:3000. Per build locale usare pnpm build e pnpm start. Liveness verifica HTTP; readiness interroga PostgreSQL e restituisce 503 senza dettagli se indisponibile.

La CI avvia servizi PostgreSQL/Redis/Mailpit effimeri, prepara ruoli e migrazioni, carica il seed e verifica lint, formatting, typecheck, unit, integrazione, E2E e build. Le credenziali dichiarate nel workflow sono esempi sintetici per quei container. La pipeline GitHub-hosted non è stata eseguita senza pubblicazione del repository.

## Staging predisposto, non attivato

render.yaml descrive web service, background worker, Key Value e PostgreSQL 18 in Francoforte, a pagamento. Nessuna risorsa è stata creata; il Blueprint non è stato applicato o validato contro un account Render.

Il database blocca le connessioni pubbliche per default. Il provisioning va svolto da un ambiente operativo fidato nella rete privata, oppure consentendo temporaneamente soltanto l'IP amministrativo e ripristinando subito il blocco. Prima verificare i privilegi CREATEROLE del fornitore: non sostituire lumio_app con un ruolo proprietario per aggirare problemi di provisioning.

Procedura prima dell'attivazione:

1. Verificare costi, regione e requisiti del fornitore; autorizzare separatamente le risorse a pagamento.
2. Configurare il database lumio e i ruoli tramite pnpm db:provision, poi pnpm db:migrate, in un ambiente operativo con credenziali admin/migrazioni separate.
3. Impostare DATABASE_URL del web usando soltanto lumio_app e l'host interno. Non configurare ADMIN_DATABASE_URL o MIGRATION_DATABASE_URL nel servizio HTTP.
4. Impostare APP_URL HTTPS definitivo, EMAIL_FROM verificato, SES in eu-central-1 e credenziali IAM limitate all'invio email. Non impostare LUMIO_LOCAL_TEST.
5. Distribuire manualmente. pnpm start:hosted ascolta su 0.0.0.0 e usa PORT fornita dalla piattaforma. Readiness deve passare prima di considerare operativo lo staging.
6. Provare verifica email, reset, MFA e isolamento; verificare backup e restore prima di usare dati reali.

Nessuna migrazione automatica nel processo HTTP. Il Blueprint usa una replica perché il rate limit è in memoria. Aggiornamenti schema distruttivi e rollback dati richiedono procedure dedicate; non sono automatizzati.

Riferimenti: [Blueprint](https://render.com/docs/blueprint-spec), [backup](https://render.com/docs/postgresql-backups). Storage fotografico e pagine pubbliche dei concorsi restano successivi.

## Avvio worker e recupero

pnpm worker carica apps/worker/.env.local; non carica il file privilegiato .env. Health locale su /health della porta WORKER_HEALTH_PORT (default 3103), senza esposizione pubblica. SIGINT/SIGTERM interrompono il polling e attendono i job attivi prima di chiudere connessioni e database.

Per l'upgrade F0.2 eseguire env:worker prima di db:provision e db:migrate; poi riavviare web e worker. Redis Compose usa AOF e noeviction. Playwright avvia il worker di test sulla health 3102 e lo chiude al termine. Il worker manuale può restare acceso dopo la configurazione isolata dei test: usa database e Redis diversi.

Il Blueprint prepara un Key Value privato con noeviction/persistenza e un background worker nella stessa regione. Prima dell'attivazione configurare WORKER_DATABASE_URL usando soltanto lumio_worker e la stessa APP_URL del web. Impostare nei due servizi lo stesso JOB_PAYLOAD_KEY di 64 caratteri hex casuali, attraverso il secret manager del fornitore. Nessun secret auth o credenziale admin/migrazioni deve essere configurato nel worker.

In caso di Redis indisponibile, le richieste di provisioning restano confermate in PostgreSQL e il dispatcher riprova. Dopo perdita della queue, gli eventi queued vengono ricreati dalla riconciliazione. Gli eventi failed richiedono reinvio esplicito dalla console. Se un'organizzazione era sospesa, riattivarla e reinviare gli inviti rimasti senza consegna. Non cancellare l'outbox per sbloccare una consegna.

Restano da verificare sull'account remoto: Blueprint, privilegi del provider, consegna SES reale, costi e restore. Nessuna di queste attività è stata attivata automaticamente.

## Upgrade F1

Nessun servizio o segreto aggiuntivo. Applicare `pnpm db:migrate` con la credenziale migrator, generare il client con `pnpm db:generate`, eseguire i controlli e distribuire/riavviare il web. Le nuove tabelle e policy non richiedono credenziali privilegiate al web o al worker. Nessuna risorsa cloud è stata attivata per questa fase.

## Upgrade F2 e test isolati

F2 richiede la settima e l'ottava migrazione, poi generazione del client e riavvio di web e worker. Il worker aggiornato deve gestire registration.started prima di accettare nuove iscrizioni. Nessuna nuova dipendenza o servizio di produzione. Il catalogo pubblico mostra solo edizioni pubblicate di organizzazioni attive; la data UTC determina l'accesso alle bozze di iscrizione.

Per i test locali usare `pnpm env:test`, avviare mailpit-test e poi `pnpm test:setup`. Test SMTP/HTTP su 1026/8026, database lumio_test, Redis DB 15. Non configurare LUMIO_TEST_MODE né distribuire .env.test.local nei servizi remoti. La CI usa gli stessi runner e una Mailpit dedicata; non contiene credenziali SES o destinatari reali.

## Upgrade interfaccia e copertine

Installazione con lockfile, nona migrazione e generazione del client prima di riavviare il web. Nessuna variabile ambiente o risorsa cloud nuova. Sharp è una dipendenza runtime esplicita del web: mantenere il build nativo approvato già nel workspace pnpm. Le copertine sono incluse nei backup PostgreSQL; non dipendono dal disco del server web. Non è stato attivato storage fotografico per le opere.

## Upgrade carosello concorsi

Applicare anche la migrazione `202611020010_closing_editions` prima di avviare il web: Home ed Esplora usano ora la funzione SQL dei concorsi in scadenza e sono dinamiche. Nessuna nuova variabile ambiente o risorsa esterna. La migrazione non modifica concorsi, iscrizioni o fotografie esistenti.

## Upgrade F3 e storage privato

Eseguire installazione con lockfile, `pnpm db:migrate` (migrazioni 11 e 12), `pnpm db:generate`, poi riavviare web e worker. In locale non servono nuove variabili: entrambi usano `.data/media` nella root; non usare questo percorso come directory pubblica. I test ignorano MEDIA_ROOT e usano `.data/media-test`, con i medesimi percorsi tra processo web e worker. Aggiungere al backup sia database sia originali/derivati mantenendo coerenti i riferimenti; i soli backup PostgreSQL non bastano più per F3.

Per hosting è obbligatorio `MEDIA_ROOT` assoluto su volume durevole e privato condiviso, con identiche chiavi per web e worker. La topologia Render a servizi separati del Blueprint non condivide questo filesystem: non rilasciarla come soluzione F3 senza uno storage condiviso/adapter remoto e una verifica di restore. Nessun servizio è stato attivato. Restare su singola replica; limiti upload attualmente in memoria. Dimensionare la RAM per decoder e concurrency worker (massimo tre job), provando il carico prima della produzione.

Gli errori transitori di storage seguono cinque tentativi della coda. Errori fotografici sono esiti rejected senza retry; errori esauriti diventano failed con messaggio comprensibile. Il partecipante può ricaricare una nuova revisione. Non azzerare o riscrivere revisioni per riparare un file. I file orfani da crash prima del commit richiedono riconciliazione operativa; la retention automatica non è implementata.

## Upgrade titoli e interazione foto

Applicare anche `202611020013_photo_titles` e rigenerare il client prima di aggiornare il web. Nessuna nuova variabile ambiente, dipendenza o risorsa. I titoli esistenti delle opere restano invariati; le fotografie precedenti hanno titolo nullo e vengono mostrate con la loro posizione. Trascinamento, preparazione dei nomi e icona cestino non cambiano la conservazione degli originali.

## Upgrade policy fotografica FIAF 2027

La migrazione `202611170014_photo_policy_context` è additiva: crea soltanto la
funzione di lettura normativa per il worker. Non modifica colonne, originali,
snapshot, regole globali o trigger delle revisioni. Il vecchio worker non conosce
la policy e potrebbe accettare file incompatibili se resta attivo dopo il nuovo
web. Non fare un rollout misto dei due worker dopo l'attivazione della policy.

1. Conservare backup coerenti e artefatti/versioni del rilascio; sospendere
   temporaneamente pubblicazioni e caricamenti durante il passaggio.
2. Applicare la migrazione con il ruolo migrator sul database autorizzato.
   Verificare proprietario `lumio_migrator`, `SECURITY DEFINER`, search_path
   fissato ed EXECUTE solo a worker/proprietario, senza SELECT aggiuntivi.
3. Arrestare con shutdown ordinato tutte le vecchie istanze worker e attendere
   i job in corso. Con il nuovo web ancora non attivo, avviare soltanto i nuovi
   worker, con lo stesso storage privato e lo stesso database.
4. Verificare la versione effettiva di ogni worker e la funzione SQL, oltre a
   `/health`: il controllo di salute corrente verifica DB/Redis ma non certifica
   la versione del validatore o la presenza della capability. Prima del rilascio,
   provare su staging un file valido e uno incompatibile, più una revisione legacy.
5. Distribuire il nuovo web e verificare conferma, salvataggio, riapertura e
   pubblicazione della policy. Riabilitare pubblicazioni e caricamenti e
   monitorare gli esiti dei job. Nessuna rivalutazione automatica dello storico.

Se il worker parte prima della migrazione, i job fotografici possono fallire ed
esaurire i retry: correggere la distribuzione prima di riaprire i caricamenti.
Non azzerare gli stati o sovrascrivere revisioni per il recupero.

Rollback: prima che sia salvata qualsiasi configurazione con la nuova policy è
possibile tornare ai binari precedenti lasciando la funzione additiva installata.
Dopo il primo salvataggio, il vecchio web con schema strict non legge il nuovo
campo; dopo la pubblicazione, il vecchio worker ignorerebbe la policy. Sospendere
le operazioni interessate e usare un fix compatibile con gli snapshot esistenti:
non rimuovere il campo, non riscrivere snapshot e non tornare al decoder precedente.

## Upgrade B2.1 — preparazione giuria

Nessun servizio, segreto, volume o nuova configurazione del worker. Applicare
`202611190015_jury_foundations`, `202611190016_jury_invitations_calendar` e
`202611190017_jury_assignment_revocation` con
migrator sul database autorizzato, verificare le sette tabelle con RLS forzata e le capability (proprietario migrator,
search_path fisso, EXECUTE non pubblico, nessun nuovo grant worker), generare
il client Prisma e solo dopo aggiornare il web. In questa sessione la migrazione
è stata provata soltanto su lumio_test e database temporanei di verifica.

Il codice aggiunge solo API/UI per inviti e calendario, non consultazioni delle
opere. La seconda migrazione revoca l'EXECUTE della vecchia attivazione diretta:
non distribuire il solo codice della base B2.1 che la usava. Lo stato frozen
prepara i riferimenti immutabili e non distribuisce file. Gli inviti sono
notificati nell'account, non tramite email: non serve configurare un trasporto.
Non avviare B1 nel worker attuale come conseguenza di questo aggiornamento.
Prima di B2.2 restano necessarie misure di memoria, spazio e concorrenza.
Localmente si riutilizzano PostgreSQL, Redis e Mailpit esistenti a 0 € di costi
infrastrutturali aggiuntivi; database e audit occupano comunque spazio locale.

Rollback applicativo: è possibile tornare al web precedente lasciando installata
la migrazione additiva. I nuovi trigger continuano a impedire conflitti di ruolo
anche nei vecchi percorsi di accettazione invito/iscrizione. Non rimuovere tabelle,
trigger o FK dopo la creazione di incarichi/manifest e non cancellare manifest
per annullare una selezione: le rettifiche richiedono un futuro flusso versionato.
Nessuna migrazione o distribuzione automatica su sviluppo/produzione.

## B2.4 — Ordine di distribuzione (non eseguito automaticamente)

La migrazione `202611250022_work_admission` aggiunge ammissioni, contatore dei
contenuti, notifiche, preferenza email e batch, mantenendo i manifest storici.
Prima fare backup e verificare la migrazione in un ambiente isolato.

1. Applicare la migrazione 22 dopo la 21, con autorizzazione dell'operatore.
2. Aggiornare tutte le istanze worker; fermare quelle precedenti prima di abilitare
   la nuova interfaccia. I vecchi worker non riconoscono `admission.digest`.
3. Distribuire il web aggiornato e verificare ammissione, notifica proprietaria,
   outbox e preparazione giuria con dati sintetici.

Non rimuovere tabelle, decisioni o notifiche per un rollback. Dopo la creazione
di eventi B2.4 conservare un worker compatibile finché esistono eventi da gestire.
Un web precedente non offre l'interfaccia di ammissione e i nuovi congelamenti
rimangono correttamente bloccati dal database. Non aggirare il controllo SQL.
Nessun trasporto email remoto è configurato automaticamente.

La colonna `availableAt` usa un default non volatile. Restano necessari lock DDL
e verifiche dei vincoli sui record esistenti: misurare l'upgrade su una copia
realistica prima del rilascio; non è promesso un aggiornamento senza interruzioni.

## B2.4.1 — Proiezioni delle notifiche

Applicare la migrazione `202611260023_admission_notification_projection` dopo la 22
e prima del nuovo web. Non modifica dati o strutture tabellari; aggiunge capability
di lettura proprietarie. Il worker e i contratti outbox non cambiano. Il vecchio
web resta compatibile dopo la migrazione; il nuovo richiede entrambe le funzioni.
Non distribuire il nuovo web su un database ancora fermo alla migrazione 22.
I test usano soltanto database isolati. L'applicazione della 23 al database locale
`lumio` richiede autorizzazione esplicita, distinta dalle verifiche automatizzate.
