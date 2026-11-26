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
conserva letto/non letto e indica se l'esito è superato. L'iscrizione mostra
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

## Limiti operativi

La preparazione privata non equivale al rilascio. Il rilascio non apre la finestra
di consultazione, non pubblica risultati e non modifica originali o snapshot.
Le fotografie possono contenere firme visibili nei pixel: le anteprime non
costituiscono una garanzia di anonimato visivo. Il materiale già consegnato a un
browser non può essere revocato retroattivamente.

Per il rilascio restano validi i limiti operativi e di rollback di B2.3a.
La checklist legge stati e conteggi reali; non certifica conformità FIAF,
pagamenti, partecipazione definitiva o completamento del lavoro della giuria.
