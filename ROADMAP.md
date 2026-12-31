# Roadmap operativa di Lumio

Base di pianificazione **feature/jury-voting a `75dc5af`**. Il percorso dell’iscrizione fino a `5d2fe4f` resta documentato nelle evidenze storiche. Le regole future per le edizioni personalizzate non cambiano lo stato del codice.

Lumio permette già di configurare un concorso, raccogliere bozze e fotografie,
confermare definitivamente iscrizioni a nuove edizioni gratuite abilitate,
esaminare le opere e consegnare copie private ai giurati autorizzati. **Non permette
ancora di svolgere un concorso completo con voti e risultati pubblicati.**

## Come usare questo documento

- **Completato**: comportamento presente nel codice per il perimetro descritto;
  non implica approvazione per la produzione.
- **Parziale**: esistono componenti utilizzabili, ma manca una parte del percorso.
- **Da fare**: manca il flusso operativo, anche quando esistono campi preparatori.
- **Da verificare**: servono prove operative o decisioni ancora non confermate.
- Priorità **Alta**: necessaria al percorso gratuito completo o alla sicurezza del
  pilota; **Media**: successiva al nucleo minimo o necessaria per esigenze specifiche;
  **Bassa**: rinviabile senza compromettere il percorso scelto.

Le dipendenze indicate sono prerequisiti, non autorizzazioni a modificare schema,
credenziali, ambienti o dati. Ogni incremento richiede analisi del diff, test mirati
e revisione; pubblicazione Git e deployment rimangono operazioni distinte.
Aggiornare questa roadmap quando cambia un comportamento, collegando il relativo
codice o commit. Non usare il nome di una fase storica come prova di completezza.

## A. Fondamenta completate

Lo stato di questa sezione riguarda il prodotto locale e i suoi controlli
applicativi. Le verifiche su hosting e trasporti reali sono separate nella sezione D.

| Attività                                                  | Stato      | Priorità | Dipendenze principali                                   | Criterio di completamento e riferimenti                                                                                                                                                                                                                                                                                                                            |
| --------------------------------------------------------- | ---------- | -------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Workspace, controlli qualità e CI                         | Completato | Alta     | Node/pnpm fissati, servizi isolati per i test           | Script root per lint, stile, tipi, unitari, integrazione ed E2E; workflow con gli stessi controlli. Vedere `package.json`, `.github/workflows/ci.yml`, `scripts/testing/`. L'esito corrente su GitHub va verificato separatamente.                                                                                                                                 |
| Account, verifica email, login/logout e recupero password | Completato | Alta     | PostgreSQL, Better Auth, trasporto email                | Link da login raggiungibile da tastiera; conferma non enumerativa; token mancanti/invalidi/scaduti/usati rifiutati; nuova password utilizzabile e sessioni precedenti revocate. `apps/web/src/server/auth/`, `apps/web/src/app/(auth)/`, `tests/e2e/auth.spec.ts`; ultimo commit locale incluso.                                                                   |
| MFA TOTP e codici di recupero                             | Completato | Alta     | Account verificato, sessione valida                     | Enrollment verificato, challenge e backup code monouso. Le operazioni amministrative richiedono MFA; la giuria richiede anche prova della singola sessione. Non è un obbligo generale per il partecipante. `server/auth/`, `app/account/security.tsx`, `SECURITY.md`.                                                                                              |
| Isolamento multi-organizzazione                           | Completato | Alta     | Ruoli PostgreSQL separati, contesto transazionale       | RLS forzata, FK composite, autorizzazioni server, audit e conflitti di versione verificati. Non protegge da un operatore con credenziali privilegiate o backend compromesso. `packages/database/prisma/migrations/`, `server/tenancy/`, `MULTITENANCY.md`, `SECURITY.md`.                                                                                          |
| Provisioning e amministrazione organizzazioni             | Completato | Alta     | Super Admin abilitato da operatore, MFA, outbox/worker  | Console con creazione, inviti admin, reinvio, sospensione/riattivazione e audit. Essere Super Admin non concede automaticamente gestione dei concorsi di ogni tenant. `server/platform/`, `app/platform/`, `README.md`.                                                                                                                                            |
| Concorsi ed edizioni                                      | Completato | Alta     | Membership amministrativa, MFA                          | Concorso permanente, copertina facoltativa, sezioni, bozze revisionate, pubblicazione con controlli e archiviazione. Configurazioni pubblicate e snapshot non riscritti. `server/competitions/`, `lib/competitions.ts`, `app/organizations/`.                                                                                                                      |
| Home, catalogo e navigazione contestuale                  | Completato | Media    | Edizioni pubblicate in organizzazioni attive            | Home comune, catalogo, concorsi in scadenza, navigazione per contesto e layout responsive. `app/components/`, `server/participants/index.ts`, `tests/e2e/navigation.spec.ts`. Il PNG ufficiale e `BrandLogo` sono integrati; i materiali locali di prova non sono asset di prodotto.                                                                               |
| Profili personali e bozze di iscrizione                   | Completato | Alta     | Account verificato, edizione aperta                     | Profilo riutilizzabile, dati copiati esplicitamente, documenti versionati e ricevuta di bozza; proprietà verificata lato server. **La ricevuta non conferma un invio definitivo.** `server/participants/`, `lib/participants.ts`, `app/registrations/`.                                                                                                            |
| Opere, fotografie e controlli tecnici                     | Completato | Alta     | Iscrizione modificabile, storage locale privato, worker | Upload singolo/multiplo e trascinamento; originali immutabili, sostituzioni revisionate, anteprime private, esiti tecnici asincroni e quote. Tetto 25 MiB e 40 MP, eventualmente più restrittivo per edizione/sezione. `server/entries/`, `packages/media/src/limits.ts`, `processing.ts`, `storage.ts`, `apps/worker/src/photos.ts`.                              |
| Ammissione amministrativa per opera                       | Completato | Alta     | Opera tecnicamente completa, amministratore autorizzato | Ammetti/rifiuta con motivo obbligatorio per il rifiuto; audit, invalidazione sui contenuti cambiati e protezione dai conflitti. Nuovi congelamenti ammettono solo decisioni valide; manifest storici preservati. `server/admissions/`, migrazione 22, `WORK-ADMISSION.md`.                                                                                         |
| Notifiche degli esiti e riepiloghi email                  | Completato | Alta     | Decisione salvata, outbox, BullMQ, trasporto            | Notifica corrente per opera, ordine/paginazione/conteggi server, letto/non letto, miniature private, campanella e preferenza riepiloghi. Batch di cinque minuti, retry e storico interno. Email non garantite esattamente una volta. `server/admissions/`, `apps/worker/src/admissions.ts`, migrazioni 22–23, `WORK-ADMISSION.md`. Invio reale da verificare in D. |

### FIAF 2027: supporto esistente, non certificazione

| Attività                                                                 | Stato      | Priorità | Dipendenze principali                                 | Criterio di completamento e riferimenti                                                                                                                                                                                                                                                                                                                |
| ------------------------------------------------------------------------ | ---------- | -------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Catalogo versionato e scelta del profilo                                 | Completato | Alta     | Identificativi normativi immutabili                   | Profili Patrocinio/Raccomandazione selezionabili e persistiti nel JSON revisionato; ID controllati lato server; concorsi indipendenti preservati. `lib/regulatory-profiles/`, `lib/competitions.ts`.                                                                                                                                                   |
| Mappatura sezioni/temi/categorie, anteprima e controlli di pubblicazione | Completato | Alta     | Profilo e classificazione espliciti                   | Codici locali distinti dai codici normativi, anteprima guidata, bozze incomplete salvabili e sottoinsieme verificabile ricontrollato dal server alla pubblicazione. `lib/fiaf-classification.ts`, `fiaf-preview.ts`, `fiaf-publication.ts`.                                                                                                            |
| Policy fotografiche per sezione                                          | Completato | Alta     | Snapshot immutabile, policy versionata, migrazione 14 | Upload e worker risolvono le stesse regole dallo snapshot; lettura storica separata dalla validazione delle nuove scritture. Nessuna estensione automatica degli obblighi ad altri profili o sezioni. `lib/fiaf-photo-policy.ts`, `packages/media/src/photo-policy.ts`, `FIAF-2027.md`.                                                                |
| Copertura organizzativa FIAF complessiva                                 | Parziale   | Media    | Chiarimenti ufficiali, futuro voto/risultati/export   | Restano anno di prima ammissione, nomenclatura, autenticità/RAW, adempimenti giuria, verbali, cataloghi, quote/sconti e deroghe secondo i rispettivi ambiti. Completare solo requisiti verificati e testabili; manuali/incerti rimangono espliciti. `FIAF-2027.md`, catalogo normativo. Il profilo non concede riconoscimenti né certifica conformità. |

La roadmap non introduce nuove interpretazioni del regolamento. Prima di ogni
nuovo vincolo FIAF verificare la fonte definitiva applicabile, le condizioni e
le differenze tra Patrocinio e Raccomandazione. Il percorso MVP indipendente non
deve essere bloccato dall'implementazione di tutti gli adempimenti federali.

## B. Area giuria: disponibile e ancora mancante

B3.0 ha approvato `score-1-5-v1`: interi 1–5 per opera congelata (portfolio
complessivo), astensione, ritiro con storico, idempotenza e versioni ottimistiche.
B3.1 introduce persistenza e capability SQL; B3.2 aggiunge API private per
recuperare e salvare soltanto la propria valutazione. B3.3 integra i controlli
nel visualizzatore neutro, con salvataggio esplicito, recupero e conflitti.
Oggi B3.3.1 richiede conferma e attivazione amministrative
esplicite e separate dal calendario e dal rilascio.
[JURY-VOTING.md](JURY-VOTING.md) descrive il checkpoint B3.1–B3.3.1.
[B3.4.0](JURY-VOTING-B3.4.md) documenta la direzione funzionale approvata.
C1a è sul branch. Non sono ancora operativi gli inviti in bozza, l’apertura automatica, il monitoraggio
ufficiale, sostituzioni disciplinate, conclusione o risultati.

| Attività                                                                    | Stato      | Priorità | Dipendenze principali                                                                         | Criterio di completamento e riferimenti                                                                                                                                                                                                                                                                                                                                                                                            |
| --------------------------------------------------------------------------- | ---------- | -------- | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Inviti dopo la pubblicazione, accettazione e incarichi per sezione/edizione | Completato | Alta     | Account esistente verificato, MFA, assenza di conflitti                                       | Invito in-app con sezioni esplicite, scadenza, reinvito e revoca; nessuna eredità tra edizioni e nessuna membership amministrativa implicita. Partecipante e amministratore con accesso alle identità incompatibili con giurato nella stessa edizione. `server/jury/administration.ts`, migrazioni 15–17. Gli inviti giuria non hanno ancora una comunicazione email dedicata.                                                     |
| Calendario di giudizio                                                      | Completato | Alta     | Chiusura iscrizioni, versione corrente e permessi admin                                       | Fuso IANA, intervallo `[inizio, fine)`, modifiche auditate, riapertura esplicita e avviso UX. Consultazione e voto verificano la finestra; la UI B3.3 usa le capability SQL tramite API private. `lib/jury-calendar.ts`, `server/jury/administration.ts`, `ANONYMITY.md`.                                                                                                                                                          |
| Selezione e congelamento                                                    | Completato | Alta     | Scadenza trascorsa, opere complete e ammesse; ricevuta per policy gratuita supportata         | Selezione esplicita e manifest immutabili. Per `free-submission-v1` gratuita, `jury_work_candidate` richiede anche la ricevuta della stessa iscrizione/organizzazione; controllo ripetuto nel congelamento. Criterio tecnico invariato, policy sconosciute non trattate come storiche, manifest precedenti preservati. Migrazione 28, `JURY-SUBMISSION.md`, `tests/integration/jury-submission.test.ts`.                           |
| Proiezione anonima e copie di valutazione                                   | Completato | Alta     | Manifest congelato, originale integro                                                         | Codice anonimo stabile per opera; PNG privato alla risoluzione prevista dalla ricetta B1, orientamento gestito, sRGB e 16 bit dove supportati; niente metadati identificativi nel derivato. Originali intatti. Preparazione esplicita asincrona con retry e fencing. `lib/anonymous-work.ts`, `server/jury/project-work.ts`, `packages/media/src/jury-image.ts`, `apps/worker/src/jury.ts`. Non rimuove firme/watermark nei pixel. |
| Rilascio e consultazione protetta                                           | Completato | Alta     | Copie pronte e integre, rilascio, incarico accettato, sessione con prova MFA, finestra aperta | Rilascio unico/idempotente; GET/HEAD privati, integrità e autorizzazione ricontrollate; galleria e visualizzatore `/jury` con tastiera, zoom e touch. Nessun originale o URL storage pubblico. `server/jury/access.ts`, `discovery.ts`, `app/jury/`, migrazioni 19–21.                                                                                                                                                             |
| Voti e punteggi effettivi                                                   | Parziale   | Alta     | Regole approvate, manifest/rilascio, incarichi e finestra                                     | B3.1–B3.3.1: persistenza per giurato e opera congelata, astensione/ritiro, capability SQL, API private e UI nel visualizzatore; idempotenza, recupero e conflitti. Conferma e attivazione amministrative esplicite; restano completezza e conclusione B3.4, finalizzazione B4.1. Solo score-1-5-v1; altre modalità senza fallback. Verifiche locali, non produzione. `JURY-VOTING.md`.                                             |
| Chiusura, completezza e finalizzazione delle valutazioni                    | Parziale   | Alta     | Voti persistenti                                                                              | Il calendario chiude già la consultazione; `JuryCalendar.concludedAt/finalizedAt` sono marker protetti, non un flusso operativo completo. Servono verifica delle valutazioni mancanti, chiusura automatica condizionata e finalizzazione auditata senza riaperture ordinarie dopo la finalizzazione. `schema.prisma`, `server/jury/administration.ts`, `ANONYMITY.md`.                                                             |
| Rettifica/sospensione del rilascio e ottimizzazione immagini                | Da fare    | Media    | Decisioni di sicurezza separate, misure nel pilota                                            | Oggi il rilascio non si corregge e la griglia ricava miniature da PNG completi. Valutare procedure di incident response e banda senza indebolire i controlli o introdurre CDN pubbliche. `DEPLOYMENT.md`, `server/jury/access.ts`, `app/jury/`. Non è un'autorizzazione a ruotare manifest o codici.                                                                                                                               |

Il codice anonimo non è una credenziale. Nascondere una pagina non ritira i byte
già ricevuti dal browser. La scadenza del giudizio, la conclusione dell'edizione
e la pubblicazione dei risultati devono rimanere tre eventi distinti.

## C. Funzionalità necessarie al primo MVP gratuito completo

Percorso previsto per un concorso personalizzato gratuito con invio definitivo:

1. Preparare bando, sezioni, date, metodo, sostituzioni, premi e inviti in bozza.
2. Confermare gli incarichi accettati alla pubblicazione dell’edizione. Raccogliere iscrizioni, fotografie e invii.
3. Verificare e ammettere le opere. Dopo la chiusura selezionare quelle idonee e congelare le revisioni. Preparare le copie, autorizzarne il rilascio e confermare le regole del manifest.
4. Lumio apre nella finestra quando tutto è pronto e segnala eventuali blocchi. Alla scadenza chiude il giudizio soltanto dopo i controlli e calcola la classifica privata.
5. Finalizzare i risultati verificati e applicare i premi secondo il bando. La conclusione dell’edizione è distinta dalla chiusura del giudizio. Pubblicare manualmente solo gli esiti autorizzati.

Il percorso completo resta da sviluppare.
Invio e ammissione sono indipendenti: l'organizzatore può esaminare un'opera
anche prima dell'invio. Per la policy gratuita supportata entrambi sono necessari
alla selezionabilità, insieme alla validità tecnica.

| ID / attività                                    | Stato      | Priorità | Dipendenze principali                                                                    | Criterio concreto di completamento                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------------------------ | ---------- | -------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| C1. Conferma definitiva dell'iscrizione gratuita | Completato | Alta     | Policy esplicita `free-submission-v1`, edizione gratuita, migrazioni 24–29, worker/email | Implementazione e test locali completati: prontezza proprietaria, invio atomico/idempotente, ricevuta persistente, UI e blocco delle modifiche, email asincrona e requisito di invio per nuovi manifest. Storico preservato. `REGISTRATION-READINESS.md`, `JURY-SUBMISSION.md`, `tests/e2e/registration-journey.spec.ts`. Email verificata con Mailpit isolato; congelamento verificato separatamente in integrazione. C1a aggiunge il selettore sul branch. |
| C1a. Scelta dell’invio nell’editor               | Completato | Alta     | C1                                                                                       | LUM-01 sul branch. Nuove bozze gratuite personalizzate abilitate per default, disattivazione esplicita con avviso prima della pubblicazione. Preservati storico e FIAF.                                                                                                                                                                                                                                                                                      |
| C2. Voto minimo persistente                      | Parziale   | Alta     | Modello e metodo approvati; B2 esistente; regole su opere confermate definite in C1      | Una modalità iniziale utilizzabile end-to-end, senza promettere tutte quelle dell'enum. Verifiche server/RLS e concorrenti su incarico, sessione MFA, conflitti, rilascio e orario a ogni voto; UI accessibile con conferma reale e gestione errori.                                                                                                                                                                                                         |
| C3. Chiusura e finalizzazione                    | Parziale   | Alta     | C2 e calendario operativo                                                                | B3.4 richiederà nei personalizzati un punteggio valido per ogni coppia posto–opera e la risoluzione delle pendenze. Chiusura automatica condizionata dopo la scadenza con audit. Riapertura solo prima della conclusione. B4.1 finalizza sulla base chiusa e completa.                                                                                                                                                                                       |
| C4. Classifiche riproducibili                    | Da fare    | Alta     | Base conclusa C3, regole di calcolo e parità approvate                                   | B4.1 calcola in privato per sezione, categoria e generale se confrontabili. Nei personalizzati ordinare per media decrescente dei punteggi validi solo dopo la completezza integrale. Gestire ex aequo e futuri risultati per criterio.                                                                                                                                                                                                                      |
| C5. Premi e vincitori autorizzati                | Da fare    | Alta     | C4, regole fissate prima del voto e autorizzazioni sui nomi                              | B4.2 configura numero e tipo dei premi di classifica, speciali da criteri senza rivotare e cumulabilità. Decisione speciale della giuria da progettare separatamente. Conferma auditata, isolamento tenant, eleggibilità e anonimato.                                                                                                                                                                                                                        |
| C6. Pubblicazione dei risultati                  | Da fare    | Alta     | C5, dati finalizzati e gestione autorizzazioni dei vincitori                             | Due stati di visibilità: nascosti/pubblici, transizione esplicita dell'organizzatore. Nessun automatismo alla scadenza; pubblicare soltanto nomi dei vincitori autorizzati e contenuti consentiti. Definire rettifiche e cosa resta riservato. `ANONYMITY.md` contiene le decisioni già confermate, non un endpoint risultati implementato.                                                                                                                  |
| C7. Concorso gratuito completo                   | Parziale   | Alta     | C1–C6 e prerequisiti del pilota in D                                                     | `paymentMode: free` esiste e impone quote zero; nessun pagamento richiesto. Un concorso gratuito completo si conclude con test di invio, ammissione, voto e risultati usando più ruoli e tenant, non soltanto con la pubblicazione del bando.                                                                                                                                                                                                                |
| C8. Quote manuali e sconti                       | Parziale   | Media    | Decisioni su importi, sezioni, verifica incasso e rimborsi                               | Esistono importi/valuta e `paymentMode: manual`, ma non una contabilità né conferma di pagamento. Introdurre stato verificabile, regole di eleggibilità e audit prima di accettare quote reali. FIAF richiede chiarimenti specifici sugli sconti. Non è una dipendenza del gratuito.                                                                                                                                                                         |
| C9. Pagamenti online                             | Da fare    | Bassa    | C8, scelta provider e gestione fiscale/operativa                                         | Solo dopo un'esigenza concreta: webhook verificati e idempotenti, riconciliazione, rimborsi e test su sandbox; nessun incasso reale durante sviluppo. Non richiesti per l'MVP gratuito.                                                                                                                                                                                                                                                                      |

### Decisioni di prodotto da chiudere nei rispettivi incrementi

1. C1 è definito nel perimetro implementato: invio dell'intera iscrizione,
   ricevuta unica, contenuti bloccati, retry idempotente e nessun flusso di ritiro
   o riapertura. Il profilo globale resta modificabile. Storico senza policy e
   manifest già congelati rimangono invariati. Eventuali ritiri o correzioni dopo
   l'invio richiedono un nuovo incremento e decisioni esplicite; non sono funzioni
   già disponibili. C1a riutilizza queste regole.
2. C2–C4 mantengono una valutazione per opera, portfolio compresi. Nei
   personalizzati ogni giurato deve assegnare un punteggio numerico a ogni
   opera assegnata. Nessun quorum configurabile. Astensioni, ritiri e voti
   mancanti bloccano conclusione e finalizzazione finché l'obbligo resta
   scoperto. Conservare i voti validi degli incarichi incompleti. I subentri
   seguono la politica prestabilita, senza duplicare contributi o ridurre i posti.
   Definire separatamente calcolo per criteri, arrotondamenti e parità.
3. C5–C6: autorizzazione dei vincitori, contenuti pubblicabili, rettifiche e
   finalizzazione. Conservare la decisione già presa: nessuno svelamento automatico.

Queste decisioni non vanno sostituite da default inventati nel codice.

## D. Preparazione al pilota e al lancio pubblico

Un pilota con persone reali richiede già protezione dei dati e affidabilità.
Non rinviare questi requisiti al lancio pubblico. Le verifiche locali esistenti
non dimostrano che un ambiente remoto sia operativo.

| Attività / soglia                                                                                               | Stato         | Priorità | Dipendenze principali                                          | Criterio concreto di completamento e riferimenti                                                                                                                                                                                                                                                                                                       |
| --------------------------------------------------------------------------------------------------------------- | ------------- | -------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Hosting e staging privato — prima del pilota remoto                                                             | Parziale      | Alta     | Scelta topologia/costi, ruoli DB, volume e RAM adeguati        | Esiste `render.yaml`, non una prova di hosting attivo. Staging HTTPS separato, segreti gestiti, smoke di tutti i ruoli e procedura manuale di rilascio. Il Blueprint attuale non condivide lo storage F3 fra web e worker e prevede RAM non adeguata al caso peggiore giuria. Non applicarlo senza adattamento. `DEPLOYMENT.md`.                       |
| Storage privato persistente — prima del pilota                                                                  | Parziale      | Alta     | Topologia hosting, dimensionamento disco/RAM                   | Storage locale funzionante; remoto deve preservare originali, copie, hard link richiesti e accessi privati condivisi. Provare crash, spazio esaurito, integrità e restore sull'host scelto. Nessun obbligo di aggiungere object storage se un volume privato condiviso soddisfa i requisiti. `packages/media/`, `DEPLOYMENT.md`.                       |
| Invio email reale — prima del pilota                                                                            | Parziale      | Alta     | Dominio/mittente verificati, SES e permessi minimi             | Trasporto SES implementato, locale provato con Mailpit. Verificare invio a destinatari autorizzati, recapito, rifiuti/bounce e allarmi, evitando falsi successi. Provare verifica account e recupero password sul dominio reale. `packages/jobs/src/mail.ts`, `server/auth/email.ts`, `SECURITY.md`.                                                   |
| Backup e ripristino completo — prima del pilota                                                                 | Parziale      | Alta     | DB, media e configurazione del target                          | Le prove di backup locali precedenti non equivalgono a una procedura gestita sul remoto. Stabilire frequenza, conservazione, perdita dati e tempo di recupero accettabili; provare restore isolato di DB, proprietà/ruoli, media e chiavi necessarie. Riferimenti coerenti dopo restore; nessun backup nel repository. `DEPLOYMENT.md`.                |
| Sicurezza dell'ambiente e risposta agli incidenti — prima del pilota                                            | Parziale      | Alta     | Staging e modello operativo                                    | HTTPS/cookie corretti, minimi privilegi, secret rotation, dipendenze riesaminate, limiti risorse e accesso operativo documentati. Verificare supervisione processi sull'OS di destinazione; una guardia RSS non è un tetto fisico RAM. Definire come sospendere accessi e gestire incidenti senza riscrivere manifest. `SECURITY.md`, `DEPLOYMENT.md`. |
| Privacy e ciclo di vita dei dati — prima di persone reali                                                       | Parziale      | Alta     | Decisioni organizzative e valutazione professionale pertinente | Testi privacy/regolamento e snapshot esistono; definire responsabilità, basi/tempi di conservazione, gestione richieste di accesso/portabilità/cancellazione e compatibilità con storico/audit. Occorre un processo operativo verificabile, non necessariamente tutta l'automazione nel primo pilota. `SECURITY.md`, `DATABASE.md`.                    |
| E2E di un concorso completo — prima del pilota                                                                  | Parziale      | Alta     | C1–C7, C1a per configurazione da UI, staging                   | Percorso browser dell'iscrizione fino a ricevuta/email già verificato; selezionabilità e congelamento coperti anche da SQL/integrazione. Restano completezza/finalizzazione del giudizio e risultati, oltre alla prova completa su staging con più ruoli/tenant e dispositivi reali. Il test verticale corrente non congela un manifest nel browser.   |
| Monitoraggio e gestione errori — prima del pilota                                                               | Parziale      | Alta     | Servizi remoti e referente operativo                           | Health web/worker, codici errore, audit, stati outbox e retry esistono. Mancano evidenze di allarmi operativi per guasti, code ferme, spazio/RAM, backup e mancato recapito; verificare notifiche all'operatore e procedure di recupero senza loggare dati sensibili. `apps/worker/src/runtime.ts`, endpoint health, `SECURITY.md`.                    |
| Nome, marchio e contenuti pubblici — prima del lancio pubblico                                                  | Da verificare | Media    | Valutazione delle disponibilità e diritti                      | Il logo ufficiale è integrato, non prova titolarità/disponibilità del nome. Valutare nome, dominio, diritti su marchio/immagini e sostituire i contatti/sede e collegamenti dimostrativi del footer con dati reali. Nessuna conclusione legale desunta dal repository. `app/components/app-footer.tsx`, `BrandLogo`.                                   |
| Scalabilità e ottimizzazioni — dopo misure del pilota, prima di aumentare capacità                              | Parziale      | Media    | Carico misurato e target di servizio                           | Restare entro i limiti della singola replica supportata. Prima di scalare, rendere condivisi i limiter necessari e verificare throughput, memoria/banda e storage; eventuali miniature giuria protette dipendono da misure, non da una nuova pipeline automatica. `DEPLOYMENT.md`, `server/entries/upload-limit.ts`, `server/jury/transfer-limit.ts`.  |
| Export/cataloghi federali, automazioni e inviti giuria via email — successivi salvo requisiti del pilota scelto | Da fare       | Media    | MVP base, fonti FIAF verificate se applicabili                 | Implementare solo i formati e gli adempimenti necessari al concorso scelto, con dati versionati, autorizzazioni e test. Gli inviti giuria in-app già funzionano: un'email dedicata è una comodità ulteriore, non un nuovo sistema di autorizzazione.                                                                                                   |

Un pilota che richieda riconoscimenti FIAF deve verificare anche gli adempimenti
federali applicabili: il percorso gratuito indipendente non certifica quel caso.

## E. Sequenza dei prossimi incrementi

Ogni riga è un intervento separato e revisionabile, non un'autorizzazione a
implementare tutto insieme. Per i cambi di schema servono migrazioni mirate e
autorizzazione separata per ogni applicazione, anche su database isolati.

| Ordine     | Intervento                                                    | Dipendenze / uscita verificabile                                                                                                                                                                                                        |
| ---------- | ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1          | C1a · Completato sul branch                                   | Due percorsi verificati dall’editor.                                                                                                                                                                                                    |
| 2          | B3.4 · LUM-20 → LUM-21 → LUM-02                               | Inviti in bozza, posti fissati alla pubblicazione, legame alle opere congelate e apertura automatica condizionata.                                                                                                                      |
| 3          | B3.4 · Avanzamento, eccezioni e chiusura                      | LUM-03 e successori secondo il [backlog](PLAN-04-BACKLOG.md). A 999/1.000 fermare il processo. Chiusura unica sulla base completa e valida.                                                                                             |
| 4          | B3.5 · Ramo indipendente                                      | Contratti 0–5 e 0–10 con zero numerico valido. Distinguere voto mancante, astensione e ritiro. Nessuna conversione. Non blocca il primo collaudo con 1–5.                                                                               |
| 5          | B4.1 · Calcolo, finalizzazione e classifiche                  | Dipende dalla base chiusa B3.4. Verificabile prima con il metodo 1–5. B3.5 serve per i nuovi metodi. Verificare il blocco su dati incompleti, medie, ripetibilità, parità e riservatezza.                                               |
| 6          | B4.2 · Premi principali e speciali                            | Applicare alle classifiche definitive regole e cumulabilità già dichiarate. Verificare riuso dei criteri, conflitti tra premi e audit. Delibera autonoma in un incremento distinto.                                                     |
| 7          | B4.3 · Pubblicazione manuale                                  | Anteprima privata, premi determinati dal bando, vincitori autorizzati e atto esplicito. Testare la mancata divulgazione prima della conferma e le rettifiche.                                                                           |
| 8          | Prova completa e preparazione del pilota                      | Completare tutti i requisiti obbligatori D sul target autorizzato; test di restore, sicurezza e percorso gratuito completo prima di dati reali. La scelta dell'hosting/storage può essere progettata prima, senza deployment implicito. |
| Successivi | Quote manuali, pagamenti online, export FIAF e ottimizzazioni | Incrementi indipendenti dopo il nucleo gratuito, oppure anticipati soltanto se indispensabili al pilota concordato. Nessun motore di pagamenti richiesto per partire gratuitamente.                                                     |

**B3.4 · Recupero e promemoria.** P-02 conserva la riapertura generale
esplicita prima della conclusione, con audit e avviso anche per chi ha finito.
VO-05 avviserà tutti i giurati autorizzati prima della fine. Il contenuto
dipende dal conteggio ufficiale personale. La consegna richiede un percorso
di notifica dedicato. P-03 e P-04 approvate, da implementare secondo il [backlog](PLAN-04-BACKLOG.md). Notifica interna ed email a 24 ore dal termine, con gestione di finestre brevi, subentri e aggiunte autorizzate, proroghe e riaperture. Il recapito non blocca voto, conclusione o finalizzazione.
Vedi [PRD](PRD.md) e [mappa PLAN-03](PLAN-03-ARCHITECTURE-DATA.md).

### Dipendenze trasversali e percorso regolamentato

La sequenza distingue sviluppo e uso. Un concorso personalizzato può partire
dal metodo complessivo 1–5. B3.5 precede B4.1 nel piano esteso, ma non è
necessario implementare tutte le scale per verificare il calcolo 1–5.
Definire in B3.4 riferimenti stabili al profilo e al perimetro, in B3.5 le
chiavi dei criteri. Per le edizioni che useranno B4.2, configurare le regole
dei premi prima del voto. Riutilizzare la base conclusa, evitando un secondo
modello di voto per le classifiche o una seconda votazione sui criteri.

**Fase FIAF dedicata · Verifica della copertura residua.** Partire dai
profili versionati Patrocinio e Raccomandazione e dai controlli descritti
in A. Verificare sulle fonti applicabili giuria, risultati, premi e
pubblicazione degli esiti, distinguendo prescrizioni e opzioni. L'analisi
può anticipare B3.5 e B4. Nessuna estensione automatica delle regole dei
personalizzati e nessun quorum federale presunto. Nessuna certificazione implicita.

SEC-02 resta sospesa e SEC-03 resta aperta. Questo piano non modifica i rapporti
di sicurezza né autorizza attività operative.

### Unico prossimo incremento consigliato

**LUM-20 — Invitare la giuria in bozza.** Partire dal contratto di visibilità, scadenza e risposta per sezione. La durata proposta di 72 ore e l’eventuale email di invito restano da approvare. I promemoria di fine voto sono già decisi.

LUM-21 e LUM-02 seguiranno nell’ordine indicato. C1a resta un incremento distinto.
Hosting, email reale e requisiti D restano verifiche separate.
Nessuna di queste proposte autorizza implementazioni o deployment automatici.

## F. Evidenze, incongruenze e limiti della ricognizione

### Evidenze disponibili

- LUM-01 pubblicato sul branch (`71683cc`, regressione corretta in `75dc5af`). Localmente 5/5 E2E mirati su tre file, build isolata e controlli statici pertinenti. La [prima CI](https://github.com/Marco-Teo/Lumio/actions/runs/52349461912) attendeva erroneamente la policy su FIAF. [Foundation checks su 75dc5af](https://github.com/Marco-Teo/Lumio/actions/runs/53000763687) in corso alla verifica documentale. Nessuna attestazione di produzione.
- La ricognizione iniziale ha consultato i documenti generali e i percorsi
  applicativi. L’aggiornamento storico dell’incremento 5 riallineava README, ROADMAP e
  CHANGELOG con `REGISTRATION-READINESS.md`, i test e i commit degli incrementi 1–5.
- C1 è implementato: capability 24 per prontezza, migrazione 25 per invio/ricevuta
  e protezioni dei contenuti, 26–27 per email/RLS outbox, 28 per selezionabilità
  giuria e 29 per immutabilità dell'identità degli eventi outbox.
- Riferimenti: `server/participants/readiness.ts`, `submission.ts`, API
  `registrations/[registrationId]/readiness` e `submission`, `submission-panel.tsx`,
  `apps/worker/src/submission-email.ts`, `tests/integration/registration-submission.test.ts`,
  `jury-submission.test.ts` e `outbox-integrity.test.ts`.
- Il test `tests/e2e/registration-journey.spec.ts` attraversa il browser del
  partecipante da login/catalogo a upload reale, verifica del worker, invio e
  ricevuta persistente/sola lettura; verifica l'email in Mailpit isolato.
  L'ammissione avviene dall'interfaccia organizzatore; selezionabilità prima/dopo
  invio tramite criterio SQL. Il congelamento dopo scadenza e i lock concorrenti
  sono verificati in integrazione separata, non nel browser verticale.
- B3.1–B3.3.1 implementano voto 1–5, API private, UI e attivazione amministrativa;
  non risultano modelli/API operative di classifica, premio o pagamento.
  L'enum `votingMethod`, gli importi e i marker del calendario
  non sono prova di tali funzionalità.
- Collaudo locale complessivo B3.1–B3.3.1 con **284/284 unitari, 219/219
  integrazione/RLS e 42/42 E2E Chromium** senza esclusioni, inclusa la
  conferma del ritiro da tastiera. Il collaudo precedente alla rifinitura
  comprendeva 41 E2E. Vedi [JURY-VOTING.md](JURY-VOTING.md).
  Al momento del collaudo restavano aperti il perimetro di completezza, il quorum,
  il trattamento dei giurati revocati e la finalizzazione. Le proposte successive
  sono in [B3.4.0](JURY-VOTING-B3.4.md). C1a è ora sul branch.
- Collaudo storico dell'iscrizione definitiva (incremento 5) con **257 unitari, 181 integrazione/RLS e 31 E2E**,
  senza esclusioni, oltre a lint, formattazione, typecheck, build e diff check.
  Il commit `5d2fe4f` conserva il verticale e corregge il riferimento temporale
  del test giuria, senza indebolire le asserzioni. Sono evidenze locali, non esiti
  di staging o prova di recapito email reale.
- Stato operativo riferito alla chiusura dell'incremento 5: **migrazioni 26–29
  non applicate a `lumio`**. Nessun accesso al database è effettuato per questo
  aggiornamento. Prima di un aggiornamento autorizzato seguire `DEPLOYMENT.md`:
  migrazioni fino alla 29, tutti i worker aggiornati, poi web. Gli incrementi 1–5
  erano allora salvati localmente, senza deployment.
  Mailpit non prova il recapito produttivo e SMTP non garantisce esattamente una
  consegna, anche con un unico evento logico.

### Documentazione da riallineare in un intervento separato

| Documento                     | Discrepanza                                                                                                                                                       | Stato reale da usare per pianificare                                                                                                                                                                                                            |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE.md` / `SECURITY.md` | Alcune sezioni storiche elencano asset, rilascio o viste giuria come futuri.                                                                                      | Migrazioni 18–21 e relativi servizi li implementano; voto 1–5 presente localmente in B3, risultati futuri.                                                                                                                                      |
| `ANONYMITY.md`                | Parti del piano iniziale usano ancora il futuro per copie, rilascio ed endpoint.                                                                                  | Le sezioni B2 più recenti e il codice documentano l'accesso protetto già presente. Rimangono veri i limiti sull'anonimato visivo e sui byte già consegnati.                                                                                     |
| `FIAF-2027.md`                | Matrice iniziale datata 17 novembre raggruppa giuria, risultati ed export come mancanti.                                                                          | Inviti, copie, consultazione e voto 1–5 sono implementati localmente. Risultati, verbali/export e validazione regolamentare restano futuri.                                                                                                     |
| `DEPLOYMENT.md`               | Alcuni paragrafi storici dicono che pagine pubbliche/storage non esistono o che le migrazioni sono state provate soltanto nei test; vecchia nota CI non eseguita. | Le funzionalità locali esistono. Le note di sessione non sono un inventario del database odierno: verificare sempre storico Prisma del target e workflow GitHub effettivi. Nessun ambiente remoto viene dichiarato operativo da questa roadmap. |
| `JURY-SUBMISSION.md`          | La nota finale tratta ancora il test outbox come non tracciato e il 3B come sospeso.                                                                              | La 29 e `outbox-integrity.test.ts` sono consolidati in `faa879e`; il 3B è completato localmente. La parte sul criterio giuria resta valida. Documento fuori dal perimetro di questo aggiornamento.                                              |
| `CHANGELOG.md`                | Le voci storiche, inclusa «Prossime funzionalità — non implementate», descrivono fasi precedenti; branding e recupero password non hanno voci dedicate.           | La nuova voce degli incrementi 1–5 descrive lo stato corrente dell'iscrizione. Le voci storiche sono conservate integralmente; il loro silenzio su una funzione non ne prova l'assenza attuale.                                                 |

Il riallineamento di README e CHANGELOG si riferisce all’incremento 5.
Le altre incongruenze sono annotate senza modificare documenti fuori perimetro.
Non sono stati interrogati database reali, account hosting o registri marchi per
questa roadmap. Non sono state create risorse, applicate migrazioni o cambiate
funzionalità. L'implementazione e i controlli presenti vanno preservati; eventuali
nuove interpretazioni normative, autorizzazioni o cambi strutturali richiedono
un incremento esplicito e revisionato.
