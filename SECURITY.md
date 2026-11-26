# Sicurezza

## B2.3b — UI e discovery riservata

L'elenco giuria usa una capability SQL di sola lettura e la prova MFA di sessione.
Nessun parametro tenant o destinatario è accettato dal client. Sezioni derivate
solo da incarichi correnti e inviti accettati, mai dal codice anonimo.
Nessun nuovo endpoint immagini: PNG sempre attraverso B2.3a, senza ottimizzatore
Next o cache persistenti. Elenco privato/no-store, senza storage key o identità.

Il client elimina blob e componenti fotografici su diniego, verifica fallita o
pagina nascosta. Polling ogni 15 secondi e verifica al focus riducono la permanenza
delle immagini dopo una revoca, senza promettere rimozione remota immediata.
Il download completo e la decodifica possono essere costosi sui telefoni anche
con miniature ridotte in memoria; la garbage collection dipende dal browser.
Questi accorgimenti non impediscono copie o screenshot da parte del destinatario.

La revisione B2.3b aggiunge cancellazione delle richieste obsolete, timeout e
assenza di sovrapposizione dei controlli periodici: una verifica bloccata chiude
la consultazione dopo il timeout client. La coda serializza un solo download PNG
per scheda, senza retry automatici. Altre schede dello stesso account o altri
utenti possono comunque saturare i limiti B2.3a e ricevere 429. Non viene aggiunta
coordinazione tra schede o repliche. I test con 50/200/500 PNG sintetici verificano
conteggi e ciclo di vita, non dimostrano un tetto RSS del browser con file massimi.

## B2.3a — rilascio e consultazione server

Correzioni finali: l'hook before osserva ID/digest del fattore in contesto privato
della richiesta; solo dopo verifica positiva la capability correttiva della
migrazione 20 lo confronta col fattore attuale. Una rotazione concorrente nega la
prova invece di attestare un fattore diverso. Il contesto non deriva dal body.
La conferma del rilascio ricontrolla anche la stessa sessione HTTP sotto lock,
dopo la scansione dei file. Le vecchie capability senza questi vincoli non sono
più eseguibili dall'app. Nessuna prova globale o retroattiva viene introdotta.

Le sezioni successive descrivono i rispettivi incrementi. B2.3a introduce ora
API fotografiche giuria separate dai file dei partecipanti e senza UI di giudizio.
Il rilascio è amministrativo, esplicito, unico per manifest, versionato e auditable;
richiede tutti i file integri e un ricontrollo del piano prima del commit SQL.
Non attribuisce incarichi, apre finestre, modifica opere o pubblica risultati.

La sessione viene letta da Better Auth con cookieCache disabilitata, non dal body.
Il solo `twoFactorEnabled` non autorizza la consultazione: serve una prova per
quella sessione, prodotta solo dopo TOTP/backup riuscito. Login password, trust
device e backup con disableSession non la creano. Sessioni vecchie non sono
promosse automaticamente. La prova è vincolata anche alla versione del fattore;
sessioni scadute/revocate e fattori rimossi/cambiati negano l'accesso.
Questo irrigidimento è limitato alla consultazione giuria, come concordato.

Le funzioni SQL ricontrollano tenant/edizione/sezione, email e MFA correnti,
invito accettato, incarico attivo, conflitti, rilascio e calendario non concluso
né finalizzato. Nessun accesso per Super Admin implicito o codice anonimo noto.
Inviti pendenti/scaduti non accettati e vecchi incarichi senza invito sono negati.
La scadenza di accettazione non revoca un invito già accettato.

Il file è verificato SHA-256/dimensione tramite descriptor privato; il controllo
SQL ripetuto dopo l'hash è il punto di ammissione. Revoca/scadenza prima di esso
negano la risposta. Un trasferimento già ammesso può finire dopo revoca/fine:
nessuna promessa di richiamare byte consegnati o file salvati dal destinatario.
Gli accessi successivi sono sempre rivalutati, incluse HEAD e richieste con Range
o condizionali (nessun bypass 304, nessun endpoint di storage pubblico).

Risposte PNG con nome neutro, no-store/private, Vary Cookie, nosniff, CORP
same-origin e CSP restrittiva. Nessun redirect, ETag o dettaglio identificativo.
Errori filesystem/SQL non vengono restituiti con percorsi o identità; un errore
dopo l'inizio interrompe il corpo con un errore fisso, senza fallback agli originali.
Memoria di consegna limitata allo streaming; due trasferimenti per utente/otto
globali per replica e deadline di cinque minuti. Il limiter non sostituisce
l'autorizzazione e va condiviso prima di scalare il web a più repliche.

Il backend, le credenziali SQL e il volume sono fidati. Un operatore che modifichi
il file dopo la verifica può alterarne i byte: non è una sandbox filesystem.
Le copie non cancellano firme/watermark nei pixel. Nessun incremento di giuria
completa, conformità FIAF automatica, voto, punteggi o pubblicazione risultati.

## B2.2 — preparazione privata, nessun accesso giuria

La mutazione amministrativa esistente accetta `prepareImages` con soli versione
edizione e flag retry. Sessione, Origin, email verificata, MFA, membership e tenant
sono ricontrollati; il database verifica versione, manifest e stato pubblicato.
Nessun ID revisione, asset, ricetta o percorso è scelto dal client. API no-store
e soli conteggi: nessun URL, file, autore o chiave di storage.

Il worker fidato può elencare task opachi e reclamare solo quelli associati con FK
alle revisioni congelate validate. Nessun nuovo accesso diretto a persone,
iscrizioni o manifest. Le credenziali worker possono chiamare queste capability
su task di più tenant: non autenticano l'identità di un giurato né l'assegnazione
BullMQ. La sicurezza da worker/backend compromessi non è garantita, come nella
pipeline esistente. I token dei claim proteggono dai completamenti obsoleti.

B1 gira in un figlio con ambiente ridotto senza segreti DB/Redis, non in una
sandbox di filesystem: il processo resta fidato. Sorgente limitata a 25 MiB con
checksum; immagine anonima sRGB con pixel/orientamento conservati secondo B1.
Output privato fuori dalla web root, partial 0600 e directory 0700 (su Windows
valgono anche le ACL del volume); hard link atomico senza sostituzione.
Gli endpoint partecipante non risolvono chiavi jury. Nessun endpoint fotografico
giuria, URL firmato, cache/CDN o servizio cloud viene aggiunto.

Il risultato passa su IPC e viene confermato solo dopo la chiusura del figlio e
la pulizia del suo albero: taskkill /T /F su Windows, gruppo di processi dedicato
su POSIX. Timeout e segnalazione RSS attivano la stessa pulizia. Un crash senza
risultato valido resta PREPARATION_FAILED, non viene descritto come OOM accertato.
Il figlio reagisce anche alla disconnessione dal supervisore. I test con processi
e discendenti reali verificano la terminazione forzata su Windows; la variante
POSIX e la morte simultanea dell'intero host non sono provate su questa macchina.
Le eccezioni SQL/di contesto sono ridotte a un codice fisso prima di persisterle
nei job Redis.

La guardia RSS a 768 MiB è campionata, non un tetto OS: picchi possono superarla.
Timeout e processi separati limitano gli errori ordinari ma non proteggono da
esaurimento della RAM dell'intera macchina. Dimensionare e monitorare il volume;
backup/restore e verifica dei file prima del futuro rilascio restano obbligatori.
Lo slot SQL garantisce un solo claim valido. In presenza di sospensione dei
processi, perdita di connettività o salti dell'orologio oltre il lease non è un
limite fisico globale alla RAM: un vecchio processo può non essersi ancora fermato.
Il fencing ne impedisce il completamento tardivo, non sostituisce l'isolamento OS.

## Patch Next.js — 17 novembre 2026

Next.js è fissato a **16.4.5**, prima patch della linea 16.4 che corregge
[GHSA-mfr8-8qww-v76h / CVE-2026-119790](https://github.com/vercel/next.js/security/advisories/GHSA-mfr8-8qww-v76h).
L'advisory riguarda le versioni da 16.3.0 a 16.4.4: una race nella combinazione
di funzioni `use cache` e `unstable_cache()` può riutilizzare dati tra parametri
diversi della root. Tale combinazione non è presente nel codice applicativo
esaminato; l'aggiornamento elimina comunque la versione affetta.

React e React DOM restano a 19.3.1. Si aggiornano soltanto Next e i suoi pacchetti
versionati `@next/env`/`@next/swc-*`; nessun override, disattivazione dei controlli
o modifica alla configurazione di cache, autenticazione, autorizzazioni o FIAF.
Il controllo specifico non equivale a un audit globale privo di vulnerabilità:
gli advisory preesistenti di altri strumenti vanno valutati separatamente.

## Controlli FIAF alla pubblicazione

La checklist frontend è informativa rispetto all'autorizzazione: la pubblicazione
riesegue sul server gli stessi controlli configurabili FIAF tramite `publicationIssues`,
oltre agli schemi, a MFA, membership, stato organizzazione, versione e lock già
presenti. Nessuna proprietà inviata dal client può dichiarare superata la verifica.
Le bozze restano salvabili incomplete; una pubblicazione rifiutata non crea revisioni
né eventi di successo. Il profilo non certifica autenticità, conformità completa o
riconoscimenti federali. Nessun nuovo accesso agli originali o privilegio giuria.

## Implementato fino a F3 locale

La Fase A dell'anonimato prepara una proiezione a campi ammessi esplicitamente,
senza identità, ID interni, testo libero o URL. Il codice anonimo esistente non
diventa una credenziale e non viene esposto nelle API partecipante. Nessun nuovo
permesso, endpoint o accesso ai file: l'isolamento della futura giuria resta da
implementare. B2.1 controlla ora incompatibilità fra accesso ai partecipanti e
incarichi giuria e congelamento esplicito dopo scadenza. Il rilascio consultabile
rimane futuro. Limiti e fasi: [ANONYMITY.md](ANONYMITY.md).
Per le fasi successive sono confermate premiazioni nascoste/pubbliche controllate
dall'organizzatore e pubblicazione dei soli nomi dei vincitori autorizzati per
tutti, giurati inclusi. Non concede la mappatura completa autore-opera; nessuno
di questi stati o accessi è implementato in Fase A.

Autenticazione Better Auth con password di almeno 12 caratteri, hashing della libreria, verifica email, reset con token a scadenza, revoca delle sessioni al reset e logout. Cookie HttpOnly/SameSite e Secure con origine HTTPS. Nessuna cookie cache per sessioni revocabili.

MFA TOTP con verifica di enrollment, codici di recupero e challenge al login. La lettura amministrativa dell'organizzazione richiede MFA abilitata e una sessione completata. La console Lumio richiede inoltre il ruolo super_admin. L’assegnazione di tale ruolo avviene solo da CLI operatore, mai dal browser.

Origine fidata derivata da APP_URL; protezione origine/CSRF della libreria. Rate limit in memoria: 120 richieste/minuto generali, cinque login e registrazioni/minuto, tre richieste reset/minuto, oltre ai limiti specifici del plugin MFA. Un solo processo web remoto finché non viene introdotto uno store condiviso.

PostgreSQL RLS forzata, ruoli separati, query parametrizzate, vincoli tenant e audit append-only. Il backend runtime resta fidato e può accedere alle tabelle auth globali; le sue credenziali non vanno distribuite ai client.

SMTP ammesso solo verso Mailpit locale. Produzione richiede APP_URL HTTPS e SES UE. LUMIO_LOCAL_TEST=1 è una deroga esclusivamente locale/CI per testare la build production con Mailpit: non deve essere impostata sugli ambienti ospitati.

Credenziali casuali generate localmente; configurazioni .env ignorate da Git. Credenziali admin e migrazioni escluse dal file ambiente web. Nessun token, password, URL email o segreto MFA nei log applicativi. Il logger auth è disabilitato; l'osservabilità operativa dettagliata resta da aggiungere.

## Test e limitazioni

B2.1 prepara inviti, calendario, incarichi per sezione e manifest, senza aprire consultazioni.
L'accettazione richiede account verificato/MFA e assenza di membership admin
nell'organizzazione o iscrizioni in tutta l'edizione. Trigger controllano anche
il percorso inverso e l'accettazione degli inviti admin, con lock coerenti.
Le nuove tabelle hanno RLS forzata, sola lettura amministrativa, nessuna scrittura
diretta app e nessun grant worker/PUBLIC. Capability con search_path fisso
ricontrollano permessi/versione e scrivono audit nella stessa transazione.
Gli helper che leggono opere private non sono eseguibili dal runtime.

`frozen` non significa accesso giuria: non ci sono endpoint fotografici, URL
o letture file nuovi. I candidati sono proiezioni amministrative senza identità degli autori;
i manifest contengono ID privati e non vanno serializzati alla giuria. Il futuro
ingresso HTTP dovrà leggere una sessione realmente valida, verificare MFA,
revoca, conflitti e rilascio a ogni accesso, senza affidarsi agli ID o ai GUC.
Le credenziali runtime restano fidate. Nessuna promessa di cancellare conoscenze
pregresse, firme visive o informazioni già conosciute da ex amministratori.

Le API inviti e calendario B2.1 verificano sessione Better Auth revocabile e
Origin sulle mutazioni; MFA è richiesta per amministrazione e accettazione.
La lettura della propria casella inviti richiede email verificata ma non concede
incarichi. Gli inviti sono in-app, legati all'account e all'edizione, senza token
o link bearer; le 72 ore riguardano soltanto la validità dell'invito pendente.
Nuove sezioni richiedono un nuovo invito. Le proiezioni per i destinatari non
contengono manifest, autori o percorsi. L'accettazione ha audit separato con attore
reale senza assegnare membership. Il vecchio EXECUTE per attivare direttamente
un incarico è revocato. I marker di finalizzazione/conclusione non sono input API.
Le verifiche calendario sono fatti temporali, non un'autorizzazione di accesso:
B2.3 dovrà combinarle con copie pronte, rilascio, incarichi accettati e conflitti.
I test verificano anche richieste in attesa di lock oltre la scadenza, senza
affidarsi al timestamp iniziale della transazione o a pulizie programmate.

E2E per verifica email, reset, revoca, TOTP, codici di recupero monouso, MFA obbligatoria, accesso tenant negato, sessione invalida, CSRF e rate limit. I trace di test possono contenere credenziali sintetiche: non eseguire gli E2E contro dati reali.

MFA non è ancora disattivabile dalla UI; recupero accesso tramite i codici forniti all'enrollment. Nessun flusso di assistenza amministrativa o impersonificazione.

## Pianificato

F3 implementa storage locale privato, originali immutabili, limiti decoder, worker con scope per revisione e anteprime prive di metadati. Restano pianificati storage remoto condiviso, signed URL e viste/export giuria. F2 registra l'accettazione del regolamento e la lettura della privacy versionati; retention, portabilità e cancellazione/anonimizzazione restano da completare prima del pilota con partecipanti reali.

## Inviti e privilegi piattaforma

Le operazioni /api/platform verificano sessione, MFA, ruolo e origine per tutte le mutazioni. Zod limita e valida input, slug e paginazione; vincoli database impediscono duplicati. Il Super Admin può soltanto creare/consultare organizzazioni, invitare, reinviare e cambiarne stato con motivazione. Non esistono impersonificazione, billing o cancellazione definitiva.

L'invito contiene un token casuale di 256 bit, scadenza 72 ore e uso singolo. Solo il suo hash è nella tabella inviti; l'outbox conserva una copia cifrata per permettere il retry asincrono. JOB_PAYLOAD_KEY è distinta dal secret delle sessioni ed è condivisa solo tra web e worker. Non cambiarla finché esistono eventi pendenti senza una procedura di rotazione: i payload precedenti diventerebbero illeggibili.

Il link usa il fragment per non inviare il token nel percorso/query HTTP. La pagina lo conserva temporaneamente in sessionStorage per il passaggio al login, elimina il fragment e rimuove il valore dopo l'accettazione. Un cambio tab dopo la registrazione può richiedere di riaprire l'email originale. Nessun token è restituito nelle API amministrative, nell'audit o nei log.

Il worker verifica ancora validità dell'invito e organizzazione attiva prima dell'invio. SMTP/SES non garantiscono exactly-once: una mail può essere duplicata dopo un crash, mentre membership e accettazione restano idempotenti. Email identità e inviti locali rimangono esclusivamente in Mailpit.

## Configurazione delle competizioni — F1

Le API tenant richiedono sessione verificata, MFA, membership admin e organizzazione attiva. Le mutazioni validano Origin contro APP_URL e input Zod strict; identità e tenant non provengono dal corpo. Errori generici con requestId non espongono dettagli database. RLS e FK composite restano una seconda difesa.

I documenti sono testo semplice, renderizzato con escaping React, senza HTML arbitrario. Nessun upload documento o immagine in F1. La configurazione immagine non sostituisce i controlli reali sul file che verranno sviluppati nella pipeline. Nessun dato identificativo dei fotografi è stato aggiunto.

Versione attesa e lock impediscono salvataggi persi o modifiche durante la pubblicazione. Audit e revisioni sono append-only per il runtime. Il proprietario migrazioni mantiene facoltà di manutenzione: le garanzie non proteggono da un operatore con tali credenziali.

## Partecipanti e protezione delle verifiche — F2

Il partecipante usa una sessione con email verificata, senza obbligo di MFA. Le mutazioni controllano Origin e input strict; personId, email dell'iscrizione, tenant, documenti e timestamp provengono dal server. RLS richiede identità proprietaria e contesto tenant per le iscrizioni. Gli admin leggono solo gli snapshot delle proprie organizzazioni attive, con MFA. Le funzioni del catalogo non espongono bozze, autori delle revisioni o dati personali.

Il runner rifiuta NODE_ENV=production, database remoti o diversi da lumio_test, SMTP diverso da 127.0.0.1:1026, SES, Mailpit manuale e Redis fuori dal DB 15. Il preflight è caricato anche dalle suite di integrazione e dalla configurazione Playwright per bloccare l'avvio diretto con configurazioni errate. Il trasporto email in modalità test rifiuta destinatari diversi da @example.invalid prima di creare una connessione SMTP/SES.

Le verifiche rimangono un'attività operativa locale/CI: non distribuire .env.test.local o gli strumenti di bootstrap privilegiati come configurazione dei servizi di produzione. Le credenziali dei ruoli database restano fidate; i controlli non proteggono da chi modifichi intenzionalmente runner o codice.

La ricevuta di bozza usa destinatario verificato della sessione e riferimenti server; il corpo non contiene anagrafica, password o token di accesso. Il link richiede login come proprietario. Il payload outbox è cifrato; Redis e log conservano solo il riferimento evento. L'email di contatto dell'organizzazione è restituita dal dettaglio dell'edizione pubblicata e mostrata nel riepilogo dell'iscrizione.

## Copertine amministrative

Upload e rimozione richiedono identità verificata, MFA, membership admin, organizzazione attiva e Origin corretto. La lettura del corpo è limitata prima del parsing multipart. Il decoder accetta solo firme JPEG/PNG/WebP, file statici fino a 3 MB / 12 megapixel, con timeout e output WebP limitato a 1 MB. Nessun URL remoto da scaricare, SVG, nome file conservato o metadato EXIF nel derivato.

Le anteprime di bozza usano l'endpoint amministrativo protetto. La lettura pubblica è una capability ristretta alle edizioni pubblicate/attive; un partecipante autenticato mantiene accesso alle copertine dei propri concorsi dopo archiviazione. Risposte private con ETag, Vary Cookie e nosniff; nessuna cache condivisa per dati autorizzati da sessione. Le fotografie delle opere e la loro futura pipeline privata restano fuori da questo incremento.

## Fotografie dei partecipanti — F3 locale

Le API di opere e file richiedono sessione verificata e proprietà dell’iscrizione; per le mutazioni verificano Origin e intervallo temporale con lock condivisi su organizzazione/edizione. Nessuna autorizzazione tramite solo ID opaco. RLS e FK composite proteggono ogni tabella media; nessun permesso file ad admin/giuria in questa fase. Il worker non ottiene SELECT sulle persone: imposta tenant e revisionId per il singolo job. Originali non serviti da directory pubblica; endpoint privati no-store, download attachment/octet-stream per originali e nosniff/CSP restrittiva. Nome originale non conservato, metadati personali non copiati nei log o negli esiti.

Limiti per file/decoder/quota e concorrenza (2 upload per utente, 8 globali, 30/minuto per utente) evitano upload illimitati sulla singola replica. Prima di scalare il limiter deve diventare condiviso. Il controllo di formato non è una scansione antivirus: soltanto i derivati decodificati vengono visualizzati; l’originale resta privato. Il processo server deve poter accedere allo storage condiviso, non al repository pubblico. In produzione `MEDIA_ROOT` assoluto è obbligatorio; volume e backup devono essere cifrati/configurati dall’operatore. Anonimizzazione qui significa derivati privi di EXIF/GPS/ICC e chiavi opache, non rimozione di firme o dati impressi nei pixel. Viste e autorizzazioni della giuria restano future.

## Capability fotografica FIAF

La migrazione 14 consente al worker soltanto l'esecuzione di
`photo_policy_context(text)`: proiezione normativa della revisione pending nel
contesto tenant/revisionId del job, senza accesso diretto a iscrizioni o opere.
Contesto mancante, tenant diverso, altro revisionId o elaborazione terminata
non restituiscono dati. Le credenziali worker restano fidate come per le policy
RLS media esistenti: il contesto GUC è stabilito dal processore del job.
Un chiamante in possesso delle credenziali `lumio_worker` può impostare entrambi
i GUC e selezionare un'altra revisione pending, anche di un altro tenant:
la funzione non autentica l'assegnazione BullMQ e non isola worker compromessi.
Il confine è il processo worker fidato, che ricava tenant/revisione dalla riga
outbox bloccata, non da parametri HTTP. App e PUBLIC non possono eseguire la
funzione; il contesto incoerente o assente non espone dati. Questo limite è
verificato dai test e non va descritto come un'autorizzazione indipendente dai GUC.
Regole per sezione derivate esclusivamente da snapshot immutabili e ID versionati;
policy sconosciute non producono un fallback permissivo nell'elaborazione.
Originali e metadati non vengono trasformati. I limiti tecnici restano invariati.

## Ammissione amministrativa B2.4

Le decisioni sono append-only per i ruoli applicativi. Le capability SQL
verificano organizzazione attiva, appartenenza amministrativa, email verificata
e MFA; le mutazioni HTTP verificano anche sessione, Origin e input strict.
Il contatore dei contenuti e i lock impediscono il riutilizzo di decisioni
obsolete. Soltanto i nuovi congelamenti richiedono ammissioni valide.

Le anteprime amministrative usano un endpoint distinto, privato e senza cache;
non concedono accesso agli originali o alle copie giuria. Le notifiche sono
riservate al proprietario e separate dall'audit. Il worker riceve una proiezione
email minima dal batch outbox, senza accesso diretto alle decisioni, ai profili
o ai nuovi contatori. Tutte le nuove tabelle hanno RLS forzata.

Vedere [WORK-ADMISSION.md](WORK-ADMISSION.md) per idempotenza, limiti SMTP/SES e
comportamento delle revisioni successive.

## B2.4.1 — Miniature e conteggio proprietari

La nuova proiezione e il conteggio verificano il destinatario autenticato e la
proprietà dell'iscrizione sul server. La lettura di un evento precedente non
marca come letto il successivo. La capability delle miniature verifica anche
ultima decisione, revisione corrente, fotografia attiva e chiave preview canonica.
GET e HEAD dell'endpoint proprietario hanno gli stessi controlli e sono no-store;
non espongono storage key o parametri per scaricare originali. Nessun nuovo grant
diretto sullo storico delle decisioni e nessun nuovo privilegio worker o PUBLIC.
