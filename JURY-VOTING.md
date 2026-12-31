# Motore giuria — score-1-5-v1

## Contratto approvato e perimetro B3.1–B3.3.1

Un intero da 1 a 5 per opera del manifest congelato, con un voto complessivo
per portfolio. Nessun numero iniziale. Astensione esplicita senza punteggio;
ritiro e modifica durante la finestra autorizzata, conservando lo storico.
`unrated`, `scored` e `abstained` sono distinti; il ritiro torna a `unrated`,
senza cancellare la riga o azzerarne la versione.

Salvataggio sincrono/transazionale, conferma dopo commit, recupero del proprio
voto, idempotenza, versione attesa e nessuna sovrascrittura silenziosa. Unicità
per account giurato, manifest e opera, anche dopo reinvito. I voti antecedenti
alla revoca restano nello storico; la revoca toglie accesso. Non ne viene deciso
l'utilizzo nelle future classifiche.

Il giurato vede solo la propria valutazione. L'organizzatore vede lo stato
delle regole, del rilascio e del calendario. La lettura amministrativa
B3.3.1 non espone punteggi, classifiche o conteggi ufficiali di avanzamento.
Non si attribuiscono requisiti federali a questo contratto.

Le modalità `1-5`, `1-10`, `yes-no`, `admission`, `shortlist` e `ranking` restano
nella configurazione esistente. Solo `1-5` è implementata dalle nuove capability.
Le altre non hanno fallback. La futura `admission` della giuria non coincide con
la decisione amministrativa `WorkDecision` e non la modifica.

## Persistenza e attivazione esplicita

Migrazione additiva `202612190030_jury_voting`, successiva alla 29, con quattro
tabelle e due chiavi composite aggiuntive, senza aggiornamenti dei dati esistenti:

- `jury_voting_rules`: contratto immutabile collegato al manifest e alla revisione
  d'edizione, autore/data della conferma. Attivazione operativa separata, ammessa
  una sola volta con autore/data. Non modifica snapshot o manifest.
- `jury_vote`: stato corrente, punteggio nullable, versione crescente e data
  server. La prima lettura senza riga restituisce `unrated`, versione zero.
- `jury_vote_command`: ricevuta append-only del comando, richiesta normalizzata,
  risultato originale, incarico e versione utilizzati. Anche un comando senza
  cambio dello stato può avere una ricevuta, senza incremento della versione.
- `jury_vote_event`: before/after append-only soltanto per effettivi cambi dello
  stato. È atomico con stato e ricevuta e non inventa una membership admin.

Il ruolo web dispone soltanto di EXECUTE sulle capability pubbliche. Nessun
SELECT/DML sulle quattro tabelle, neppure per Super Admin; nessun nuovo grant
worker. RLS abilitata e forzata; policy fidata del migrator e FK composite.
I journal rifiutano UPDATE. I campi identificativi del voto non cambiano.
DELETE è riservato al migrator per manutenzione fidata e pulizia dei test: non
esiste capability runtime di cancellazione. Non è una difesa contro l'operatore
che possiede credenziali migrator o privilegi amministrativi del database.

Capability SQL B3.1, riusate dalle API private B3.2 per le sole letture e
scritture del giurato. B3.3 integra queste API nel visualizzatore:

- `jury_voting_confirm`: amministratore MFA nel tenant, sessione valida,
  edizione/versione attese, manifest congelato con metodo pubblicato `1-5`.
  Conferma idempotente del solo contratto `score-1-5-v1`.
- `jury_voting_activate`: attivazione esplicita dopo conferma e rilascio, con
  calendario non terminato/concluso/finalizzato. Può precedere l'inizio della
  finestra, ma non dà accesso prima dell'inizio. Nessuna chiamata automatica.
- `jury_vote_read`: soltanto il voto del giurato autenticato; nessun parametro
  per scegliere un altro destinatario. Restituisce codice anonimo, riferimento
  opaco delle regole, grantToken, stato/versione/data. Non restituisce entryId,
  registrationId, releaseId, identità altrui o percorsi di storage.
- `jury_vote_write`: codice anonimo nel contesto edizione/sezione, regole e
  grantToken osservati, versione attesa, UUID del comando, decisione strict.
  Decisioni: `{state: 'scored', score: 1..5}`, `{state: 'abstained'}` oppure
  `{state: 'unrated'}`. Nessun campo aggiuntivo o valore coercito.

I helper di contesto e amministrazione sono privati e non eseguibili dal web.
Le funzioni hanno proprietario migrator, search_path fisso con pg_temp in coda,
oggetti qualificati e EXECUTE revocato a PUBLIC nella stessa transazione DDL.

## Lock, concorrenza e ricevute

Le letture/scritture riusano `jury_access_lock`: organizzazione, edizione,
utente, sessione; controlli su email, prova MFA della sessione/fattore attuale,
incarico, invito accettato, incompatibilità, rilascio e finestra `[inizio, fine)`.
Il codice anonimo e la ricevuta non autorizzano l'accesso.

La scrittura blocca inoltre le regole, il comando con un advisory lock locale
alla transazione, e la riga della valutazione. L'advisory lock deriva da account
e UUID del comando: eventuali collisioni causano solo serializzazione. La prima
riga è creata con unicità e ON CONFLICT DO NOTHING; dopo eventuale attesa si
rilegge in una nuova istruzione e si acquisisce FOR UPDATE. I controlli completi
vengono ripetuti dopo le attese prima di accettare modifica o retry.

Il grantToken deriva dall'incarico e dalla versione: una nuova accettazione non
rende validi i comandi preparati con l'incarico revocato. Il voto rimane dello
stesso account; con un nuovo incarico valido può essere letto e modificato nella
finestra, senza creare un secondo voto.

La versione attesa obsoleta produce `JURY_VOTE_STALE`; contesto vecchio
`JURY_VOTE_CONTEXT_STALE`; UUID già usato con richiesta diversa
`JURY_VOTE_COMMAND_CONFLICT`; input non valido `JURY_VOTE_INVALID`. I messaggi
SQL sono mappati dal livello B3.2 senza dettagli interni. Il server restituisce
la conferma solo dopo il commit della transazione.

Stesso UUID/account e stessa richiesta restituiscono la ricevuta originale,
anche se un voto successivo ha cambiato lo stato. Il client deve riconciliare
la versione della ricevuta con una nuova lettura, senza sovrascrivere uno stato
più recente. Una nuova richiesta con versione vecchia fallisce anche se propone
casualmente il valore corrente. Un no-op con versione corretta registra soltanto
la ricevuta, non un nuovo cambiamento.

Ogni retry ricontrolla i permessi: dopo scadenza, revoca o cambio dell'incarico
può essere negato pur avendo avuto successo prima. Non si introduce recupero
privilegiato delle ricevute fuori finestra. Il punto di ammissione usa l'orologio
del database dopo le attese; una risposta può arrivare dopo la scadenza per un
comando ammesso prima. I lock serializzano la revoca con i comandi già ammessi;
la revoca completata impedisce i successivi accessi, senza richiamare byte o
risposte già consegnati.

## API private B3.2

`GET`, `HEAD` e `POST`
`/api/jury/editions/{editionId}/sections/{sectionCode}/works/{workCode}/vote`.
`workCode` è il codice anonimo dell'opera congelata, anche per un portfolio;
non è l'identificativo di una fotografia. Non sono accettati query parameter,
identità dell'attore o identificativi tenant nel corpo. Il contesto proviene
dalla sessione server; le capability SQL ricontrollano tutti i permessi.
In B3.2 le API erano riservate al giurato. B3.3.1 aggiunge le operazioni
esplicite descritte sotto, senza cambiare le API del giurato.

GET restituisce `{kind: 'current', evaluation}`. La valutazione contiene
`code`, `rulesId`, `contract`, `grantToken`, `state`, `score`, `version` e
`updatedAt`. Lo stato iniziale è `unrated`, punteggio/data null e versione 0.
HEAD effettua gli stessi controlli di GET, senza corpo né ETag.

POST richiede JSON strict con `rulesId`, `grantToken`, `expectedVersion`,
`commandId` (UUID) e `decision`. Quest'ultima è esattamente uno fra
`{state: 'scored', score: 1..5}`, `{state: 'abstained'}` e `{state: 'unrated'}`.
Non sono ammessi punteggi frazionari, coercizioni o campi aggiuntivi.
Risposta 200 dopo commit: `{kind: 'receipt', receipt}`. La ricevuta include
`code`, `rulesId`, `contract`, `state`, `score`, `version`, `updatedAt`,
`commandId` e `changed`; non include identità, storage o grantToken.

La ricevuta di un retry descrive il comando originale, non necessariamente il
voto corrente. Dopo risposta persa o esito ambiguo recuperare lo stato corrente
e ritentare lo stesso UUID con gli stessi dati; non creare automaticamente un
nuovo comando e non sovrascrivere una versione più recente.

Gli errori JSON contengono soltanto `code`, messaggio pubblico, `requestId` e
`outcome` (`not-applied` oppure `unknown`). Contratto:

| HTTP      | Codici                                                  | Significato                                                                                                      |
| --------- | ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| 400       | `INVALID_REQUEST`                                       | Input, percorso o JSON non valido                                                                                |
| 401       | `SESSION_INVALID`                                       | Sessione assente, scaduta o revocata                                                                             |
| 403       | `MFA_REQUIRED`, `ACCESS_UNAVAILABLE`                    | Requisiti account/MFA mancanti oppure Origin non consentita                                                      |
| 404       | `ACCESS_UNAVAILABLE`, `VOTING_UNAVAILABLE`              | Risorsa non accessibile oppure voto non disponibile, senza distinguere oggetti estranei e configurazioni interne |
| 409       | `VERSION_CONFLICT`, `CONTEXT_STALE`, `COMMAND_CONFLICT` | Rileggere lo stato; nessuna sovrascrittura automatica                                                            |
| 409       | `VOTING_NOT_OPEN`, `VOTING_CLOSED`                      | Solo quando la discovery SQL autorizzata espone già questo stato della propria sezione                           |
| 408 / 499 | `TEMPORARY_ERROR`                                       | Ricezione corpo scaduta / interruzione osservata prima del commit                                                |
| 429       | `BUSY`                                                  | Limite concorrente della replica raggiunto                                                                       |
| 503       | `TEMPORARY_ERROR`, `SAVE_UNCONFIRMED`                   | Errore temporaneo con rollback noto, oppure esito della scrittura non confermabile                               |

Un errore ambiguo di connessione/commit restituisce `SAVE_UNCONFIRMED` con
`outcome: 'unknown'`: non promette che il voto non sia stato salvato. I timeout
SQL che fanno fallire la transazione hanno esito `not-applied`. Il client può
perdere completamente la risposta; nessun protocollo HTTP elimina tale limite.
`outcome` riguarda il singolo tentativo: `not-applied` non esclude che una
precedente richiesta con lo stesso UUID sia già stata salvata.

Tutte le risposte hanno gli header privati/no-store già usati dalla giuria,
Vary Cookie e protezioni anti-sniffing; header condizionali e Range non
producono risposte 304 o parziali. POST riusa il controllo Origin esistente.
Corpo massimo 4096 byte con ricezione limitata a 5 secondi; massimo 2 operazioni
contemporanee per account e 8 complessive per replica, non un limite distribuito.
Transazione Read Committed: acquisizione connessione 2 secondi, durata 8 secondi,
statement timeout 6 secondi e lock timeout 2 secondi. Questi limiti non sono una
garanzia sul tempo totale di rete/autenticazione; un tentativo di classificazione
autorizzata degli errori può richiedere una seconda transazione limitata.
L'interruzione è controllata prima/dopo la query; non interrompe immediatamente
una query già in corso, che rimane soggetta ai timeout SQL. Dopo commit non è
possibile annullare un voto perché il client si è disconnesso.

## Interfaccia B3.3

Il visualizzatore esistente conserva zoom, trascinamento, fotografia intera,
fullscreen e navigazione. Una fascia neutra sotto la fotografia mostra la
valutazione dell'opera; passando tra fotografie del medesimo portfolio non si
ricrea il pannello e non si eseguono nuove letture per ogni fotografia.
Le regole vengono verificate tramite GET: prima di una risposta valida non
compaiono i controlli 1–5. Un'edizione senza regole attivate rimane consultabile
se autorizzata, ma non votabile. Nessuna attivazione amministrativa automatica.

I cinque numeri non hanno valori iniziali automatici. La scelta locale o
l'astensione richiedono «Salva»; il ritiro richiede una conferma e mantiene lo
storico. Durante la conferma del ritiro i controlli di modifica e salvataggio
sono disabilitati. Il focus iniziale è su «Annulla». Annullare o premere Esc
riporta il focus su «Ritira» e conserva sia il voto salvato sia la bozza locale.
Non vi è avanzamento automatico. Gli stati distinguono non valutata,
modifica non salvata, salvataggio, voto salvato, astensione, conflitto,
salvataggio non confermato e votazione non disponibile. Colori neutri per tutti
i punteggi, controlli tastiera/touch e focus visibile; nessuna stella decorativa.

Ogni nuovo salvataggio crea un UUID una sola volta e usa la versione osservata.
Durante una risposta persa/timeout si conserva il comando soltanto in memoria:
«Verifica esito» legge il server, senza dichiarare confermato il comando;
«Riprova lo stesso salvataggio» riusa esattamente UUID, versione e decisione.
Ogni ricevuta è seguita da una nuova lettura autorizzata. Se la ricevuta è
storica rispetto al voto corrente, si mostra un conflitto e non si applica il
vecchio stato. Per ripartire l'utente deve esplicitamente ricaricare il voto
corrente e scegliere di nuovo; non si effettua rebase/sovrascrittura automatica.

Le richieste hanno timeout client di 12 secondi, no-store e credenziali same-origin.
Un cambio di opera o la chiusura del visualizzatore richiedono conferma quando
esiste una modifica pendente; durante il salvataggio si attende l'esito.
Il ricaricamento/uscita del documento usa l'avviso nativo beforeunload quando
supportato. Il browser può non mostrarlo, soprattutto in caso di chiusura forzata
su mobile: le bozze non sono persistenti. Nascondere la pagina continua a rimuovere
le immagini secondo B2.3b; se una modifica non confermata viene abbandonata,
il messaggio lo indica. Revoca/scadenza non sono ritardate per conservare una bozza.
Ogni comando resta soggetto ai controlli server; la rilevazione passiva della
revoca segue la discovery esistente, non una garanzia di notifica immediata.

Nella griglia si mostrano esclusivamente gli stati riletti delle opere aperte
nella sessione corrente. Nessun numero è inventato per le opere non consultate,
nessuna richiesta massiva per fotografia e nessun dato di altri giurati. Gli
indicatori rappresentano l'ultima lettura, non un riepilogo aggiornato globale
né la completezza ufficiale della giuria. Per un riepilogo personale completo
servirebbe una proiezione/API dedicata e autorizzata: non introdotta in B3.3.
Nessun voto, comando, grantToken o fotografia è salvato in localStorage,
sessionStorage o IndexedDB; nessuna modifica alle cache fotografiche esistenti.

## Conferma e attivazione amministrativa B3.3.1

Nel percorso organizzazione → concorso → edizione → iscrizioni e opere, il
pannello giuria condiviso include «Regole e attivazione delle votazioni».
Non effettua alcuna attivazione al caricamento. La conferma richiede una casella
esplicita sulle regole immutabili; l'attivazione richiede una seconda conferma.
La conferma non rilascia fotografie; l'attivazione può precedere l'inizio del
calendario, senza anticipare l'accesso al voto.

Il medesimo endpoint amministrativo esistente
`/api/v1/organizations/{organizationId}/jury/{editionId}` supporta:

- `GET/HEAD ?operation=voting`: osservazione autorizzata dello stato.
- `POST {operation:"confirmVoting",data:{editionVersion,contract:"score-1-5-v1"}}`.
- `POST {operation:"activateVoting",data:{editionVersion,rulesId}}`.

L'identità e la sessione provengono soltanto dal server. Sono mantenuti Origin,
email verificata, MFA amministrativa e membership amministrativa del tenant.
La prova MFA legata alla sessione rimane obbligatoria per il giurato; non viene
confusa con il modello amministrativo esistente. Risposte ed errori usano
`Cache-Control: no-store`; HEAD applica gli stessi controlli di GET.

La migrazione 31 aggiunge soltanto `jury_voting_overview(tenant,edition,session)`:
`STABLE SECURITY DEFINER`, proprietario `lumio_migrator`, search_path
`pg_catalog,public,pg_temp`, revoca a PUBLIC e worker, EXECUTE al solo `lumio_app`
tra i ruoli applicativi. Nessuna tabella, colonna o concessione diretta alle
tabelle protette. Nessuna scrittura o audit nella lettura; nessun voto, punteggio,
aggregato o identità dei giurati restituito. L'osservazione distingue metodo
configurato, metodo del manifest, compatibilità, regole, attivazione, rilascio
e stato temporale calcolato dall'orologio PostgreSQL. Non autorizza comandi futuri.

Il servizio usa `manage` e il client transazionale del tenant, nell'ordine
organizzazione → edizione. Serializza la lettura precedente, la capability
`jury_voting_confirm`/`jury_voting_activate` della migrazione 30 e l'audit
`jury.voting.confirmed`/`jury.voting.activated` nella stessa transazione.
Soltanto la prima transizione genera audit; richieste ripetute o concorrenti
non duplicano regole o audit. La risposta di successo segue il commit.
Le capability ricontrollano sessione, permessi, versione e prerequisiti dopo
le attese; un retry non sostituisce l'autorizzazione.

Un manifest preesistente è utilizzabile soltanto se pubblicato con metodo 1–5
e compatibile con le capability esistenti: richiede comunque conferma e
attivazione esplicite. 1–10, yes-no, admission della giuria, shortlist e ranking
restano configurazioni conservate, senza conversioni o fallback. Admission
della giuria non coincide con l'ammissione amministrativa delle opere.

La rilettura manuale aggiorna lo stato osservato; il pannello non promette
aggiornamenti live. Errori di rete non equivalgono a conferma: rileggere e
ritentare la medesima operazione. Nessuna API di lettura dei punteggi per
l'organizzatore o di avanzamento ufficiale è introdotta.

Il visualizzatore conserva il codice anonimo completo, con separazione visiva
e numeri tabulari; distingue posizione nella sequenza fotografica caricata e
posizione nel portfolio. «Rileggi» rimane nella fila delle azioni secondarie,
con nome accessibile «Ricarica voto», senza una riga aggiuntiva su mobile.
Le letture amministrative tardive non ripristinano uno stato precedente a una
conferma ricevuta. Non cambia identificativi, voto o pipeline.

## Roadmap e limiti

| Incremento | Perimetro                                                                                                            |
| ---------- | -------------------------------------------------------------------------------------------------------------------- |
| B3.0       | Contratto approvato; decisioni residue esplicite                                                                     |
| B3.1       | Schema, capability e regressioni SQL; nessuna API/UI                                                                 |
| B3.2       | API privata, mapping errori, lettura dei propri voti, conferma dopo commit, timeout transazionali e limiti richieste |
| B3.3       | Controlli compatti nel visualizzatore esistente, salvataggio/avanzamento reali, tastiera e mobile                    |
| B3.3.1     | Lettura amministrativa, conferma e attivazione esplicite; nessun accesso ai punteggi                                 |
| B3.4.0     | Direzione funzionale approvata. Nessuna nuova funzione attiva.                                                       |

### Direzione futura, non implementata

[B3.4.0](JURY-VOTING-B3.4.md) prevede per B3.4 avanzamento personale e
amministrativo, gestione delle eccezioni e chiusura condizionata alla
scadenza. Nei concorsi personalizzati ogni giurato deve valutare tutte le
opere assegnate. Può saltarle e tornarci nella finestra autorizzata.
L'organizzatore vede chi deve finire e quante valutazioni mancano, senza
punteggi individuali o classifiche provvisorie.

Nessun quorum configurabile. Ogni posto deve fornire esattamente un
punteggio valido per opera, portfolio compresi. L'astensione oggi salvabile
e il ritiro lasciano l'obbligo aperto (rettifica D3a). Anche una sola mancanza
blocca conclusione e finalizzazione. Conservare i voti validi senza eliminare
opere o posti. Prima della pubblicazione si sceglie fra conservare i voti validi
del predecessore e rivalutare tutto, preservando provenienza e storico.
La riapertura generale esplicita (P-02) conserva i voti e non ripristina
incarichi revocati. Occorre avvisare che anche chi ha terminato potrà
modificare i voti. B3.4 prevede inoltre il [promemoria VO-05](PRD.md)
per tutti i giurati autorizzati, basato sul conteggio ufficiale personale.
P-03 e P-04 approvate, ancora da implementare. Notifica interna ed email operativa a 24 ore dalla fine, con le eccezioni del PRD. La futura classifica privata ordinerà per media decrescente sulla base completa.
Il contratto attuale resta 1–5. Un reinvito oggi non certifica come nuova
espressione un comando senza variazione.

Per le nuove edizioni personalizzate il piano sostituisce il secondo clic di attivazione con l’apertura automatica entro il calendario, subordinata a regole confermate, accessi validi e rilascio esplicito. Inviti in bozza, posti fissati alla pubblicazione dell’edizione, opere congelate solo dopo la chiusura delle iscrizioni. Alla scadenza Lumio chiude soltanto se tutti i controlli riescono e calcola automaticamente in privato. Nessuna conversione retroattiva del flusso B3.3.1.

B3.5 riguarda scale e criteri. Pianificare 0–5 e 0–10 senza bloccare il collaudo 1–5. Lo zero espresso sarà valido, distinto da assenza, astensione e ritiro. B4.1 riguarda calcolo, classifiche private
e finalizzazione, B4.2 i premi e B4.3 la pubblicazione manuale separata.
I profili versionati [Patrocinio e Raccomandazione FIAF](FIAF-2027.md) e
alcuni controlli sulle edizioni esistono già. Giuria, risultati, premi e
pubblicazione degli esiti richiedono verifiche dedicate sulle fonti applicabili.
Nessuna estensione automatica delle regole personalizzate o attestazione di conformità.
C1a è implementato sul branch. Vedi la [roadmap](ROADMAP.md).
Modern Gold Signature, visualizzatore neutro e pipeline restano invariati.

## Verifica e distribuzione

Test SQL con dati sintetici e runner isolati: input, stati, storico, rollback,
idempotenza, versioni, due giurati/tenant/sezioni, contesti manipolati, reinvito,
privilegi e concorrenza osservata sui lock. Regressioni delle suite esistenti,
applicazione da database vuoto e controlli catalogo/checksum. I risultati effettivi
vanno riportati nel resoconto della sessione, senza presumere suite superate.

Collaudo storico locale B3.1: 14/14 test mirati, 195/195 integrazione/RLS completi
(inclusa applicazione da database vuoto e checksum), 31/31 E2E completi.
Unitari 261/261, lint, formattazione, typecheck e build superati. La migrazione
30 è stata applicata soltanto a `lumio_test` e al temporaneo isolato della suite;
nessuna connessione al database ordinario. Gli E2E verificano le regressioni
esistenti. In quella fase il percorso browser di voto era ancora assente. Le fixture B3.1 sono
rimosse dopo i test; gli account sintetici e i residui tecnici lasciati dalle
suite preesistenti sono stati puliti in modo mirato, senza reset. Queste prove
non sono evidenze di funzionamento su staging o produzione.

Collaudo storico locale B3.2: 274/274 unitari, 207/207 integrazione/RLS e 32/32 E2E
completi, senza esclusioni. Lint, formattazione, typecheck e build isolata
superati. Le regressioni API verificano anche le attese reali sui lock per
concorrenza, timeout, scadenza, revoca dell'incarico e della sessione. Il nuovo
E2E attraversava l'endpoint HTTP reale. L'interfaccia di voto è arrivata con B3.3.
Le 30 migrazioni hanno checksum coerenti; nessuna nuova migrazione per B3.2.
Fixture e residui sintetici delle suite preesistenti sono stati rimossi con
confronto dei contenuti delle 44 tabelle con la baseline di `lumio_test`.
Nessuna connessione al database ordinario e nessuna prova di recapito SMTP reale.

Collaudo locale B3.3: 278/278 unitari, 207/207 integrazione/RLS e 38/38 E2E
completi nell'esecuzione conclusiva, senza esclusioni. Build isolata, lint,
formattazione e typecheck superati. Verifiche browser su tastiera, touch emulato,
fullscreen e viewport 320, 390, 768, 1280 px e orizzontale 844 × 390.
Le prime esecuzioni hanno rilevato margini globali nel nuovo pannello e fixture
non sincronizzate con il worker reale: correzioni circoscritte al CSS e ai test,
senza modificare la pipeline o indebolire le asserzioni esistenti. La fixture
comune attende ora lo stato persistente ready prima di promettere copie usabili.
Le fixture e i residui sintetici sono stati puliti confrontando i contenuti delle
44 tabelle con la baseline; nessun accesso al database ordinario.
La galleria locale include 25 screenshot con paesaggio sintetico fotorealistico,
sostituito nelle sole anteprime del browser; le API di voto restano reali e i test
di accesso/integrità delle immagini usano separatamente le copie private reali.
Non sono verifiche su dispositivi fisici, Safari/iOS, staging o produzione.

Collaudo locale B3.3.1 prima della rifinitura del ritiro: 284/284 unitari, 219/219 integrazione/RLS completi
(compresa applicazione da database vuoto) e 41/41 E2E completi nell'esecuzione
conclusiva, senza esclusioni. Lint, formattazione, typecheck e build isolata
superati. Le prime esecuzioni hanno individuato selettori diventati ambigui,
una cattura che ridimensionava Chromium durante il fullscreen e fixture
che non allineavano disponibilità simulata e grant reale, oppure dipendevano
da quale controllo rilevasse per primo una revoca. Correzioni mirate ai test,
mantenendo i rifiuti HTTP specifici e la verifica della rimozione delle immagini.
È coperta anche l'edizione archiviata: l'attivazione storica resta registrata,
senza presentarla come votazione in corso. Le letture tardive sono provate con
risposte reali consegnate dopo il comando, non con attese arbitrarie.

La sola migrazione 31 è stata aggiunta a `lumio_test`; i temporanei isolati
della suite sono stati creati da zero con 1–31. Checksum coerenti di tutte le
31 migrazioni, 1–30 immutate, nessuna tabella/colonna aggiunta dalla 31.
Le fixture e i residui sintetici sono stati puliti confrontando integralmente
le 44 tabelle con la baseline successiva alla migrazione. Nessun accesso al
database ordinario. La galleria comparativa locale comprende 18 catture B3.3.1
e due precedenti B3.3, con dati sintetici e le medesime limitazioni visive sopra
descritte. Nessuna prova su dispositivi fisici o staging/produzione, nessuna
attivazione di concorsi reali, nessun commit, push o deployment.

Il collaudo locale complessivo B3.1–B3.3.1 dopo la rifinitura del ritiro ha
superato 284/284 unitari, 219/219 integrazione/RLS e 42/42 E2E Chromium senza
esclusioni. La regressione aggiunta verifica Tab, Maiusc+Tab, Invio ed Esc,
il ritorno del focus, la bozza conservata e la rilettura del voto persistente
dopo l'annullamento. Le 44 tabelle di test coincidono con la baseline.

Per un futuro target autorizzato: backup verificato; migrazione 30 dopo 1–29,
poi 31 prima del web B3.3.1;
generazione Prisma e verifica di owner/grant/RLS prima di avviare il web B3.3.1.
Il worker non richiede modifiche. Un rollback del web non rimuove dati, regole o
journal. Non cancellare manifest o valutazioni per tornare indietro. Nessun
comando di attivazione viene eseguito dalla migrazione. Non è una dichiarazione
di prontezza per produzione, conformità FIAF o completamento del concorso.
