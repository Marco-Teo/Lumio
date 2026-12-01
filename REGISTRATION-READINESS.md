# Riepilogo di prontezza dell'iscrizione — incremento 1

## Implementato

`GET /api/registrations/:registrationId/readiness` è una lettura privata per il
proprietario con sessione valida ed email verificata. Non richiede MFA al
partecipante e non concede privilegi amministrativi. Le risposte sono `no-store`.
Una sessione mancante/invalida/scaduta riceve 401, un account non verificato 403;
un'iscrizione inesistente o altrui non è distinguibile tramite il servizio (404).

Non c'è UI, comando POST, tabella di invio, nuovo stato persistente o blocco delle
modifiche. `submission.available` è sempre `false`: il riepilogo non invia nulla.
`readyAtObservation` descrive solo i requisiti osservati per il futuro percorso
gratuito; non promette l'accettazione di una richiesta successiva.

## Contratto

- `schemaVersion: 1`, `observedAt` e `contentToken` identificano la lettura.
- `profileComplete` riusa `snapshotProfile` e `profileStatus`: nome, cognome, paese
  dell'iscrizione, non del profilo globale eventualmente cambiato.
- `technicalComplete` richiede profilo completo, almeno un'opera attiva e criterio
  tecnico superato per tutte le opere attive. Non impone una presenza in ogni sezione.
- `availability` distingue organizzazione attiva, edizione pubblicata, stessa
  versione, finestra `unconfigured/upcoming/open/closed` e gratuità.
- `works` contiene ID proprietario, sezione, titolo, esito tecnico, posizioni/stati
  delle fotografie correnti e ammissione amministrativa separata. Il rifiuto
  amministrativo non rende tecnicamente invalida un'opera pronta.
- `problems` contiene codici e messaggi italiani, con eventuali `entryId` e
  `position`. Distingue dati mancanti, opera incompleta, `pending`, `failed`,
  `rejected`, revisione o elaborazione mancanti e indisponibilità dell'edizione.

Nessun nome/email del partecipante, originale, chiave storage, URL file o codice
anonimo è aggiunto al contratto. La lettura non decodifica fotografie e non verifica
nuovamente file o hash sul disco: usa gli esiti persistenti delle verifiche esistenti.

## Coerenza e riuso

Il servizio usa una transazione `RepeatableRead`, l'accesso proprietario esistente
e `admission_owner_states`. La capability nuova `registration_readiness(text)`
chiama `jury_technical_candidate` senza cambiarla: numero di foto previsto dalla
sezione nello snapshot e tutte le revisioni correnti `ready`. Non usa l'ultima
revisione pronta se la corrente è fallita. Opere/foto inattive non contribuiscono
alla completezza; lo storico resta intatto.

Le spiegazioni TypeScript non decidono nuovamente quantità o validità delle foto:
interpretano il risultato tecnico autorevole e gli stati osservati. Le regole
fotografiche, comprese quelle FIAF, restano quelle già applicate da upload/worker.

Il token è SHA-256 del JSON canonico PostgreSQL versionato: iscrizione/versione,
profilo e configurazione congelati, timestamp documenti, contenuti delle opere e
contatori `admission_content`, posizioni e revisioni correnti, stati tecnici.
L'ordine è deterministico. Include opere inattive per rilevare rimozioni e ritorni
ai contenuti precedenti; non dipende dal solo `Registration.version`.
Non include l'orario di lettura né le decisioni amministrative. Non è una credenziale,
non autentica il client e non prenota la finestra: disponibilità, sessione e dati
andranno ricontrollati sotto lock dal futuro comando di invio.

## Migrazione e privilegi

`202612010024_registration_readiness` crea soltanto una funzione SQL `STABLE`,
`SECURITY DEFINER`, con `search_path=pg_catalog,public`. Il proprietario è il ruolo
di migrazione `lumio_migrator`, verificato nei test. Il filtro verifica utente
verificato, persona proprietaria e contesto tenant prima di produrre il risultato.

Il solo nuovo privilegio runtime è `EXECUTE registration_readiness(text)` per
`lumio_app`. EXECUTE è revocato a PUBLIC e worker. Non sono aggiunti grant sulle
tabelle o su `jury_technical_candidate`/`admission_content`; RLS, ammissioni,
congelamento e pubblicazioni non sono modificati. Non c'è SQL dinamico.

Come nelle altre capability proprietarie, il contesto GUC viene impostato dal
backend fidato dopo la verifica della sessione HTTP. Non è una protezione contro
un backend compromesso o un operatore in possesso delle credenziali runtime.

Applicare la migrazione prima del nuovo web sul target espressamente autorizzato.
Senza funzione la nuova lettura fallisce senza fallback permissivo. Il worker non
cambia; rollback del web lascia una funzione di lettura inutilizzata. Questo
intervento autorizza l'applicazione solo a `lumio_test` e database temporanei di
verifica, non a `lumio` o produzione. Nessuna riscrittura di dati o snapshot.
