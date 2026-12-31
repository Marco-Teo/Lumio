# PLAN-03 — Architettura e dati di Lumio

Questa mappa collega i requisiti del [PRD](PRD.md) ai componenti esistenti.
La [roadmap](ROADMAP.md) conserva le priorità. Riferimenti locali verificati
su `main` a `0135432` e su `feature/jury-voting` a `75dc5af`.
La [specifica B3.4](JURY-VOTING-B3.4.md) descrive il futuro. Inventario statico, senza interrogare database o servizi.

## 1. Percorso attuale dei dati

Le frecce indicano chi richiede un'operazione o trasferisce dati. Le immagini
riservate tornano al browser attraverso il server autorizzato.

```mermaid
flowchart LR
  B[Browser] --> W[Web Next.js]
  W --> A[Better Auth e contesto utente]
  A --> S[Servizi per dominio]
  S --> D[(PostgreSQL)]
  S --> M[(Media privati)]
  D -->|Eventi disponibili| R[Dispatcher nel worker]
  R --> Q[Redis e BullMQ]
  Q --> K[Worker]
  K -->|Rilegge stato e registra esito| D
  K --> M
  K --> T[Mailpit locale o trasporto SES]
  D -->|Copie da preparare| L[Coda giuria BullMQ]
  L --> J[Elaborazione giuria]
  J --> M
  J --> D
```

- **Ingresso.** Il web convalida input, origine delle modifiche, sessione e
  permessi. L'identità proviene dalla sessione. Le operazioni organizzative
  usano il contesto transazionale di [tenancy](apps/web/src/server/tenancy/index.ts).
  L'organizzazione selezionata da sola non conferisce accesso.
- **Persistenza.** Prisma descrive i dati. PostgreSQL applica anche
  riferimenti composti tra righe dello stesso circolo, politiche di accesso
  alle righe (RLS) e operazioni SQL ristrette per ruolo. Separare web,
  worker e migrator. L'audit registra gli atti amministrativi.
- **Fotografie.** Le tabelle conservano riferimenti e impronte. I file
  originali, le anteprime e le copie di giuria hanno usi distinti.
  [Media](packages/media/src/) e [worker foto](apps/worker/src/photos.ts)
  elaborano le revisioni. Il [worker giuria](apps/worker/src/jury.ts)
  cerca lavori con `jury_image_jobs`, prende in carico e conferma la
  generazione corretta. Non dipende dall'evento email.
- **Consultazione.** Il [servizio di accesso](apps/web/src/server/jury/access.ts)
  proietta codici anonimi e serve solo copie rilasciate. Verifica sessione,
  prova MFA della sessione, invito accettato, incarico, sezione, compatibilità
  e finestra. Nessuna identità, titolo identificativo o chiave storage al
  giurato. L'anonimato non rimuove eventuali firme nei pixel.
- **Voto sul branch.** Il [servizio privato](apps/web/src/server/jury/voting.ts)
  usa le regole attivate e riconferma l'accesso dopo le attese. Il giurato
  riceve conferma dopo il commit. L'[organizzatore](apps/web/src/server/jury/voting-administration.ts)
  vede il metodo, le regole, il calendario e il rilascio. La lettura
  amministrativa attuale non fornisce i conteggi personali di B3.4.

### Relazioni attuali di iscrizioni e opere

Le frecce collegano elementi di dominio, senza implicare che ogni relazione
sia una chiave esterna diretta. La ricevuta è facoltativa, la revisione
pubblicata rimane il riferimento dell'iscrizione.

```mermaid
flowchart TD
  Organization --> Contest --> Edition
  Edition --> Section
  Edition --> EditionRevision --> Registration
  Person --> Registration
  Registration --> RegistrationSubmission
  Registration --> RegistrationEvent
  Registration --> Entry
  Section -->|Codice nel contesto di edizione| Entry
  Entry --> Photo --> PhotoRevision --> PhotoProcessing
  Entry --> WorkReviewGeneration
  Entry --> WorkDecision --> AdmissionNotification
  Registration --> AdmissionEmailBatch --> OutboxEvent
```

### Relazioni attuali di giuria e voto

Il manifest congela revisioni precise. La disponibilità delle copie,
l'attivazione e l'apertura della finestra sono condizioni separate.
Solo sul branch compaiono JuryVotingRules, JuryVote, JuryVoteCommand e
JuryVoteEvent.

```mermaid
flowchart TD
  Edition --> JuryCalendar
  Edition --> JuryInvitation --> JuryAssignment
  Session --> JurySessionMfa
  EditionRevision --> JuryRelease
  JuryRelease --> JuryReleaseAccess
  JuryRelease --> JuryReleaseWork
  Entry --> JuryReleaseWork --> JuryReleasePhoto
  PhotoRevision --> JuryReleasePhoto --> JuryImage
  JuryRelease --> JuryVotingRules --> JuryVote
  JuryReleaseWork --> JuryVote
  User --> JuryVote
  JuryAssignment --> JuryVoteCommand
  JuryVote --> JuryVoteCommand -->|Solo se cambia| JuryVoteEvent
```

## 2. Inventario verificabile

Confronto dello [schema Prisma](packages/database/prisma/schema.prisma)
con i nomi fisici dichiarati nelle [migrazioni](packages/database/prisma/migrations/).
Sono **39 modelli e 39 tabelle su main** (01–29), **43 e 43 sul branch**
(01–31). La 30 aggiunge quattro tabelle, la 31 solo una funzione con
privilegi dedicati. Il conteggio di 44 modelli in PLAN-01 è errato.
Nessuna tabella applicativa aggiuntiva senza modello e nessuna vista SQL
ordinaria o materializzata dichiarata. La cronologia tecnica Prisma
`_prisma_migrations` è gestita dallo strumento, fuori dal conteggio.
Nessuna conclusione sul catalogo effettivo di un ambiente.

La colonna M rinvia per numero alla migrazione di creazione e, dove utile,
alle successive. Il responsabile è funzionale, non il proprietario SQL.

### Identità, piattaforma e comunicazioni

| Modello Prisma           | Tabella SQL               | Dato e relazioni                                   | Responsabile                 | Integrità                                                                                   | M                    |
| ------------------------ | ------------------------- | -------------------------------------------------- | ---------------------------- | ------------------------------------------------------------------------------------------- | -------------------- |
| `User`                   | `user`                    | Account, identità verificata e MFA                 | Titolare e autenticazione    | Email unica. Collegato a sessioni, fattori e persona.                                       | 01,02                |
| `Session`                | `session`                 | Accesso temporaneo dell'utente                     | Autenticazione               | Token unico e scadenza. La prova MFA di giuria appartiene a questa sessione.                | 01,19,20             |
| `Account`                | `account`                 | Metodo di accesso collegato all'utente             | Autenticazione               | Unica coppia provider e identificativo account.                                             | 01                   |
| `Verification`           | `verification`            | Valore di verifica per identificatore              | Autenticazione               | ID univoco e scadenza, nessun collegamento obbligatorio a Person.                           | 01                   |
| `TwoFactor`              | `twoFactor`               | Fattore dell'utente e stato di verifica            | Sicurezza account            | Riferimento all'utente. Il fattore corrente viene ricontrollato per la giuria.              | 01,20                |
| `Person`                 | `person`                  | Profilo globale utilizzato per iscriversi          | Partecipante                 | Un solo profilo per utente. Cambiarlo non riscrive le iscrizioni.                           | 01,02,25             |
| `Organization`           | `organization`            | Circolo, contatto e stato                          | Piattaforma                  | Slug unico. Lo stato attivo condiziona l'operatività.                                       | 01,04                |
| `OrganizationInvitation` | `organization_invitation` | Invito all'amministrazione di un circolo           | Piattaforma                  | Hash unico, un solo invito pendente per circolo ed email. Distinto dagli inviti di giuria.  | 04                   |
| `OrganizationMembership` | `organization_membership` | Ruolo di un utente nel circolo                     | Organizzazione               | Un'appartenenza per coppia circolo e utente. Vincoli di incompatibilità con incarichi.      | 01,03,15             |
| `PlatformRole`           | `platform_role`           | Ruolo globale                                      | Piattaforma                  | Chiave utente e ruolo. Separato dalla membership locale.                                    | 01,04                |
| `PlatformAudit`          | `platform_audit`          | Azioni di piattaforma su entità e circoli          | Piattaforma                  | Tipo attore utente o operatore, eventuale utente referenziato.                              | 04                   |
| `AuditEvent`             | `audit_event`             | Azione organizzativa con stato prima e dopo        | Organizzazione               | Vincolo fra circolo e membership dell'attore. Include calendario e attivazione.             | 01,02,16,30          |
| `OutboxEvent`            | `outbox_event`            | Lavoro durevole, disponibilità e stato di consegna | Servizio produttore e worker | Tipo e riferimenti coerenti. Identità e payload immutabili, stato e tentativi aggiornabili. | 04,08,11,22,26,27,29 |

### Concorso e partecipazione

| Modello Prisma           | Tabella SQL               | Dato e relazioni                                               | Responsabile                       | Integrità                                                                                               | M        |
| ------------------------ | ------------------------- | -------------------------------------------------------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------- | -------- |
| `Contest`                | `contest`                 | Concorso, descrizione e copertina                              | Organizzatore                      | Slug unico nel circolo. Copertina separata dai media dei partecipanti.                                  | 05,09    |
| `Edition`                | `edition`                 | Edizione, stato e versione corrente del concorso               | Organizzatore                      | Slug unico nel concorso e riferimento al medesimo circolo.                                              | 05,06    |
| `Section`                | `section`                 | Sezione, tipo di opera, limiti e quota                         | Organizzatore                      | Codice unico nell'edizione del circolo. Vincoli sulle modifiche dopo pubblicazione.                     | 05,06    |
| `EditionRevision`        | `edition_revision`        | Configurazione versionata con bando, date, metodi e profilo    | Organizzatore                      | Unica per circolo, edizione e versione. Riferimento per iscrizioni e manifest.                          | 05,06,15 |
| `Registration`           | `registration`            | Bozza, accettazioni e copie dei dati personali e dell'edizione | Partecipante                       | Una per persona ed edizione. Riferimento alla revisione pubblicata. Lo stato da solo non prova l'invio. | 07,25    |
| `RegistrationEvent`      | `registration_event`      | Cronologia delle azioni sulla registrazione                    | Partecipante e servizio iscrizioni | Riferimento congiunto a circolo e iscrizione, attore verificato.                                        | 07,25    |
| `RegistrationSubmission` | `registration_submission` | Ricevuta, istante e contenuto definitivo                       | Partecipante                       | Una per iscrizione, stesso circolo. Blocchi sulle successive modifiche del contenuto.                   | 25       |
| `Entry`                  | `entry`                   | Opera in una sezione, titolo e codice anonimo                  | Partecipante                       | Codice unico, appartenenza all'iscrizione e disattivazione logica.                                      | 11,15,25 |
| `Photo`                  | `photo`                   | Fotografia ordinata dell'opera e numero di revisione corrente  | Partecipante                       | Posizione unica nell'opera, stato attivo distinto dalla revisione.                                      | 11,13,25 |
| `PhotoRevision`          | `photo_revision`          | Metadati dell'originale privato e regole applicate             | Partecipante e servizio media      | Numero unico per foto, chiave storage unica, integrità e quote.                                         | 11,12,14 |
| `PhotoProcessing`        | `photo_processing`        | Esito tecnico e riferimento all'anteprima                      | Worker media                       | Un esito corrente per revisione, stesso circolo e iscrizione.                                           | 11,12,14 |

### Ammissione e comunicazioni al partecipante

| Modello Prisma             | Tabella SQL                  | Dato e relazioni                                        | Responsabile        | Integrità                                                                                                            | M     |
| -------------------------- | ---------------------------- | ------------------------------------------------------- | ------------------- | -------------------------------------------------------------------------------------------------------------------- | ----- |
| `WorkReviewGeneration`     | `work_review_generation`     | Versione di controllo dei contenuti da riesaminare      | Servizio ammissioni | Una per opera, versione positiva collegata alla stessa iscrizione.                                                   | 22    |
| `WorkDecision`             | `work_decision`              | Decisione, contenuto esaminato, motivo e amministratore | Organizzatore       | Versione unica per opera. Motivazione obbligatoria se rifiutata. Conta la decisione pertinente al contenuto attuale. | 22,28 |
| `AdmissionNotification`    | `admission_notification`     | Esito per destinatario e istante di lettura             | Partecipante        | ID della decisione e riferimento composto fino all'opera. Storico distinto dalla proiezione corrente.                | 22,23 |
| `AdmissionEmailPreference` | `admission_email_preference` | Preferenza email per gli esiti                          | Partecipante        | Una per utente, limitata ai riepiloghi di ammissione.                                                                | 22    |
| `AdmissionEmailBatch`      | `admission_email_batch`      | Gruppo di esiti da comunicare                           | Servizio ammissioni | Unico per iscrizione, destinatario e scadenza del gruppo.                                                            | 22    |

### Giuria, manifest e accesso

| Modello Prisma        | Tabella SQL             | Dato e relazioni                                         | Responsabile             | Integrità                                                                                                                | M           |
| --------------------- | ----------------------- | -------------------------------------------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------ | ----------- |
| `JuryInvitation`      | `jury_invitation`       | Invito di un account per le sezioni dell'edizione        | Organizzatore e invitato | Destinatario, versione e scadenza. Accettazione necessaria per l'accesso.                                                | 16          |
| `JuryInvitationEvent` | `jury_invitation_event` | Azioni sull'invito con attore e versione                 | Servizio giuria          | Invito referenziato nello stesso circolo.                                                                                | 16          |
| `JuryAssignment`      | `jury_assignment`       | Incarico della persona per sezione                       | Organizzatore            | Un solo incarico attivo per edizione, sezione e utente. Revoca conservata. Non identifica un posto storico.              | 15,16,17,30 |
| `JuryCalendar`        | `jury_calendar`         | Intervallo operativo, fuso e versione                    | Organizzatore            | Uno per edizione. Inizio prima della fine. I marcatori di conclusione e finalizzazione non realizzano da soli il flusso. | 16          |
| `JuryRelease`         | `jury_release`          | Manifest delle opere congelate                           | Organizzatore            | Uno per edizione, vincolato alla revisione. Il rilascio alla consultazione è separato.                                   | 15,22,28    |
| `JuryReleaseWork`     | `jury_release_work`     | Opera e sezione con versione e codice anonimo congelati  | Servizio giuria          | Unica coppia manifest e opera, codice unico nel manifest.                                                                | 15,30       |
| `JuryReleasePhoto`    | `jury_release_photo`    | Posizione e revisione esatta inclusa nell'opera          | Servizio giuria          | Posizione unica per opera nel manifest, revisione unica nel manifest.                                                    | 15,18       |
| `JuryImage`           | `jury_image`            | Copia privata derivata, ricetta, generazione e integrità | Worker giuria            | Una per manifest, revisione e ricetta. Elaborazione protetta da scadenza della presa in carico.                          | 18          |
| `JuryReleaseAccess`   | `jury_release_access`   | Atto di rilascio delle copie, impronta e responsabile    | Organizzatore            | Unico per manifest ed edizione, richiesto per la consultazione.                                                          | 19,20       |
| `JurySessionMfa`      | `jury_session_mfa`      | Prova del secondo fattore usato nella sessione           | Autenticazione           | Una per sessione e riferimento al fattore verificato. Non è riutilizzabile da un'altra sessione.                         | 19,20       |

### Votazione, solo sul branch

| Modello Prisma    | Tabella SQL         | Dato e relazioni                              | Responsabile  | Integrità                                                                         | M     |
| ----------------- | ------------------- | --------------------------------------------- | ------------- | --------------------------------------------------------------------------------- | ----- |
| `JuryVotingRules` | `jury_voting_rules` | Contratto confermato ed eventuale attivazione | Organizzatore | Unico per manifest, solo score-1-5-v1. Attore e data di attivazione coerenti.     | 30,31 |
| `JuryVote`        | `jury_vote`         | Stato corrente e versione della valutazione   | Giurato       | Unico per manifest, opera e utente. Punteggio intero 1–5 solo nello stato scored. | 30    |
| `JuryVoteCommand` | `jury_vote_command` | Comando, richiesta, ricevuta e incarico usato | Servizio voto | Chiave giurato e ID comando. Incarico e versione registrati. Ricevuta immutabile. | 30    |
| `JuryVoteEvent`   | `jury_vote_event`   | Prima e dopo una variazione effettiva         | Servizio voto | Al massimo un evento per comando del giurato, storico append-only.                | 30    |

### Oggetti definiti solo o in parte nelle migrazioni

Le funzioni che restituiscono righe o documenti JSON sono interrogazioni
o comandi, non viste persistenti. La tabella seguente indica dove leggere
la logica. L'indice finale elenca tutte le dichiarazioni per migrazione.

| Ambito e responsabile          | Operazioni e protezioni SQL rilevanti                                                                                                                                                                                                                  |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Account e circolo, 02–04       | Creazione profilo all'inserimento dell'utente, ruoli e accettazione inviti. Indice parziale per invito pendente. RLS su appartenenze e audit.                                                                                                          |
| Edizioni e partecipante, 05–14 | Trigger su configurazione, revisioni e media. Cataloghi pubblici separati dalla lettura delle proprie iscrizioni. Controlli di finestra, quota e policy della revisione.                                                                               |
| Giuria, 15–21                  | Incompatibilità, indice parziale sugli incarichi attivi, blocco edizione e audit calendario. Indice parziale di una sola immagine in elaborazione. La 20 restringe la prova MFA e la conferma di rilascio, la 21 proietta gli incarichi.               |
| Ammissioni, 22–23              | Cambio contenuti e decisione sotto controllo di versione, destinatario e riepiloghi. La proiezione delle notifiche correnti conserva lo storico.                                                                                                       |
| Invio e selezione, 24–28       | Prontezza di sola lettura, invio atomico e trigger contro modifiche. La 22 rinomina il criterio tecnico originario. La 28 compone tecnica, ammissione corrente e stato di invio. Senza policy vale il flusso precedente, policy incompatibile esclusa. |
| Consegna, 26–29                | Vincoli sul tipo e riferimenti, policy restrittiva sull'inserimento della conferma. La 29 protegge nove campi di identità durante gli aggiornamenti.                                                                                                   |
| Giurato e organizzatore, 30–31 | RLS forzata e funzioni dedicate, nessuna lettura amministrativa dei singoli voti. Identità e storico protetti dai trigger. La 31 espone solo lo stato amministrativo.                                                                                  |

## 3. Dal PRD alle lacune

I livelli indicano l'impatto prevedibile dei lavori futuri. «Verifica» non
implica che serva nuovo codice. Nessuna forma di persistenza futura è già
approvata da questa mappa.

| ID                  | Riutilizzo ed evidenza                                                                                                                                                                                   | Lavoro residuo e livelli                                                                                                                |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| ED-01, P-01         | [Editor](apps/web/src/app/organizations/%5BorganizationId%5D/edition-form.tsx), [configurazione](apps/web/src/lib/competitions.ts), [riconoscimento policy](apps/web/src/lib/registration-submission.ts) | C1a disponibile sul branch. Proteggere default, scelta temporanea, riapertura e storico.                                                |
| ED-02               | Pubblicazione e catalogo già disponibili                                                                                                                                                                 | UI, riepilogare la modalità prima della pubblicazione. Verificare compatibilità storica e profili regolamentati.                        |
| IS-01, IS-02        | Editor, worker, [invio](apps/web/src/server/participants/submission.ts), ricevuta e blocchi 24–25                                                                                                        | Verifica verticale sul percorso generato dall'editor senza policy iniettata.                                                            |
| OP-01               | [Ammissioni](apps/web/src/server/admissions/index.ts), decisioni e notifiche 22–23                                                                                                                       | Verifica delle due configurazioni con la selezione 28. Nessuna nuova decisione di ammissione implicita.                                 |
| GI-01, GI-04, P-02  | [Inviti e calendario](apps/web/src/app/organizations/jury-settings.tsx), [servizio](apps/web/src/server/jury/administration.ts), 16–17                                                                   | Inviti in bozza, rifiuto, composizione alla pubblicazione e avviso sulla riapertura generale.                                           |
| GI-02, GI-03        | [Selezione](apps/web/src/app/organizations/work-review.tsx), manifest, immagini e rilascio 15–21, 28                                                                                                     | Verifica del percorso completo. Nessun cambiamento alla pipeline per il conteggio.                                                      |
| VO-01, VO-02        | Regole, voto, ricevute e stato 30–31                                                                                                                                                                     | Collegare organico e manifest, verificare gli obblighi individuali e aprire al momento previsto senza comando supplementare.            |
| VO-03, CO-01, CO-02 | Manifest, sezioni e voti correnti                                                                                                                                                                        | Dati e server per gli obblighi ufficiali anche senza riga voto. UI di avanzamento personale e organizzativo, con accessi distinti.      |
| CO-03, CO-04, CO-05 | Inviti, incarichi, revoche e storico dei comandi                                                                                                                                                         | UI, server e dati per continuità del posto, inclusioni motivate, reinviti e nuove responsabilità versionate.                            |
| VO-04               | Calendario, lock, marcatori e audit                                                                                                                                                                      | UI, server e dati per verifica atomica dopo le attese, chiusura automatica condizionata e base riproducibile.                           |
| VO-05               | Calendario, conteggio futuro VO-03 e dispatcher                                                                                                                                                          | UI e server per il percorso personale. Worker e dati per entrambi i canali (§5). Nessuna dipendenza inversa dalla consegna verso VO-04. |
| ES-01               | Manifest e futura base conclusa                                                                                                                                                                          | Server, dati e UI privata per calcolo versionato, verifica delle parità e finalizzazione.                                               |
| ES-02               | Regole del bando e classifica finalizzata                                                                                                                                                                | UI, server e dati per assegnazioni principali tracciabili. Non inferire premi dal testo libero.                                         |
| ES-03               | Catalogo e autorizzazioni organizzative                                                                                                                                                                  | UI privata e pubblica, server e dati per anteprima, atto di pubblicazione e proiezione autorizzata dei vincitori.                       |

## 4. Giudizio personalizzato futuro

Questo diagramma rappresenta responsabilità funzionali ipotizzate, non
tabelle esistenti. Il riferimento ufficiale resta [B3.4.0](JURY-VOTING-B3.4.md).

### Dalla bozza alle opere attese

**Oggi.** La [15](packages/database/prisma/migrations/202611190015_jury_foundations/migration.sql#L59) richiede un’edizione pubblicata. Nella [16](packages/database/prisma/migrations/202611190016_jury_invitations_calendar/migration.sql#L111) la creazione riusa quel controllo, fissa 72 ore (riga 128) e l’accettazione verifica la pubblicazione e crea gli incarichi (145–159). L’[account](apps/web/src/app/account/jury-invitations.tsx#L83) mostra stato e scadenza. La [30](packages/database/prisma/migrations/202612190030_jury_voting/migration.sql#L114) attiva esplicitamente le regole del manifest. La [31](packages/database/prisma/migrations/202612210031_jury_voting_overview/migration.sql#L50) espone lo stato amministrativo.

**Proposta dati.** La 32 ipotizzata nel Prompt 61 richiedeva subito manifest e regole. Non è adatta alla pubblicazione. La numerazione resta da verificare e autorizzare. Separare le modifiche secondo le prove dei ticket, senza riscrivere 1–31.

1. **LUM-20.** Valutare l’estensione di `JuryInvitation` e `JuryInvitationEvent` per fase, versione della proposta, scadenza, accettazione o rifiuto e audit. Vincolare le sezioni alla revisione della bozza. Il [salvataggio](apps/web/src/server/competitions/index.ts#L231) elimina e ricrea le sezioni. Evitare incarichi operativi in bozza e riconfermare le proposte interessate da cambi sostanziali. Proiezione minima al destinatario, senza accesso al resto della bozza.
2. **LUM-21.** Registrare composizione versionata per tenant, edizione e revisione pubblicata, con posti stabili per sezione e riferimenti a invito accettato, persona e incarico iniziale con versione. Creare gli incarichi nella pubblicazione. Nessuna FK obbligatoria verso un manifest ancora inesistente. Serializzare risposta e pubblicazione sulla stessa edizione, ricontrollare dopo i lock identità, MFA, permessi, orologio DB, versione della bozza, sezioni, destinatari e stati anche a parità di numero. Se l’anteprima è superata richiedere nuova conferma. Se vince la pubblicazione, chiudere gli inviti esclusi. Pubblicazione, posti, incarichi, chiusura inviti e audit devono riuscire o fallire insieme.
3. **LUM-02.** Collegare la composizione pubblicata al manifest congelato e alle regole compatibili. Derivare le coppie per sezione dai posti e da `JuryReleaseWork`, indipendentemente da fotografie e voti presenti. Separare i successivi intervalli di responsabilità dal posto. Verificare finestra, copie rilasciate e autorizzazioni ad ogni accesso. Adeguare anche le capability 30–31 per impedire percorsi alternativi o doppie aperture. Nessuna estensione implicita allo storico.
4. **LUM-10 e LUM-14.** Alla scadenza, verifica transazionale con versione del calendario e chiusura unica se completa. Avviare il calcolo privato ripetibile sulla base chiusa. Un tentativo obsoleto dopo riapertura non può chiudere la nuova finestra. Valutare il riuso del worker con recupero degli eventi persi. Il server applica sempre il tempo autorevole anche se il worker è in ritardo.

Per le nuove strutture mantenere RLS forzata, FK composite, privilegi minimi e capability ristrette. Nessun accesso diretto del web o del worker. Conservare separati invito, diritto di consultazione e diritto di voto.

```mermaid
flowchart TD
  D[Inviti e risposte in bozza] --> J[Pubblicazione con conferma]
  J --> S[Posti per sezione]
  S --> O[Obblighi posto e opera]
  M[Opere del manifest] --> O
  S --> I[Incaricati nel tempo]
  O --> H[Apertura automatica con finestra, regole e rilascio]
  H --> V[Versioni dei contributi]
  I --> V
  R[Revoche e decisioni motivate] --> V
  O --> C[Verifica di ogni coppia]
  V --> C
  C --> A[Avanzamento personale]
  A --> P[Promemoria]
  C --> G[Avanzamento organizzatore senza valori]
  C -->|Scadenza, copertura e controlli superati| X[Giudizio chiuso]
  X --> K[Calcolo automatico privato]
  K --> F[Finalizzazione verificata]
  F --> B[Premi determinati dal bando]
  B --> U[Pubblicazione manuale]
```

1. Partire dai posti previsti per ciascuna sezione e dalle sue opere congelate.
   Un portfolio vale uno. Una semplice lista degli utenti attivi perderebbe
   posti revocati o vacanti. Un'aggiunta tardiva autorizzata e motivata
   estende il perimetro dell'intera sezione, anche per le opere già votate.
2. Collegare il posto agli incarichi successivi. Per ogni coppia accettare
   una sola versione numerica valida, mantenendo l'autore effettivo. La
   ricevuta di un comando ripetuto non sostituisce la versione corrente.
   Astensione, ritiro e assenza lasciano lavoro da completare. Non ridurre
   gli obblighi né scartare gli altri voti di chi non finisce.
3. Revocare subito l'accesso. Decidere in modo motivato sull'incarico,
   senza selezionare singoli valori. «Conserva i voti» protegge quelli
   inclusi anche nei subentri successivi. «Rivaluta tutto» esclude i
   contributi precedenti dal calcolo conservandone lo storico. Un reinvito
   non riabilita comandi precedenti. Se si deve riesprimere un valore
   escluso, occorre evidenza nuova anche a parità di numero. Oggi ripetere
   lo stesso valore può produrre una ricevuta senza evento di cambiamento.
4. Per il promemoria contare soltanto gli obblighi ancora dovuti dalla
   persona in quel momento, su tutte le sue sezioni. Separare le pendenze
   amministrative dal lavoro eseguibile. Un posto vacante resta nel totale
   ufficiale senza inviare richieste al predecessore. Se una decisione
   sospesa impedisce di determinare lo stato, richiedere verifica e
   ricalcolare prima di dichiarare la completezza.
5. La fine della finestra interrompe l'accesso. Dopo l'eventuale riapertura
   ripetere la verifica. Alla verifica automatica di chiusura rileggere autorizzazione,
   tempo del server, perimetro e versioni dopo i lock. Rifiutare ogni coppia
   mancante o ambigua e ogni pendenza. Conservare la base verificata insieme
   all'atto e all'audit. Nessun quorum configurabile o riapertura ordinaria
   dopo la conclusione.

**Alternative di persistenza da valutare.** Derivare gli obblighi da un
perimetro versionato e da un registro delle variazioni riduce le duplicazioni
ma rende più costosa la ricostruzione. Materializzare le coppie facilita le
verifiche e gli elenchi, con spazio e sincronizzazione aggiuntivi. Per la
conclusione valutare riferimenti a versioni immutabili oppure una copia
verificabile, evitando di duplicare il giudizio alla finalizzazione. Per
edizioni attive senza perimetro conservare i voti e non applicare una
ricostruzione retroattiva implicita. Definire la transizione prima dell'uso.

## 5. Promemoria di fine votazione

**Approvato VO-05.** Avvisare prima del termine tutti i giurati ancora
autorizzati, anche chi ha finito. Data, ora e fuso provengono dal calendario
operativo dell'edizione. L'avviso non abilita l'accesso, non cambia voti o
date e non blocca la conclusione se il recapito fallisce.

### Capacità effettive

- [Campanella](apps/web/src/app/components/notification-bell.tsx) e
  [account](apps/web/src/app/api/account/notifications/route.ts) leggono
  esiti di ammissione legati a decisioni e destinatari. La preferenza email
  e i gruppi di cinque minuti riguardano il partecipante. Non costituiscono
  un consenso del giurato. La campanella da sola richiede di aprire Lumio.
- Il [dispatcher](apps/worker/src/runtime.ts) cerca periodicamente eventi
  disponibili, recupera quelli rimasti accodati e usa l'ID outbox come ID
  del lavoro BullMQ. Sono previsti cinque tentativi con ritardo esponenziale.
  Il riepilogo di ammissione controlla anche la scadenza del gruppo.
  Esiste quindi consegna differita, ma manca il produttore del promemoria.
- La 26 ammette sei tipi, ossia invito organizzativo, ping, apertura bozza,
  elaborazione foto, riepilogo ammissioni e conferma invio. Nessun tipo
  rappresenta VO-05. La 29 impedisce di riscriverne l'identità. Usare
  l'outbox per una nuova consegna richiederebbe un contratto dedicato,
  vincoli e autorizzazioni mirati, un produttore e un gestore nel worker.
  Non usare il ping o una finta decisione di ammissione.
- Esiste un [trasporto email](packages/jobs/src/mail.ts) SMTP limitato al
  raccoglitore locale oppure SES. La modalità test vincola Mailpit locale
  e destinatari sintetici. Nessuna prova di configurazione, autorizzazione
  o recapito reale per il promemoria. Nessuna lettura generale dei voti
  da concedere al worker.

### P-03 e P-04 approvate, da implementare

Vedi [backlog PLAN-04](PLAN-04-BACKLOG.md). Le strategie tecniche restano proposte.

**Quando.** Un avviso per destinatario ed edizione a 24 ore dalla fine,
calcolato sull'istante effettivo e mostrato nel fuso dell'edizione. Se la
finestra dura meno di 24 ore, avvisare all'apertura effettiva. Se il giurato accetta a meno di 24 ore dal termine, avvisarlo al primo momento utile in cui può votare. Dopo un avviso già inviato comunicare eventuali proroghe. Una riapertura richiede un nuovo promemoria. Non inviare se voto e accesso non sono disponibili. Evitare di
confondere una sessione browser chiusa con una revoca dell'incarico.

**Come.** Un avviso interno personale, con accesso autenticato alla giuria.
Anche email operativa per tutti gli autorizzati, compreso chi ha finito o ha chiuso Lumio. Verificare prima destinatario, base di utilizzo del canale, trasporto
e recapito. Non inviare collegamenti che concedano accesso autonomo. Una
proiezione interna calcolata all'apertura evita una seconda copia dei dati
ma non offre da sola stato di lettura persistente né recapito fuori app.
Un avviso persistente richiede identità, visibilità e scadenza proprie.

**Messaggi illustrativi** per una scadenza sintetica nel fuso dell'edizione.

- «Ti resta 1 opera da valutare entro il 12 maggio alle 18:00 (Europe/Rome).
  Apri la giuria e vai all’opera mancante.»
- «Hai completato tutte le valutazioni. Se vuoi, puoi modificarle fino al
  12 maggio alle 18:00 (Europe/Rome).»

**Variazioni e tentativi.** Preferire la verifica periodica delle scadenze
correnti sfruttando il worker. Programmare tutto al salvataggio riduce le
ricerche periodiche ma richiede di invalidare anche i lavori già pianificati.

| Caso                                   | Comportamento proposto                                                                                                                                                                                                                                                 |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Proroga prima della fine               | Invalidare le attese obsolete e aggiornare l'avviso interno. Se l'avviso è già partito, segnalare la nuova data una sola volta come aggiornamento, evitando un secondo avviso ordinario per lo stesso termine.                                                         |
| Riapertura dopo la fine                | Nuova finestra, nuovo avviso secondo la stessa regola temporale. Non riutilizzare i conteggi precedenti.                                                                                                                                                               |
| Modifica senza variazione del termine  | Ricontrollare la versione del calendario senza duplicare la comunicazione per una semplice riscrittura.                                                                                                                                                                |
| Revoca, subentro o variazione dei voti | Appena prima di ciascun tentativo verificare incarichi, disponibilità e tempo correnti. Eliminare dal conteggio le sezioni revocate. Senza incarichi validi annullare la consegna. Aggiornare le informazioni interne e controllare nuovamente l'accesso all'apertura. |
| Concorrenza, retry o guasto            | Un'identità durevole per circolo, edizione, destinatario, finestra, termine e canale. Riutilizzarla per i tentativi. Saltare incarichi e termini superati, non reinviare canali completati. Un errore non impedisce il voto, la conclusione o la finalizzazione.       |

L'approvazione del canale non autorizza email reali o configurazioni esterne.
Il conteggio personale deve provenire da una lettura server ristretta.
La scadenza si ricontrolla anche dopo le attese. Un'email già affidata al
trasporto non è revocabile. Un arresto dopo l'accettazione esterna ma prima
della registrazione locale può produrre un doppio recapito. L'unicità
dell'avviso logico non garantisce consegna esattamente una volta.

## 6. Scenari verificabili

Le prove citate esistono nel repository. Nessuna è stata eseguita in PLAN-03.

| Scenario                             | Oggi                                                                                                                                      | Accettazione futura nel PRD                                                                                                                                                                                                                                                                          |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Due bozze gratuite                   | [Test verticale](tests/e2e/registration-journey.spec.ts) dall’editor reale sul branch.                                                    | AC-01, AC-02, AC-03, AC-08. Prima bozza attiva di default, ricevuta e contenuti protetti. Seconda disattivata esplicitamente con avviso, percorso precedente senza ricevuta definitiva. Verificare entrambe dopo pubblicazione.                                                                      |
| Risposta mentre si pubblica          | Mancano gli inviti in bozza.                                                                                                              | AC-11, entrambi gli ordini, nessuna inclusione implicita.                                                                                                                                                                                                                                            |
| Apertura senza clic                  | Oggi attivazione amministrativa.                                                                                                          | AC-12, sezioni distinte, portfolio, impedimenti e recupero entro la finestra.                                                                                                                                                                                                                        |
| 10 giurati e 100 opere, 999/1.000    | [Riapertura](tests/integration/jury-access.test.ts) e [voto](tests/e2e/jury-voting-ui.spec.ts) coperti separatamente.                     | AC-04, AC-05, AC-09. Prima della scadenza nove avvisi di completamento e uno con un'opera mancante. Alla fine bloccare la conclusione. Riaprire per tutti gli autorizzati. Chi ha finito cambia un voto, totale ancora 999. L'ultimo completa, totale 1.000. Una modifica non duplica il contributo. |
| Subentro dopo 6 su 10                | [Incarichi e reinvito](tests/integration/jury-voting.test.ts), senza continuità ufficiale del posto.                                      | AC-06, AC-09. Conservazione, quattro opere dovute. Rivalutazione, dieci dovute e sei precedenti fuori calcolo. Verificare avviso al sostituto, storico e dieci soli contributi validi.                                                                                                               |
| Portfolio di sei foto                | [Attivazione e voto per opera](tests/e2e/jury-voting-activation.spec.ts) sul branch.                                                      | AC-04, AC-09. Cambiare foto e ricaricare. Un punteggio per giurato, un solo obbligo per posto, mai sei.                                                                                                                                                                                              |
| Avviso inviato e calendario cambiato | [Audit calendario](tests/integration/jury-preparation.test.ts) e [integrità outbox](tests/integration/outbox-integrity.test.ts) separati. | AC-10. Provare proroga, riapertura, finestra breve, revoca immediatamente prima del recapito e retry. Verificare l'assenza di invii obsoleti secondo la politica approvata.                                                                                                                          |
| Tutti i contributi presenti          | Marcatori di calendario e voti disponibili. Manca il processo conclusivo.                                                                 | AC-05, AC-07, AC-10. Dopo la scadenza chiudere automaticamente se i controlli riescono anche se un avviso è fallito. Riprodurre la classifica per media decrescente, finalizzare, applicare il bando, verificare da visitatore la riservatezza fino alla pubblicazione manuale.                      |

## 7. Dipendenze per la pianificazione

**Ordine consigliato:** C1a disponibile → LUM-20 → LUM-21 → LUM-02 → completezza e chiusura → B4.1 → B4.2 → B4.3 → collaudo verticale.

- Prima fissare gli obblighi e il trattamento dei subentri. Dal conteggio
  personale dipendono avanzamento e testo di VO-05. Il lavoro sui canali
  è separabile dal conteggio. La conclusione dipende dalla verifica di
  tutte le coppie e delle pendenze, mai dall'invio di un promemoria.
- La base conclusa alimenta B4.1 con il metodo 1–5. B3.5 aggiungerà scale
  0–5, 0–10 (zero valido) e criteri multipli. I premi per criterio richiedono i relativi
  risultati. Premi speciali collegiali, pagamenti ed export restano separati.
- Decidere le regole dei premi prima del voto e applicarle ai risultati
  finalizzati in B4.2. B4.3 richiede attribuzioni verificate e autorizzazioni.
  Conservare una versione pubblicata distinta dall'anteprima privata o
  riferimenti immutabili ai soli esiti pubblicabili. Verificare infine
  l'intero percorso senza interventi tecnici. Il pilota reale richiede le
  verifiche ulteriori del [PRD](PRD.md). SEC-02 sospeso, SEC-03 aperto.

### Fonti da riallineare in seguito

- [README](README.md), [architettura](ARCHITECTURE.md), [sicurezza](SECURITY.md)
  e [changelog](CHANGELOG.md) descrivono anche stati anteriori al voto.
  Per il branch prevalgono 30–31, i servizi e i test di voto. Le voci
  storiche mantengono il proprio contesto.
- [Database](DATABASE.md) non è un censimento aggiornato fino alla 31.
  La nota sul 3B sospeso in [JURY-SUBMISSION](JURY-SUBMISSION.md) è superata
  dalla 29. Per le regole effettive incrociare schema e migrazioni successive.
- [Anonimato](ANONYMITY.md) e il testo del calendario descrivono la fine
  automatica dell'accesso. Distinguere il futuro controllo automatico di completezza. Il
  [pannello](apps/web/src/app/organizations/jury-settings.tsx) offre già
  riapertura con conferma, da integrare con l'avviso P-02.
- [FIAF 2027](FIAF-2027.md) precede la giuria attuale. I profili versionati
  e alcuni controlli di pubblicazione e fotografia sono già presenti.
  Verificare giuria, risultati, premi e pubblicazione per ciascun profilo
  prima di applicare regole. Nessuna conformità presunta.

## 8. Indice delle funzioni dichiarate

Nelle 31 migrazioni si contano 84 dichiarazioni di funzione, comprese
quattro sostituzioni e tre ricreazioni dopo rimozione. Il cambio di proprietario della funzione nella 31 non cambia il conteggio.
Il totale statico finale è di 77 firme, comprese funzioni interne e di trigger. La 22 rinomina
`jury_work_candidate` in `jury_technical_candidate` e riusa il primo nome
per il controllo esteso. La 20 conserva la vecchia firma di
`jury_record_session_mfa` revocandone l'esecuzione al web. L'indice segue
le dichiarazioni storiche, non l'elenco di permessi concessi. Il trattino
indica assenza di nuove dichiarazioni di funzione.

| M e fonte                                                                                              | Funzioni create o ridefinite                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [01](packages/database/prisma/migrations/202610190001_foundation/migration.sql)                        | —                                                                                                                                                                                                                                                                                                                                                                |
| [02](packages/database/prisma/migrations/202610190002_security/migration.sql)                          | `create_person_for_user`                                                                                                                                                                                                                                                                                                                                         |
| [03](packages/database/prisma/migrations/202610190003_membership_guard/migration.sql)                  | —                                                                                                                                                                                                                                                                                                                                                                |
| [04](packages/database/prisma/migrations/202610190004_provisioning/migration.sql)                      | `is_platform_admin`, `accept_organization_invitation`                                                                                                                                                                                                                                                                                                            |
| [05](packages/database/prisma/migrations/202610230005_competitions/migration.sql)                      | `can_manage_competitions`, `guard_edition_configuration`                                                                                                                                                                                                                                                                                                         |
| [06](packages/database/prisma/migrations/202610230006_configuration_guards/migration.sql)              | `guard_edition_configuration`                                                                                                                                                                                                                                                                                                                                    |
| [07](packages/database/prisma/migrations/202610260007_registrations/migration.sql)                     | `published_edition_catalog`, `published_edition_detail`, `registration_window_open`, `own_registration_catalog`, `lock_registration_window`, `guard_registration_identity`                                                                                                                                                                                       |
| [08](packages/database/prisma/migrations/202610260008_registration_receipts/migration.sql)             | `published_edition_detail`                                                                                                                                                                                                                                                                                                                                       |
| [09](packages/database/prisma/migrations/202610270009_contest_covers/migration.sql)                    | `published_edition_catalog`, `own_registration_catalog`, `visible_contest_cover`                                                                                                                                                                                                                                                                                 |
| [10](packages/database/prisma/migrations/202611020010_closing_editions/migration.sql)                  | `closing_edition_catalog`                                                                                                                                                                                                                                                                                                                                        |
| [11](packages/database/prisma/migrations/202611020011_participant_photos/migration.sql)                | `owns_media_registration`, `media_registration_open`, `guard_participant_media`                                                                                                                                                                                                                                                                                  |
| [12](packages/database/prisma/migrations/202611020012_media_guards/migration.sql)                      | `guard_revision_quota`                                                                                                                                                                                                                                                                                                                                           |
| [13](packages/database/prisma/migrations/202611020013_photo_titles/migration.sql)                      | —                                                                                                                                                                                                                                                                                                                                                                |
| [14](packages/database/prisma/migrations/202611170014_photo_policy_context/migration.sql)              | `photo_policy_context`                                                                                                                                                                                                                                                                                                                                           |
| [15](packages/database/prisma/migrations/202611190015_jury_foundations/migration.sql)                  | `jury_preparation_lock`, `jury_assign_section`, `jury_revoke_assignment`, `guard_jury_role_conflict`, `jury_work_candidate`, `jury_preparation_candidates`, `jury_freeze_selection`                                                                                                                                                                              |
| [16](packages/database/prisma/migrations/202611190016_jury_invitations_calendar/migration.sql)         | `jury_calendar_lock`, `jury_calendar_save`, `jury_calendar_current`, `jury_invite_create`, `jury_invite_accept`, `jury_invite_revoke`, `own_jury_invitations`                                                                                                                                                                                                    |
| [17](packages/database/prisma/migrations/202611190017_jury_assignment_revocation/migration.sql)        | `jury_revoke_assignment`                                                                                                                                                                                                                                                                                                                                         |
| [18](packages/database/prisma/migrations/202611190018_jury_images/migration.sql)                       | `jury_prepare_images`, `jury_image_jobs`, `jury_image_claim`, `jury_image_finish`                                                                                                                                                                                                                                                                                |
| [19](packages/database/prisma/migrations/202611190019_jury_access/migration.sql)                       | `jury_record_session_mfa`, `jury_release_images`, `jury_release_plan`, `jury_release_confirm`, `jury_access_lock`, `jury_works`, `jury_image_context`                                                                                                                                                                                                            |
| [20](packages/database/prisma/migrations/202611190020_jury_access_hardening/migration.sql)             | `jury_record_session_mfa`, `jury_release_confirm_authenticated`                                                                                                                                                                                                                                                                                                  |
| [21](packages/database/prisma/migrations/202611250021_jury_discovery/migration.sql)                    | `jury_assignments`                                                                                                                                                                                                                                                                                                                                               |
| [22](packages/database/prisma/migrations/202611250022_work_admission/migration.sql)                    | `admission_content`, `admission_mutation_lock`, `admission_content_changed`, `admission_batch_deadline`, `admission_decide`, `jury_work_candidate`, `admission_works`, `admission_preview`, `admission_inbox`, `admission_digest`, `admission_batch_due`, `admission_delivery_lock`, `admission_owner_states`, `admission_registrations`, `admission_candidates` |
| [23](packages/database/prisma/migrations/202611260023_admission_notification_projection/migration.sql) | `admission_notice_thumbnail`, `admission_current_notifications`                                                                                                                                                                                                                                                                                                  |
| [24](packages/database/prisma/migrations/202612010024_registration_readiness/migration.sql)            | `registration_readiness`                                                                                                                                                                                                                                                                                                                                         |
| [25](packages/database/prisma/migrations/202612010025_registration_submission/migration.sql)           | `registration_submission_receipt`, `registration_submit`, `guard_submitted_registration`                                                                                                                                                                                                                                                                         |
| [26](packages/database/prisma/migrations/202612020026_submission_confirmation/migration.sql)           | —                                                                                                                                                                                                                                                                                                                                                                |
| [27](packages/database/prisma/migrations/202612020027_submission_outbox_rls/migration.sql)             | —                                                                                                                                                                                                                                                                                                                                                                |
| [28](packages/database/prisma/migrations/202612020028_jury_submission_eligibility/migration.sql)       | `jury_submission_state`, `jury_work_candidate`, `admission_works`                                                                                                                                                                                                                                                                                                |
| [29](packages/database/prisma/migrations/202612020029_outbox_event_integrity/migration.sql)            | `guard_outbox_event_identity`                                                                                                                                                                                                                                                                                                                                    |
| [30](packages/database/prisma/migrations/202612190030_jury_voting/migration.sql)                       | `guard_jury_voting_identity`, `jury_voting_admin_lock`, `jury_voting_confirm`, `jury_voting_activate`, `jury_vote_context`, `jury_vote_read`, `jury_vote_write`                                                                                                                                                                                                  |
| [31](packages/database/prisma/migrations/202612210031_jury_voting_overview/migration.sql)              | `jury_voting_overview`                                                                                                                                                                                                                                                                                                                                           |
