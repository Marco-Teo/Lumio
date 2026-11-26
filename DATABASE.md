# Database

## Migrazione 21 — scoperta delle sezioni giuria

`202611250021_jury_discovery` aggiunge solo `jury_assignments(text)`, SECURITY
DEFINER del migrator, search_path fisso, EXECUTE app, non PUBLIC né worker.
Nessuna tabella, colonna, modifica dati o nuovo grant di lettura sulle tabelle.
La funzione controlla sessione/prova MFA, invito accettato, incarico, conflitti,
organizzazione e stato edizione. Metadata minimi restano disponibili fuori
finestra per spiegare attesa/chiusura; lo stato disponibile passa anche dal gate
B2.3a. Nessuna identità dei partecipanti o nuova autorizzazione alle immagini.

## Migrazione 20 — correzioni di sicurezza B2.3a

`202611190020_jury_access_hardening` preserva la migrazione 19 e non introduce
tabelle, colonne o riscritture di dati. Revoca all'app l'EXECUTE delle vecchie
capability `jury_record_session_mfa(text,text)` e `jury_release_confirm`.
La nuova attestazione richiede ID/digest del fattore osservato dall'hook prima
della verifica: un fattore sostituito non viene attestato per errore.
`jury_release_confirm_authenticated` verifica sotto lock la stessa sessione
amministrativa dopo gli hash, prima di confermare il rilascio con la capability
privata. RLS, audit e schema restano quelli della 19. Funzioni nuove solo app,
SECURITY DEFINER del migrator, search_path fisso, niente grant PUBLIC/worker.

Le descrizioni della 19 sottostanti riguardano la base: in esercizio serve anche
la 20, che sostituisce i due ingressi SQL meno restrittivi.

## Migrazione 19 — rilascio e accesso B2.3a

`202611190019_jury_access` aggiunge due tabelle con RLS forzata, nessuna scrittura
diretta app e nessun privilegio worker/PUBLIC. `jury_release_access` conserva
manifest, tenant/edizione, versione 1 immutabile, fingerprint, conteggio, attore e
istante del rilascio, con FK composita. L'app può leggerla solo come admin tenant.
`jury_session_mfa` non è leggibile direttamente dall'app: collega sessione e
fattore con FK cascade, digest della versione cifrata del fattore, metodo e data.
Nessun segreto in chiaro, nome o email è copiato nella prova.

Capability app: `jury_record_session_mfa`, `jury_release_plan`,
`jury_release_confirm`, `jury_works`, `jury_image_context`. Helper privati non
eseguibili dal runtime: `jury_release_images` e `jury_access_lock`. Tutte sono
SECURITY DEFINER, migrator proprietario, search_path fisso ed EXECUTE non pubblico.
Le credenziali backend restano fidate: l'hook autentica l'esito MFA e il servizio
verifica il filesystem; PostgreSQL non può attestare da solo un TOTP o un file.

Le letture serializzano con revoca/calendario su organizzazione→edizione e con
modifiche dell'identità/sessione su user→session. Il tempo è verificato dopo i
lock. I download non tengono transazioni aperte durante hash o streaming: fanno
due controlli distinti. Nessun cambiamento alle tabelle/revisioni storiche, nessun
backfill, nuova policy giurati sulle tabelle contenenti identità o grant worker.

## Migrazione 18 — copie private giuria B2.2

`202611190018_jury_images` aggiunge `jury_image` e una chiave composita univoca
su `jury_release_photo` per la FK tenant/manifest/revisione. Nessun backfill o
modifica di manifest, snapshot e revisioni esistenti. Identità asset e ricetta,
unicità per manifest/revisione/ricetta, stato, generazione retry, tentativi,
lease/token e metadati tecnici del derivato sono persistenti. Un indice parziale
impedisce più claim processing contemporanei, anche fra worker diversi.

RLS forzata: app ha SELECT solo come admin MFA del tenant, nessuna scrittura;
worker non ha accesso diretto alla tabella né nuovi SELECT sui manifest o sui
dati personali. `jury_prepare_images` è eseguibile solo dall'app, verifica
autorizzazione/versione e registra audit atomico. `jury_image_jobs`,
`jury_image_claim` e `jury_image_finish` sono riservate al worker. Tutte sono
SECURITY DEFINER del migrator, search_path fisso e senza EXECUTE pubblico.

Un claim vive due minuti. La ripresa invalida i token scaduti; una conferma
tardiva non può promuovere ready. Cinque tentativi per generazione, backoff
persistente; un retry amministrativo crea una nuova generazione senza toccare
le copie ready. File e hash sono verificati dal worker fidato, non da PostgreSQL.
Le capability non sono autorizzazioni per la consultazione giurati.

## Persistenza FIAF 2027

`regulatoryProfile: { id }` e `regulatorySections: { profileId, sections }` sono
campi facoltativi della configurazione JSON versionata, non colonne aggiunte
alle tabelle operative. Il server valida ID, riferimenti e vocabolario; il DB
mantiene RLS, FK composite, versioni e trigger di immutabilità esistenti.
Non duplica il catalogo normativo in SQL. Le iscrizioni conservano il profilo e
la mappatura nel proprio snapshot indipendente. I nuovi controlli di pubblicazione
non aggiornano revisioni o snapshot e non richiedono migrazioni. Una bozza storica
può ora richiedere correzioni prima della pubblicazione; la lettura resta invariata.

## Implementato

PostgreSQL **18.6** locale/CI e Prisma **7.10.1**. Tabelle auth: user, session, account, verification, twoFactor. Tabelle foundation: person, organization, organization_membership, platform_role, audit_event.

User e Person sono distinti: userId della persona è opzionale e univoco; un trigger crea la persona dell'account nuovo nella stessa transazione. Da F2, Person conserva il profilo e Registration l'iscrizione a una specifica revisione di edizione. B2.1 modella incarichi giuria per sezione, senza accessi fotografici.

Organization ha nome, slug univoco, contatto e stato active/suspended. Le membership foundation hanno ruolo admin; non esiste un ruolo fisso su User. PlatformRole è distinto, limitato a super_admin e non assegnabile dal runtime.

AuditEvent collega attore, membership e organizzazione. Una FK composita impedisce riferimenti a membership di altri tenant. Il runtime può aggiungere eventi validi, ma non modificarli o cancellarli. Non è ancora implementato un catalogo completo di eventi business.

## Migrazioni e ruoli

- lumio_migrator: proprietario dello schema e delle tabelle, usato soltanto dai comandi operativi.
- lumio_app: runtime senza superuser, BYPASSRLS, proprietà delle tabelle o facoltà di assegnare privilegi piattaforma. Il provisioning organizzativo passa da policy specifiche per Super Admin autenticati con MFA.
- ADMIN_DATABASE_URL: solo per bootstrap locale e test con database temporanei.

pnpm db:provision crea i ruoli e assegna lo schema al migrator; richiede privilegi amministrativi. pnpm db:migrate applica diciassette migrazioni: quattro foundation/provisioning, due F1, due F2, una per le copertine, una per i concorsi in scadenza, due per opere/fotografie e relativi vincoli, una per i titoli fotografici, una per il contesto FIAF e tre per le fondamenta giuria, inviti, calendario e correzione della revoca. Le policy e i vincoli SQL aggiuntivi sono mantenuti esplicitamente nelle migrazioni, non da db push.

Il seed è ripetibile, vietato in NODE_ENV=production e privo di password demo. Il test di migrazione prova l'intera sequenza da database vuoto e rimuove solo il database temporaneo generato dal test.

## Pianificato

Asset dedicati alla giuria, rilascio consultabile, pagamenti e valutazioni. Entry, Photo e PhotoRevision sono già implementati in F3; B2.1 aggiunge incarichi e manifest senza accessi giuria. Backup e restore gestiti saranno verificati prima del pilota remoto.

## Aggiunte F0.3

OrganizationInvitation conserva email normalizzata, hash token, stato pending/accepted/revoked e scadenza. L'indice parziale consente un solo invito pending per organizzazione/email. OutboxEvent ha stati pending/queued/completed/failed/cancelled e vincoli compositi verso l'invito dello stesso tenant. PlatformAudit registra separatamente le operazioni Lumio, inclusi il grant CLI e accettazioni che non hanno ancora una membership.

lumio_worker è un terzo ruolo runtime senza BYPASSRLS: può leggere e aggiornare l'outbox e leggere soltanto organizzazione/invito nel contesto del job. Non può leggere user/account/session/platform_role né creare organizzazioni. Nessuna credenziale migrator viene usata dal worker.

is_platform_admin è una funzione SECURITY DEFINER con search_path fissato, senza EXECUTE pubblico, che verifica ruolo, email verificata e MFA dall'utente corrente. Le policy piattaforma sono separate da quelle tenant. accept_organization_invitation è una capability stretta: verifica destinatario/scadenza/stato, blocca organizzazione e invito, crea al massimo una membership, marca il token usato e registra audit nella stessa transazione. Il runtime non ottiene INSERT diretto sulle membership.

Le connessioni Prisma e il database locale usano timezone UTC. Il contesto transazionale resta una responsabilità del backend fidato e non protegge da un operatore che possieda le credenziali runtime e possa eseguire SQL arbitrario.

## Aggiunte F1

Contest, Edition, Section ed EditionRevision hanno organizationId e RLS forzata. FK composite impediscono genitori di altri tenant. Slug del concorso unico nell'organizzazione; slug dell'edizione nel concorso; codice sezione nell'edizione. Le sezioni hanno tipo single/portfolio, intervallo immagini per opera, posizione e quota intera in centesimi.

La revisione contiene lo snapshot completo e l'autore. Il runtime ha solo SELECT/INSERT su edition_revision e non può cancellare concorsi/edizioni. Trigger impediscono modifiche a edizioni/sezioni pubblicate e cambi del genitore. Il migrator conserva diritti di manutenzione espliciti; non è una credenziale HTTP.

AuditEvent conserva anche before/after JSON. Eliminazione sezioni limitata alle bozze; pubblicazione e archiviazione preservano i dati. Le date configurabili sono stringhe ISO UTC nello snapshot.

## Aggiunte F2

Person aggiunge campi personali facoltativi e profileVersion. Registration è distinta dall'account, dalla persona e dalle opere e fotografie introdotte in F3. FK composita (organizationId, editionId, editionVersion) alla revisione pubblicata e vincolo univoco persona/edizione impediscono riferimenti incrociati e duplicati. ProfileSnapshot e configurationSnapshot non vengono aggiornati al cambiare del profilo globale. Versione documenti e timestamp di accettazione/lettura restano bloccati dal trigger runtime.

RegistrationEvent è append-only per il runtime e usa FK composita alla stessa organizzazione/iscrizione. Solo il partecipante può modificare il proprio snapshot durante la finestra aperta; gli admin hanno lettura tenant con MFA. Il worker non riceve nuovi privilegi. Catalogo e discovery usano funzioni SECURITY DEFINER con search_path fissato e EXECUTE non pubblico; espongono solo dati pubblicati o dell'identità corrente.

lumio_test è un database locale distinto. Condivide i nomi dei ruoli del cluster, ma test:setup non cambia le loro password se esistono già. I runner richiedono lumio_test per tutte le URL prima di eseguire query; le verifiche delle migrazioni creano inoltre solo database temporanei lumio_verify_*.

La migrazione delle ricevute aggiunge a Registration gli snapshot di nome organizzazione, concorso e contatto, valorizzandoli anche sulle bozze esistenti. OutboxEvent supporta registration.started con FK composita allo stesso tenant e univocità tipo/iscrizione. Le policy consentono al proprietario di preparare e consultare la propria ricevuta; l'API restituisce solo lo stato, non il payload cifrato. Il worker non ottiene accesso a registrazioni o persone.

La nona migrazione aggiunge coverData bytea e coverVersion nullable al concorso: entrambi assenti o entrambi valorizzati, con limite 1 MB e digest di 64 caratteri hex. RLS amministrativa resta invariata. Le capability dei cataloghi restituiscono ID/digest e scadenza per comporre le schede, senza byte dell'immagine. visible_contest_cover permette il derivato a ospiti solo se esiste un'edizione pubblicata in organizzazione attiva; il proprietario di un'iscrizione può consultarlo anche dopo archiviazione. Il worker non riceve privilegi sulle copertine.

## Concorsi in scadenza

La migrazione 10 aggiunge `closing_edition_catalog()`: capability pubblica limitata ai dati del catalogo, solo edizioni pubblicate di organizzazioni attive con apertura <= ora corrente e chiusura > ora corrente. Seleziona l’edizione più prossima per ogni concorso, ordina per timestamp effettivo e limita a cinque dopo il filtro (indipendente dal limite 100 del catalogo generale). Privilegi esclusivamente a `lumio_app`, non PUBLIC né worker. Non espone dati personali o byte delle copertine.

## Migrazioni 11–12 — opere e fotografie

Entry, Photo, PhotoRevision e PhotoProcessing sono entità distinte con FK composite tenant/iscrizione. Entry punta al codice sezione nello snapshot immutabile dell’iscrizione; Photo ha posizione e puntatore numerico alla revisione corrente. Originali e righe PhotoRevision sono append-only per app e worker. Il proprietario può modificare titolo/attività e sostituire logicamente le fotografie solo durante la finestra aperta. Le revisioni hanno sequenza crescente, limiti e SHA-256. PhotoProcessing nasce pending; solo il worker del job può passare a ready/rejected/failed. L’outbox photo.process contiene solo revisionId e non è leggibile dai partecipanti. I limiti di quota e sequenza sono applicati anche da trigger; i file restano fuori da PostgreSQL.

La migrazione 13 aggiunge il titolo facoltativo della fotografia, vincolato a 1–200 caratteri se presente. Il ruolo applicativo riceve solo UPDATE della nuova colonna; le policy di proprietà/finestra e i vincoli dei genitori restano invariati. L’assenza del titolo produce la dicitura Foto N nel portfolio. Il titolo è metadato dell’entità Photo e non appartiene alla revisione immutabile del file.

## Migrazione 14 — contesto normativo fotografico

`photo_policy_context(text)` è una funzione STABLE SECURITY DEFINER con
search_path fissato ed EXECUTE revocato a PUBLIC e concesso solo a lumio_worker
(oltre al proprietario). Richiede tenant e revisionId del contesto transazionale
uguali alla revisione richiesta e stato pending. Un join con FK/tenant proietta
soltanto codice sezione, profilo, policy e classificazione pertinente dallo snapshot
immutabile dell'iscrizione. Nessun nome, contatto, documento o dato personale.
Nessun nuovo SELECT sulle tabelle per il worker, colonna o riscrittura di dati.
Il trigger continua a imporre PhotoRevision.rules = snapshot.imageRules.
La policy effettiva è risolta in TypeScript, non duplicata in SQL.
L'assegnazione del job è garantita dal processore fidato, non dalla funzione:
con credenziali worker un chiamante può scegliere GUC coerenti per qualunque
revisione pending. Il test con due tenant reali distingue questo confine dal
rifiuto di un identificativo non corrispondente al contesto transazionale.

## Migrazione 15 — preparazione giuria B2.1

`202611190015_jury_foundations` aggiunge soltanto tabelle/funzioni/trigger: nessun
backfill, cambio degli snapshot o nuovo grant sulle tabelle delle fotografie.
Prisma rappresenta JuryAssignment, JuryRelease, JuryReleaseWork e JuryReleasePhoto.
Gli ID sezioni di bozza non vengono usati: FK sul codice della sezione pubblicata.
FK composite legano manifest, opere e revisioni alla stessa organizzazione.

RLS forzata: app può soltanto leggere queste tabelle come admin tenant con MFA;
nessuna policy giurati, nessun privilegio worker. Scritture solo attraverso quattro
capability SECURITY DEFINER con EXECUTE app, non PUBLIC; gli helper e il trigger
non sono eseguibili direttamente dal runtime. Proprietario e manutenzione restano
lumio_migrator. Versione attesa, lock org→edizione, unicità attiva degli incarichi,
vincoli e audit atomico proteggono anche i percorsi SQL alternativi.

Gli incarichi attivi sono incompatibili con membership amministrative nel tenant
e iscrizioni nell'edizione, anche aggiunte dopo l'assegnazione. Il congelamento
valida di nuovo opere/foto correnti contro snapshot e stato ready. Il manifest
non segue future revisioni; un solo manifest per edizione, stato solo frozen.
Nessuna scrittura diretta, UPDATE o DELETE per app/worker. I dati interni del
manifest non sono un contratto giuria e non devono essere esposti da API.

## Migrazione 16 — inviti e calendario B2.1

`202611190016_jury_invitations_calendar` è additiva, senza backfill di juryAt o
riscrittura di dati. Aggiunge inviti con elenco sezioni, journal accettazioni e
calendario separato con istanti timestamptz, fuso IANA e versioni. Assignment
ha una FK composita facoltativa all'invito della stessa edizione/destinatario;
le righe preesistenti senza invito non diventano accettazioni. EXECUTE della
vecchia attivazione diretta è revocato all'app. App non ottiene scritture dirette
e worker/PUBLIC non ottengono nuovi privilegi; tutte le tabelle hanno RLS forzata.

Accettazione e revoca si serializzano su organizzazione/edizione/invito e
ricontrollano identità, MFA, incompatibilità, versione, stato e scadenza dopo
i lock. Solo l'accettazione inserisce incarichi per le sezioni esatte. La revoca
dell'invito revoca anche gli incarichi collegati ancora attivi. L'accettazione
è auditable nel journal con il vero destinatario, senza membership fittizie.
La proiezione own_jury_invitations restituisce solo inviti dell'identità corrente,
con nomi organizzazione/edizione, sezioni, stato e scadenza, senza dati delle opere.

Le modifiche calendario e la riapertura usano versioni e clock_timestamp dopo
i lock. concludedAt/finalizedAt sono marker protetti riservati a futuri flussi;
il runtime ordinario non può impostarli. Il relativo controllo temporale non
autorizza consultazione o voto: nessun rilascio di copie è implementato in B2.1.

## B2.4 — Decisioni e notifiche

La migrazione 22 introduce `work_decision` (storia append-only),
`work_review_generation` (contatore derivato per opera), `admission_notification`,
`admission_email_preference` e `admission_email_batch`. Le FK composite legano
opera, iscrizione e organizzazione. Il contatore segue il ciclo dell'opera;
decisioni e notifiche non vengono eliminate automaticamente.

L'outbox aggiunge `admissionBatchId` e `availableAt`; mantiene i vincoli univoci
esistenti per tipo/iscrizione e tipo/revisione. Il nuovo tipo usa un'identità
batch separata. I controlli di stato, RLS, capability e lock sono definiti in SQL.
Non è previsto alcun backfill di ammissioni per manifest storici.

## B2.4.1 — Notifiche correnti

La migrazione 23 aggiunge soltanto `admission_current_notifications` e
`admission_notice_thumbnail`, STABLE con search_path fisso ed EXECUTE riservato
all'app. Le notifiche persistenti restano una per decisione; la proiezione
seleziona la massima versione per opera prima di ordinamento e paginazione.
Conteggi e stato corrente condividono lo snapshot SQL. Nessuna nuova tabella,
colonna, modifica alla migrazione 22 o riscrittura dei dati esistenti.
