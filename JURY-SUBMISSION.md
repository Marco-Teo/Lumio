# Invio definitivo e nuovi manifest della giuria

La migrazione `202612020028_jury_submission_eligibility` aggiunge il controllo
della ricevuta persistente per gli snapshot con `free-submission-v1` e pagamento
gratuito. Nessuna dipendenza da SMTP o dagli eventi email 3B.

`jury_technical_candidate` rimane invariata. `jury_work_candidate` richiede anche
la ricevuta correttamente associata al tenant e all'iscrizione; continua a
richiedere l'ammissione valida sui contenuti correnti. Il congelamento riusa
questo criterio sul server, indipendentemente dalla selezione del browser.

L'assenza del campo policy conserva la modalità storica. Policy presenti ma
sconosciute, nulle o incompatibili non vengono trattate come storiche.
Le decisioni amministrative non vengono cambiate. I manifest già congelati e
le operazioni successive su copie e rilascio non vengono ricalcolati o filtrati.

La funzione ausiliaria privata classifica lo stato senza concedere nuovi
privilegi ai ruoli runtime. La proiezione amministrativa mostra separatamente
prontezza tecnica, ammissione e invio; nessuna ricevuta proprietaria è esposta.
Non sono introdotte tabelle o colonne.

Prima di aggiornare il web applicare la 28 su un target autorizzato. La numerazione
28 è assegnata a questo incremento: il futuro intervento outbox userà un numero
successivo. Non modificare migrazioni già applicate. I controlli SQL restano
attivi anche con un web precedente; il rollback della sola UI non li disabilita.

Il test locale non tracciato `outbox-integrity.test.ts` appartiene al 3B sospeso:
deve essere preservato e le eventuali esclusioni dalle suite devono essere dichiarate.
