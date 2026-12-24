# B3.4.0 — Avanzamento della giuria, conclusione e risultati

**Direzione funzionale approvata · solo progettazione.** Riferimento locale
`feature/jury-voting`, commit `af2e44e923b6f8d1d8676d1ed3a8825df7869ece`.
I 545 test e i 31 checksum appartengono al checkpoint precedente. Nessuna
funzionalità descritta come proposta è stata implementata o collaudata.

## 1. Decisioni approvate e confini

Resta valido [score-1-5-v1](JURY-VOTING.md). Un giurato esprime un solo
voto intero da 1 a 5 per opera congelata, anche per un portfolio. Può
modificarlo, astenersi esplicitamente o ritirarlo nella finestra autorizzata.

- Nei concorsi personalizzati ogni giurato deve assegnare un punteggio
  numerico valido a ogni opera assegnata. Si può saltare un'opera e tornarci
  durante la finestra. Per concludere occorre completare ogni obbligo (§6).
- Nessun quorum configurabile. Astensione e ritiro lasciano il punteggio
  ancora dovuto. I voti validi di una scheda incompleta si conservano.
- La revoca interrompe l'accesso e conserva lo storico. Le valutazioni
  precedenti richiedono una decisione amministrativa esplicita, conforme al
  regolamento e registrata. Nessuna inclusione o esclusione automatica.
- La scadenza ferma il voto. La conclusione richiede un atto amministrativo.
  Nessuna riapertura ordinaria dopo conclusione o finalizzazione.
- Pubblicazione sempre manuale e separata. Il disegno dei risultati e dei
  premi è futuro. Calcolo per criteri e spareggi restano da approvare. Nessuna regola
  federale presunta. C1a mantiene la posizione in [ROADMAP.md](ROADMAP.md).

### Dal Prompt 47 alla revisione del Prompt 48 e alla decisione finale

Le sigle D1–D10 rimandano alla bozza precedente. D2a e D4b, richiamate
nel Prompt 48, non erano sottovoci autonome nel file. La revisione riguarda
i due temi indicati, senza attribuire loro altre decisioni.

| Tema                       | Direzione funzionale per il futuro                                                                                                                                                     |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Confermato (D1, D8–D9)     | Opera come unità, posto distinto dalla persona, storico e perimetro verificabili, conclusione esplicita, base immutabile e pubblicazione separata.                                     |
| Configurabile (D2, D5–D7)  | Organico e sezioni, sostituzione A o B, aggiunte tardive, metodi e premi supportati dal profilo.                                                                                       |
| Sostituito (D2a, D3a, D4b) | Ammessi entrambi i tipi di subentro. Nei personalizzati solo il punteggio valido completa l'obbligo. Vietato concludere con mancanze o scartare gli incarichi incompleti per chiudere. |
| Rinviato (D8–D10)          | Finalizzazione in B4.1. Da validare la transizione delle edizioni già attive, le formule per criteri, le parità e le regole di premiazione.                                            |

Le scelte di prodotto sopra orientano il progetto. I meccanismi tecnici
descritti di seguito restano proposte. Il codice attuale è riassunto in §2.

## 2. Cosa esiste e cosa manca

| Fonte autorevole al checkpoint                                                                       | Uso e limite                                                                                                                                                                                   |
| ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Manifest `jury_release`, `jury_release_work`, revisione congelata, `jury_release_access`             | Opere e sezioni fissate. Il rilascio è separato. Non ricalcolare i candidati da iscrizioni, fotografie o ammissioni successive.                                                                |
| Migrazioni 16–17, inviti, incarichi e `jury_calendar`                                                | Accettazione per sezione, revoca, calendario versionato, `save` e `reopen`. I marker `concludedAt` e `finalizedAt` bloccano già modifiche, ma non costituiscono un processo di finalizzazione. |
| Migrazioni 19–21, `jury_access_lock` e discovery                                                     | Accesso corrente per sessione e sezione, inclusi incompatibilità e orario. Un diritto di accesso non definisce da solo un obbligo storico.                                                     |
| [Migrazione 30](packages/database/prisma/migrations/202612190030_jury_voting/migration.sql)          | Regole immutabili per manifest, conferma e attivazione distinte. Voto unico per manifest, opera e account. Comando con incarico e versione, evento solo per cambi effettivi.                   |
| [Migrazione 31](packages/database/prisma/migrations/202612210031_jury_voting_overview/migration.sql) | Osservazione amministrativa di metodo, compatibilità, regole, rilascio e tempo. Nessun conteggio di valutazioni.                                                                               |
| API private e visualizzatore B3.2–B3.3.1                                                             | Stato personale riletto dal server. La griglia ricorda solo opere aperte nella sessione. Nessuna deduzione ufficiale da griglia, cache, paginazione o numero di immagini.                      |

Oggi l'attivazione può precedere l'inizio. L'accettazione di un invito può
avvenire dopo l'attivazione. Il calendario può essere aggiornato prima della
scadenza e riaperto esplicitamente dopo. Mancano un elenco storico vincolante
degli obblighi, il riepilogo delle mancanze e una fotografia definitiva del giudizio.

## 3. Chi deve valutare cosa (D1–D2)

Per ogni sezione del manifest, incrociare le sue opere con i giurati tenuti a
valutarle. L'unità attesa è **un posto nella giuria di sezione per un'opera**.
Un posto identifica una responsabilità stabile, inizialmente assegnata a un
account. Una sostituzione cambia il responsabile secondo regole esplicite.
La chiave del voto personale B3.1 resta invariata.

Conservare organizzazione, edizione, manifest, regole, sezione, riferimento
interno all'opera congelata, posto, account e incarico con versione. Per il
giurato usare solo i riferimenti anonimi già autorizzati. Un account non può
coprire due posti per la stessa opera. Un posto non può produrre due contributi
per la stessa opera. Due sezioni dello stesso giurato hanno obblighi distinti.

### Quando fissare il perimetro

| Alternativa                                            | Vantaggio                                                                        | Costo e compatibilità                                                                                                       |
| ------------------------------------------------------ | -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Alla conferma delle regole                             | Elenco noto subito                                                               | Può precedere accettazioni e rilascio. Richiede gestione anticipata dei cambi.                                              |
| All'attivazione                                        | Un passaggio in meno                                                             | Se anticipata, esclude accettazioni ancora previste. Richiede un controllo aggiuntivo sul comando esistente.                |
| Atto esplicito dopo la conferma ed entro l'attivazione | L'organizzatore verifica sezioni, posti scoperti e incarichi prima di impegnarsi | Passaggio aggiuntivo. Se cambiano gli incarichi prima dell'attivazione occorre riconciliare il perimetro.                   |
| All'apertura o al primo voto                           | Consente accettazioni tardive                                                    | Il primo voto può arrivare tardi o mai. Servono un confine temporale autorevole e una barriera comune a tutte le scritture. |

**Raccomandazione D1.** Nel percorso ordinario l'organizzatore sceglie i
giurati, attende le accettazioni e attiva il voto. Mostrare l'organico
nel riepilogo di attivazione. Registrare internamente la prima versione
del perimetro nello stesso atto, con controllo delle variazioni rispetto
all'anteprima. Conservare separata la conferma delle regole. Un profilo
che richieda un elenco fissato prima può anticipare questo passaggio.
Evidenziare i posti scoperti e verificare la coerenza degli incarichi.

| Evento                                   | Trattamento proposto dopo il congelamento                                                                                                                                               |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Invito pendente, scaduto o mai accettato | Nessun voto autorizzato. Un posto previsto e ancora vacante resta scoperto.                                                                                                             |
| Incarico accettato, nessun accesso       | Tutte le sue opere restano attese.                                                                                                                                                      |
| Aggiunta tardiva                         | Solo se prevista dal regolamento, motivata, versionata e applicata all'intera sezione. Aumenta gli obblighi anche per le opere già valutate. Altrimenti vietarla per il voto ufficiale. |
| Revoca o incompatibilità sopravvenuta    | Accesso negato. Conservare il posto e segnalare l'impedimento. Sospendere la decisione sui contributi interessati.                                                                      |
| Sostituzione                             | Applicare la politica A o B fissata prima dell'attivazione, con atto esplicito sul posto interessato.                                                                                   |
| Reinvito                                 | Stesso account e nuovo incarico. Conservare i contributi inclusi, richiedere una nuova espressione per quelli esclusi se nuovamente dovuti.                                             |

**Vincolo tecnico.** Un incarico oggi abilita la sezione. In futuro la
capability deve verificare anche la responsabilità sulla singola opera
e la revisione del perimetro. Rifiutare i comandi obsoleti anche se il
solo incarico non è cambiato. Mostrare al subentrante le opere dovute,
senza restituire voti o ricevute altrui. Distinguere il diritto di
consultazione delle immagini dalla facoltà di votare.

Conservare sempre perimetro iniziale, revisioni, motivi e differenze rispetto
alla base. Mai ridurre il denominatore perché un account è inattivo, revocato,
sostituito o ha perso l'MFA. Vietare modifiche retroattive e variazioni mirate
per opera. Ricalcolare l'avanzamento dopo ogni variazione consentita.

## 4. Conteggi ufficiali (D3)

Partire dagli obblighi, anche se privi di riga voto. Unire stato corrente,
incarico storico e decisioni applicabili sul server. Classificare una volta
ciascun obbligo nella vista operativa proposta.

| Simbolo | Categoria    | Criterio                                                                                        |
| ------- | ------------ | ----------------------------------------------------------------------------------------------- |
| E       | Attese       | Tutte le coppie posto–opera della revisione valida                                              |
| N       | Numeriche    | Stato `scored` utilizzabile, senza esporre il valore                                            |
| A       | Astensioni   | Stato `abstained` utilizzabile                                                                  |
| R       | Ritirate     | Stato `unrated` dopo una transizione effettiva di ritiro                                        |
| M       | Mancanti     | Nessuna risposta utilizzabile, distinguendo mai valutata, vacante ed esclusa senza sostituzione |
| P       | In decisione | Contributo la cui utilizzabilità è ancora sospesa                                               |

Invariante proposta **E = N + A + R + M + P**. Conservare separatamente il
dettaglio delle risposte originarie e delle esclusioni. P prevale nella vista
operativa e non vale come esclusione definitiva. Risolvere le decisioni
pendenti prima di concludere. Un posto senza alcun voto non genera P per
il solo fatto che il giurato è stato revocato.

Una riga assente o `unrated` a versione zero non prova un ritiro. Un comando
senza variazione può creare una ricevuta senza evento. Per attribuire una
versione cercare l'evento con quella versione finale e il relativo comando
per giurato, voto e tenant. Mai usare l'ultima ricevuta per data. Incoerenze
o più candidati per la stessa versione bloccano la conclusione.

| Livello  | Misura proposta                                                                                                                                                             |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Giurato  | Obblighi personali per sezione e complessivi, con storico dei periodi di incarico. Separare quelli trasferiti dagli obblighi ancora assegnati.                              |
| Opera    | Un obbligo per posto della sua sezione. Un portfolio conta una volta.                                                                                                       |
| Sezione  | Somma delle categorie sulle sue opere e conteggio separato delle opere senza punteggi validi.                                                                               |
| Edizione | Somma sui perimetri disgiunti delle sezioni. Verificare ogni sezione richiesta, senza mediare percentuali. Per un eventuale totale di persone contare gli account distinti. |

Nei personalizzati mostrare **N su E** e **E − N** obblighi ancora aperti,
distinguendo astensioni, ritiri, mancanze e decisioni sospese. La percentuale
arrotondata non determina la completezza. Se E=0 verificare il perimetro,
distinguendo una sezione senza opere da una senza incarichi. Nessun successo
automatico.

## 5. Astensione e ritiro (rettifica di D3a)

Oggi `score-1-5-v1` consente di salvare un'astensione esplicita senza
punteggio. L'azione rimane operativa. Per i concorsi personalizzati è
superata la possibilità di contarla come valutazione completa (D3a).
Anche se salvata, l'astensione lascia l'opera da completare, così come
un ritiro. Nessuno dei due stati vale zero né ripristina un voto passato.

La futura interfaccia dovrà chiarire che il giurato deve tornare sull'opera
e assegnare un punteggio nella finestra autorizzata. Con «Conserva i voti»
anche questi obblighi passano al sostituto. Lo storico resta integro.

## 6. Conclusione e classifica dei concorsi personalizzati (D4–D6)

Alla scadenza si ferma il voto. L'organizzatore può concludere esplicitamente
solo quando ogni coppia prevista di posto e opera ha esattamente un punteggio
numerico valido. Verificare ogni coppia sul server e la corrispondenza N=E
per opera, sezione ed edizione. Il totale da solo potrebbe nascondere un
duplicato e una mancanza. Un portfolio conta come un'unica opera.

Anche un solo obbligo scoperto blocca conclusione e finalizzazione.
Conservare i contributi validi. Vietato ignorare la mancanza, escludere
l'opera o il giurato incompleto, ridurre i posti attesi o inventare voti.
Risolvere le pendenze secondo regolamento. Un subentro autorizzato mantiene
il posto. Se occorrono nuovi voti dopo la scadenza, serve una riapertura
generale esplicita prima della conclusione (§8). In assenza di una soluzione ammessa
il giudizio resta sospeso. Restano necessari i controlli di autorizzazione,
integrità, anonimato e risoluzione delle decisioni amministrative.

B4.1 calcolerà la classifica privata soltanto sulla base conclusa e completa.
Ordinare le opere per media aritmetica decrescente dei punteggi validi,
mostrando anche il numero di contributi. Un solo voto basta esclusivamente
se era previsto un unico posto per quell'opera. Nessuna classifica parziale.
Finalizzazione e pubblicazione manuale restano atti separati.

La regola riguarda la valutazione complessiva dei concorsi personalizzati.
Per le schede future una persona contribuisce una sola volta per opera e
posto, indipendentemente dal numero dei criteri. La formula che combina
i criteri richiede una decisione separata. Per i profili FIAF vale il §13.

Fissare la politica prima dell'attivazione, con versione, riferimento al
regolamento, conferma esplicita e audit. Raccomando un allegato immutabile
alle regole 30, senza riscriverle. Vincolare anche proroghe, sostituzioni,
gestione delle eccezioni e relativi controlli. Vietare cambi di profilo dopo
l'attivazione o se esistono valutazioni. Nessun accesso ai risultati per
scegliere come concludere.

## 7. Revoche, subentri e riservatezza (D2, D7)

### Due politiche scelte prima dell'attivazione

| Politica            | Atto di sostituzione                                                                | Obblighi e conteggi                                                                                                    |
| ------------------- | ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| A · Conserva i voti | Fissare le versioni valide del predecessore alla revoca e confermarne l'inclusione. | Al sostituto spettano solo le opere scoperte. Su quelle coperte il server rifiuta una seconda risposta per quel posto. |
| B · Rivaluta tutto  | Registrare l'esclusione dell'intero contributo precedente per il posto.             | Tutte le opere tornano dovute al sostituto. Le versioni precedenti restano consultabili dai soli autorizzati.          |

La scelta vale per l'ambito dichiarato nel regolamento. Malattia, rinuncia
o indisponibilità si registrano con causale minima, senza dettagli sanitari.
La revoca toglie subito l'accesso anche se il sostituto non ha ancora
accettato. L'atto amministrativo applica la politica prestabilita, senza
poter scegliere A o B dopo aver osservato l'avanzamento. Se la validità dei
contributi è contestata, aprire un caso secondo regolamento prima di
assegnare le opere interessate. Vietare la scelta discrezionale opera per opera.

**Incarico semplicemente incompleto (sostituisce D4b).** Nei concorsi
personalizzati tutti i voti validi già espressi restano inclusi anche se il
giurato non termina l'incarico. Nessuna opzione per scartarli in blocco.
Restano distinte revoca, sostituzione ed esclusione motivata.

**Più passaggi.** Per ogni opera conservare un solo riferimento valido per
posto e la persona che ha espresso la versione. In A un secondo subentro
mantiene anche i contributi già conservati dal primo. In B parte un nuovo
ciclo completo. Aggiornare in un'unica transazione responsabilità,
decisione, copertura e audit. Il sostituto non può occupare un altro posto
sulla stessa opera. Un'aggiunta crea invece un nuovo posto per tutta la
sezione e una revisione visibile del perimetro dopo accettazione.

### Garanzie comuni

1. Revocare subito l'accesso anche se la sorte dei voti non è decisa.
   Conservare la versione dell'incarico precedente e la data di revoca.
   Registrare separatamente il caso amministrativo collegato alla revoca.
2. Proporre come decisore un amministratore autorizzato dell'organizzazione
   con sessione valida, email verificata, MFA e permesso specifico sul concorso.
   Opzione più rigorosa per le eccezioni: secondo amministratore distinto.
   Non autorizzare il giurato coinvolto o un Super Admin per il solo ruolo.
3. Decidere prima della conclusione, preferibilmente prima del subentro.
   Rendere obbligatori motivo, riferimento regolamentare, responsabile, data,
   versione attesa, incarico e sezioni interessate. Mostrare soltanto quantità
   e impatto procedurale, senza valori, autori, anteprime di classifica o
   elenchi di voti selezionabili. Evitare differenze tra report che consentano
   di inferire scelte personali nelle giurie piccole.
4. Applicare una sola decisione all'intero incarico di sezione fino alla
   revoca. Per una revoca comune a più sezioni valutare un unico atto esteso
   a tutte. Vietare filtri per punteggio, singola opera o intervallo arbitrario.
5. Se inclusi, i contributi utilizzabili rientrano nei conteggi secondo D3–D4.
   Se esclusi, restano nello storico e l'obbligo rimane scoperto fino a un
   subentro valido. Il ritiro non resuscita un voto precedente. Nessuna
   decisione riabilita l'accesso o cambia il numero di posti.
6. Vietare sovrascritture. Eventuale rettifica prima della conclusione solo
   con atto successivo motivato e autorizzazione da definire. Dopo la
   conclusione conservare anche le revoche di sicurezza, senza cambiare
   l'insieme concluso. Eventuali contestazioni richiedono un processo separato.

**Reinvito.** Un nuovo incarico produce un nuovo grant. Mantenere le
valutazioni ancora incluse senza attribuirle al nuovo incarico. Se una
valutazione esclusa torna dovuta, presentarla come da esprimere senza
preselezione e richiedere una nuova azione esplicita, anche a parità di
punteggio. L'attuale comando invariato produce solo una ricevuta. Servirà
una nuova evidenza versionata del consenso riferita all'obbligo riaperto,
distinta dal retry, senza alterare la semantica dei vecchi comandi. Mai
recuperare la versione esclusa come risposta valida per semplice reinvito.

## 8. Ciclo di vita e concorrenza (D5, D8–D9)

Schema proposto per un'edizione. Il rilascio delle fotografie è indipendente
dalla conferma ed è già necessario all'attivazione.

```text
Manifest congelato compatibile → Regole confermate
      + rilascio + calendario valido + politica e perimetro approvati
      → Attivazione esplicita
          → In attesa dell'inizio → Finestra aperta
          → Finestra aperta direttamente se già iniziata
Finestra aperta → Scadenza → Finestra terminata → Verifiche amministrative
      ↑                                                 │
      └──── riapertura autorizzata, anche differita ─────┤
                                                        ↓
                condizioni verificate + conclusione esplicita
                                                        ↓
                                              Giudizio concluso
                                                        ↓
                                   Calcolo privato e verifica (B4.1)
                                                        ↓
                                    Risultati finalizzati (B4.1)
                                                        ↓
                                   Conferma dei premi (B4.2)
                                                        ↓
                               Pubblicazione manuale (B4.3)
```

Il tempo è una dimensione indipendente. Anche un calendario aperto con
regole inattive non consente voti. Le verifiche sono una vista ricalcolabile,
senza creare una chiusura implicita. Una finestra scaduta senza attivazione
non produce un giudizio. Conclusione dell'edizione e archiviazione restano
distinte dalla conclusione del giudizio.

- **Prima della fine.** Consentire una proroga motivata entro i limiti fissati,
  con versione calendario e audit. Valutare il divieto di anticipare la fine
  o spostare l'inizio a giudizio avviato. Il solo `save` attuale non impone
  questi nuovi limiti. Una proroga che attende oltre la scadenza deve ripassare
  dal comando esplicito di riapertura.
- **Dopo la fine nei personalizzati (P-02 approvata).** Solo `reopen`
  esplicito prima della conclusione. Conservare audit e voti. Prima della
  conferma avvertire che tutti i giurati ancora autorizzati, anche chi ha
  terminato, potranno modificare i propri voti nella nuova finestra.
  Nessun incarico revocato viene ripristinato.
  Nuova versione calendario, motivazione, stessi obblighi e regole, precedenti
  verifiche invalidate. Se l'inizio è futuro, attendere la nuova apertura.
- **Conclusione proposta.** Solo dopo la scadenza, per l'intera edizione.
  Ricalcolare le condizioni del §6 sotto lock e rifiutare ogni mancanza
  nei personalizzati. Fissare atomicamente regole, perimetro, calendario,
  decisioni e versioni dei contributi. Salvare esito, motivazione se necessaria, autore,
  tempo, ricevuta, audit e `concludedAt` nella stessa transazione.
- **Finalizzazione futura B4.1.** Calcolare in privato dalla base chiusa
  in B3.4. Verificare regole e input, fissare insieme snapshot definitivo,
  versione del calcolo, classifiche risultanti, marker di finalizzazione,
  ricevuta e audit. Preparazioni ripetibili prima dell'atto finale, con un
  solo esito definitivo. Un'interruzione lascia la base conclusa integra.
  Non ricalcolare dal personale corrente. Nessun premio o rilascio pubblico
  automatico. Il significato dei marker esistenti va verificato prima del
  loro impiego senza trasformare la scadenza in conclusione.

### Punto di decisione e gare tra richieste

Riutilizzare l'ordine dei lock delle capability pertinenti. Organizzazione
prima dell'edizione, lock esclusivo di riga sull'edizione per serializzare
le transizioni con i voti che la bloccano in condivisione. Stabilire un ordine
uniforme per le ulteriori righe necessarie. Tutte le mutazioni rilevanti,
comprese sostituzioni e rettifiche, devono rispettare la stessa barriera.
Non bloccare prima un voto e poi l'edizione.

Con `ReadCommitted`, dopo le attese eseguire letture nuove nel client
transazionale del tenant. Ricontrollare sessione, permessi, orologio DB,
versioni e insieme decisionale prima di accettare il comando. Un riepilogo
precedente o `jury_voting_overview` non autorizza la transizione.
Riferimento tecnico consultato tramite Context7:
[PostgreSQL 18, isolamento delle transazioni](https://www.postgresql.org/docs/18/transaction-iso.html).

| Gara o errore                                                | Risultato atteso                                                                                                                                                                                  |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Voto già ammesso prima della fine, commit successivo         | La conclusione attende. Rilegge il voto se confermato, lo ignora se la transazione è annullata.                                                                                                   |
| Voto ancora in attesa alla fine                              | Al controllo finale fuori da `[inizio, fine)` viene negato. L'ora del clic non fa fede.                                                                                                           |
| Timeout o risposta persa                                     | Ritentare lo stesso comando solo se ancora autorizzati. Dopo scadenza nessun recupero privilegiato. Fa fede la persistenza server.                                                                |
| Revoca, nuova decisione o riapertura prima della conclusione | Invalidare l'anteprima e riesaminare. Se vince la conclusione, vietare riapertura e variazioni sostanziali. La revoca di accesso resta possibile.                                                 |
| Due amministratori o doppio clic                             | Una sola transizione e audit. Stessa chiave, attore e richiesta autorizzata restituiscono la ricevuta. Chiave riusata con dati diversi o versione superata produce conflitto. Nessun retry cieco. |
| Crash prima o dopo il commit finale                          | Rollback integrale oppure snapshot unico ritrovabile con nuova autorizzazione. Disallineamento con la base conclusa blocca l'operazione.                                                          |

## 9. Modello concettuale, compatibilità e sicurezza (D9–D10)

| Oggetto futuro           | Informazioni minime                                                                                                                                                    |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Politica confermata      | Tenant, edizione, manifest, regole 30, versione del regolamento e dei criteri, astensione, cambi ammessi, condizioni di conclusione, autore e istante                  |
| Perimetro e revisioni    | Posti per sezione, elenco opere congelate, incarichi e versioni, intervalli di responsabilità, sostituzioni, causali e legame alla revisione precedente                |
| Decisione amministrativa | Caso, revoca, incarico e versioni interessate, ambito indivisibile, esito, motivazione, approvatore, data e riferimento a eventuale rettifica                          |
| Base conclusa            | Versioni vincolanti, evidenza di copertura per ogni obbligo, esito di ciascun controllo e riferimento all'atto di conclusione                                          |
| Snapshot definitivo      | Una copia immutabile o riferimenti immutabili verificabili della base conclusa, identificatore univoco, versione del formato, data e responsabile della finalizzazione |
| Ricevute e audit         | Comando, attore, tenant, versione attesa, impronta della richiesta, esito, passaggio di stato e date. Nessun punteggio nei log o nell'audit ordinario.                 |

Lo snapshot deve permettere di ricostruire per ciascun obbligo la versione
esatta, lo stato, l'eventuale valore numerico riservato o il riferimento
immutabile all'evento corrispondente, la provenienza e la decisione applicata.
Conservare distinti mai valutato, ritirato, astenuto ed escluso. Registrare
anche calendario, conteggi, denominatori, avanzamento, eccezioni motivate,
responsabile e data di entrambi gli atti.
Non basta un riferimento alla riga corrente di `jury_vote`. Verificare
unicità, integrità referenziale tra tenant e coerenza dei totali. Una futura
impronta canonica può rilevare incoerenze, senza sostituire i vincoli.
Nessuna classifica, identità dell'autore o chiave fotografica nello snapshot.

**Evoluzione futura, da autorizzare.** Prevedere persistenza aggiuntiva e
capability ristrette per politica, perimetro, avanzamento, decisioni, conclusione
e finalizzazione. Integrare le guardie nei punti SQL già invocabili, inclusi
attivazione, voto, calendario e incarichi. Una nuova route da sola lascerebbe
operativi i percorsi precedenti. Nessuna riscrittura delle migrazioni 1–31.

- Conservare RLS forzata, chiavi composite, nessun accesso diretto app o
  worker ai dati protetti. Per eventuali funzioni privilegiate, owner previsto,
  oggetti qualificati, percorso di ricerca fisso con schemi fidati e
  `pg_temp` in coda, revoca a PUBLIC e soli EXECUTE necessari.
- Server e capability ricavano attore e tenant dal contesto con sessione
  verificata. Confermare i permessi amministrativi e MFA esistenti. Per il
  giurato resta la prova MFA della singola sessione. Conservare invito accettato,
  controlli di sezione, incompatibilità, rilascio, finestra e `grantToken`.
  Codice anonimo, ricevute e snapshot non concedono accesso.
- API private future con Origin per mutazioni, input e output stretti, versione
  attesa, idempotenza, errori privi di dettagli interni e risposte no-store.
  Nessun accesso del giurato alle valutazioni altrui o dell'organizzatore ai
  valori individuali. Nessun ritorno a originali o nuove esposizioni di immagini.
- Edizioni senza regole: nessuna attivazione automatica. Regole confermate ma
  inattive: valutare un allegato esplicito compatibile prima dell'attivazione.
  Già attive senza politica: preservare il voto B3 e bloccare l'applicazione
  retroattiva del nuovo processo fino a decisione dedicata. Non ricostruire
  una giuria storica dai soli incarichi attivi. Metodi diversi da 1–5 senza
  conversione o fallback. Manifest e snapshot precedenti intatti.

## 10. Esperienza futura, senza modifiche grafiche

**Organizzatore.** Durante le votazioni mostrare l'istante di osservazione,
chi deve ancora finire e quante valutazioni mancano per incarico e sezione.
Distinguere astensioni e interventi richiesti. Indicare chi deve completare
il lavoro e gli eventuali posti scoperti. In presenza di mancanze impedire
la conclusione anche sul server e indicare le azioni ammesse dal regolamento.
Nessuna classifica provvisoria o valore individuale. Per ogni atto indicare impedimenti,
conseguenze irreversibili, versione e motivazione richiesta. Evitare
incroci giurato–opera nei report e dettagli che rivelino punteggi.
Una verifica scaduta richiede rilettura e nuova conferma.

**Giurato.** Durante la finestra consentire di saltare un'opera e tornarci.
Mostrare l'avanzamento personale restituito dal server e quanti punteggi
mancano. «Hai valutato 99 opere su 100. Vai all’opera mancante» apre
l'opera da completare. Includere anche astensioni e ritiri tra le opere
da riprendere, distinguendoli da quelle mai esaminate (§5).
Alla scadenza togliere immagini e controlli secondo
le protezioni attuali e indicare finestra terminata. Dopo conclusione o
finalizzazione proporre solo il relativo stato, se ancora autorizzato alla
discovery. Nessuna nuova lettura dei voti fuori finestra, né risultato
pubblico implicito. Per un revocato resta soltanto il diniego previsto.
La visualizzazione di stati distinti potrebbe richiedere una proiezione
autorizzata aggiuntiva. Nessun cambiamento a Modern Gold Signature.

**Promemoria VO-05, approvato e da implementare.** Prima della fine
avvisare ogni giurato ancora autorizzato indicando data, ora e fuso
dell'edizione. Usare gli obblighi personali correnti del server (§4).
A chi deve finire indicare quante opere restano e come raggiungerle.
A chi ha finito confermare la completezza e ricordare la facoltà di modifica.
Nessun punteggio o dato altrui. Ricalcolare dopo variazioni del calendario
e degli incarichi. Nessun effetto su accesso, voti o conclusione.
P-03 e P-04 approvate nel [PRD](PRD.md), prove AC-09 e AC-10. Notifica
interna ed email operativa a 24 ore dalla fine, all'apertura effettiva per
finestre più brevi e al primo momento utile per chi accetta nelle ultime
24 ore. Comunicare la nuova scadenza dopo una proroga successiva all'avviso.
Nuovo promemoria per la finestra riaperta. Un errore non blocca la finalizzazione.

## 11. Scenari per la revisione

Esempi futuri per concorsi personalizzati. Per i primi quattro casi
si considera una sezione con cinque posti e una sola opera, salvo indicazione.

| Caso                             | Dato certo e scelta residua                                                                                                                                                  |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cinque completi                  | Cinque contributi numerici, N=E=5. Se tutti i requisiti sono soddisfatti si può proporre la conclusione esplicita. Mai automatica.                                           |
| Uno incompleto                   | N=4, M=1. Conservare i quattro punteggi e bloccare la conclusione.                                                                                                           |
| Quattro punteggi e un'astensione | N=4, A=1. Completezza 4/5. Manca un punteggio.                                                                                                                               |
| Sole astensioni                  | A=5, N=0. Mancano cinque punteggi. Nessuna conclusione o classifica.                                                                                                         |
| Revocato dopo due opere su tre   | Accesso interrotto. Due contributi pendenti, un obbligo scoperto. Inclusione o esclusione motivata senza cancellare lo storico.                                              |
| Sostituzione                     | Cinque posti restano cinque. Dopo due voti validi su tre opere, in A il sostituto valuta la terza, in B tutte e tre.                                                         |
| Opera con un solo voto su cinque | Mancano quattro voti. Vietato escludere l'opera o classificarla sulla base di quel voto.                                                                                     |
| Giurie diverse                   | A con cinque giurati e due opere, B con tre e quattro opere: 10+12=22 obblighi. Un account comune copre entrambe le sezioni, senza duplicare la persona nel totale distinto. |
| Scadenza durante il voto         | Conta l'ammissione SQL dopo le attese. Un comando ammesso prima può essere confermato dopo. Uno ancora in attesa viene ricontrollato.                                        |
| Conclusione con mancanze         | Rifiutare anche la richiesta diretta. Nessuna finalizzazione, esclusione opportunistica o riduzione degli obblighi.                                                          |
| Modifica dopo finalizzazione     | Negare voto, modifica delle regole o riapertura ordinaria. Snapshot invariato. Pubblicazione sempre separata.                                                                |

## 12. Matrice dei test futuri

| Livello            | Prova                                                                                                            | Evidenza attesa                                                                                       |
| ------------------ | ---------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Unitari            | Astensioni, ritiri, no-op, zero attese, 999/1.000, 1.000/1.000, duplicato che maschera una mancanza              | Categorie disgiunte, un punteggio valido per ogni coppia posto–opera                                  |
| SQL e integrazione | Tutti gli 11 scenari, portfolio, inviti pendenti, più sezioni, posti vacanti                                     | Un contributo per obbligo, nessuna riduzione opportunistica                                           |
| SQL e storico      | Revoca, esclusione, inclusione, reinvito, no-op, nuova versione, subentro                                        | Provenienza ricostruibile, nessun doppio conteggio, vecchio grant negato                              |
| RLS e API          | Altro tenant, altra sezione, altri giurati, MFA assente, sessione scaduta, Origin errata, privilegi diretti      | Dinieghi specifici e nessuna divulgazione, inclusi errori e audit                                     |
| Concorrenza        | Lock osservabili su ultimo voto, revoca, proroga, riapertura, doppia conclusione e finalizzazione                | Entrambi gli ordini di commit, rilettura dopo attesa, un solo atto e audit, nessuna attesa arbitraria |
| Recupero           | Interruzione prima e dopo commit, risposta persa, retry e chiave riutilizzata                                    | Nessun parziale, ricevuta coerente solo dopo riautorizzazione, conflitto su input diverso             |
| Migrazioni future  | Database temporaneo vuoto e popolato, manifest e regole preesistenti, vecchie capability                         | Nessuna attivazione o politica retroattiva, nessun percorso alternativo privo di controlli            |
| Browser            | Due sessioni, verifica obsoleta, salto e ritorno, blocco con mancanze, dinieghi dopo scadenza, tastiera e mobile | Conteggi reali senza punteggi individuali, fotografie rimosse e nessuna pubblicazione                 |

Solo in una fase autorizzata, con dati sintetici e ambienti isolati del progetto.

## 13. Configurazione progressiva per l'organizzatore

**Concorso personalizzato.** Percorso breve con sezioni, numero di giurati,
inviti, metodo e riepilogo delle eccezioni. Suggerire il
metodo complessivo 1–5 già disponibile. Per un nuovo concorso ordinario
proporre la stessa politica per tutte le sezioni, aggiunte tardive disattivate
e nessuna deroga implicita. Spiegare l'effetto con un esempio basato sul
numero dei posti. Chiedere di confermare le condizioni effettive prima
dell'attivazione, senza chiedere all'organizzatore di configurare versioni,
lock o identificativi. Mostrare solo opzioni operative.

**Avanzate.** Per le future funzioni supportate, aprire su richiesta criteri,
scale, differenze per sezione, sostituzioni, aggiunte, classifiche, premi e
cumulabilità. Verificare la coerenza con le regole già pubblicate. Se il
bando le ha già fissate, l'attivazione può soltanto confermarle. Conservare
per l'edizione la versione risolta di tutte le scelte, compresi i valori
predefiniti. Aggiornare un modello riutilizzabile non aggiorna le edizioni.

**Concorso regolamentato.** Lumio dispone già dei profili versionati
Patrocinio e Raccomandazione FIAF, associabili all'edizione, e di controlli
parziali su classificazione, pubblicazione dell'edizione e policy fotografiche
([copertura FIAF 2027](FIAF-2027.md), `apps/web/src/lib/regulatory-profiles/`).
Verificare separatamente per ciascun profilo giuria, risultati, premi e
pubblicazione degli esiti. Non estendere automaticamente la regola dei
personalizzati, né presumere un quorum federale. Nella futura procedura
guidata per la valutazione separare vincoli
obbligatori, opzioni ammesse e verifiche umane. Ogni vincolo deve avere
fonte ufficiale applicabile, edizione del regolamento, ambito, riferimento
puntuale e prova di validazione. Tradurre le prescrizioni verificate in
valori obbligatori o limiti, applicati anche sul server. Bloccare conflitti
con scala, giuria o premi. Non simulare il supporto di un requisito
mancante e non passare silenziosamente al profilo personalizzato. Conservare
versione e scelte con l'edizione. Le mappature e le policy fotografiche
FIAF già presenti non attestano conformità della votazione.

**Giurato.** Mantenere Modern Gold Signature e il visualizzatore neutro.
Una sola scheda per opera, fotografia centrale, conferma esplicita, stato
di salvataggio e accesso da tastiera e touch. Per i criteri mostrare in
ordine i soli campi richiesti con spiegazioni brevi. Non esporre voti
precedenti del posto, confronti, pesi tecnici superflui o identità altrui.

## 14. Evoluzione dei contratti e delle classifiche

### B3.5 — Valutazione complessiva o per criteri

Mantenere intatto `score-1-5-v1`. Prevedere contratti separati per la
scala complessiva 1–10 e per una scheda con più criteri. Le opzioni
`yes-no`, `admission`, `shortlist` e `ranking` restano previste e inattive.
Nessuna reinterpretazione di manifest o voti esistenti.

Un criterio ha una chiave stabile distinta dall'etichetta, nome, descrizione,
ordine e scala dichiarata. Proporre una scala comune e pari importanza.
Esempi possibili sono armonia e composizione, colori, originalità, tecnica,
creatività e impatto emotivo. Il numero è configurabile entro limiti
validati con prove di leggibilità mobile e carico. Rifiutare duplicati,
ambiguità, valori fuori scala e criteri non previsti. Pesi differenziati
solo dopo approvazione della formula, mai ricavati dall'ordine.

Proposta per il primo contratto a criteri: una scheda atomica con un valore
per criterio obbligatorio oppure astensione sull'intera opera. Una scheda
parziale non produce un contributo valido. Un solo comando, versione, ricevuta e
storico per scheda, anche se il portfolio comprende molte fotografie.
Il server conserva i valori originali senza calcolare oggi una media.
Il peso futuro appartiene alla politica congelata, non alla richiesta del
giurato. La migrazione 30 e gli schemi privati vincolano esplicitamente
1–5. Serviranno estensioni versionate di persistenza, capability, API e
interfaccia. Aggiungere pulsanti da 6 a 10 non sarebbe sufficiente.

### B4.1 — Calcolo automatico riservato e finalizzazione

Definire preventivamente ambiti generale, sezione e categoria. Generare
automaticamente le classifiche private dalla base conclusa con le sole
versioni incluse, registrando politica e versione del calcolo. Rendere
riproducibili punteggio complessivo e risultati per criterio, se disponibili.
Una categoria è un ambito dichiarato, non una deduzione dai titoli.
Se sezioni usano scale o criteri non confrontabili, sospendere la generale
finché non esiste una regola comune approvata. Non normalizzare implicitamente.

Nei personalizzati applicare il §6. Se la base risulta incompleta, fermare il calcolo e la finalizzazione.
Nessuna imputazione di zero, posizione fittizia o spareggio per ordine
di arrivo. Senza regola applicabile conservare la parità e bloccare
l'assegnazione ambigua. Formule per criteri, precisione, arrotondamenti e spareggi
richiedono approvazione prima dell'implementazione.

### B4.2 — Premi e cumulabilità

Definire prima del voto per ciascun premio tipo, quantità, ambito, fonte,
eleggibilità e precedenza in caso di sovrapposizione. La configurazione
precede il giudizio anche se l'assegnazione avviene dopo B4.1.

- **Principali.** Collegare alle posizioni, ad esempio primo, secondo e
  terzo di sezione, con numero e tipologia scelti dall'organizzatore.
- **Speciali da criterio.** Miglior composizione, resa cromatica, originalità,
  tecnica o impatto possono utilizzare direttamente il risultato finalizzato
  del criterio corrispondente. Nessuna seconda votazione. Impedire la scelta
  di un criterio assente o incompatibile con l'ambito.
- **Speciali deliberati.** Un premio della giuria deciso espressamente
  richiede un flusso autonomo da progettare con autorità, tracciabilità e
  riservatezza proprie. Non dedurlo da un punteggio.

L'organizzatore stabilisce in anticipo se la stessa opera può cumulare
premi. Se vietato, applicare solo precedenze e regole di scorrimento
approvate. In assenza di una regola risolutiva segnalare conflitto, senza
attribuzione discrezionale o passaggio automatico al secondo. Applicare
anche ai premi speciali i vincoli del profilo scelto.

### B4.3 — Pubblicazione

Anteprima privata e atto manuale autorizzato, separato da calcolo,
finalizzazione e premi. Solo contenuti consentiti e nomi dei vincitori
autorizzati. Mai svelare alla giuria la mappa completa autore–opera.

## 15. Esempi e ulteriori verifiche future

Questi esempi descrivono funzioni future. Oggi è operativo soltanto
`score-1-5-v1`, senza calcolo di classifiche.

- **999/1.000.** Dieci giurati assegnati a cento opere ciascuno richiedono
  1.000 valutazioni. A 999 il giurato può navigare e tornare all'opera
  mancante durante la finestra. L'organizzatore vede chi deve terminare,
  senza conoscere i punteggi. Alla scadenza non può concludere né finalizzare.
- **1.000/1.000.** Con un punteggio valido per ciascuna coppia posto–opera,
  dopo la scadenza e superati gli altri controlli, l'organizzatore può
  concludere esplicitamente. Nessun automatismo di finalizzazione o pubblicazione.
- **Per criteri.** Tre giurati valutano un portfolio di sei foto per
  composizione, colore e originalità. Occorrono tre schede complete con
  nove valori totali. Il premio colore riusa il criterio senza richiamare la giuria.
- **Subentro.** Su dieci opere un giurato si assenta dopo sei punteggi validi.
  Con «Conserva i voti» il sostituto ne valuta quattro, con «Rivaluta tutto»
  dieci. In entrambi i casi lo storico conserva la provenienza effettiva
  ed è consultabile dai soli autorizzati. Nel secondo caso i sei punteggi
  precedenti sono esclusi dal calcolo.

Estendere la matrice del §12 con prove su entrambi i subentri anche
concatenati, reinvito a parità di voto, aggiunta tardiva durante una
scrittura, assenza di doppio conteggio, schede parziali, profili incompatibili,
ripetibilità del calcolo, parità, premi non cumulabili, assenza di nuove
votazioni per premi da criterio e mancata pubblicazione automatica.

## 16. Dipendenze e decisioni future

In B3.4 definire un riferimento versionato alla politica e un obbligo
indipendente dalla forma della scheda. Usare il voto 1–5 già disponibile.
In B3.5 aggiungere solo i metodi effettivamente supportati. In B4.1 consumare
la base chiusa senza duplicare i singoli voti né congelare due volte lo stesso
insieme. B4.2 e B4.3 dipendono da risultati riproducibili. L'analisi FIAF
può anticipare la validazione di queste scelte, senza bloccare il percorso
personalizzato. Vedi la [sequenza proposta](ROADMAP.md).

La gestione delle valutazioni mancanti nei personalizzati è definita (§6).
Restano da decidere pesi e formule per criteri, parità, arrotondamenti e
premi deliberati nelle rispettive fasi. Nessuna implementazione è autorizzata
da questa specifica.
