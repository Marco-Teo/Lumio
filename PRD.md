# Lumio — Requisiti di prodotto

**PLAN-04 · Decisioni aggiornate, documento in revisione.** Lumio accompagna un circolo fotografico dalla
stesura del bando alla pubblicazione dei risultati. Chi partecipa deve sapere
che cosa ha inviato e quali opere sono state ammesse. Chi giudica deve poter
valutare le fotografie in autonomia, senza conoscere gli autori. Il circolo
deve poter motivare e ricostruire il risultato.

**Primo traguardo.** Un circolo già abilitato, con amministratore autorizzato,
porta a termine un concorso gratuito personalizzato, con voto complessivo
1–5 e premi principali. Dal primo inserimento dell'edizione alla verifica
pubblica degli esiti si usano solo le interfacce di Lumio. Se occorre
intervenire sul server, inserire dati nel database o configurare l'edizione
tramite API, script o fixture, il traguardo non è raggiunto.

## 1. Come leggere il documento

Il proprietario definisce il comportamento atteso. Gli agenti possono citare
gli identificativi stabili dei requisiti e delle prove, mantenendoli anche
quando cambia l'ordine di sviluppo. Verificare sempre il comportamento
disponibile sulla revisione in uso. Questo documento non autorizza lavori
successivi.

| Stato     | Base verificata in PLAN-03                                                                                                                                    |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Main      | `01354320920f7657e34c9561268ec9d85a7c5f31`. Comprende iscrizione definitiva se abilitata, ammissioni, calendario e consultazione anonima.                     |
| Branch    | Solo su `feature/jury-voting` al checkpoint `af2e44e923b6f8d1d8676d1ed3a8825df7869ece`. B3.1–B3.3.1 aggiungono voto 1–5, conferma delle regole e attivazione. |
| Progetto  | Comportamento atteso ancora da realizzare o verificare integralmente. La rettifica del Prompt 49 prevale sulle precedenti alternative di completezza.         |
| Decisione | P-01–P-04 approvate (§5). Le questioni rinviate al §7 restano aperte.                                                                                         |

Alla stesura, le revisioni di [JURY-VOTING.md](JURY-VOTING.md) e
[ROADMAP.md](ROADMAP.md) e il nuovo [JURY-VOTING-B3.4.md](JURY-VOTING-B3.4.md)
sono documentazione locale fuori dal checkpoint. Il percorso completo è
ancora da dimostrare. Le prove locali non attestano disponibilità in produzione.

## 2. Chi usa Lumio

| Ruolo                            | Obiettivo e responsabilità                                                            | Limiti                                                                                                                                                         |
| -------------------------------- | ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Amministratore della piattaforma | Abilita il circolo e invita chi lo amministrerà da `/platform`.                       | Il solo ruolo di piattaforma non conferisce incarichi di giuria né poteri decisionali sul concorso.                                                            |
| Organizzatore                    | Gestisce bando, edizione, opere, giuria e atti conclusivi del circolo autorizzato.    | Permessi e MFA amministrativa. Durante il giudizio vede avanzamento e impedimenti, senza voti individuali o graduatorie provvisorie.                           |
| Partecipante                     | Consulta il bando, prepara e invia la propria iscrizione, verifica ricevuta ed esiti. | Accesso ai propri contenuti. Dopo l'invio il profilo personale resta separato dall'iscrizione congelata.                                                       |
| Giurato                          | Accetta l'incarico, esamina copie anonime e gestisce i propri voti.                   | Sessione valida con prova MFA, email verificata, incarico attivo e compatibile nella sezione. Nessun accesso a originali, identità degli autori o voti altrui. |
| Visitatore                       | Esplora le edizioni pubblicate e, in futuro, i risultati pubblici.                    | Nessun accesso a bozze, ricevute, copie riservate, lavori della giuria o anteprime private dei risultati.                                                      |

Ogni autorizzazione vale nel contesto dell'organizzazione, dell'edizione e,
ove previsto, della sezione. Conoscere un codice anonimo non concede accesso.

**Personalizzati.** L'organizzatore sceglie fra le opzioni supportate e
dichiarate nel bando. I requisiti di completezza del §4 valgono per questi concorsi.

**Patrocinio e Raccomandazione FIAF.** Main dispone di profili versionati
associabili all'edizione, classificazione, anteprima e alcuni controlli di
pubblicazione dell'edizione e delle fotografie. Per ciascun profilo verificare
separatamente su fonti ufficiali applicabili giuria, risultati, premi,
pubblicazione e adempimenti documentali. Nessuna estensione automatica
delle regole personalizzate, concessione federale o certificazione di conformità.

## 3. Percorso del primo concorso

Le righe descrivono risultati da osservare. Gli inviti e la preparazione
delle opere possono procedere in parallelo dopo la pubblicazione.

| ID e stato                  | Chi agisce e dove                                                                                                                                                                       | Risultato osservabile                                                                                                            | Che cosa impedisce di proseguire                                                                                                                                        |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ED-01 · Main + progetto C1a | Organizzatore, Organizzazioni → concorso → editor edizione. Crea la bozza, definisce bando, date, sezioni, gratuità e metodo 1–5. Verifica l'invio definitivo attivo di default (P-01). | Riaprendo la bozza ritrova tutte le scelte, compresa la modalità d'iscrizione.                                                   | Oggi scegliere «gratuito» non abilita l'invio definitivo. Manca il controllo C1a. Si può pubblicare in modalità precedente, ma il percorso richiesto si interrompe qui. |
| ED-02 · Main                | Organizzatore pubblica dall'editor. Visitatore apre il catalogo e il dettaglio.                                                                                                         | Bando, scadenze e sezioni corrispondono alla versione pubblicata.                                                                | Configurazione incompatibile o incompleta, permessi insufficienti o versione superata.                                                                                  |
| IS-01 · Main                | Partecipante autenticato apre l'edizione durante le iscrizioni, compila i dati e aggiunge opere e fotografie.                                                                           | Ritrova la bozza in «Le mie iscrizioni» e vede lo stato tecnico delle revisioni correnti.                                        | Finestra chiusa o accesso non valido. Dati mancanti, nessuna opera attiva, opera incompleta o elaborazione non pronta impediscono l'invio.                              |
| IS-02 · Main se abilitato   | Partecipante controlla il riepilogo e conferma esplicitamente l'invio.                                                                                                                  | Ricevuta persistente, contenuti in sola lettura e conferma email accodata. Il fallimento del recapito lascia valida la ricevuta. | Policy assente, dati cambiati dal riepilogo o requisiti non più soddisfatti. La conferma di apertura bozza non vale come invio.                                         |
| OP-01 · Main                | Organizzatore, Edizione → Iscrizioni e opere. Esamina ogni opera e la ammette o la rifiuta con motivazione.                                                                             | Il partecipante vede l'esito corrente e la relativa notifica. La validità tecnica, l'invio e l'ammissione rimangono distinti.    | Rifiuto, riesame necessario o mancato invio dove richiesto impediscono la selezione dell'opera.                                                                         |
| GI-01 · Main                | Organizzatore invita per sezione e salva il calendario con fuso orario. Il giurato accetta dall'account.                                                                                | Incarichi attivi distinguibili dagli inviti pendenti. Date salvate e rileggibili.                                                | Invito scaduto, revoca, incompatibilità o MFA mancante negano l'accesso. Il solo invito non apre la galleria.                                                           |
| GI-02 · Main                | Organizzatore, dopo la chiusura iscrizioni, seleziona le opere idonee e conferma il congelamento.                                                                                       | Il manifest fissa l'elenco delle opere e le precise revisioni fotografiche. Nessuna aggiunta successiva.                         | Se la selezione include un'opera non idonea, il congelamento non deve riuscire parzialmente.                                                                            |
| GI-03 · Main                | Organizzatore prepara le copie private e ne autorizza esplicitamente il rilascio.                                                                                                       | Il giurato autorizzato vede le copie anonime nella finestra attiva. Preparazione e rilascio restano distinti.                    | Copie incomplete o non integre, mancato rilascio o requisiti di accesso assenti. Nessun ripiego sugli originali.                                                        |
| VO-01 · Branch              | Organizzatore conferma le regole immutabili del manifest e attiva separatamente il voto.                                                                                                | Sono distinguibili metodo configurato, conferma, rilascio, attivazione e apertura temporale.                                     | Metodo incompatibile, regole non confermate, rilascio o calendario richiesti assenti. Nessuna conversione o attivazione automatica.                                     |
| VO-02 · Branch              | Giurato, `/jury` → visualizzatore. Sceglie un intero da 1 a 5, salva e può modificare durante la finestra.                                                                              | Nessun valore iniziale. Conferma del server e recupero dopo ricarica. Un voto per opera, anche cambiando foto nel portfolio.     | Accesso scaduto o revocato, conflitto o salvataggio non confermato. Nessuna sovrascrittura silenziosa.                                                                  |
| VO-03 · Progetto B3.4       | Giurato salta e ritrova le opere da completare. Organizzatore segue l'avanzamento e gestisce eccezioni e subentri.                                                                      | Il giurato raggiunge la prossima opera dovuta. L'organizzatore vede chi deve terminare e quanti voti mancano, senza valori.      | Obblighi scoperti, decisioni pendenti o contributi incoerenti impediscono di concludere.                                                                                |
| VO-04 · Progetto B3.4       | Organizzatore verifica il riepilogo dopo la scadenza e conclude esplicitamente.                                                                                                         | L'atto registrato fissa i contributi e le regole verificabili. Nessuna riapertura ordinaria successiva.                          | Finestra ancora aperta, anche un solo voto richiesto assente o altri controlli falliti. La scadenza da sola ferma l'accesso.                                            |
| ES-01 · Progetto B4.1       | Lumio calcola la classifica privata sulla base conclusa. L'organizzatore autorizzato verifica e finalizza.                                                                              | Media aritmetica decrescente e numero di punteggi per opera. La stessa base e le stesse regole riproducono il risultato.         | Base incompleta o incoerente. Una parità irrisolta non autorizza a inventare un vincitore.                                                                              |
| ES-02 · Progetto B4.2       | Organizzatore assegna e conferma i premi principali previsti dal bando.                                                                                                                 | I premi corrispondono a posizioni e regole dichiarate prima del voto.                                                            | Classifica non finalizzata, parità decisiva o conflitto tra premi senza regola applicabile.                                                                             |
| ES-03 · Progetto B4.3       | Organizzatore verifica l'anteprima privata e pubblica manualmente. Il visitatore controlla la pagina pubblica.                                                                          | Solo dopo l'atto esplicito appaiono risultati e premi autorizzati. Nomi limitati ai vincitori autorizzati.                       | Premi o autorizzazioni mancanti. Nessuna pubblicazione alla scadenza, conclusione o finalizzazione. Mai rivelare alla giuria la mappa completa autore–opera.            |

## 4. Decisioni confermate per il giudizio personalizzato

- **CO-01 · Completezza.** Un posto è la responsabilità prevista nella
  giuria di una sezione, anche quando cambia la persona incaricata. Per
  ogni coppia posto–opera occorre esattamente un punteggio numerico valido.
  Un portfolio conta una volta. Nessun quorum configurabile. Il totale da
  solo non dimostra la copertura di tutte le coppie.
- **CO-02 · Risposte incomplete.** Il voto 1–5 sul branch consente ancora
  di salvare un'astensione e ritirare una valutazione. Per la futura
  conclusione entrambi lasciano il punteggio dovuto. Distinguere le opere
  saltate, le astensioni e i ritiri. Conservare i voti validi di chi non
  termina. Vietato assegnare zeri, eliminare opere o ridurre i posti per chiudere.
- **CO-03 · Sostituzione.** Prima dell'attivazione si sceglie «Conserva i
  voti» oppure «Rivaluta tutto». Nel primo caso il sostituto copre solo i
  punteggi mancanti. Nel secondo i precedenti contributi del posto restano
  nello storico e sono esclusi dal calcolo. Preservare sempre provenienza e
  unicità, anche in subentri successivi.
- **CO-04 · Revoca e reinvito.** La revoca interrompe subito l'accesso.
  Risolvere prima della conclusione la sorte dei contributi interessati
  con decisione motivata e tracciata sull'incarico di sezione, senza scegliere
  per voto. Il reinvito richiede un nuovo incarico accettato. Conservare
  i voti inclusi, senza duplicarli. Per quelli esclusi e nuovamente dovuti
  serve una nuova espressione esplicita, anche a parità di valore.
- **CO-05 · Aggiunta tardiva.** Solo se prevista dal regolamento, motivata
  e registrata in una nuova versione del perimetro. Dopo l'accettazione
  aggiunge un posto per tutte le opere della sezione, anche quelle già
  valutate. Nessuna selezione mirata di singole opere.

## 5. Decisioni approvate e promemoria di fine votazione

### P-01 · C1a, scelta nell'editor

**Approvata, opzione 1A · C1a da implementare.** Preselezionare `free-submission-v1` nelle sole nuove bozze
gratuite personalizzate. L'organizzatore può disattivarla esplicitamente solo in bozza. Spiegare subito nell'editor che cosa cambia.
Se disattivata, usare il percorso precedente senza policy di invio. Il
partecipante non avrà conferma definitiva, ricevuta finale o relativo blocco
delle modifiche. Un'opera tecnicamente pronta e ammessa potrà essere
selezionata senza tale ricevuta. Prima di pubblicare mostrare la conseguenza
e richiedere conferma esplicita della modalità precedente, con possibilità
di tornare alla bozza. Preservare edizioni esistenti, snapshot e profili FIAF.

### P-02 · B3.4, recupero dopo la scadenza

**Oggi** il calendario consente la proroga prima della scadenza e richiede
una riapertura esplicita dopo. Le modifiche sono registrate. La riapertura
vale per l'edizione e non ripristina gli incarichi revocati.

**Approvata, opzione 2A.** Mantenere la riapertura generale e l'audit. Prima di confermare mostrare le nuove
date e avvisare che tutti i giurati ancora autorizzati potranno modificare
i propri voti già salvati, anche se avevano finito. L'avviso esplicito su chi aveva finito resta da completare. Se la nuova finestra
inizia più tardi, il giurato deve attenderne l'apertura. Dopo la conclusione
nessuna riapertura ordinaria.

### VO-05 · Promemoria personale di fine votazione

**Approvato per B3.4, da implementare.** Prima della scadenza avvisare tutti
i giurati ancora autorizzati, anche chi ha finito. Indicare data, ora e fuso
dell'edizione. Rileggere dal server, per destinatario e sezioni attive, gli
obblighi di VO-03 e CO-01–05. Le opere aperte sul dispositivo non fanno fede.

- Se mancano punteggi, indicarne il numero e offrire un percorso autenticato
  verso le opere da completare. Un portfolio conta una volta.
- Se il giudizio è completo, confermarlo e indicare fino a quando si possono
  modificare i voti. Nessuna modifica richiesta.
- Omettere punteggi, dati sugli altri giurati e identità dei partecipanti.
  L'avviso non concede accesso, non sposta la scadenza e non modifica i voti.
  Il mancato recapito non impedisce di votare, concludere o finalizzare.

### P-03 · Tempistica approvata, da implementare

Un promemoria 24 ore prima della scadenza. Se la finestra dura meno
di 24 ore, avvisare all'apertura effettiva. Chi accetta a meno di 24 ore
dalla fine riceve l'avviso al primo momento utile in cui può votare.
Dopo una proroga successiva a un avviso comunicare la nuova scadenza.
Dopo la riapertura pianificare un nuovo promemoria per la nuova finestra.

### P-04 · Canali approvati, da implementare

Notifica interna in Lumio ed email operativa a tutti i giurati ancora
autorizzati, anche a chi ha finito. Verificare di nuovo destinatario,
scadenza e stato personale prima di ciascun tentativo. Evitare duplicati
e avvisi superati. Il trasporto email non garantisce il recapito esattamente
una volta. L'approvazione funzionale non autorizza invii reali, servizi
esterni o configurazioni di produzione. Vedi [mappa tecnica](PLAN-03-ARCHITECTURE-DATA.md)
e [backlog](PLAN-04-BACKLOG.md).

## 6. Prove di accettazione

Le evidenze indicano percorsi già coperti nel repository. La colonna finale
specifica le prove ancora da eseguire. PLAN-03 non ha eseguito suite.

| ID e requisiti                  | Evidenza disponibile                                                                                                                                              | Prova da completare                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-01 · ED-01–02                | [Editor e pubblicazione](tests/e2e/competitions.spec.ts). Il [percorso partecipante](tests/e2e/registration-journey.spec.ts) prepara la policy nei dati iniziali. | Partire dal circolo abilitato. Creare, salvare, riaprire e pubblicare dalla UI una nuova edizione gratuita con invio attivo, senza iniettare la policy. Verificare dal lato partecipante che l'invio sia disponibile e che un'edizione storica resti invariata.                                                                                                                                                                                                                    |
| AC-02 · IS-01–02                | [Invio definitivo](tests/e2e/registration-submission.spec.ts) e percorso partecipante con Mailpit isolato.                                                        | Sull'edizione AC-01 attendere la verifica delle foto, inviare, ricaricare e ritrovare la stessa ricevuta. Un secondo tentativo non crea un secondo invio. Dati dell'iscrizione, titoli e foto restano bloccati.                                                                                                                                                                                                                                                                    |
| AC-03 · OP-01, GI-01–03         | [Ammissioni](tests/e2e/admission-review.spec.ts), [selezione](tests/integration/jury-submission.test.ts) e [accesso](tests/integration/jury-access.test.ts).      | Nella stessa edizione verificare il diniego per un'opera non inviata, congelare solo opere idonee e controllare che il giurato accettato veda copie anonime solo dopo rilascio e nella finestra.                                                                                                                                                                                                                                                                                   |
| AC-04 · VO-01–02, P-02          | [Attivazione e voto](tests/e2e/jury-voting-activation.spec.ts), [calendario e audit](tests/integration/jury-preparation.test.ts) coperti separatamente.           | Salvare un voto su un portfolio, cambiare foto e ricaricare. Dopo la scadenza verificare il diniego. Riaprire per il giorno seguente, recuperare il proprio voto senza duplicati e completare quello mancante. Il revocato resta escluso. Verificare l'avviso e la modifica di un voto da parte di chi aveva già finito.                                                                                                                                                           |
| AC-05 · VO-03–04, CO-01–02      | Specifica B3.4.0.                                                                                                                                                 | Dieci giurati per cento opere. A 999/1.000 il giurato può raggiungere l'opera mancante nella finestra. Alla scadenza l'organizzatore identifica chi deve finire, senza punteggi. Conclusione e finalizzazione negate anche se un duplicato porta il totale a 1.000. Ripetere con astensione e ritiro. Dopo riapertura autorizzata, ultimo voto valido e nuova scadenza, verificare ogni coppia e gli altri controlli. A 1.000/1.000 l'organizzatore può concludere esplicitamente. |
| AC-06 · CO-03–05                | [Revoca e reinvito](tests/integration/jury-voting.test.ts) sul branch. Le politiche di subentro sono progettate.                                                  | Dopo 6 opere su 10, provare due edizioni. Con conservazione il sostituto vota le 4 restanti. Con rivalutazione ne vota 10 e i 6 precedenti restano solo storici. In entrambi i casi verificare dieci contributi del posto, ciascuno attribuito alla persona corretta. Un'aggiunta autorizzata alla stessa sezione genera altri dieci obblighi.                                                                                                                                     |
| AC-07 · ES-01–03                | Percorso futuro B4.                                                                                                                                               | Con tre posti e due opere complete, i voti 5, 4, 3 danno media 4 e precedono 3, 3, 3 con media 3. Ripetere il calcolo sulla stessa base e confrontare ordine e conteggi. Finalizzare e confermare il premio previsto per la prima opera. Da visitatore verificare l'assenza degli esiti dopo ciascun atto, poi la loro visibilità soltanto dopo pubblicazione manuale.                                                                                                             |
| AC-08 · P-01                    | L'editor attuale consente la gratuità senza selettore.                                                                                                            | Creare due nuove edizioni gratuite personalizzate. La prima conserva l'invio attivo dopo salvataggio e pubblicazione. Nella seconda disattivarlo in bozza, verificare avviso e conferma della modalità precedente, poi assenza di invio e ricevuta definitiva. Nessuna variazione su iscrizioni esistenti, pubblicazioni precedenti e profili FIAF.                                                                                                                                |
| AC-09 · VO-05, P-03, P-04       | Da realizzare dopo i conteggi ufficiali.                                                                                                                          | A 999/1.000, con nove giurati completi e uno a 99/100, verificare per ciascun canale nove avvisi di completamento e uno con un'opera da raggiungere. Tutti riportano la stessa scadenza locale, senza dati altrui né punteggi. Ripetere con portfolio, astensione, ritiro e subentro.                                                                                                                                                                                              |
| AC-10 · VO-05, P-02, P-03, P-04 | Regole approvate, prove future.                                                                                                                                   | Verificare entrambi i canali a 24 ore, all'apertura per finestra breve e al primo momento utile per accettazione tardiva. Dopo l'avviso verificare la rettifica per proroga e il nuovo promemoria per riapertura. Scartare scadenze obsolete, riesaminare i destinatari prima dell'invio, non duplicare l'avviso logico al retry. Un revocato senza altri incarichi non lo riceve. Un guasto non impedisce il voto né, a condizioni soddisfatte, conclusione e finalizzazione.     |

**Accettazione complessiva.** Ripetere il percorso ordinario nella stessa
edizione attraverso le interfacce dei diversi ruoli, con dati sintetici e
senza preparazioni tecniche intermedie. Verificare separatamente le varianti
incompatibili tra loro. Una somma di prove isolate non dimostra l'autonomia
del circolo.

## 7. Dipendenze e limiti del traguardo

**Sequenza raccomandata:** C1a → B3.4 → B4.1 → B4.2 → B4.3 → collaudo completo.

C1a e B3.4 sono tecnicamente indipendenti. C1a viene prima perché è il primo
ostacolo incontrato nell'editor. B3.4 usa il voto del branch e il calendario
esistente. B4.1 richiede una base conclusa e verificabile. B4.2 applica
ai risultati finalizzati le regole dei premi definite prima del voto.
B4.3 richiede premi confermati e autorizzazioni alla pubblicazione.

**Da definire nelle rispettive fasi.** Transizione delle edizioni già attivate
senza il nuovo perimetro, precisione e arrotondamento delle medie, parità,
precedenze e cumulabilità dei premi. Nessuna reinterpretazione retroattiva
silenziosa delle valutazioni o delle regole pubblicate.

**Evoluzioni indipendenti.** B3.5 aggiungerà scale come 1–10 e criteri
multipli. La prima classifica 1–5 è verificabile senza B3.5. Premi da
criteri esistenti, premi deliberati collegialmente, pagamenti, verbali,
cataloghi ed esportazioni regolamentari possono seguire il primo concorso
gratuito personalizzato.

**Pilota con dati reali.** Verificare separatamente hosting e staging,
sicurezza operativa, monitoraggio, privacy, conservazione dei dati, storage
privato persistente, backup e prova di ripristino, recapito email reale
e gestione degli errori. Mailpit verifica il percorso locale. SEC-02 resta
sospeso e SEC-03 aperto. Nessuna attestazione di prontezza al lancio.

## 8. Fonti e precedenza

- Per dipendenze, dati ed evidenze vedere la [mappa PLAN-03](PLAN-03-ARCHITECTURE-DATA.md).
- Per priorità e prove storiche consultare la [roadmap](ROADMAP.md). Per le
  regole di prodotto usare le decisioni confermate qui e la
  [specifica B3.4.0](JURY-VOTING-B3.4.md). Per il voto disponibile verificare
  il [contratto B3](JURY-VOTING.md) e la revisione del codice. Le indicazioni
  di voto assente nel [README](README.md), in [architettura](ARCHITECTURE.md)
  e in alcune sezioni di sicurezza e anonimato precedono il checkpoint B3.
  Il [changelog](CHANGELOG.md) descrive i singoli incrementi storici.
- Per dati e protezioni partire da [database](DATABASE.md), [sicurezza](SECURITY.md),
  [isolamento](MULTITENANCY.md) e [anonimato](ANONYMITY.md). Verificare
  [schema](packages/database/prisma/schema.prisma) e [migrazioni](packages/database/prisma/migrations/)
  per la copertura effettiva oltre la 21. La fine automatica dell'accesso
  descritta nel materiale storico non costituisce conclusione amministrativa.
- Per il percorso partecipante consultare [invio](REGISTRATION-READINESS.md),
  [ammissione](WORK-ADMISSION.md) e [selezione per la giuria](JURY-SUBMISSION.md).
  La nota sul 3B sospeso in quest'ultimo documento è storica. L'integrità
  outbox è già coperta dalla migrazione 29 su main.
- Per identità visiva e accessibilità seguire [DESIGN.md](DESIGN.md).
  Per la copertura normativa usare [FIAF-2027.md](FIAF-2027.md) e il
  [catalogo versionato](apps/web/src/lib/regulatory-profiles/README.md).
  La matrice FIAF precede il voto generico del branch. La sua disponibilità
  non dimostra la conformità regolamentare.
- Per il pilota consultare [DEPLOYMENT.md](DEPLOYMENT.md) e la sezione D
  della roadmap. Le note su ambienti passati non descrivono lo stato di un
  ambiente corrente.
