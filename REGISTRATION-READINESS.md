# Prontezza e invio definitivo delle iscrizioni gratuite

## Stato implementato

L'incremento 1 introduce il riepilogo di sola lettura. L'incremento 2 aggiunge
il comando server di invio definitivo, la ricevuta persistente e il blocco dei
contenuti inviati. Il 3A aggiunge l'interfaccia di conferma; il 3B aggiunge
l'email asincrona di conferma definitiva. L'email `registration.started` esistente
conferma l'apertura della bozza, non il suo invio definitivo.

Le verifiche locali non costituiscono una dichiarazione di prontezza per la
produzione. Non sono introdotti pagamenti, votazioni o pubblicazioni di risultati.

## Endpoint e autorizzazione

- `GET /api/registrations/:registrationId/readiness`: riepilogo del proprietario.
- `POST /api/registrations/:registrationId/submission`: invio con corpo strict
  `{ schemaVersion: 1, contentToken }`.
- `GET /api/registrations/:registrationId/submission`: ricevuta oppure `null`
  quando l'iscrizione non è stata inviata.

Tutti richiedono sessione valida ed email verificata. Non richiedono MFA al
partecipante e non concedono privilegi amministrativi. Le risposte sono
`no-store`; il POST applica il controllo Origin esistente. Una sessione mancante
o invalida riceve 401, un account non verificato 403; iscrizioni inesistenti o
altrui non sono distinguibili tramite il servizio (404). Il client non può
imporre proprietario, tenant, timestamp o contenuto della ricevuta.

## Contratto del riepilogo

- `schemaVersion: 1`, `observedAt` e `contentToken` identificano la lettura.
- `profileComplete` riusa `snapshotProfile` e `profileStatus`: nome, cognome e
  paese dello snapshot dell'iscrizione, indipendenti dal profilo globale.
- `technicalComplete` richiede profilo completo, almeno un'opera attiva e criterio
  tecnico superato per tutte le opere attive. Non impone opere in ogni sezione.
- `availability` distingue organizzazione attiva, edizione pubblicata, versione
  corrispondente, finestra `unconfigured/upcoming/open/closed` e gratuità.
- `readyAtObservation` descrive completezza e disponibilità osservate; da solo
  non verifica l'adesione alla policy né l'assenza di una ricevuta precedente.
- `submission.policySupported` indica la policy esplicita supportata e gratuita.
- `submission.alreadySubmitted` indica la presenza della ricevuta persistente,
  disponibile separatamente in `submission.receipt`.
- `submission.canSubmitNow` combina policy supportata, assenza di ricevuta e
  assenza dei problemi osservati, inclusa la finestra aperta. Non prenota l'invio:
  il POST ricontrolla tutto transazionalmente.
- `submission.available` è mantenuto per compatibilità con il contratto
  dell'incremento 2: significa policy supportata senza ricevuta. Non significa
  «inviabile adesso». Per nuove interfacce usare i campi espliciti sopra.
- `works` espone ID proprietario, sezione, titolo, esito tecnico, posizioni/stati
  delle fotografie correnti e ammissione amministrativa separata.
- `problems` spiega dati mancanti, opere incomplete, fotografie `pending`,
  `failed`, `rejected`, revisione/elaborazione mancante e indisponibilità.

I nuovi campi sono additivi: i significati dei campi precedenti non cambiano.
Il riepilogo non espone nome/email del partecipante, originali, storage key,
URL privati o codice anonimo. Non decodifica fotografie né riverifica file e hash
sul disco: riusa gli esiti persistenti delle verifiche tecniche.

## Policy, transazione e immutabilità

La configurazione deve contenere esplicitamente
`submissionPolicy: { id: 'free-submission-v1' }` e `paymentMode: 'free'`.
La policy può essere impostata nelle bozze tramite i percorsi server esistenti;
non esiste ancora un selettore UI. Non viene aggiunta automaticamente alle
edizioni già pubblicate o agli snapshot storici. Le configurazioni a pagamento
non possono attivarla. Lettura storica e validazione delle nuove configurazioni
rimangono separate.

Il POST acquisisce lock nell'ordine organizzazione, edizione, iscrizione.
Rilegge i dati, verifica sessione e proprietà, policy, stato dell'organizzazione,
edizione/versione, contentToken e completezza. Il punto finale di ammissione usa
`clock_timestamp()` e la finestra `[opensAt, closesAt)`, non l'ora di inizio della
transazione. La sessione viene ricontrollata anche dopo l'attesa dei lock.

`registration_submission` conserva una sola riga per iscrizione, timestamp,
versione del contratto, token e snapshot dei contenuti con riferimenti alle
revisioni. Ricevuta ed evento `registration.submitted` sono atomici. Doppio clic
e retry restituiscono la stessa ricevuta senza duplicare eventi. Dopo un invio
già acquisito, il proprietario con sessione valida può recuperarne la ricevuta o
ripetere il comando anche dopo scadenza, archiviazione o sospensione.

Servizi e trigger impediscono modifiche successive ai dati dell'iscrizione,
opere, titoli, fotografie e nuove revisioni. Il profilo personale globale resta
modificabile. Le elaborazioni tecniche precedenti possono terminare: non viene
bloccata `photo_processing`. Gli originali rimangono immutabili.

L'invio del partecipante non equivale all'ammissione amministrativa. Una decisione
di rifiuto non rende tecnicamente incompleta un'opera pronta. Le decisioni
amministrative restano consultabili e seguono le proprie regole; congelamento e
rilascio alla giuria rimangono operazioni separate. Nessun manifest precedente è
modificato o reinterpretato dall'invio definitivo.

## Content token e criterio tecnico

Il GET usa `RepeatableRead`, l'accesso proprietario e `admission_owner_states`.
La capability `registration_readiness(text)` riusa `jury_technical_candidate`:
numero di fotografie della sezione e tutte le revisioni correnti `ready`.
Non sostituisce una revisione corrente fallita con una precedente pronta.
Opere e fotografie inattive non contribuiscono alla completezza.

Il token è SHA-256 del JSON canonico PostgreSQL versionato: iscrizione/versione,
profilo e configurazione congelati, timestamp documenti, contenuti delle opere e
contatori `admission_content`, posizioni, revisioni correnti e stati tecnici.
L'ordine è deterministico. Include opere inattive per rilevare rimozioni e ritorni
a contenuti precedenti; non dipende dal solo `Registration.version`.
Non include l'orario di lettura né le decisioni amministrative. Non è una
credenziale o un'autorizzazione e non sostituisce la nuova verifica sotto lock.

## Migrazioni, privilegi e aggiornamento

Sono necessarie entrambe:

1. `202612010024_registration_readiness`: capability proprietaria di lettura.
2. `202612010025_registration_submission`: tabella, capability di invio/ricevuta e
   trigger di protezione dei contenuti.

Le capability sono `SECURITY DEFINER`, possedute da `lumio_migrator`, con
`search_path=pg_catalog,public`. PUBLIC e worker non possono richiamare le nuove
capability di invio/ricevuta; al web è concesso soltanto EXECUTE. La nuova tabella
ha RLS forzata e nessun accesso diretto per web o worker. Non sono concessi nuovi
privilegi web su `jury_technical_candidate` o `admission_content`.
Il contesto GUC viene impostato dal backend fidato dopo la verifica HTTP:
non protegge da un backend compromesso o dal possesso delle credenziali runtime.

Su un target espressamente autorizzato: verificare backup e ripristino, applicare
le migrazioni mancanti con la procedura Prisma del progetto, verificare checksum
e privilegi. Per il 3B rispettare l'ordine migrazioni fino alla 29, aggiornamento completo
dei worker, aggiornamento del web. Non usare reset o `db push`. Senza migrazione 25 anche alcune letture
del nuovo web falliscono: non esiste fallback permissivo.

Il rollback del solo web non annulla gli invii e non rimuove i trigger: i contenuti
già inviati restano bloccati anche con un web precedente, che potrebbe mostrare
comandi di modifica destinati a fallire. Non cancellare ricevute e non disabilitare
trigger per aggirarlo. Serve una procedura di rollback compatibile con i dati già
inviati. Le verifiche automatiche usano esclusivamente database isolati di test;
questa documentazione non autorizza applicazioni a `lumio` o produzione.

## Email definitiva (3B)

La migrazione `202612020029_outbox_event_integrity`, dopo la 28 della giuria,
protegge tutti gli eventi con un trigger BEFORE UPDATE. Sono immutabili id, type,
organizationId, registrationId, invitationId, photoRevisionId, admissionBatchId,
payload e createdAt. Il confronto OLD/NEW usa IS DISTINCT FROM, inclusi i NULL.
Non richiede SECURITY DEFINER né nuovi privilegi. Gli UPDATE senza cambiamenti
effettivi a questi campi sono consentiti. Nessun aggiornamento retroattivo dei dati.

status, attempts, lastErrorCode, updatedAt e availableAt restano operativi secondo
RLS e grant esistenti. La 29 non aggiunge una macchina a stati né cambia i retry.
Prima di attivare il web 3B applicare le migrazioni fino alla 29, quindi aggiornare
tutti i worker e infine il web. La protezione resta attiva dopo rollback del web.
Gli eventi falliti si recuperano senza modificarne l'identità o il contenuto.

La migrazione `202612020026_submission_confirmation` estende i CHECK outbox e
aggiunge una policy INSERT proprietaria, senza nuove tabelle, colonne o grant.
Riusa la capability di ricevuta per verificare l'invio persistito, il contesto
tenant e la visibilità dell'iscrizione. Non modifica la migrazione 25.

La successiva `202612020027_submission_outbox_rls` aggiunge una policy
RESTRICTIVE per INSERT: il controllo vale anche quando `outbox_platform` concede
l'inserimento al Super Admin. Per gli altri tipi di evento il predicato è vero,
quindi restano valide le autorizzazioni precedenti. I NULL nel controllo della
conferma sono rifiutati. Le migrazioni 1–26 rimangono invariate e non sono
concessi nuovi privilegi. La capability SECURITY DEFINER già presente verifica
ricevuta, proprietà, email verificata e tenant senza accesso diretto del web alla
tabella delle ricevute. La 27 è necessaria prima di aggiornare worker e web.

Il servizio accoda `registration.submission-confirmed` nella transazione di
ricevuta e audit. Il payload minimo è cifrato e validato: destinatario, concorso,
edizione, riferimento e data sono fissati all'invio. Un errore di accodamento
annulla la transazione; un errore SMTP successivo non annulla l'iscrizione.
Una ricevuta preesistente non genera email retroattive. L'unicità
`(type, registrationId)` gestisce i concorrenti senza riscrivere il payload
né riattivare eventi completati o falliti.

Il worker mantiene cinque tentativi con backoff esponenziale e stato persistente.
Gli eventi definitivamente falliti richiedono un recupero operativo esplicito,
non un nuovo POST del partecipante. SMTP non garantisce consegna esattamente
una volta: un crash dopo l'accettazione SMTP ma prima del commit può duplicarla.
Il link richiede il normale login e non contiene token di autenticazione.
Nessuna fotografia viene allegata; l'ammissione amministrativa resta separata.
Mailpit locale non dimostra consegnabilità reale o prontezza produttiva.
