# Anonimato verso la giuria

## B2.3b — area di consultazione

`/jury` offre panoramica delle sezioni accettate, griglia e visualizzatore.
La voce nell'account compare per chi ha ricevuto inviti; non concede permessi.
Inviti pendenti/scaduti/revocati restano nel flusso account esistente.
La discovery richiede la prova MFA per sessione ed esclude incarichi revocati,
senza invito accettato o con conflitti. Le immagini passano solo dalle API B2.3a.

La griglia monta al massimo sei miniature PNG ridotte nel browser (lato maggiore
640 px); richiede comunque il trasferimento delle copie private complete.
Il visualizzatore usa la copia B1 alla sua risoluzione, senza originale, EXIF,
titoli o identità. Zoom e pan sono locali; nessun voto o stato osservata.
I blob URL sono temporanei e revocati allo smontaggio, senza cache persistenti.
Le immagini vengono rimosse quando la pagina diventa nascosta o rileva perdita
di accesso, tramite controlli ogni 15 secondi e al focus. Rete assente e controlli
falliti chiudono la consultazione. Questo non cancella copie già scaricate,
screenshot o memoria trattenuta dal browser. Ogni nuova richiesta è autorizzata
dal server, indipendentemente dai controlli client.

Base server: **B2.3a — rilascio esplicito e consultazione protetta**. Esistono
endpoint per opere anonime e copie private, ora utilizzati dall'area B2.3b.
Non esistono voto o risultati. Solo rilascio, incarichi accettati e validi, sessione con prova MFA e
finestra corrente consentono consultazione. Originali, policy FIAF e dati storici
rimangono invariati.

Le sezioni A/B1/B2.1/B2.2 descrivono i rispettivi incrementi storici. Il comportamento
attuale aggiunge i controlli B2.3a seguenti, senza riscriverne le fondamenta.

## B2.3a — rilascio e consultazione implementati

La revisione finale vincola la prova MFA all'ID/digest del fattore osservato
prima della verifica, in un contesto privato della richiesta, e ricontrolla la
sessione amministrativa dopo l'hash al rilascio. La migrazione 20 corregge le
capability della 19, che rimane invariata. Una rotazione concorrente impedisce
l'attestazione del fattore osservato; una sessione amministrativa scaduta
impedisce la conferma del rilascio.

L'operazione amministrativa `releaseImages` verifica tutte le copie ready del
manifest congelato: presenza, dimensione e SHA-256. Solo dopo ricontrolla sotto
lock autorizzazioni, versione edizione e fingerprint del piano, registra un solo
rilascio append-only in `jury_release_access` e un solo audit. Retry concorrenti
sono idempotenti; nessuna sostituzione, rettifica o sospensione del rilascio è
introdotta. Inviti e incarichi rimangono revocabili. Non cambia il manifest e non
apre il calendario né pubblica risultati. Occorre un calendario configurato e non
concluso/finalizzato; la finestra è un requisito separato di ogni consultazione.

Le nuove API sono:

- GET `/api/jury/editions/[editionId]/sections/[sectionCode]/works`: fino a 50
  opere, cursore `after` opaco, soli codice anonimo e fotografie con posizione e
  asset UUID. Nessun titolo, autore, iscrizione, revisione, hash o percorso.
- GET/HEAD `/api/jury/editions/[editionId]/sections/[sectionCode]/images/[assetId]`:
  solo PNG privato verificato. Nessun redirect, URL pubblico o fallback.

Better Auth deve validare la sessione; email e MFA attiva non bastano. Un hook dei
soli esiti TOTP/backup positivi registra una prova per quella sessione e quel
fattore. Sessioni precedenti e login tramite dispositivo ricordato non ricevono
la prova. Nessun backfill; serve verifica del secondo fattore con i flussi
esistenti. Revoca/scadenza sessione e rimozione/cambio del fattore invalidano la
consultazione. Gli altri controlli amministrativi esistenti restano invariati.

La capability SQL ricontrolla invito accettato, destinatario, sezione, incarico
non revocato, conflitti con partecipazione o amministrazione, tenant, stato,
rilascio e calendario `[inizio,fine)` usando clock DB dopo i lock. Le 72 ore
limitano l'accettazione pendente: non fanno scadere un incarico già accettato.
Incarichi storici senza invito non autorizzano. Proroga e riapertura non riattivano
revoche; conclusione/finalizzazione restano cause di diniego.

Per ogni fotografia il server verifica il file e poi ripete l'autorizzazione.
Il punto di ammissione è quest'ultimo controllo SQL sotto lock, prima della risposta.
Revoca o scadenza prima di quel punto negano la richiesta; una richiesta già
ammessa può completarsi dopo. Non si possono richiamare byte già ricevuti, copie
salvate o screenshot. Ogni richiesta successiva riparte da tutti i controlli.
Le risposte sono private/no-store, senza ETag/304 o cache condivisa; nessun URL
autorizza da solo l'accesso. Firme e watermark visibili non vengono rimossi.

L'integrità è verificata sul descriptor poi usato per lo streaming, senza caricare
il PNG completo in RAM. Come già per B2.2, il volume e gli operatori sono fidati:
una modifica esterna in place dopo l'hash non è resa impossibile dal software.
Applicare ACL, backup e immutabilità operativa; nessuna certificazione FIAF è
implicata dalla consultazione minima. Titoli/sinossi ed EXIF tecnici selezionati
restano un incremento dedicato. La UI di sola consultazione B2.3b è descritta sopra.

## B2.2 implementata — preparazione privata esplicita

L'organizzatore verificato con MFA richiede la preparazione del manifest già
congelato tramite «Prepara copie private». Congelamento e calendario non avviano
rendering automaticamente. La capability SQL verifica tenant, edizione pubblicata,
versione e manifest; crea un task per revisione/ricetta senza duplicati. I task
falliti si riprovano con un comando separato e audit, senza toccare copie pronte.
La UI mostra copie richieste, pronte, in elaborazione, in attesa e fallite.

Il worker ottiene dalla capability solo il contesto della revisione presente nel
manifest, non dal puntatore corrente della fotografia. Legge l'originale con limite
di allocazione di 25 MiB e verifica lunghezza e SHA-256 prima di chiamare B1.
Formato, orientamento, profondità e rimozione metadati restano quelli di B1:
PNG sRGB alla risoluzione originale, senza EXIF/GPS/IPTC/XMP/ICC sorgente.
Non viene rivalutata o modificata la policy FIAF dello snapshot già validato.

Le copie usano `<tenant opaco>/jury/<asset UUID>` fuori da directory pubbliche.
L'UUID asset è distinto dalla revisione e dal codice dell'opera. La nuova API
amministrativa restituisce solo esito/conteggi: nessun file, URL, chiave, autore
o contesto originale. `readMedia` non accetta il namespace `jury`.

Scrittura su partial privato, sync del contenuto e hard link atomico senza
sostituzione: niente file finale parziale. I retry verificano lunghezza e hash
del file completo già presente. Fallimenti ordinari puliscono il partial; dopo
un kill può rimanere un partial privato, rimosso al successivo tentativo nella
stessa directory quando ha oltre dieci minuti. Nessun garbage collector elimina
originali, anteprime o copie completate. File pronti e riferimenti congelati non
sono sovrascritti dal runtime.

`jury_image` è anche l'outbox persistente della coda dedicata: Redis non è la fonte
dello stato. Claim con token, lease di due minuti e massimo cinque tentativi;
la scadenza di un claim permette recupero dopo crash e invalida il vecchio token.
Ogni retry amministrativo incrementa la generazione, senza riattivare vecchi job.
Un indice parziale e un lock SQL limitano a uno i claim in elaborazione anche con
più processi worker. B1 gira in un figlio senza credenziali DB/Redis, deadline di
30 secondi (kill dal genitore a 35), guardia RSS campionata a 768 MiB. Questa è
una protezione operativa, non un limite di memoria imposto dal sistema operativo.
La risposta IPC è accettata dopo la chiusura e la pulizia dell'albero del figlio;
il controllo globale riguarda i claim validi, non garantisce un tetto fisico in
caso di sospensioni/partizioni oltre il lease. Vedere SECURITY.md per i limiti.

«Preparazione completata» significa che ogni riferimento richiesto ha un task
ready con integrità verificata alla scrittura. Non è un rilascio né una prova
perpetua di disponibilità del volume: B2.3 dovrà ricontrollare file e integrità
prima del rilascio e applicare autorizzazione ad ogni richiesta fotografica.
Rilascio esplicito, finestra, assegnazione accettata/MFA, revoche e conclusione
restano controlli distinti; nessun endpoint giurato viene introdotto in B2.2.

## Implementato e riutilizzato

`Entry.anonymousCode` è già un UUID casuale univoco generato dal server, distinto
dall'ID interno dell'opera. L'opera appartiene a una sola iscrizione/edizione:
il codice resta stabile per quell'opera, anche con più revisioni fotografiche.
Non si aggiunge un secondo generatore né si rigenerano codici delle opere esistenti;
il codice non deriva da email o identità. Gli input non ammettono `anonymousCode` e il
ruolo applicativo non ha UPDATE su quella colonna. I test verificano generazione,
unicità fra opere, stabilità nei retry, modifiche e sostituzioni fotografiche.

Il contratto in `apps/web/src/lib/anonymous-work.ts` contiene soltanto `code` e
`photos: [{ position }]`. Non include nome, email, ID interni, titolo, didascalia,
hash, date, contatori di revisione, storage key o URL. Oggetti e array sono
readonly e congelati dalla validazione, compresi gli elementi annidati; proprietà
extra e posizioni ambigue sono rifiutate. Il limite di 100 posizioni segue il
modello tecnico attuale, senza introdurre un nuovo limite FIAF.

`server/jury/project-work.ts` costruisce nuovi oggetti usando una lista esplicita
di campi. Non serializza record Prisma, non legge il database e non accede ai file.
Questa funzione minimizza dati: **non autorizza un giurato, non seleziona opere
ammissibili e non congela un rilascio**. Può descrivere un'opera senza foto; questo
non la rende valutabile. Mantiene l'ordine ricevuto senza riordinare portfolio.
Prima di collegarla a un endpoint occorre implementare le fasi B/C.

Gli endpoint attuali continuano a servire soltanto il proprietario dell'iscrizione.
Le loro risposte, contenenti ID e dati operativi, non sono contratti giuria. Non
espongono il codice anonimo al partecipante. Le viste amministrative con dati
personali restano protette e non verranno riutilizzate per valutare fotografie.

La pipeline esistente ricodifica l'anteprima WebP senza conservare metadati; i test
ora costruiscono un originale con EXIF/autore, GPS, IPTC, XMP e ICC, verificano che
siano presenti nella fixture e assenti nel derivato. I byte originali restano
identici. Non sono state modificate elaborazione, storage o revisioni esistenti.

## Decisioni confermate

- Codice stabile per opera; nessuna rotazione o esposizione automatica dell'autore.
- Per le fasi future: disponibilità solo dopo scadenza e rilascio esplicito che
  congeli le revisioni. La scadenza da sola non rende disponibili tutte le bozze.
- Gestione dei partecipanti e ruolo giurato incompatibili nella stessa edizione.
  Il controllo dovrà usare i permessi effettivi, non soltanto il nome del ruolo.
- Nessun originale ai giurati. File distribuiti solo tramite futuri endpoint
  autorizzati; conoscere un codice non sarà sufficiente per ottenere accesso.
- Nessuna nuova colonna, tabella, migrazione, dipendenza o variabile in Fase A.
- Per le fasi future: dopo la pubblicazione dei risultati diventano pubblici per
  tutti soltanto i nomi dei vincitori autorizzati. La pubblicazione non concede
  alla giuria accesso alla corrispondenza completa autore-opera o alle identità
  degli altri partecipanti.
- La visibilità delle premiazioni è controllata dall'organizzatore con due stati:
  **nascosti** e **pubblici**. La chiusura delle valutazioni o la scadenza non
  determina automaticamente il passaggio a pubblici. La pubblicazione richiederà
  autorizzazione organizzativa e verifica dei vincitori autorizzati.

Le regole di distribuzione e rilascio consultabile sono ancora progettuali;
B2.1 implementa inviti accettati, calendario e congelamento amministrativo. Anche
risultati, vincitori autorizzati e visibilità delle premiazioni restano futuri:
questa fase non aggiunge campi, stati, API o comandi per pubblicarli.

## Rischi e fasi successive

### Piano aggiornato: inviti per edizione e validità temporale

Requisiti concordati il 19 novembre 2026. B2.1 implementa ora inviti, accettazione,
revoche e calendario operativo. Preparazione delle copie, rilascio consultabile,
controlli sulle richieste fotografiche e voto restano in B2.2/B2.3 e incrementi
successivi. Nessun accesso alle opere è attualmente concesso alla giuria.

- Ogni nuova edizione nasce senza incarichi, inviti accettati o permessi ereditati,
  anche quando riusa un concorso o un account di un'edizione precedente.
- Un invito riguarda una sola edizione e un elenco esatto di sezioni, da accettare
  insieme. Ogni sezione conserva un'autorizzazione distinta. L'aggiunta di sezioni
  richiede un nuovo invito: non estende silenziosamente un'accettazione precedente.
- Invito pendente, account esistente e semplice proposta amministrativa non danno
  accesso. L'accettazione deve essere autenticata e ricontrollare destinatario,
  validità/revoca, email verificata, MFA e incompatibilità nell'intera edizione.
  I conflitti vanno rivalutati anche nelle successive operazioni sensibili.
  Nessuna membership o privilegio permanente sull'organizzazione viene concesso.
- Un calendario operativo separato dagli snapshot pubblicati conserva inizio,
  fine e fuso IANA esplicito, con istanti UTC corrispondenti e versione. La singola
  data storica juryAt non diventa automaticamente una finestra. Le configurazioni
  storiche rimangono leggibili; senza calendario completo non si attiva la giuria.
- L'inizio non precede la chiusura iscrizioni; l'orario da solo non rende pronte
  le opere. Servono selezione congelata, copie anonime pronte e rilascio esplicito.
- Il giurato consulta le opere soltanto durante la finestra di voto: inizio
  incluso, fine esclusa. Alla fine non può più consultare le opere o votare;
  conclusione dell'edizione, revoca e sospensione restano ulteriori cause di diniego.
- Modifiche del calendario richiedono organizzatore autorizzato, MFA, controllo
  versione e audit before/after. Dopo la chiusura temporale, modificare le date
  non basta: occorre una riapertura esplicita, tracciata e protetta dai lock.
- Una riapertura nella stessa edizione può riutilizzare accettazioni ancora
  valide, ma non incarichi revocati; ricontrolla tutti i conflitti e requisiti.
  Non riattiva altre edizioni né cambia le revisioni fotografiche congelate.
- Dopo la finalizzazione definitiva dei risultati non sono consentite riaperture
  ordinarie. Finalizzazione, conclusione operativa e pubblicazione dei risultati
  sono concetti distinti; pubblicare resta una scelta esplicita dell'organizzatore.
- Audit e storico rimangono conservati senza autorizzazioni operative perpetue.
  Nessun blocco del voto o degli accessi dipende da un job di pulizia: le future
  operazioni server/database devono verificare il tempo autorevole corrente dopo
  i lock, non il timestamp del browser o l'inizio di una transazione in attesa.

| Incremento                 | Adeguamento previsto                                                                                                                                             | Criteri di verifica                                                                                                                                                                                                     |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B2.1                       | Separare invito/proposta da incarichi accettati; introdurre calendario operativo versionato, variazioni e riapertura esplicita. Conservare selezione e manifest. | Nuova edizione senza eredità; inviti di altra edizione/sezione non utilizzabili; accettazione/revoca e conflitti concorrenti; date/fuso/versioni/audit; modifica ordinaria incapace di riaprire una finestra terminata. |
| B2.2                       | Preparare privatamente le copie B1 delle revisioni congelate con ricetta, stato e retry.                                                                         | Nessun accesso per calendario aperto ma copie mancanti, preparazione fallita o rilascio assente; nessuna modifica a originali/snapshot.                                                                                 |
| B2.3                       | Distribuire proiezioni e immagini con sessione/MFA, incarico accettato, sezione, rilascio, finestra e stato operativo verificati a ogni richiesta.               | Diniego prima/dopo finestra, per revoca/sessione scaduta, tenant/sezione diversi o conclusione; nuova edizione e riapertura incapaci di ripristinare vecchi permessi revocati.                                          |
| Incremento voto successivo | Implementare voti usando questi confini, senza aggiungerli in B2.                                                                                                | Scritture concorrenti o ritardate fuori finestra negate, modifiche calendario serializzate con scritture, nessuna riapertura ordinaria dopo finalizzazione.                                                             |

L'implementazione del voto, dei risultati e della finalizzazione resta successiva.
Solo le parti B2.1 sono operative: API amministrative e inviti account. Nessun
endpoint fotografico, scrittura voto o finalizzazione dei risultati è introdotto.

#### UX del calendario B2.1 — implementata insieme ai campi

Nella creazione e modifica del calendario operativo dell'edizione, accanto ai
campi di inizio e fine votazioni, mostrare sempre un riquadro informativo. Non
usare un tooltip o un contenuto inizialmente chiuso. Il testo concordato è:

**Cosa succede alla fine delle votazioni?**

> La data di fine votazioni determina la chiusura automatica della fase di giudizio di questa edizione.
>
> Dopo questa scadenza, i giurati non potranno più accedere alle opere riservate alla giuria, inserire nuovi voti o modificare quelli già espressi.
>
> Se necessario, potrai prorogare il periodo di votazione. Ogni modifica sarà registrata.
>
> La chiusura delle votazioni non pubblica automaticamente i risultati: sarai tu a decidere quando renderli pubblici.

- Mostrare vicino ai due campi il fuso IANA scelto e una dicitura esplicita, per
  esempio «Fuso orario delle votazioni: Europe/Rome». Il fuso non va dedotto
  silenziosamente dal browser; i cambi di ora legale vanno gestiti senza ambiguità.
- Indicare «Inizio e fine votazioni sono obbligatori prima di aprire la fase di
  giudizio». La UI non sostituisce la validazione server o i controlli del rilascio.
- Quando cambia la fine, mostrare prima del salvataggio data precedente e nuova
  con fuso e conseguenze: anticiparla riduce il periodo di accesso/voto;
  posticiparla, mentre la finestra è aperta, estende il periodo per i soli giurati
  ancora autorizzati. Le modifiche locali non devono sembrare già salvate.
- Se la finestra è già terminata, spiegare che serve una riapertura esplicita e
  tracciata: cambiare il campo non ripristina da solo alcun accesso. Le revoche
  restano valide e i requisiti vengono ricontrollati; dopo finalizzazione
  definitiva non è ammessa una riapertura ordinaria.
- Distinguere con testo esplicito chiusura delle votazioni, conclusione operativa
  dell'edizione e pubblicazione dei risultati. La fine delle votazioni non archivia
  automaticamente né l'edizione né il concorso permanente e non pubblica risultati.
- Collocazione implementata: «Calendario e inviti giuria» nella scheda edizione,
  dopo il primo salvataggio della bozza. Il modulo delle regole conserva juryAt
  e spiega la distinzione; non modifica gli snapshot per salvare il calendario.

Criteri di accettazione UX: testo sempre visibile in creazione e modifica, fuso
esplicito, associazione accessibile ai campi, tastiera e layout a 320/390 px;
test di anticipo, proroga, riapertura distinta, errore/conflitto di salvataggio
senza falsa conferma e assenza di pubblicazione/archiviazione automatica.
Una nota di stato separata chiarisce che consultazione opere e motore voto non
sono ancora disponibili, senza cambiare il testo concordato.

### B2.1 implementato: preparazione amministrativa, senza accesso giuria

`server/jury/preparation.ts` conserva revoca incarichi, candidati e congelamento.
`server/jury/administration.ts` aggiunge inviti e calendario. Le API amministrative
`/api/v1/organizations/[organizationId]/jury/[editionId]` e le API inviti
`/api/jury/invitations` verificano sessione revocabile e Origin sulle mutazioni;
MFA è obbligatoria per amministrare e accettare. Il destinatario verificato può
vedere i propri inviti prima dell'enrollment, senza incarichi o letture opere.
Queste API non espongono candidati, manifest o file. Un actor/GUC non autentica
da solo una richiesta: i route handler leggono la sessione Better Auth.

La migrazione 15 aggiunge `jury_assignment`, `jury_release`, `jury_release_work`
e `jury_release_photo`, con FK composite, RLS forzata e letture solo per admin
del tenant con email verificata/MFA. App non ha scritture dirette; worker e
PUBLIC non ottengono nuovi privilegi. Le capability SECURITY DEFINER hanno
search_path fissato e controllano nuovamente identità, membership, organizzazione
attiva, stato pubblicato e versione. Audit e modifiche avvengono insieme.

La migrazione 16 aggiunge `jury_invitation`, `jury_invitation_event` e
`jury_calendar`. Revoca l'EXECUTE runtime di `jury_assign_section`: non esiste
più attivazione diretta. Gli incarichi nuovi vengono inseriti solo nella
transazione di accettazione e hanno FK composita all'invito, destinatario ed
edizione. Eventuali vecchi incarichi senza invito restano storico, non sono
accettati implicitamente e vanno revocati prima di sostituirli con un invito.

Gli inviti sono notificati nell'account Lumio, non tramite email. Richiedono un
account già esistente, scadono dopo 72 ore se pendenti e conservano un elenco
immutabile di sezioni; dopo accettazione la scadenza dell'invito non revoca gli
incarichi, che restano comunque limitati da edizione, revoche e futura finestra
operativa. L'accettazione è registrata nel journal append-only con il vero
attore, senza simulare una membership amministrativa. Inviti e journal hanno
RLS amministrativa; il destinatario usa soltanto una proiezione SQL minima.

Il calendario può essere configurato sulle bozze già salvate e sulle edizioni
pubblicate. Nessuna data è ricavata da juryAt. Salvataggio e riapertura verificano
versioni, fuso IANA e chiusura iscrizioni dopo lock org→edizione. La riapertura
richiede una finestra precedente terminata e una nuova fine futura; non tocca
inviti, revoche o manifest. concludedAt/finalizedAt sono blocchi riservati ai
futuri flussi di conclusione/finalizzazione: nessuna API ordinaria può scriverli.
`jury_calendar_current` è un fatto temporale riservato al proprietario SQL, non
una capability di accesso; non verifica copie/rilascio e non concede autorizzazioni.

- L'accettazione richiede email verificata e MFA abilitata del giurato. Non è un
  nuovo ruolo globale su User e non implica membership amministrativa.
- Qualunque iscrizione, anche incompleta, rende incompatibile il ruolo giurato
  nell'intera edizione. Una partecipazione in un'altra edizione è distinta.
- Le membership attuali concedono accesso amministrativo all'intera organizzazione:
  un suo admin non può essere giurato di nessuna sua edizione. Il Super Admin non
  ottiene permessi tenant impliciti. I controlli contrari bloccano anche nuove
  membership (inclusa accettazione inviti) e iscrizioni di giurati già assegnati.
  Lock organizzazione → edizione serializzano le operazioni concorrenti.
- Revoca esplicita con versione attesa; nessun ripristino silenzioso. Una nuova
  assegnazione dopo revoca riceve un altro ID e deve superare tutti i controlli.
- Dopo la scadenza vengono proposte soltanto opere attive con numero di foto
  entro i limiti dello snapshot e tutte le revisioni correnti in stato ready.
  Una revisione mancante, pending, rejected o failed esclude l'intera opera.
  Questo non equivale a invio definitivo, pagamento o ammissione FIAF.
- L'organizzatore invia gli ID/versioni delle opere e le revisioni/posizioni
  esattamente mostrate. Il server ricalcola la selezione; proprietà aggiuntive,
  codici anonimi imposti, revisioni arbitrarie o liste obsolete sono rifiutati.
- Un solo manifest immutabile per edizione in questo incremento: niente aggiunte,
  sostituzioni, reset o nuovo congelamento. Il codice anonimo arriva dal database.
  I riferimenti congelati non seguono `Photo.currentRevision`. Non sono riscritti
  iscrizioni, revisioni edizioni, regole FIAF, originali o anteprime.
- `state = frozen` è l'unico stato permesso: significa selezione preparata,
  **non opere rilasciate alla giuria**. Nessuna generazione, lettura file, coda o
  URL giuria. Anche il giurato assegnato non legge manifest, autori o originali.

Il manifest conserva riferimenti interni necessari a FK e futura elaborazione;
non è un DTO anonimo e non deve mai essere serializzato verso il giurato.
I servizi di preparazione restituiscono dati amministrativi minimizzati senza
identità degli autori, titoli, storage key o hash. Nessuna sessione viene
autorizzata alla consultazione delle opere in B2.1: quei test HTTP appartengono
a B2.3. Le API inviti sono invece verificate con sessioni reali, MFA, errori di
salvataggio, origine e scadenza sessione.

Limiti: nessun invio email degli inviti giuria, UI di selezione delle opere,
rettifica del manifest o gestione
di ex amministratori che abbiano già conosciuto identità. Revocare permessi non
cancella conoscenze pregresse. I conflitti sono verificati sull'account collegato
alla persona; non identificano automaticamente lo stesso individuo che usi più
account. La preparazione richiede un'organizzazione attiva e un'edizione pubblicata;
le edizioni archiviate non sono modificabili attraverso questi servizi.
Le credenziali backend/migrator restano fidate,
come nel modello RLS esistente; gli operatori possono effettuare manutenzione.
La disponibilità effettiva dei file e l'integrità verranno verificate in B2.2,
prima di qualunque futuro accesso. Account disabilitati/MFA rimossa e sessioni
revocate dovranno essere rivalutati a ogni richiesta in B2.3.

Prossime dipendenze: B2.2 prepara privatamente copie B1 delle sole revisioni
congelate, con stato/ricetta e retry; B2.3 abilita la consultazione solo dopo
rilascio esplicito di copie pronte e nuova verifica dei conflitti/assegnazioni.
Le regole di risultati e premiazioni rimangono future. Tutto B2.1 funziona sui
servizi locali esistenti, senza nuovi servizi o costi infrastrutturali aggiuntivi.

### B1 implementato: generatore isolato

`@lumio/media/jury-image` espone `createJuryImage(bytes)` e la ricetta
`jury-png-srgb-v1`. Non viene invocato da API, storage o worker e non consulta il
database. Restituisce soltanto PNG, dimensioni orientate, profondità e ricetta:
nessun nome, identificativo, percorso o metadato originale. Il chiamante futuro
dovrà autorizzare una revisione validata e congelata e verificarne l'integrità.
Il generatore non valuta la conformità FIAF e non concede accesso alla giuria.

- JPEG, PNG e TIFF a pagina singola; invariati i tetti di 25 MiB in ingresso,
  40 milioni di pixel e timeout di elaborazione di 8 secondi.
- Nessun ridimensionamento: applicazione dell'orientamento ai pixel, conversione
  uniforme a sRGB e PNG full-colour senza compressione distruttiva aggiuntiva.
  La conversione colore può modificare colori fuori gamut: non si promette
  uguaglianza dei pixel per profili diversi da sRGB.
  RGB senza ICC viene interpretato come sRGB, anche a 16 bit: non viene applicata
  una trasformazione ICC che lo interpreti erroneamente come P3. Per CMYK senza
  ICC viene usato il profilo predefinito del codec; senza un profilo sorgente
  non è possibile garantire la corrispondenza con l'intenzione dell'autore.
- Input interi a 8 o 16 bit; output rispettivamente a 8 o 16 bit. Nessuna
  riduzione silenziosa dei TIFF floating-point. Input multipagina, gain map HDR,
  spazi/profondità non supportati e avvisi del decoder sono rifiutati con codici
  d'errore fissi, senza esporre dettagli del file. Non è un convertitore HDR.
- EXIF (incluso GPS), IPTC, XMP e profilo ICC sorgente non sono copiati. Il
  profilo viene usato per la conversione, non allegato all'output. Nessuna
  estrazione di EXIF tecnici o testo libero. Gli originali restano identici.
- L'output PNG può superare 25 MiB: quel limite riguarda gli upload originali.
  Non sono stati introdotti nuovi limiti o aumentati quelli del decoder.

Misure locali del 17 novembre 2026, Node 24.22.0, Sharp 0.35.5/libvips 8.18.7,
un processo nuovo per scenario. Riproduzione:
`node --import tsx packages/media/src/jury-image.benchmark.ts <scenario>`.

| Scenario sintetico                        | Dimensioni / bit | Tempo rendering | PNG byte    | Picco processo KiB |
| ----------------------------------------- | ---------------- | --------------- | ----------- | ------------------ |
| `8`, tinta uniforme                       | 2500×1667 / 8    | 9 ms            | 61.491      | 113.548            |
| `16`, tinta uniforme                      | 2500×1667 / 16   | 15 ms           | 116.457     | 122.160            |
| `40mp`, tinta uniforme                    | 8000×5000 / 8    | 29 ms           | 547.708     | 154.916            |
| `40mp16`, tinta uniforme                  | 8000×5000 / 16   | 81 ms           | 1.071.738   | 239.368            |
| `noise`, JPEG rumoroso di 17.778.437 byte | 8000×5000 / 8    | 1572 ms         | 117.364.844 | 455.340            |

Il picco RSS include runtime, memoria nativa e generazione della fixture; il
tempo misura soltanto il rendering. Non sono benchmark di produzione, limiti
garantiti o prove di concorrenza. Prima dell'integrazione occorrono budget per
memoria, spazio e concorrenza, prove su fotografie reali e gestione dei timeout.
Non è stata modificata la concorrenza del worker né la sua pipeline esistente.

Le future copie saranno preparate asincronamente e salvate privatamente prima
del rilascio. Persistenza della ricetta, associazione alla revisione, retry,
autorizzazione, revoca e distribuzione restano da progettare e approvare.
Un cambiamento semantico della ricetta richiederà un nuovo identificativo;
anche gli aggiornamenti del codec richiederanno test di regressione.

Il collegamento autore-opera resta nel database privato; i codici opachi non
sostituiscono autorizzazioni o isolamento. Firme nei pixel, contenuto riconoscibile
o conoscenze pregresse possono identificare un autore. Il codice stabile consente
di riconoscere la stessa opera fra sessioni, senza concedere accesso all'identità.
Quando saranno pubblicati i vincitori autorizzati, i loro nomi saranno visibili
anche ai giurati come a qualsiasi visitatore. L'anonimato delle opere premiate
potrà quindi cessare intenzionalmente, senza rivelare la mappatura degli altri
autori. Questo limite va mantenuto distinto dallo svelamento completo alla giuria.

Fase B: copie dedicate e endpoint protetti con identificativi di asset opachi,
senza ID interni o percorsi privati. Negare sempre gli originali e verificare
revoche, ID arbitrari, tenant/edizione e metadati anche sulle risposte effettive.
Le anteprime attuali, limitate a 1.600 px, non bastano come unica copia FIAF:
§1.3 p.6 richiede risoluzione inviata, titolo/sinossi e soli EXIF tecnici su richiesta.
Occorrono copie dedicate e whitelist tecnica, senza trasferire EXIF grezzi o campi
come artista, GPS e numeri seriali. B1 prepara il solo generatore PNG descritto
sopra; integrazione e costi in produzione richiedono ulteriori verifiche nella
fase B. Nessuna riscrittura di originali o anteprime esistenti.

Le assegnazioni per sezione e il manifest sono ora preparati in B2.1. Il rilascio
consultabile resta successivo e dovrà usare autorizzazioni applicative e RLS,
senza concedere accesso automatico alle fotografie. Nessuna identità dell'autore nei
contratti giuria: la ricongiunzione resta un'operazione amministrativa distinta,
autorizzata e da progettare, senza svelamento automatico a fine valutazione.

Titoli, anno di prima ammissione e sinossi richiedono un trattamento dedicato per
impedire testo identificativo e preservare i requisiti FIAF; il contratto minimo
di Fase A li omette, non rappresenta ancora una scheda di valutazione FIAF completa.
Non si può ricavare una protezione affidabile cancellando solo parole da un titolo.

Voto, punteggi, risultati, classifiche e interfaccia completa restano esclusi.
Fonte FIAF: [regolamento definitivo 2027, §1.3 p.6](https://fiaf.net/wp-content/uploads/2026/09/REGOLAMENTO-CONCORSI-REVISIONE-2027_CN-23-09-26.pdf).

## B2.4 — Ammissione prima dei nuovi congelamenti

I nuovi manifest includono soltanto opere tecnicamente complete e ammesse nella
versione dei contenuti esaminata. Il controllo è atomico nel database. I manifest
già congelati rimangono invariati e non ricevono ammissioni retroattive.
Le opere non selezionate restano esaminabili, senza poter essere aggiunte a un
manifest già chiuso. Preparazione, rilascio, calendario e accesso giuria mantengono
i controlli B2.1–B2.3b. Titoli e anteprime della revisione amministrativa non
entrano nella proiezione anonima. Vedere [WORK-ADMISSION.md](WORK-ADMISSION.md).
