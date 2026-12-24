# PLAN-05 · Come lavorare su un ticket Lumio

Guida in revisione. Partire dalla [scheda PLAN-04](PLAN-04-BACKLOG.md#indice), individuare la prova nel [PRD](PRD.md) e consegnare un risultato verificabile per volta. Le istruzioni permanenti sono in [AGENTS.md](AGENTS.md).

[Procedura](#procedura) · [Stati](#stati) · [Strumenti](#strumenti) · [Avvio LUM-01](#avvio-lum-01) · [Ripresa](#ripresa) · [Retrospettiva](#retrospettiva)

## Procedura

1. **Scegliere.** Leggere la scheda intera, compresi «Bloccato da», «Blocca» e i vincoli comuni. Per ogni predecessore annotare la prova accettata e controllare che il risultato sia disponibile sul branch scelto. Una priorità indica l’ordine preferito. Un blocco indica cosa manca per finire.
2. **Fotografare la base.** Verificare branch, HEAD, base, stato breve, diff locale e staged, compresi i file nuovi. Separare le modifiche preesistenti. Leggere le istruzioni della sottocartella e confrontare codice, [architettura](PLAN-03-ARCHITECTURE-DATA.md) e requisiti. Se la base diverge o si sovrappongono lavori incompatibili, segnalare la differenza prima di intervenire.
3. **Preparare la prova.** Per ogni criterio annotare ruolo, situazione iniziale, azione, risultato atteso e caso negativo. Distinguere il tratto coperto dal ticket dalla prova trasversale. Se manca una decisione che cambia il risultato, sottoporre al proprietario il caso minimo e le alternative prima di scrivere codice.
4. **Proporre il piano.** In poche righe indicare risultato, file candidati, esclusioni, rischio maggiore, verifiche e permessi necessari. Verificare separatamente mandato di implementazione, servizi, ambiente e operazioni sui dati. Un’autorizzazione passata non si rinnova con il ticket.
5. **Implementare entro il perimetro autorizzato.** Riutilizzare i percorsi esistenti. Aggiungere una prova che distingua il comportamento richiesto dal precedente. Se serve ampliare il perimetro, fermare quella parte e descrivere il motivo. Tenere separati i difetti estranei.
6. **Verificare.** Prima prove mirate sui criteri e sulle regressioni vicine. Per codice condiviso o flussi tra ruoli aggiungere le suite complete pertinenti. Per UI includere prove manuali su dispositivo, tastiera e messaggi. Per concorrenza usare entrambi gli ordini di completamento con sincronizzazione osservabile. Registrare comando, filtro, ambiente, versione verificata, esito ed eventuali esclusioni.
7. **Rivedere e consegnare.** Confrontare il diff con la base iniziale, controllare anche i nuovi file e ripetere le prove invalidate dalle ultime modifiche. Consegnare una riga per criterio usando il modello sotto. Indicare il rischio residuo, lo stato Git e i successori da rivalutare.
8. **Attendere la revisione.** Il rapporto conclude il lavoro tecnico. Registrare separatamente accettazione del proprietario, commit locale, push, apertura PR, merge e deployment. Eseguire ogni operazione solo con mandato pertinente. La chiusura del ticket non avvia il successivo.

| Criterio e ruolo | Atteso | Osservato | Prova, ambiente e riferimento | Esito e limite                                                 |
| ---------------- | ------ | --------- | ----------------------------- | -------------------------------------------------------------- |
| AC-… / scenario  | …      | …         | …                             | Superato / fallito / non eseguito / non applicabile con motivo |

## Stati

| Stato        | Quando usarlo                                                                                                     | Come uscirne                                                                 |
| ------------ | ----------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Da definire  | Una scelta di prodotto impedisce di fissare un esito atteso.                                                      | Registrare la decisione e ricontrollare gli altri blocchi.                   |
| Pronto       | Criteri chiari, prerequisiti dimostrati sulla base scelta e piano eseguibile.                                     | Iniziare solo dopo autorizzazione.                                           |
| In corso     | Lavoro autorizzato avviato, incluse correzioni e verifiche.                                                       | Consegnare le evidenze oppure esplicitare l’impedimento.                     |
| Bloccato     | Manca un predecessore, un permesso necessario o una prova indispensabile impossibile da eseguire.                 | Indicare responsabile e prova di sblocco. Rivalutare quando disponibile.     |
| In revisione | Diff circoscritto, criteri dimostrati e rapporto consegnato.                                                      | Correggere le osservazioni o ottenere accettazione esplicita.                |
| Completato   | Risultato accettato dal proprietario, evidenze riferibili alla versione finale e nessun blocco necessario aperto. | Rivalutare solo i successori diretti e verificare tutti i loro prerequisiti. |

Una prova richiesta fallita, saltata o incompleta impedisce la chiusura. Se è correggibile si resta in corso. Se manca l’ambiente si consegna un rapporto parziale. Un controllo supplementare rinviato va motivato con rischio e responsabile. Una suite filtrata dimostra solo i casi eseguiti. Non dedurre il recapito reale da Mailpit.

### Come leggere i blocchi di PLAN-04

- Oggi sono indipendenti LUM-01, LUM-02 e LUM-09. Seguire prima 01, poi 02, quindi 03 solo quando 02 dimostra 1.000 coppie distinte per dieci posti e cento opere, anche senza voti, contando ogni portfolio una volta. Verificare anche la versione superata. LUM-09 può avanzare autonomamente sul calendario.
- Per sbloccare i lettori di LUM-03 mostrare il caso AC-05 a 999/1.000 anche con duplicato, astensione o ritiro. Per LUM-07 serve anche la prova di revoca e reinvito di LUM-06. Per LUM-10 usare i [criteri di concorrenza](JURY-VOTING-B3.4.md) e riprovare le varianti quando i percorsi si incontrano. Una versione superata non consente di concludere.
- LUM-11 usa i conteggi di 03. LUM-12 richiede 11 e la navigazione di 04, LUM-13 richiede 11. Entrambi i canali devono essere dimostrati in LUM-19 con AC-09 e AC-10. Il recapito non condiziona voto, conclusione o finalizzazione.
- D-01 e D-02 riguardano il completamento di LUM-15, che richiede anche 14. D-03 riguarda le sovrapposizioni di 16. D-04 resta fuori dalle nuove edizioni. Non trasferire queste decisioni come blocchi generali.

## Strumenti

Disponibilità rilevata nella sessione PLAN-05. Le quattro skill ponte ECC sono elencate nella sessione, con file locali e sorgenti ECC 2.2.3 presenti. Solo la guida di verifica è stata applicata alla revisione documentale del diff, ai controlli e alla distinzione degli esiti. Nessuna suite o scansione eseguita.

| Strumento e disponibilità                               | Quando aiuta e quale evidenza chiedere                                                                                  | Quando evitarlo e alternativa                                                                                   |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| ecc-verification-loop · guida applicata                 | Tutti i ticket. Collegare criteri e versione del diff alle prove eseguite e mancanti.                                   | Evitare ripetizioni senza cambiamenti. Usare la tabella di consegna.                                            |
| ecc-e2e-testing · disponibile, non eseguita             | 01, 04, 09, 12, 18–19. Dimostrare percorsi browser tra ruoli senza predisporre l’esito.                                 | Per una formula isolata basta un unitario. In alternativa seguire le specifiche Playwright locali.              |
| ecc-security-review · disponibile, non eseguita         | 01, 05–08, 10–13, 18. Produrre casi negativi per ruoli, dati e confini tra circoli.                                     | Evitare un audit generale per testi. In alternativa confrontare [sicurezza](SECURITY.md) e prove di isolamento. |
| ecc-postgres-patterns · disponibile, non eseguita       | 02–03, 06–08, 10, 14–15 se toccano persistenza. Documentare ordine dei lock, privilegi e prova di rollback.             | Superflua per il solo selettore. Usare [DATABASE.md](DATABASE.md) e test RLS esistenti.                         |
| Context7 · strumenti di ricerca e consultazione esposti | Solo dubbio tecnico irrisolto. Annotare versione, riferimento pubblico e conseguenza verificata.                        | Nessuna query privata. Preferire documentazione locale della versione installata.                               |
| UI/UX Pro Max · istruzioni locali                       | 01, 04, 05, 09, 18. Verificare gerarchia e accessibilità su mobile e tastiera.                                          | Senza variazioni visive basta il controllo funzionale. In alternativa usare [DESIGN.md](DESIGN.md).             |
| Unslop · istruzioni locali                              | 01, 09, 11–13. Confrontare i testi prima e dopo e verificare che conseguenze e azioni siano comprensibili.              | Evitare riscritture di testi già chiari. Rileggere dal punto di vista del destinatario.                         |
| Impeccable · istruzioni locali                          | UI già realizzata. Confrontare schermate con i componenti approvati, solo modalità documentale locale.                  | Evitare un secondo controllo identico. Usare revisione manuale senza launcher.                                  |
| GitHub · operazioni sulle issue esposte                 | Dopo autorizzazione, associare ID locale, issue ed evidenza. Verificare separatamente supporto a Projects e dipendenze. | Superfluo durante la pianificazione locale. Usare i riferimenti di PLAN-04.                                     |
| Codex Security · catalogo skill e strumenti esposti     | Solo su incarico separato per una verifica di sicurezza circoscritta, con evidenza e perimetro documentati.             | Non duplicare la revisione ordinaria. Usare prove negative locali autorizzate. SEC-02 sospeso, SEC-03 aperto.   |

Le tre guide di design sono presenti su disco ma non elencate come skill invocabili in questa sessione. Per i connettori la presenza nel catalogo non dimostra autenticazione, permessi o funzionamento remoto. Nessuna chiamata esterna. Un’assenza si registra specificando quale prova manca e quale alternativa locale la copre, senza installazioni automatiche.

## Avvio LUM-01

**Scheda di esempio, ancora da autorizzare.** [Configurare l’invio in bozza](PLAN-04-BACKLOG.md#lum-01) · C1a · prima priorità · pronto · nessun predecessore. Copre ED-01, ED-02, IS-01, IS-02, OP-01 e P-01. Sblocca la parte di LUM-19 relativa alla configurazione autonoma. Nessun blocco sulla giuria.

**Base da ricontrollare all’avvio** — `feature/jury-voting` a `af2e44e`, base locale `main` a `0135432`. Conservare lavoro documentale e branding preesistenti. Rileggere [istruzioni web](apps/web/AGENTS.md), guide pertinenti in `apps/web/node_modules/next/dist/docs/` e design prima di scrivere codice.

### Cosa esiste e dove intervenire

| Evidenza attuale                                                                                                                                                                                                                                                                              | Intervento candidato                                                                                                                                                                                                                                                                                                                                       |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Console del concorso](apps/web/src/app/organizations/%5BorganizationId%5D/competition-console.tsx) · Nuova edizione usa `emptyEdition`. La console distingue creazione e modifica e conferma la pubblicazione.                                                                               | Preselezionare `free-submission-v1` solo all’inizializzazione della nuova bozza gratuita personalizzata. Mostrare nel riepilogo la scelta salvata. Se disattivata richiedere conferma esplicita con ritorno alla bozza prima di pubblicare.                                                                                                                |
| [Editor edizione](apps/web/src/app/organizations/%5BorganizationId%5D/edition-form.tsx) · gestisce profilo, modalità di pagamento, validazione e sola lettura. Manca il selettore.                                                                                                            | Aggiungere la scelta accessibile in bozza e spiegare subito le conseguenze. Disattivare significa omettere la policy. Riaprire dal dato salvato, senza ripristinare il default.                                                                                                                                                                            |
| [Schema edizione](apps/web/src/lib/competitions.ts) e [contratto](apps/web/src/lib/registration-submission.ts) · proprietà opzionale, identificativo esatto e gratuità. [Test storico](apps/web/src/lib/registration-submission.test.ts) · `emptyEdition()` senza policy non abilita l’invio. | Evitare un default globale nel parser o nel costruttore condiviso. La gratuità da sola non identifica una configurazione personalizzata. Provare cambio profilo e pagamento senza trascinare la policy automatica su FIAF o manuale. Se il ritorno alla configurazione iniziale rende ambigua una scelta esplicita, chiarire il caso prima di codificarlo. |
| [Servizio concorsi](apps/web/src/server/competitions/index.ts) · `saveEdition` valida e salva configurazioni versionate, `transitionEdition` gestisce la pubblicazione. [Invio](REGISTRATION-READINESS.md) e [selezione](JURY-SUBMISSION.md) già disponibili.                                 | Verificare persistenza, versione e isolamento attraverso i contratti esistenti. Fuori ambito nuove regole di ammissione, riscritture di snapshot, modifiche FIAF, migrazioni e un secondo flusso di conferma.                                                                                                                                              |

### Prove da concordare

| Prova                  | Percorso e risultato richiesto                                                                                                                                                                                                                                                              |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-01 e AC-08 · attivo | Con un circolo sintetico abilitato creare dall’editor un’edizione gratuita personalizzata. Senza impostare la policy nella fixture, nel database o via API ausiliarie, verificare default, salvataggio, riapertura, riepilogo e pubblicazione.                                              |
| AC-02 · partecipante   | Nella stessa edizione, da sessione separata, compilare, caricare fotografie sintetiche, attendere la prontezza e confermare. Ricaricare e verificare ricevuta unica, blocco delle modifiche, retry senza doppio invio ed email in Mailpit.                                                  |
| AC-08 · disattivato    | Seconda edizione creata dalla UI. Disattivare, salvare e riaprire. Annullare la conferma di pubblicazione e controllare che rimanga bozza. Confermare poi la modalità precedente. Lato partecipante nessun invio definitivo, ricevuta o blocco dovuto all’invio. Restano le altre scadenze. |
| AC-03 · selezione      | A parità di prontezza tecnica e ammissione, senza ricevuta escludere l’opera solo dove la policy la richiede. Verificare congelamento e copie anonime nella finestra autorizzata dopo rilascio. Registrare separatamente le prove di integrazione e quelle browser.                         |
| Regressioni            | Preservare bozze preesistenti senza policy, snapshot pubblicati, iscrizioni e profili FIAF. Provare versione superata, altro circolo e permessi insufficienti. Verificare messaggio, focus, annullamento, tastiera e mobile in entrambe le configurazioni.                                  |

**Senza servizi.** Dopo autorizzazione allo sviluppo, estendere gli [unitari delle edizioni](apps/web/src/lib/competitions.test.ts) e proteggere il test storico. Controllare diff, formato, lint e unitari. Per typecheck e build verificare prima gli script in [package.json](package.json), che includono generazione Prisma, e la compatibilità con un ambiente isolato. Distinguere le scritture generate dalle migrazioni.

**Con servizi autorizzati per questo ticket.** Confermare prima target e azioni del [runner](scripts/testing/run.ts). Usare solo `lumio_test` o temporanei approvati, Redis DB 15, SMTP 1026 e Mailpit 8026, web e worker di test. Servono permessi espliciti per avvio e uso delle risorse e dati sintetici. Eventuali setup distruttivi o migrazioni richiedono un’autorizzazione distinta. Se manca isolamento, fermarsi prima dell’avvio.

Partire da [integrazione concorsi](tests/integration/competitions.test.ts), [invio](tests/integration/registration-submission.test.ts) e [selezione](tests/integration/jury-submission.test.ts). Poi combinare il tratto organizzatore dei [test concorsi](tests/e2e/competitions.spec.ts) con il [percorso partecipante](tests/e2e/registration-journey.spec.ts). Quest’ultimo inserisce esplicitamente la policy nella configurazione alla riga 41 della base esaminata. Da solo non dimostra AC-01. Conservare i controlli esistenti e provare entrambe le varianti attraverso l’editor. Per il passaggio tra ruoli pianificare anche unitari, integrazione/RLS ed E2E completi in sequenza. Riportare separatamente i risultati mirati e completi.

**Esito richiesto per la revisione** — Due percorsi ripetibili senza preparazione tecnica della scelta. Se manca la prova browser della creazione o quella di non retroattività, LUM-01 resta aperto. Nessun collaudo di LUM-01 eseguito in PLAN-05.

## Ripresa

Copiare nella nuova conversazione il passaggio di consegne seguente, senza dati personali o segreti.

> LUM-… · stato e obiettivo · branch, HEAD e base verificati · modifiche precedenti da preservare e diff del ticket · fonti, decisioni approvate e dubbi · operazioni autorizzate con target e divieti · prove eseguite sulla versione indicata, fallimenti e prove mancanti · prossimo passo consentito e punto di arresto.

Rileggere le istruzioni e la scheda. Confrontare lo stato reale con il passaggio di consegne prima di riprendere. Se manca una prova dell’autorizzazione, limitarsi alle attività consentite. Ricontrollare solo le evidenze invalidate da variazioni o dubbi.

### Documenti e GitHub

Dopo approvazione, proporre un checkpoint documentale separato con i documenti di pianificazione revisionati. Fino alla pubblicazione usare riferimenti locali. Il PRD governa requisiti e AC, PLAN-03 i vincoli architetturali, PLAN-04 il perimetro e le dipendenze, [ROADMAP](ROADMAP.md) l’ordine, PLAN-05 il metodo.

Per il futuro trasferimento proporre un adattamento della sezione [Trasferimento](PLAN-04-BACKLOG.md#trasferimento). Un’issue per ID stabile con titolo, collegamento alla scheda versionata, riferimenti AC, responsabile, impedimenti ed evidenze. Se si importa il testo integrale identificarlo come fotografia della revisione di origine. Modificare i requisiti nella fonte, poi riallineare il riferimento. Usare Projects come vista dello stato operativo delle issue. Riportare soltanto relazioni dirette, distinguendo le condizioni dalle dipendenze assolute. Nessun secondo registro di avanzamento nei documenti.

## Retrospettiva

### Dopo ogni ticket

- **Fatto osservato ed evidenza** — Dove si è ripetuto lavoro o perso tempo? Quale difetto è emerso tardi e quale decisione mancava?
- **Ipotesi** — Perché è successo? Quale dato manca per confermarlo?
- **Strumenti** — Quale skill ha cambiato una decisione o individuato un problema documentabile? Quale ha duplicato un controllo? Se non misurato, indicarlo.
- **Azione proposta** — Quale verifica anticipare, automatizzare o rendere permanente? Chi se ne occupa, su quale ticket e da quale evidenza si capirà se ha funzionato?

### Dopo il primo concorso completo

Riunire i rapporti dei 19 ticket e le evidenze di LUM-19. Ripercorrere il concorso per ruolo, dalla bozza alla pagina pubblica. Elencare interventi tecnici manuali, passaggi interrotti, errori emersi solo tra un ruolo e l’altro, attese per decisioni e prove ripetute. Separare fatti documentati, cause ipotizzate e dati mancanti. Confrontare i benefici osservabili delle skill con il lavoro aggiunto, senza stimare risparmi privi di misure.

Per ogni proposta registrare problema, modifica minima, responsabile, prova sul ciclo successivo e criterio per mantenerla o scartarla. Distinguere i controlli ripetibili da automatizzare dalle decisioni umane da conservare. Concludere con i rischi ancora da verificare prima di un pilota reale. Il collaudo sintetico non autorizza il lancio.
