# PLAN-04 · Backlog di Lumio

**Traguardo per la revisione** — Un circolo già abilitato gestisce un concorso gratuito personalizzato dalla creazione alla pubblicazione manuale, usando soltanto le interfacce di Lumio. Nessun intervento intermedio su database, script o configurazioni tecniche.

[Progetto](#progetto) · [Indice dei ticket](#indice) · [Dipendenze](#dipendenze) · [Schede](#schede) · [Copertura](#copertura) · [Trasferimento](#trasferimento)

Riferimenti locali di pianificazione — `main` a `0135432`, `feature/jury-voting` a `75dc5af`. Il [PRD](PRD.md) fissa requisiti e prove, [PLAN-03](PLAN-03-ARCHITECTURE-DATA.md) descrive i dati, la [roadmap](ROADMAP.md) ordina le fasi. I 43 modelli Prisma, 43 tabelle applicative e 31 migrazioni sono conteggi statici di PLAN-03. Nessuna deduzione sul database attivo. LUM-01 è completato sul branch.

## Progetto

### Livello 1 · Mappa del prodotto

| Area                                             | Stato alla base indicata                                                                                                                                 | Traguardo o dipendenza                                                                                                                                                                                                                                                                                                                 |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Account, sicurezza, organizzazioni e interfaccia | Main · autenticazione, recupero, verifica email, MFA, ruoli e isolamento, Modern Gold Signature                                                          | Conservare i confini di [sicurezza](SECURITY.md) e il [design](DESIGN.md) in tutte le fasi.                                                                                                                                                                                                                                            |
| Concorso, edizione e catalogo                    | Main · editor, sezioni, date, snapshot e pubblicazione. Branch · C1a                                                                                     | Verificare GI-04 prima di pubblicare le nuove edizioni personalizzate.                                                                                                                                                                                                                                                                 |
| Iscrizione e opere                               | Main · profilo, bozze, revisioni, controllo tecnico, [invio e ricevuta](REGISTRATION-READINESS.md) se abilitati, email e [ammissioni](WORK-ADMISSION.md) | Riutilizzare C1. Il [percorso browser](tests/e2e/registration-journey.spec.ts) parte da una policy preparata. Provare la configurazione reale da UI.                                                                                                                                                                                   |
| Preparazione giuria                              | Main · inviti, incompatibilità, incarichi, calendario, [selezione](JURY-SUBMISSION.md), congelamento, copie private, rilascio e galleria anonima         | Conservare le revisioni congelate e i limiti di [anonimato](ANONYMITY.md).                                                                                                                                                                                                                                                             |
| Votazione                                        | Solo branch · [B3.1–B3.3.1](JURY-VOTING.md), regole, conferma e attivazione distinte, voto personale 1–5, storico, astensione e ritiro                   | Apertura automatica futura solo alle condizioni approvate. [B3.4.0](JURY-VOTING-B3.4.md) è progettazione. Restano obblighi, avanzamento, eccezioni, promemoria e conclusione.                                                                                                                                                          |
| Risultati                                        | Da implementare · B4.1–B4.3                                                                                                                              | Dalla base conclusa alla classifica privata, finalizzazione, premi principali e pubblicazione separata.                                                                                                                                                                                                                                |
| Profili [FIAF 2027](FIAF-2027.md)                | Main · supporto parziale per Patrocinio e Raccomandazione, classificazioni, controlli di pubblicazione e policy fotografiche                             | Verificare fonti e profilo applicabile prima di estendere regole, adempimenti, verbali, cataloghi ed export. Nessuna estensione automatica del personalizzato o certificazione.                                                                                                                                                        |
| Altri metodi e premi speciali                    | Da pianificare separatamente                                                                                                                             | B3.5 per 0–5, 0–10 (zero valido) e criteri multipli. Per yes/no, admission della giuria, shortlist e ranking servono contratti propri, senza conversioni automatiche. Distinguere l’ammissione amministrativa. Premi da criteri disponibili o deliberazione collegiale richiedono regole dedicate. Nessuno blocca la prima classifica. |
| Quote e automazioni                              | Configurazione economica parziale su main                                                                                                                | Definire verifica incassi, sconti e rimborsi prima di quote reali. Pagamenti online e ulteriori automazioni separati dal gratuito.                                                                                                                                                                                                     |
| Collaudo sintetico                               | Prove parziali già presenti                                                                                                                              | LUM-19 dimostra il percorso con più ruoli e Mailpit. Restano separate le verifiche di staging su dispositivi e tenant distinti.                                                                                                                                                                                                        |
| Pilota reale                                     | Da verificare prima di dati reali                                                                                                                        | Dopo il percorso sintetico, verificare staging, hosting, storage privato persistente, privacy e conservazione, ripristino da backup, recapito reale, monitoraggio, gestione incidenti e sicurezza. SEC-02 sospeso, SEC-03 aperto. Valutare i rischi residui prima del via libera.                                                      |
| Produzione pubblica                              | Da pianificare e validare                                                                                                                                | Dopo il pilota riesaminare capacità, continuità, allarmi, assistenza, procedure di rilascio e recupero, obblighi applicabili e nome/marchio. Seguire [DEPLOYMENT](DEPLOYMENT.md). Nessuna attestazione di sicurezza o di operatività pubblica.                                                                                         |

## Indice

### Livello 2 · Primo concorso gratuito personalizzato

Priorità proposta in ordine di lavoro da 1 a 6. A parità di priorità valgono i blocchi della scheda. «Pronto» indica che si può pianificare l’implementazione previa autorizzazione. «Bloccato» richiede un risultato precedente. «Da definire» richiede una decisione del proprietario. Tutte le schede sono revisionabili ora.

Per stato e dipendenze prevale questo indice. L’esempio LUM-01 e la sequenza a 19 ticket in [PLAN-05](PLAN-05-WORKFLOW.md) descrivono il piano precedente. Il metodo di verifica resta valido.

**21 ticket** · 1 completato, 2 pronti, 16 bloccati, 2 da definire. Le nuove schede 20 e 21 precedono la 02. La matrice collega 26 requisiti e decisioni a 12 prove.

| ID                | Titolo                                      | Priorità | Stato       | Dipendenze dirette                                             | Risultato atteso                                                                               |
| ----------------- | ------------------------------------------- | -------- | ----------- | -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| [LUM-01](#lum-01) | Configurare l’invio in bozza                | 1        | Completato  | —                                                              | Il circolo pubblica entrambe le modalità dalla UI.                                             |
| [LUM-20](#lum-20) | Invitare la giuria in bozza                 | 2        | Pronto      | —                                                              | Risposte e scadenze consultabili in modo riservato.                                            |
| [LUM-21](#lum-21) | Fissare la giuria alla pubblicazione        | 2        | Bloccato    | LUM-20                                                         | Posti e incarichi effettivi per sezione.                                                       |
| [LUM-02](#lum-02) | Collegare posti e opere e aprire il voto    | 2        | Bloccato    | LUM-21                                                         | Per ogni sezione si conosce chi deve valutare cosa.                                            |
| [LUM-03](#lum-03) | Calcolare la completezza ufficiale          | 2        | Bloccato    | LUM-02                                                         | Solo i voti confermati coprono le coppie attese, anche se la risposta si perde.                |
| [LUM-04](#lum-04) | Raggiungere le opere mancanti               | 2        | Bloccato    | LUM-03                                                         | Il giurato trova il prossimo punteggio da assegnare.                                           |
| [LUM-05](#lum-05) | Monitorare la giuria in privato             | 2        | Bloccato    | LUM-03                                                         | L’organizzatore individua i compiti incompleti senza vedere i valori.                          |
| [LUM-06](#lum-06) | Gestire revoca e reinvito                   | 2        | Bloccato    | LUM-02                                                         | Un incarico revocato perde accesso e lascia una storia verificabile.                           |
| [LUM-07](#lum-07) | Applicare la politica di sostituzione       | 2        | Bloccato    | LUM-03, LUM-06                                                 | Il sostituto copre quattro o dieci opere. Un subentro irrisolto impedisce la conclusione.      |
| [LUM-08](#lum-08) | Registrare aggiunte tardive autorizzate     | 2        | Bloccato    | LUM-02                                                         | Un nuovo posto estende in modo tracciabile l’intera sezione.                                   |
| [LUM-09](#lum-09) | Chiarire la riapertura generale             | 2        | Pronto      | —                                                              | La riapertura riguarda tutti gli autorizzati ed esclude una conclusione sulla stessa versione. |
| [LUM-10](#lum-10) | Concludere il giudizio con verifica atomica | 2        | Bloccato    | LUM-03                                                         | Un solo atto su base completa, con scadenza aggiornata, voti confermati e subentri risolti.    |
| [LUM-11](#lum-11) | Programmare i promemoria personali          | 2        | Bloccato    | LUM-03                                                         | Il sistema identifica destinatario, momento utile e stato corrente.                            |
| [LUM-12](#lum-12) | Consegnare l’avviso in Lumio                | 2        | Bloccato    | LUM-04, LUM-11                                                 | Il giurato trova un avviso privato e raggiunge le opere dovute.                                |
| [LUM-13](#lum-13) | Consegnare il promemoria email              | 2        | Bloccato    | LUM-11                                                         | Il giurato fuori dall’app riceve la stessa informazione personale.                             |
| [LUM-14](#lum-14) | Riprodurre la classifica privata            | 3        | Bloccato    | LUM-10                                                         | La stessa base completa produce le stesse medie e lo stesso ordine dove determinato.           |
| [LUM-15](#lum-15) | Finalizzare i risultati                     | 3        | Da definire | LUM-14, D-01, D-02                                             | Un atto distinto rende stabile la classifica privata ufficiale.                                |
| [LUM-16](#lum-16) | Dichiarare i premi principali               | 4        | Da definire | D-03 solo per precedenza e cumulabilità di premi sovrapposti   | La preparazione del premio singolo può procedere indipendentemente da D-03.                    |
| [LUM-17](#lum-17) | Verificare le attribuzioni                  | 4        | Bloccato    | LUM-15, LUM-16                                                 | Lumio applica le regole del bando senza scelta discrezionale del vincitore.                    |
| [LUM-18](#lum-18) | Pubblicare manualmente gli esiti            | 5        | Bloccato    | LUM-17                                                         | Il visitatore vede soltanto i risultati autorizzati dopo la pubblicazione.                     |
| [LUM-19](#lum-19) | Dimostrare il concorso autonomo             | 6        | Bloccato    | LUM-01, LUM-05, LUM-07, LUM-08, LUM-09, LUM-12, LUM-13, LUM-18 | Il circolo completa il percorso dalla bozza agli esiti senza interventi tecnici intermedi.     |

## Dipendenze

La freccia va dal prerequisito al lavoro che ne ha bisogno. Le decisioni esterne sono indicate nella tabella.

```mermaid
flowchart TD
  T01["LUM-01 · Configurare l’invio in bozza"]
  T20["LUM-20 · Invitare la giuria in bozza"]
  T21["LUM-21 · Fissare la giuria alla pubblicazione"]
  T02["LUM-02 · Collegare posti e opere e aprire il voto"]
  T03["LUM-03 · Calcolare la completezza ufficiale"]
  T04["LUM-04 · Raggiungere le opere mancanti"]
  T05["LUM-05 · Monitorare la giuria in privato"]
  T06["LUM-06 · Gestire revoca e reinvito"]
  T07["LUM-07 · Applicare la politica di sostituzione"]
  T08["LUM-08 · Registrare aggiunte tardive autorizzate"]
  T09["LUM-09 · Chiarire la riapertura generale"]
  T10["LUM-10 · Concludere il giudizio con verifica atomica"]
  T11["LUM-11 · Programmare i promemoria personali"]
  T12["LUM-12 · Consegnare l’avviso in Lumio"]
  T13["LUM-13 · Consegnare il promemoria email"]
  T14["LUM-14 · Riprodurre la classifica privata"]
  T15["LUM-15 · Finalizzare i risultati"]
  T16["LUM-16 · Dichiarare i premi principali"]
  T17["LUM-17 · Verificare le attribuzioni"]
  T18["LUM-18 · Pubblicare manualmente gli esiti"]
  T19["LUM-19 · Dimostrare il concorso autonomo"]
  T20 --> T21
  T21 --> T02
  T02 --> T03
  T03 --> T04
  T03 --> T05
  T02 --> T06
  T03 --> T07
  T06 --> T07
  T02 --> T08
  T03 --> T10
  T03 --> T11
  T04 --> T12
  T11 --> T12
  T11 --> T13
  T10 --> T14
  T14 --> T15
  T15 --> T17
  T16 --> T17
  T17 --> T18
  T01 --> T19
  T05 --> T19
  T07 --> T19
  T08 --> T19
  T09 --> T19
  T12 --> T19
  T13 --> T19
  T18 --> T19
```

### Ordine consigliato

1. **LUM-20** prima degli altri lavori B3.4. Iniziare dal contratto dell’invito, dai dati minimi visibili e dalle prove di scadenza. Applicare D-05 agli inviti dei concorsi personalizzati.
2. **LUM-21** usa le risposte per fissare l’organico alla pubblicazione. Il manifest non esiste ancora.
3. **LUM-02** collega i posti alle opere congelate e apre il voto alle condizioni previste. LUM-03 può quindi distinguere anche le valutazioni mai iniziate.

La via diretta agli esiti è **20 → 21 → 02 → 03 → 10 → 14 → 15 → 17 → 18 → 19**. In parallelo servono la dichiarazione premi (16, prima del voto nel concorso), avanzamento, eccezioni e promemoria. LUM-09 è autonomo sul calendario esistente. Per LUM-10 provare dapprima un perimetro ordinario, negare casi non riconosciuti e ripetere i controlli quando si integrano 06–08. LUM-19 riunisce tutti i rami. Non occorre attendere B3.5 o il pilota.

### Decisioni del proprietario

- **D-01** precisione, arrotondamento e rappresentazione ufficiale delle medie. **D-02** gestione delle parità e degli eventuali spareggi. Servono per completare LUM-15. LUM-14 può confrontare le medie esatte e segnalare uguaglianze.
- **D-03** precedenza e cumulabilità dei premi sovrapposti, per completare LUM-16 in quei casi. Si può preparare il caso singolo senza decidere le sovrapposizioni.
- **D-04** eventuale transizione delle edizioni già attivate senza perimetro. Resta fuori dal primo percorso su nuove edizioni. Nessun recupero retroattivo implicito.
- **D-05 approvata** Per gli inviti in bozza dei concorsi personalizzati valgono 72 ore fisse dalla creazione, notifica nell’account ed email operativa. I promemoria di fine voto P-03 e P-04 restano separati.
- **D-06** eventuale mandato anticipato per selezione o rilascio. Il percorso base mantiene le due autorizzazioni esplicite dopo le verifiche.

### Vincoli di accettazione comuni

Per i concorsi personalizzati ogni coppia posto–opera deve avere un solo punteggio numerico valido. Nessun quorum configurabile. Conservare i contributi validi delle schede incomplete, senza escludere opere o posti, ignorare assenze o inventare punteggi. Scadenza, conclusione, finalizzazione e pubblicazione manuale sono atti distinti.

P-03 e P-04 sono requisiti approvati ancora da realizzare. Per LUM-11–13 prevedere **entrambi** i canali per tutti i giurati ancora autorizzati, anche a lavoro terminato. Avvisare 24 ore prima del termine, all’apertura effettiva per finestre inferiori a 24 ore, al primo momento utile per chi accetta con meno di 24 ore residue. Dopo un avviso comunicare la proroga e, se si riapre, programmare un nuovo promemoria per la nuova finestra. Indicare il numero residuo e come raggiungere le opere oppure confermare il completamento e il termine per modificare. Riportare la scadenza con fuso, senza punteggi, dati di altri giurati o identità dei partecipanti.

Valutare il riuso dei [contratti dei job](packages/jobs/src/index.ts), del [worker](apps/worker/src/runtime.ts), dell’outbox e del trasporto esistente. Servono un tipo di evento ammesso per VO-05, programmazione aggiornabile, verifica di destinatario e versione della finestra anche al retry, deduplicazione e gestione indipendente degli esiti per canale. Preservare l’identità degli eventi già creati. Le notifiche di ammissione sono legate a decisioni e la preferenza dei riepiloghi non governa questa email operativa. Verificare come estendere la lettura personale. Non presumere nuove tabelle o migrazioni. Un errore di recapito non impedisce voto, conclusione o finalizzazione. Dopo accettazione SMTP e crash è possibile un duplicato.

## Schede

Ogni scheda richiama [AGENTS.md](AGENTS.md). Per le operazioni protette provare identità, email verificata, MFA prevista, autorizzazioni per tenant e sezione, RLS e Origin sulle scritture. Ricontrollare accesso e tempo dopo attesa dei lock. Nelle prove sulla giuria negare dati altrui, originali e accessi revocati alle copie private. Non usare conteggi di avanzamento per rivelare punteggi.

- **UI** — leggere [istruzioni web](apps/web/AGENTS.md), documentazione Next.js installata e design prima di intervenire. Verificare tastiera e mobile.
- **I** — autorizzazione preventiva per i servizi necessari e solo ambienti isolati del progetto, dati sintetici, `lumio_test` o temporanei autorizzati, Redis 15, SMTP 1026 e Mailpit 8026. Eseguire integrazione ed E2E in sequenza.
- **D** — verificare prima il contratto dati e i privilegi minimi. Per qualsiasi migrazione occorre approvazione separata dell’operazione e del target. Preservare le migrazioni 1–31.

### LUM-01

**Configurare l’invio in bozza** · C1a · Priorità 1 · Completato
**Revisione** accettata · **Implementazione** pubblicata su `feature/jury-voting` (`71683cc`, correzione E2E `75dc5af`). Cinque E2E mirati superati localmente. [CI distinta](ROADMAP.md#evidenze-disponibili).

**Risultato** — Il circolo pubblica entrambe le modalità dalla UI.

**PRD e prove** — ED-01, ED-02, IS-01, IS-02, OP-01, P-01, AC-01, AC-02, AC-03, AC-08.

**Perimetro** — Editor edizione, creazione bozza, riepilogo di pubblicazione e contratto submissionPolicy. Riutilizzare invio e selezione esistenti. Escludere FIAF e conversioni retroattive.

**Bloccato da** — nessun predecessore.

**Blocca** — [LUM-19](#lum-19) (prerequisito soddisfatto sul branch, da mantenere nel percorso completo).

**Accettazione** — Una nuova bozza gratuita personalizzata riapre con invio attivo. Disattivandolo esplicitamente, l’editor chiarisce prima della pubblicazione che non ci saranno conferma né ricevuta definitiva. La seconda edizione segue il percorso precedente anche per la selezione. Edizioni già pubblicate e iscrizioni restano invariate.

**Prove previste** — Unitari su default e salvataggio, browser su due bozze senza iniezione della policy. Verificare ricevuta unica, contenuti bloccati, esclusione delle bozze non inviate dove richiesto, accesso negato a un altro circolo.

**Prima di iniziare** — UI · I. Verificare che il selettore usi la policy già supportata, senza ipotizzare migrazioni.

### LUM-20

**Invitare la giuria in bozza** · B3.4 · Priorità 2 · Pronto

**Risultato** — L’organizzatore sceglie persone e sezioni in bozza. Ogni destinatario può accettare o rifiutare entro una scadenza visibile.

**Estensione approvata, ancora da realizzare** — La migrazione 33 richiede un account esistente. Mantenere un unico percorso per email e sezioni anche per chi deve registrarsi. Verificare che soltanto il titolare dell’indirizzo invitato, verificato e con MFA, possa ritrovare e decidere sullo stesso invito senza un secondo invio dell’organizzatore. Provare anche un indirizzo diverso e il completamento della registrazione dopo la scadenza originale. Restano necessari l’interfaccia, la notifica nell’account e l’email operativa di D-05.

**PRD e prove** — GI-01, AC-11.

**Perimetro** — Editor, account, inviti e storico. Conservare il flusso esistente fuori dal nuovo percorso. Nessun incarico operativo prima della pubblicazione.

**Bloccato da** — nessun predecessore per il contratto e le prove con scadenza esplicita.

**Blocca** — [LUM-21](#lum-21) richiede risposte verificabili per sezione.

**Accettazione** — Distinguere accettati, rifiutati, pendenti, scaduti, revocati ed esclusi alla pubblicazione. Il server rifiuta la risposta dalla scadenza esatta. L’invitato vede solo i dati indispensabili. Cambiare sezione non trasferisce il consenso. Mostrare data, ora e fuso a entrambe le parti. L’email invita ad aprire Lumio senza accesso diretto alla bozza o alle fotografie. Un errore di recapito non equivale a un rifiuto.

**Prove previste** — Account diversi, più sezioni, doppia risposta, revoca, scadenza durante attesa, nessuna lettura della bozza, iscrizioni o immagini. Verificare isolamento anche dopo l’accettazione.

**Prima di iniziare** — UI · I · D. Il primo passo isolabile è il contratto di visibilità con prove unitarie, senza database. Verificare in seguito entrambi i canali di D-05 e il mancato recapito.

### LUM-21

**Fissare la giuria alla pubblicazione** · B3.4 · Priorità 2 · Bloccato

**Risultato** — La pubblicazione registra insieme posti stabili e incarichi accettati per sezione.

**PRD e prove** — ED-02, GI-01, GI-04, CO-01, AC-11.

**Perimetro** — Anteprima nominativa riservata, conferma esplicita e annullabile nella pubblicazione, rispetto del bando, chiusura degli inviti esclusi. Nessun manifest richiesto.

**Bloccato da** — [LUM-20](#lum-20) per lo stato degli inviti.

**Blocca** — [LUM-02](#lum-02) richiede i posti pubblicati.

**Accettazione** — Tizio e Caio accettano, Sempronio è ancora in attesa. Se il bando lo permette, pubblicare due posti con conferma esplicita senza attendere le 72 ore. Sempronio non può più accettare dopo l’esclusione. Se ne servono tre, invitare un’altra persona. Nessuna riduzione automatica. Un ritiro successivo conserva il posto.

**Prove previste** — Accettazione prima della pubblicazione invalida l’anteprima. Pubblicazione prima dell’accettazione impedisce l’ingresso tardivo. Provare cambio a parità di numero, scadenza, duplicato, rollback completo e tenant estraneo.

**Prima di iniziare** — UI · I · D. Distinguere posto, account e incarico. Conservare organico e revisione del regolamento.

### LUM-02

**Collegare posti e opere e aprire il voto** · B3.4 · Priorità 2 · Bloccato
**Revisione** pronta · **Implementazione** bloccata da LUM-21

**Risultato** — Per ogni sezione si conosce chi deve valutare cosa.

**PRD e prove** — VO-01, CO-01, GI-01, GI-02, GI-03, GI-04, AC-04, AC-05, AC-06, AC-12.

**Perimetro** — Nuove edizioni personalizzate. Collegare i posti pubblicati al manifest dopo la chiusura delle iscrizioni. Tenere distinte regole, selezione, rilascio e calendario. Preservare le attivazioni storiche.

**Bloccato da** — [LUM-21](#lum-21) per l’organico vincolante.

**Blocca** — [LUM-03](#lum-03) (mancano le coppie attese, comprese quelle senza riga voto), [LUM-06](#lum-06) (serve distinguere il posto ancora dovuto dalla persona revocata), [LUM-08](#lum-08) (occorre versionare il perimetro iniziale senza riscriverlo).

**Accettazione** — 10 × 100 = 1.000 coppie anche senza voti. Portfolio di sei foto contato una volta. All’inizio o al ripristino dei requisiti entro la finestra, apertura automatica senza clic. Mostrare i blocchi e negare voti non autorizzati.

**Prove previste** — AC-12, sezioni diverse, posto scoperto dopo pubblicazione senza riduzione, manifest incompatibile, mancato rilascio, doppio avvio idempotente, rollback, isolamento tenant, storico senza ricostruzioni.

**Prima di iniziare** — UI · I · D. Verificare la compatibilità con le capability 30–31 e mantenere il comportamento delle edizioni attive prive di perimetro.

### LUM-03

**Calcolare la completezza ufficiale** · B3.4 · Priorità 2 · Bloccato
**Revisione** pronta · **Implementazione** bloccata dai predecessori

**Risultato** — Il server distingue attesi, validi e mancanti per posto e opera.

**PRD e prove** — VO-03, CO-01, CO-02, AC-05, AC-06, AC-09.

**Perimetro** — Servizio di giudizio e letture ristrette. Esporre conteggi per sezione, opera e incarico e distinguere pendenze. Escludere punteggi dalle proiezioni di avanzamento.

**Bloccato da** — [LUM-02](#lum-02) (mancano le coppie attese, comprese quelle senza riga voto).

**Blocca** — [LUM-04](#lum-04) (senza gli obblighi personali il browser conosce solo le opere aperte), [LUM-05](#lum-05) (servono conteggi ufficiali separati per incarico), [LUM-07](#lum-07) (serve verificare quali obblighi restano scoperti), [LUM-10](#lum-10) (la conclusione deve ricontrollare ogni coppia sul server), [LUM-11](#lum-11) (il testo dipende dal numero ufficiale di opere dovute al destinatario).

**Accettazione** — A 999/1.000 manca un voto anche se il valore percentuale appare completo. Un duplicato non copre la coppia vuota. Astensione e ritiro lasciano un compito aperto. Una modifica numerica mantiene il conteggio. Zero attese richiede verifica. Conta solo il voto valido dopo il commit sul server. A 999/1.000 una richiesta pendente o annullata prima del commit non copre la coppia. Se la risposta si perde dopo il commit, la rilettura restituisce 1.000/1.000.

**Prove previste** — Unitari sulla partizione degli stati, integrazione su portfolio, più sezioni, revoca pendente e ultimo voto concorrente. Controllare che identificativi alterati non restituiscano conteggi di altri. AC-05 con due sessioni e ultimo voto sospeso, poi commit o rollback. Dopo commit simulare risposta persa, rilettura e retry senza duplicazione.

**Prima di iniziare** — I · D. Definire un’unica lettura autorevole riutilizzabile da interfacce, conclusione e avvisi.

### LUM-04

**Raggiungere le opere mancanti** · B3.4 · Priorità 2 · Bloccato
**Revisione** pronta · **Implementazione** bloccata dai predecessori

**Risultato** — Il giurato trova il prossimo punteggio da assegnare.

**PRD e prove** — VO-02, VO-03, CO-01, CO-02, GI-03, AC-04, AC-05, AC-09.

**Perimetro** — Galleria, visualizzatore e navigazione personale. Conservare zoom, schermo intero, neutralità e controlli di salvataggio. Nessuna graduatoria o memorizzazione locale di immagini.

**Bloccato da** — [LUM-03](#lum-03) (senza gli obblighi personali il browser conosce solo le opere aperte).

**Blocca** — [LUM-12](#lum-12) (il collegamento deve raggiungere le opere mancanti).

**Accettazione** — A 99/100 il comando apre l’opera dovuta anche fuori pagina. Distinguere saltata, astenuta e ritirata. Un portfolio con sei fotografie conta una volta. Dopo revoca o scadenza nessun collegamento riabilita le copie.

**Prove previste** — Browser desktop e touch, tastiera, ricarica, bozza non salvata e due schede. Verificare che un cambio foto non cambi opera e che non siano esposti autori o voti altrui.

**Prima di iniziare** — UI · I. Usare le proiezioni personali e l’accesso fotografico esistente.

### LUM-05

**Monitorare la giuria in privato** · B3.4 · Priorità 2 · Bloccato
**Revisione** pronta · **Implementazione** bloccata dai predecessori

**Risultato** — L’organizzatore individua i compiti incompleti senza vedere i valori.

**PRD e prove** — VO-03, CO-01, CO-02, AC-05, AC-06.

**Perimetro** — Riepilogo amministrativo per edizione e sezione. Distinguere posti vacanti, casi sospesi e persone che devono finire. Escludere dettaglio giurato–opera e classifiche provvisorie.

**Bloccato da** — [LUM-03](#lum-03) (servono conteggi ufficiali separati per incarico).

**Blocca** — [LUM-19](#lum-19) (manca la verifica amministrativa riservata dell’avanzamento).

**Accettazione** — A 999/1.000 mostrare il giurato con una valutazione residua. Un incarico trasferito non risulta a carico del predecessore. Un riepilogo obsoleto richiede aggiornamento.

**Prove previste** — Browser e integrazione su piccole giurie, sezioni separate e dati cambiati. Verificare risposte prive di punteggi e identità dei partecipanti, diniego senza MFA o permesso.

**Prima di iniziare** — UI · I. Conservare il perimetro di lettura amministrativa, verificare anche i dati inviati al browser.

### LUM-06

**Gestire revoca e reinvito** · B3.4 · Priorità 2 · Bloccato
**Revisione** pronta · **Implementazione** bloccata dai predecessori

**Risultato** — Un incarico revocato perde accesso e lascia una storia verificabile.

**PRD e prove** — CO-04, VO-02, VO-03, AC-04, AC-06, AC-10.

**Perimetro** — Gestire il posto già dalla pubblicazione, anche prima del manifest. Estendere il flusso di revoca esistente con decisione motivata per incarico di sezione, provenienza e reinvito. Escludere la selezione discrezionale di singoli punteggi.

**Bloccato da** — [LUM-02](#lum-02) (serve distinguere il posto ancora dovuto dalla persona revocata).

**Blocca** — [LUM-07](#lum-07) (il subentro deve preservare decisione, revoca e versioni del predecessore).

**Accettazione** — Accesso immediatamente negato anche per retry. Le pendenze restano visibili e impediscono la chiusura. Un nuovo incarico accettato mantiene i contributi inclusi. Per un voto escluso nuovamente dovuto serve espressione nuova anche a parità di numero.

**Prove previste** — RLS e concorrenza fra revoca, voto e reinvito. Provare autorizzazione precedente, comando ripetuto e rollback. Verificare audit e assenza di doppio conteggio.

**Prima di iniziare** — UI · I · D. Verificare l’evidenza di una nuova espressione quando oggi il valore invariato può produrre solo una ricevuta.

### LUM-07

**Applicare la politica di sostituzione** · B3.4 · Priorità 2 · Bloccato
**Revisione** pronta · **Implementazione** bloccata dai predecessori

**Risultato** — Il sostituto riceve quattro oppure dieci obblighi secondo la scelta fissata.

**PRD e prove** — CO-03, CO-04, VO-01, VO-03, AC-06, AC-09.

**Perimetro** — Regole prima della pubblicazione, trasferimento del posto, voto autorizzato per opera e storico. Nessuna sostituzione implicita tramite semplice invito.

**Bloccato da** — [LUM-03](#lum-03) (serve verificare quali obblighi restano scoperti), [LUM-06](#lum-06) (il subentro deve preservare decisione, revoca e versioni del predecessore).

**Blocca** — [LUM-19](#lum-19) (mancano le due varianti di subentro).

**Accettazione** — Dopo 6 su 10, conserva i voti lascia quattro opere. Rivaluta tutto esclude i sei precedenti e ne richiede dieci. In entrambi i casi dieci contributi finali del posto, con autori effettivi. Rifiutare modifiche a opere già coperte dal predecessore. Una sostituzione irrisolta impedisce la conclusione anche se il totale precedente era completo. Dopo una conclusione valida un subentro incompatibile lascia intatta la base conclusa.

**Prove previste** — Due scenari browser e SQL, subentri concatenati, due amministratori concorrenti, incarico incompatibile e comandi obsoleti. Verificare che il sostituto non legga punteggi precedenti. AC-06 con entrambe le politiche e i due ordini di registrazione descritti in LUM-10.

**Prima di iniziare** — UI · I · D. Congelare la scelta prima della pubblicazione e verificare il caso di astensione del predecessore.

### LUM-08

**Registrare aggiunte tardive autorizzate** · B3.4 · Priorità 2 · Bloccato
**Revisione** pronta · **Implementazione** bloccata dai predecessori

**Risultato** — Un nuovo posto estende in modo tracciabile l’intera sezione.

**PRD e prove** — CO-05, CO-01, GI-01, AC-06, AC-09.

**Perimetro** — Inviti, accettazione, revisione del perimetro e audit. Solo nei casi previsti dal regolamento. Escludere aggiunte mirate a singole opere.

**Bloccato da** — [LUM-02](#lum-02) (occorre versionare il perimetro iniziale senza riscriverlo).

**Blocca** — [LUM-19](#lum-19) (manca la prova di estensione autorizzata del perimetro).

**Accettazione** — Un posto aggiunto e accettato su dieci opere crea dieci obblighi, anche su opere già valutate. Invito pendente o duplicato non produce due estensioni. Negare aggiunte fuori regola e dopo conclusione.

**Prove previste** — Integrazione e browser su doppia accettazione, autorizzazioni tra sezioni, aggiornamento concorrente e conservazione della base precedente.

**Prima di iniziare** — UI · I · D. Verificare la scelta già fissata dall’organizzatore prima della pubblicazione. Mai riusare un invito escluso.

### LUM-09

**Chiarire la riapertura generale** · B3.4 · Priorità 2 · Pronto
**Revisione** pronta · **Implementazione** pronta previa autorizzazione

**Risultato** — Prima di confermare l’organizzatore conosce gli effetti per tutti i giurati.

**PRD e prove** — P-02, GI-01, VO-02, AC-04, AC-05, AC-10.

**Perimetro** — Rifinire la conferma nel calendario esistente. Conservare proroga prima della fine, riapertura successiva, audit e versioni. Escludere riaperture selettive.

**Bloccato da** — nessun predecessore.

**Blocca** — [LUM-19](#lum-19) (manca l’avviso sulle conseguenze della riapertura).

**Accettazione** — Dopo scadenza un salvataggio ordinario fallisce. La conferma esplicita avverte che anche chi ha finito potrà modificare i voti salvati. Una finestra differita non si apre in anticipo. Nessun recupero di incarichi revocati o riapertura ordinaria dopo conclusione. Sulla stessa versione può riuscire al massimo una fra riapertura e conclusione. Una riapertura registrata invalida la vecchia scadenza ai fini della conclusione.

**Prove previste** — Browser con due giurati, uno già completo, e uno revocato. Verificare annullamento, fuso, conflitto di versione, audit, accesso negato fuori finestra, recupero e modifica di voti preesistenti. AC-05 con riapertura e conclusione nei due ordini di LUM-10. Controllare calendario, versione e stato finale.

**Prima di iniziare** — UI · I. Usare i marcatori esistenti per il caso già concluso. Il test combinato con la conclusione effettiva viene dopo.

### LUM-10

**Concludere il giudizio con verifica atomica** · B3.4 · Priorità 2 · Bloccato
**Revisione** pronta · **Implementazione** bloccata dai predecessori

**Risultato** — Alla scadenza Lumio fissa automaticamente una base privata e riproducibile solo dopo verifica completa.

**PRD e prove** — VO-04, CO-01, CO-02, CO-03, CO-04, CO-05, P-02, AC-05, AC-06, AC-10.

**Perimetro** — Controllo automatico idempotente alla scadenza, riepilogo essenziale degli impedimenti, verifica sotto lock, ricevuta e audit. Conservare la base e impedire riaperture ordinarie. Nessun calcolo di risultati.

**Bloccato da** — [LUM-03](#lum-03) (la conclusione deve ricontrollare ogni coppia sul server).

**Blocca** — [LUM-14](#lum-14) (senza base conclusa immutabile il risultato potrebbe cambiare).

**Accettazione** — Negare prima della scadenza, a 999/1.000, con revoca irrisolta o versione superata. Dopo riapertura, ultimo voto e nuova scadenza, permettere un solo atto a 1.000/1.000. Perimetri non riconosciuti restano esclusi dal comando. Nessuna dipendenza dal recapito. Negare anche in presenza di una sostituzione irrisolta. Dopo ogni attesa rileggere versione, calendario, perimetro, pendenze e contributi confermati. Nessuna chiusura basata su una richiesta di voto in corso.

**Prove previste** — Integrazione con attese deterministiche su ultimo voto, cambio perimetro, revoca e riapertura. Testare doppio comando, risposta persa, rollback, autorizzazione e accesso alle immagini dopo chiusura.

**Prove condivise di conclusione** — Usare transazioni distinte e attese osservabili, senza ritardi arbitrari. Partire da richieste sulla stessa versione per gli atti amministrativi concorrenti. Per ogni esito verificare la base persistita, la ricevuta e l’audit. Un tentativo respinto non produce un atto di conclusione.

| Prova          | Operazione registrata per prima                        | Esito dopo l’attesa                                                                                                                                                                                      |
| -------------- | ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-06 · LUM-07 | Sostituzione                                           | Rifiutare la richiesta obsoleta. Rivalutare il nuovo perimetro, bloccare ogni pendenza e richiedere i contributi dovuti secondo la politica scelta prima di una nuova conclusione.                       |
| AC-06 · LUM-07 | Conclusione valida                                     | Respingere la sostituzione incompatibile. Posti, attribuzioni e versioni dei contributi conclusi restano identici.                                                                                       |
| AC-05 · LUM-09 | Riapertura                                             | Conservare il nuovo calendario e il giudizio non concluso. La vecchia scadenza non vale, anche se la nuova apertura è differita.                                                                         |
| AC-05 · LUM-09 | Conclusione valida                                     | Negare la riapertura ordinaria. Giudizio concluso una sola volta e calendario immutato.                                                                                                                  |
| AC-05 · LUM-03 | Ultimo voto                                            | In attesa non anticipare il successo. Con rollback restano 999/1.000. Con commit valido contare il voto una volta anche senza risposta al browser. Concludere solo dopo scadenza e verifiche aggiornate. |
| AC-05 · LUM-03 | Controllo di conclusione prima dell’ultimo voto valido | A 999/1.000 negare la conclusione. Una scrittura in attesa deve ricontrollare finestra e autorizzazioni. Non sanare retroattivamente il tentativo respinto.                                              |

**Prima di iniziare** — UI · I · D. Operare solo su perimetri validi. Verificare le varianti con subentri e aggiunte nel collaudo trasversale.

### LUM-11

**Programmare i promemoria personali** · B3.4 · Priorità 2 · Bloccato
**Revisione** pronta · **Implementazione** bloccata dai predecessori

**Risultato** — Il sistema identifica destinatario, momento utile e stato corrente.

**PRD e prove** — VO-05, P-03, P-04, CO-01, CO-02, CO-04, AC-09, AC-10.

**Perimetro** — Calendario, conteggi, worker e contratto di consegna. Esaminare il riuso dell’outbox e del dispatcher. Escludere copie fotografiche, valori individuali e implementazione dei canali.

**Bloccato da** — [LUM-03](#lum-03) (il testo dipende dal numero ufficiale di opere dovute al destinatario).

**Blocca** — [LUM-12](#lum-12) (servono scadenza e contenuto individuale aggiornati), [LUM-13](#lum-13) (serve il promemoria validato e identificato per il canale email).

**Accettazione** — Per dieci giurati a 999/1.000, generare nove messaggi di completamento e uno con un’opera residua. A 24 ore dalla fine usare la scadenza dell’edizione. Per finestra breve attendere l’apertura. Per un subentro o un’aggiunta autorizzata usare il primo istante utile. Rivalidare stato e incarichi prima dei tentativi.

**Prove previste** — Orologio controllato, cambio di fuso e ora legale, più sezioni, portfolio, astensione, ritiro e revoca. Simulare proroga dopo avviso, nuova finestra, due worker e retry. Nessun avviso in ritardo o doppio lavoro logico.

**Prima di iniziare** — I · D. Riesaminare tipi consentiti, privilegi e identità durevole per finestra, termine, destinatario e canale. Nessuna lettura generale dei voti per il worker.

### LUM-12

**Consegnare l’avviso in Lumio** · B3.4 · Priorità 2 · Bloccato
**Revisione** pronta · **Implementazione** bloccata dai predecessori

**Risultato** — Il giurato trova un avviso privato e raggiunge le opere dovute.

**PRD e prove** — VO-05, VO-03, P-03, P-04, AC-09, AC-10.

**Perimetro** — Account, campanella e accesso autenticato alla giuria. Riutilizzare i componenti compatibili senza creare false decisioni di ammissione.

**Bloccato da** — [LUM-04](#lum-04) (il collegamento deve raggiungere le opere mancanti), [LUM-11](#lum-11) (servono scadenza e contenuto individuale aggiornati).

**Blocca** — [LUM-19](#lum-19) (manca la prova del canale interno e del collegamento).

**Accettazione** — Un avviso personale con data, ora e fuso. A 99/100 consente di raggiungere l’opera residua. A 100/100 conferma che la modifica è facoltativa. Una proroga sostituisce le informazioni obsolete. Una revoca impedisce l’accesso anche da un avviso già aperto.

**Prove previste** — Browser con due account, tastiera e mobile. Verificare che gli esiti di ammissione, il contatore e la paginazione non regrediscano. Ripetere la consegna ed escludere duplicati o dati di altri.

**Prima di iniziare** — UI · I · D. Confrontare proiezione e persistenza delle notifiche prima di scegliere la soluzione.

### LUM-13

**Consegnare il promemoria email** · B3.4 · Priorità 2 · Bloccato
**Revisione** pronta · **Implementazione** bloccata dai predecessori

**Risultato** — Il giurato fuori dall’app riceve la stessa informazione personale.

**PRD e prove** — VO-05, P-03, P-04, AC-09, AC-10.

**Perimetro** — Contratti jobs, worker, trasporto email e collegamento autenticato alla giuria. Escludere allegati, token di sessione e configurazione reale del recapito.

**Bloccato da** — [LUM-11](#lum-11) (serve il promemoria validato e identificato per il canale email).

**Blocca** — [LUM-19](#lum-19) (manca la prova email isolata anche ad app chiusa).

**Accettazione** — In Mailpit ogni autorizzato riceve il testo corretto anche se ha terminato. Dopo proroga comunicare la nuova scadenza e dopo riapertura un nuovo avviso. Revoca prima dell’invio annulla il recapito non più dovuto. Un errore non modifica voti o calendario.

**Prove previste** — Simulare errore temporaneo, retry e arresto dopo accettazione SMTP. Verificare isolamento dei destinatari, nessun reinvio deliberato del canale già completato e regressioni delle altre email. Documentare la possibilità residua di doppio recapito.

**Prima di iniziare** — I · D. Solo raccoglitore di test e destinatari sintetici. Nessun invio esterno. Verificare il collegamento al percorso personale in AC-09.

### LUM-14

**Riprodurre la classifica privata** · B4.1 · Priorità 3 · Bloccato
**Revisione** pronta · **Implementazione** bloccata dai predecessori

**Risultato** — La stessa base completa produce le stesse medie e lo stesso ordine dove determinato.

**PRD e prove** — ES-01, CO-01, AC-07.

**Perimetro** — Servizio automatico di calcolo e anteprima privata per il metodo 1–5. Conservare somma e numerosità verificabili. Escludere scale aggiuntive, spareggi e arrotondamenti arbitrari.

**Bloccato da** — [LUM-10](#lum-10) (senza base conclusa immutabile il risultato potrebbe cambiare).

**Blocca** — [LUM-15](#lum-15) (serve una classifica riproducibile con base verificata).

**Accettazione** — Con tre posti, 5+4+3 precede 3+3+3 con medie 4 e 3. Confrontare medie esatte prima di ogni resa grafica. Segnalare le parità senza scioglierle. Rifiutare basi incomplete o contributi doppi.

**Prove previste** — Unitari su frazioni e uguaglianze, ripetizione del calcolo e integrazione su sostituzioni. Negare accesso prima della conclusione, a visitatori e ad altri circoli. Nessuna rivelazione dei singoli voti.

**Prima di iniziare** — UI · I · D. Per il confronto esatto non serve scegliere la precisione di presentazione definitiva.

### LUM-15

**Finalizzare i risultati** · B4.1 · Priorità 3 · Da definire
**Revisione** pronta · **Implementazione** in attesa di D-01, D-02

**Risultato** — Un atto distinto rende stabile la classifica privata ufficiale.

**PRD e prove** — ES-01, VO-04, AC-05, AC-07, AC-10.

**Perimetro** — Verifica privata, presentazione dei valori ufficiali, registrazione definitiva distinta dal calcolo e audit. Escludere premi e pubblicazione.

**Bloccato da** — [LUM-14](#lum-14) (serve una classifica riproducibile con base verificata), D-01 e D-02 (precisione e gestione delle parità ufficiali).

**Blocca** — [LUM-17](#lum-17) (servono posizioni ufficiali finalizzate).

**Accettazione** — Applicare solo le regole approvate per precisione e parità. Negare la finalizzazione a 999/1.000, su base cambiata o con decisione necessaria irrisolta. A parità di comando ottenere un unico esito privato, anche dopo un errore di notifica.

**Prove previste** — Integrazione con transazioni concorrenti, valori periodici e parità decisiva. Verificare che il calcolo resti privato e non consenta scelte arbitrarie. Verificare audit, ripetibilità e invisibilità pubblica.

**Prima di iniziare** — UI · I · D. D-01 e D-02 per il risultato ufficiale.

### LUM-16

**Dichiarare i premi principali** · B4.2 · Priorità 4 · Da definire
**Revisione** pronta · **Implementazione** premio singolo preparabile, sovrapposizioni in attesa di D-03

**Risultato** — Il circolo rende verificabile quali posizioni danno diritto ai premi.

**PRD e prove** — ES-02, ED-02, AC-07.

**Perimetro** — Configurazione nell’edizione e riepilogo delle regole prima del voto. Riutilizzare le revisioni del bando. Escludere premi speciali e attribuzione ai vincitori.

**Bloccato da** — D-03 per eventuali sovrapposizioni (mancano le regole di precedenza e cumulabilità).

**Blocca** — [LUM-17](#lum-17) (servono premi e criteri dichiarati prima del voto).

**Accettazione** — Riaprendo l’edizione si ritrova il premio previsto per la prima posizione. Rifiutare ambiti inesistenti e cambi retroattivi. Se più premi possono coincidere, la regola applicabile deve essere fissata prima del giudizio. La preparazione di un singolo premio senza sovrapposizioni può procedere indipendentemente da D-03, fermi gli altri prerequisiti.

**Prove previste** — Unitari e browser su configurazione, pubblicazione e rilettura. Testare accesso di un altro circolo e conservazione delle edizioni esistenti. AC-07 con premio singolo e D-03 ancora aperta. Per premi sovrapposti verificare che nessuna precedenza o cumulabilità sia implicita.

**Prima di iniziare** — UI · I · D. D-03 per configurazioni sovrapposte. Un singolo premio senza sovrapposizioni è specificabile separatamente.

### LUM-17

**Verificare le attribuzioni** · B4.2 · Priorità 4 · Bloccato
**Revisione** pronta · **Implementazione** bloccata dai predecessori

**Risultato** — Lumio applica le regole del bando senza scelta discrezionale del vincitore.

**PRD e prove** — ES-02, ES-01, AC-07.

**Perimetro** — Abbinamento privato tra risultati e premi, applicazione verificabile e auditata del bando senza scelta del vincitore. Escludere premi speciali, assegnazioni discrezionali e pubblicazione.

**Bloccato da** — [LUM-15](#lum-15) (servono posizioni ufficiali finalizzate), [LUM-16](#lum-16) (servono premi e criteri dichiarati prima del voto).

**Blocca** — [LUM-18](#lum-18) (l’anteprima pubblicabile richiede i premi confermati).

**Accettazione** — La prima opera riceve solo il premio previsto in base alla posizione ufficiale. Se una parità o una sovrapposizione non è risolta dal regolamento, non assegnare d’ufficio né scorrere automaticamente.

**Prove previste** — Prove di integrazione e browser su coincidenze, doppia elaborazione, ruoli e premi non applicabili. Nessuna esposizione pubblica dei vincitori.

**Prima di iniziare** — UI · I · D. Consumare le decisioni già registrate, senza ridefinirle in fase di assegnazione.

### LUM-18

**Pubblicare manualmente gli esiti** · B4.3 · Priorità 5 · Bloccato
**Revisione** pronta · **Implementazione** bloccata dai predecessori

**Risultato** — Il visitatore vede soltanto i risultati autorizzati dopo la pubblicazione.

**PRD e prove** — ES-03, ES-02, AC-07.

**Perimetro** — Anteprima privata, conferma amministrativa distinta e pagina pubblica degli esiti. Riutilizzare il catalogo. Escludere la pubblicazione delle copie riservate.

**Bloccato da** — [LUM-17](#lum-17) (l’anteprima pubblicabile richiede i premi confermati).

**Blocca** — [LUM-19](#lum-19) (il percorso termina soltanto con gli esiti pubblici).

**Accettazione** — Prima dell’atto il visitatore non vede risultati nemmeno tramite URL diretto. Annullare mantiene la riservatezza. Dopo conferma appaiono soltanto contenuti consentiti e nomi dei vincitori autorizzati, mai la corrispondenza completa autore–opera.

**Prove previste** — Browser con sessioni separate e accesso anonimo, controllo cache e autorizzazioni tra circoli. Simulare retry, dati obsoleti e tentativo di pubblicazione senza permesso.

**Prima di iniziare** — UI · I · D. Verificare le autorizzazioni sui contenuti prima di pubblicare anche nelle prove sintetiche.

### LUM-19

**Dimostrare il concorso autonomo** · Collaudo · Priorità 6 · Bloccato
**Revisione** pronta · **Implementazione** bloccata dai predecessori

**Risultato** — Il circolo completa il percorso dalla bozza agli esiti senza interventi tecnici intermedi.

**PRD e prove** — ED-01, ED-02, IS-01, IS-02, OP-01, GI-01, GI-02, GI-03, GI-04, VO-01, VO-02, VO-03, VO-04, VO-05, ES-01, ES-02, ES-03, AC-01, AC-02, AC-03, AC-04, AC-05, AC-06, AC-07, AC-08, AC-09, AC-10, AC-11, AC-12.

**Perimetro** — Percorso ordinario in una sola edizione dal circolo abilitato. In edizioni separate ripetere le alternative incompatibili. Escludere dati reali, configurazione tramite API o script e preparazione tecnica delle decisioni.

**Bloccato da** — [LUM-01](#lum-01) (già soddisfatto, da riverificare nel verticale), [LUM-05](#lum-05) (manca la verifica amministrativa riservata dell’avanzamento), [LUM-07](#lum-07) (mancano le due varianti di subentro), [LUM-08](#lum-08) (manca la prova di estensione autorizzata del perimetro), [LUM-09](#lum-09) (manca l’avviso sulle conseguenze della riapertura), [LUM-12](#lum-12) (manca la prova del canale interno e del collegamento), [LUM-13](#lum-13) (manca la prova email isolata anche ad app chiusa), [LUM-18](#lum-18) (il percorso termina soltanto con gli esiti pubblici).

**Blocca** — nessun altro ticket del primo concorso.

**Accettazione** — Creare, invitare in bozza, accettare e confermare la giuria alla pubblicazione. Iscriversi, caricare, inviare, verificare ricevuta e blocchi, ammettere, selezionare e congelare, preparare e rilasciare le copie, confermare le regole. Osservare apertura automatica, voto, promemoria, chiusura condizionata e calcolo privato. Verificare finalizzazione e premi determinati dal bando. Pubblicare manualmente e verificare da visitatore.

**Prove previste** — Playwright con ruoli distinti, Mailpit e prove concorrenti di supporto per AC-01–AC-12. Verificare 999/1.000, rientro di chi aveva finito, portfolio, subentri, revoca, assenza di dati privati e osservazione finale da visitatore. Conservare evidenze sintetiche separate per scenario.

**Prima di iniziare** — UI · I. Usare soltanto l’ambiente isolato autorizzato. Il completamento richiede entrambe le funzioni di avviso, non il successo di ogni recapito.

## Copertura

I riferimenti rimandano al [PRD](PRD.md). Per le funzioni già disponibili indicano regressioni da proteggere. Le prove collegate sono pianificate. Per gli scenari trasversali ogni scheda verifica il proprio tratto, LUM-19 l’insieme.

| Requisito, decisione o prova | Ticket                                                                                                                                                                    |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-01                        | [LUM-01](#lum-01), [LUM-19](#lum-19)                                                                                                                                      |
| AC-02                        | [LUM-01](#lum-01), [LUM-19](#lum-19)                                                                                                                                      |
| AC-03                        | [LUM-01](#lum-01), [LUM-19](#lum-19)                                                                                                                                      |
| AC-04                        | [LUM-02](#lum-02), [LUM-04](#lum-04), [LUM-06](#lum-06), [LUM-09](#lum-09), [LUM-19](#lum-19)                                                                             |
| AC-05                        | [LUM-02](#lum-02), [LUM-03](#lum-03), [LUM-04](#lum-04), [LUM-05](#lum-05), [LUM-09](#lum-09), [LUM-10](#lum-10), [LUM-15](#lum-15), [LUM-19](#lum-19)                    |
| AC-06                        | [LUM-02](#lum-02), [LUM-03](#lum-03), [LUM-05](#lum-05), [LUM-06](#lum-06), [LUM-07](#lum-07), [LUM-08](#lum-08), [LUM-10](#lum-10), [LUM-19](#lum-19)                    |
| AC-07                        | [LUM-14](#lum-14), [LUM-15](#lum-15), [LUM-16](#lum-16), [LUM-17](#lum-17), [LUM-18](#lum-18), [LUM-19](#lum-19)                                                          |
| AC-08                        | [LUM-01](#lum-01), [LUM-19](#lum-19)                                                                                                                                      |
| AC-09                        | [LUM-03](#lum-03), [LUM-04](#lum-04), [LUM-07](#lum-07), [LUM-08](#lum-08), [LUM-11](#lum-11), [LUM-12](#lum-12), [LUM-13](#lum-13), [LUM-19](#lum-19)                    |
| AC-10                        | [LUM-06](#lum-06), [LUM-09](#lum-09), [LUM-10](#lum-10), [LUM-11](#lum-11), [LUM-12](#lum-12), [LUM-13](#lum-13), [LUM-15](#lum-15), [LUM-19](#lum-19)                    |
| AC-11                        | [LUM-20](#lum-20), [LUM-21](#lum-21), [LUM-19](#lum-19)                                                                                                                   |
| AC-12                        | [LUM-02](#lum-02), [LUM-19](#lum-19)                                                                                                                                      |
| CO-01                        | [LUM-21](#lum-21), [LUM-02](#lum-02), [LUM-03](#lum-03), [LUM-04](#lum-04), [LUM-05](#lum-05), [LUM-08](#lum-08), [LUM-10](#lum-10), [LUM-11](#lum-11), [LUM-14](#lum-14) |
| CO-02                        | [LUM-03](#lum-03), [LUM-04](#lum-04), [LUM-05](#lum-05), [LUM-10](#lum-10), [LUM-11](#lum-11)                                                                             |
| CO-03                        | [LUM-07](#lum-07), [LUM-10](#lum-10)                                                                                                                                      |
| CO-04                        | [LUM-06](#lum-06), [LUM-07](#lum-07), [LUM-10](#lum-10), [LUM-11](#lum-11)                                                                                                |
| CO-05                        | [LUM-08](#lum-08), [LUM-10](#lum-10)                                                                                                                                      |
| ED-01                        | [LUM-01](#lum-01), [LUM-19](#lum-19)                                                                                                                                      |
| ED-02                        | [LUM-01](#lum-01), [LUM-21](#lum-21), [LUM-16](#lum-16), [LUM-19](#lum-19)                                                                                                |
| ES-01                        | [LUM-14](#lum-14), [LUM-15](#lum-15), [LUM-17](#lum-17), [LUM-19](#lum-19)                                                                                                |
| ES-02                        | [LUM-16](#lum-16), [LUM-17](#lum-17), [LUM-18](#lum-18), [LUM-19](#lum-19)                                                                                                |
| ES-03                        | [LUM-18](#lum-18), [LUM-19](#lum-19)                                                                                                                                      |
| GI-01                        | [LUM-20](#lum-20), [LUM-21](#lum-21), [LUM-02](#lum-02), [LUM-08](#lum-08), [LUM-09](#lum-09), [LUM-19](#lum-19)                                                          |
| GI-02                        | [LUM-02](#lum-02), [LUM-19](#lum-19)                                                                                                                                      |
| GI-03                        | [LUM-02](#lum-02), [LUM-04](#lum-04), [LUM-19](#lum-19)                                                                                                                   |
| GI-04                        | [LUM-21](#lum-21), [LUM-02](#lum-02), [LUM-19](#lum-19)                                                                                                                   |
| IS-01                        | [LUM-01](#lum-01), [LUM-19](#lum-19)                                                                                                                                      |
| IS-02                        | [LUM-01](#lum-01), [LUM-19](#lum-19)                                                                                                                                      |
| OP-01                        | [LUM-01](#lum-01), [LUM-19](#lum-19)                                                                                                                                      |
| P-01                         | [LUM-01](#lum-01)                                                                                                                                                         |
| P-02                         | [LUM-09](#lum-09), [LUM-10](#lum-10)                                                                                                                                      |
| P-03                         | [LUM-11](#lum-11), [LUM-12](#lum-12), [LUM-13](#lum-13)                                                                                                                   |
| P-04                         | [LUM-11](#lum-11), [LUM-12](#lum-12), [LUM-13](#lum-13)                                                                                                                   |
| VO-01                        | [LUM-02](#lum-02), [LUM-07](#lum-07), [LUM-19](#lum-19)                                                                                                                   |
| VO-02                        | [LUM-04](#lum-04), [LUM-06](#lum-06), [LUM-09](#lum-09), [LUM-19](#lum-19)                                                                                                |
| VO-03                        | [LUM-03](#lum-03), [LUM-04](#lum-04), [LUM-05](#lum-05), [LUM-06](#lum-06), [LUM-07](#lum-07), [LUM-12](#lum-12), [LUM-19](#lum-19)                                       |
| VO-04                        | [LUM-10](#lum-10), [LUM-15](#lum-15), [LUM-19](#lum-19)                                                                                                                   |
| VO-05                        | [LUM-11](#lum-11), [LUM-12](#lum-12), [LUM-13](#lum-13), [LUM-19](#lum-19)                                                                                                |

**Lacune nelle prove del PRD.** AC-06 esemplifica il subentro e l’aggiunta, ma occorre anche provare il reinvito a parità di valore (06) e i subentri successivi (07). AC-07 copre medie intere e un premio. Integrare frazioni, parità e premi concorrenti dopo D-01–03. AC-10 richiede una prova controllata dei tempi e dei retry oltre al browser. Per D-04 servirà un caso storico separato se si decide di migrare le edizioni attive.

## Trasferimento

Dopo revisione del proprietario, usare una issue per scheda, conservando l’ID locale nel titolo e il testo completo nel corpo. Aggiungere i futuri numeri GitHub accanto agli ID e riportare i soli blocchi diretti. Mantenere le decisioni aperte nel corpo con la motivazione e registrare la risposta prima di cambiare stato.

Per Projects bastano **fase**, **priorità** e **stato**. Partire da Da definire, Bloccato o Pronto. Durante lo sviluppo usare In corso, In revisione e Completato con evidenze dei criteri. Etichette facoltative per area (iscrizioni, giuria, notifiche, risultati, collaudo). Nessuna automazione necessaria. Non trasferire dati reali o configurazioni locali.
