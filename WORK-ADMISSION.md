# B2.4 — Ammissione delle opere

## Implementato

Il percorso organizzatore è Organizzazioni → Concorso → Edizione → **Iscrizioni
e opere — Preparazione giuria**. Le iscrizioni e le opere sono paginate dal
server, anche quando non contengono ancora fotografie. Non viene eseguito un
invio definitivo dell'iscrizione e non viene implementato il voto.

I tre concetti sono separati:

- verifica tecnica asincrona delle fotografie;
- decisione amministrativa per singola opera: da esaminare, ammessa, rifiutata;
- selezione manuale delle opere ammesse nel manifest.

La decisione registra contenuti, revisioni, autore amministrativo, versione e
motivazione. Il rifiuto richiede una motivazione pubblicabile al proprietario.
L'ammissione non può superare una verifica tecnica fallita o incompleta.

Un contatore SQL cambia per ogni modifica rilevante all'opera o alle fotografie.
Il token SHA-256 comprende questo contatore, i titoli, la sezione e le revisioni
correnti ordinate per posizione. Anche cambiare un titolo e poi ripristinarlo
richiede un nuovo esame. La storia delle decisioni non viene riscritta.

Le mutazioni dei contenuti e le decisioni condividono il lock dell'iscrizione;
il congelamento acquisisce il lock esclusivo dell'edizione. Token o versioni
obsolete restituiscono un conflitto. Il database ricontrolla atomicamente
l'ammissione valida prima di ogni nuovo congelamento.

I manifest anteriori alla migrazione 22 restano invariati: nessuna ammissione
retroattiva, nessun aggiornamento degli snapshot. Le decisioni delle opere
selezionate non possono cambiare dopo il congelamento. Le opere non selezionate
restano esaminabili; questo non permette di aggiungerle al manifest già chiuso.

## Fotografie e autorizzazioni

L'organizzatore consulta soltanto anteprime private tramite un endpoint dedicato
con sessione, email verificata, MFA amministrativa e membership dell'organizzazione
attiva. GET e HEAD verificano l'accesso. Le risposte sono `no-store`, senza URL
di storage, originali o fallback. I giurati continuano a usare esclusivamente
le API B2.3a: questo intervento non modifica le loro autorizzazioni.

## Comunicazioni

Decisione, audit, notifica e outbox sono registrati nella stessa transazione.
La notifica è disponibile soltanto dopo il commit e soltanto al proprietario;
conserva letto/non letto. La lista ordinaria mostra una sola notifica corrente
per opera; lo storico rimane conservato internamente. L'iscrizione mostra
anche lo stato corrente delle opere, comprese quelle ancora da esaminare.

Le email sono aggregate in finestre fisse di cinque minuti, per iscrizione e
destinatario. Il worker esistente invia soltanto gli ultimi esiti ancora validi
del gruppo. Se un esito è stato sostituito in un gruppo successivo, il vecchio
gruppo non invia quello superato. Una preferenza specifica disabilita soltanto
queste email; le notifiche interne e le altre email restano disponibili.

L'identità del batch è distinta dagli eventi outbox precedenti: i vincoli di
unicità delle ricevute e delle elaborazioni fotografiche restano invariati.
`availableAt` impedisce ai batch futuri di occupare la prima pagina del dispatcher.
Il worker acquisisce il lock dell'iscrizione prima dell'evento outbox, nello
stesso ordine delle decisioni: una transazione che attraversa il confine della
finestra non perde il nuovo esito in un batch già completato. Il lock resta
limitato alla singola iscrizione durante il tentativo di invio, con i timeout
esistenti; errori o crash provocano rollback e retry.
Redis contiene solo l'identificativo dell'evento, non motivazioni o destinatari.

SMTP/SES non garantiscono consegna esattamente una volta: un crash dopo l'invio
e prima del commit può duplicare un'email. Le notifiche persistenti sono univoche;
gli eventi completati non vengono reinviati. Un errore del trasporto viene
propagato ai retry esistenti, senza simulare successo. SMTP rimane limitato a
Mailpit; SES richiede configurazione operativa reale. La validazione locale non
dimostra il funzionamento di SES in produzione.

## Correzioni della revisione B2.4 — 26 novembre 2026

- L'autorizzazione amministrativa viene ricontrollata dopo le attese sui lock;
  anche i nuovi congelamenti rifiutano una revoca MFA sopravvenuta.
- L'endpoint delle anteprime accetta esclusivamente la chiave canonica della
  revisione nel namespace `preview`; metadati errati non indirizzano agli originali.
- Un solo istante determina timestamp della decisione e finestra email. Il
  calcolo è verificato prima, dopo e sul confine dei cinque minuti, anche con fusi diversi.
- Il feed del partecipante legge notifiche, stato corrente e preferenza in un'unica
  istruzione SQL, evitando risposte che mescolano decisioni concorrenti.
- Le risposte browser superate non sovrascrivono preferenze confermate. Le bozze
  dei moduli rimangono legate al token originariamente esaminato; se cambia, serve
  scartare esplicitamente la modifica locale e riesaminare i contenuti aggiornati.
- Le azioni del pannello giuria aggiornano anche la checklist; i manifest storici
  non compaiono fra le opere che richiedono un'ammissione retroattiva.
- La migrazione è verificata anche su dati popolati, manifest già congelati e
  connessioni con funzioni già utilizzate prima dell'upgrade.

## B2.4.1 — Proiezione e interfaccia

La migrazione 23 aggiunge soltanto due funzioni SQL STABLE di lettura, senza
modificare la migrazione 22, tabelle, colonne, decisioni, audit, outbox o manifest.
L'ultima versione della decisione identifica l'evento corrente per opera; solo
dopo questa selezione si ordinano gli eventi per data decrescente e ID decrescente
come spareggio, e si applica la paginazione. Totale e non lette condividono lo
snapshot della risposta. Una nuova decisione ha una nuova notifica non letta;
leggere quella precedente non legge automaticamente la successiva.
Una revisione opaca dell'elenco, derivata dagli eventi proprietari immutabili,
accompagna la paginazione. Se cambia durante la consultazione di una pagina
successiva, il server restituisce la prima pagina aggiornata nello stesso snapshot
e l'interfaccia lo comunica. Non si mescolano pagine di revisioni differenti;
la revisione non è una credenziale di accesso e non viene salvata in modo persistente.
Segnare una notifica come letta aggiorna i conteggi senza cambiare pagina, poiché
non modifica l'ordine dell'elenco.

L'invalidazione mostra «Da riesaminare»: la decisione precedente è documentata
come non più valida e non viene inventata una nuova decisione o data. La verifica
tecnica rimane distinta nelle schede delle opere del partecipante. Le letture di
opere e ammissioni condividono uno snapshot Repeatable Read.

La campanella autenticata mostra le tre notifiche correnti più recenti, comprese
quelle lette, e il contatore delle sole non lette. Il dropdown usa il medesimo feed
autorizzato della lista, senza una seconda fonte di verità. Il collegamento a una
voce cerca nelle pagine autorizzate e la evidenzia temporaneamente senza segnarla
come letta. Se è stata sostituita, viene indicato l’esito corrente della stessa
opera. Cambi concorrenti del feed richiedono una nuova ricerca coerente; dopo
due tentativi l’interfaccia invita a riaprire la voce. Non viene esposto lo storico.
L’intera scheda è cliccabile tramite un link nativo esteso, con il pulsante
«Segna come letta» separato. Nel dropdown apre la notifica; nella lista apre
l’iscrizione e porta il focus all’opera corrispondente, se ancora presente.
Conteggio, notifiche ed esiti
sono aggiornati ogni 30 secondi mentre la pagina è visibile e al ritorno sulla
pagina; la lettura di una notifica aggiorna esplicitamente il conteggio. Non si
tratta di notifiche push e non sono memorizzati dati in storage browser persistenti.

Le miniature passano da GET/HEAD proprietari dedicati, senza parametro per gli
originali. Si usa la prima fotografia della decisione solo se è ancora attiva e
nella medesima revisione corrente, con anteprima pronta e chiave canonica.
Sostituzione, rimozione, perdita dell'accesso o indisponibilità producono un
placeholder. Nessun fallback a originali, immagini giuria o URL pubblici.

Le anteprime amministrative si aprono in un dialogo nativo con Escape e ritorno
del focus. Il rifiuto richiede una motivazione verificata localmente e sul server,
più conferma esplicita; annullamento ed errori conservano il testo. La motivazione
è modificabile solo con «Rifiuta»: tornando temporaneamente ad «Ammetti» la bozza
rimane locale, ma non viene inviata con l’ammissione. Revisioni obsolete restano
bloccate fino al riesame esplicito. L'esito viene
confermato soltanto dopo la risposta positiva del server.

## Limiti operativi

La preparazione privata non equivale al rilascio. Il rilascio non apre la finestra
di consultazione, non pubblica risultati e non modifica originali o snapshot.
Le fotografie possono contenere firme visibili nei pixel: le anteprime non
costituiscono una garanzia di anonimato visivo. Il materiale già consegnato a un
browser non può essere revocato retroattivamente.

Per il rilascio restano validi i limiti operativi e di rollback di B2.3a.
La checklist legge stati e conteggi reali; non certifica conformità FIAF,
pagamenti, partecipazione definitiva o completamento del lavoro della giuria.
