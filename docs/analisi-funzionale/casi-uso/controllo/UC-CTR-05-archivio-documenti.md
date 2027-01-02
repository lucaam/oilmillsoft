---
id: UC-CTR-05
titolo: Archivio dei documenti
area: Controllo e regole
attori: [Amministrazione, Ufficio, Titolare]
revisori: [Amministrazione]
stato: da revisionare
versione: 7
aggiornato: 2027-01-02
codice: 8299aad4
---

# UC-CTR-05 · Archivio dei documenti

## In breve
Molte pagine del gestionale permettono di caricare un file: il rapporto di prova del laboratorio, la relazione tecnica dello spandimento, il formulario dei rifiuti, un contratto firmato, la fattura di un fornitore, un allegato HACCP, il logo biologico. Il gestionale stesso produce file da conservare, come l'XML delle fatture elettroniche, e riceve le ricevute del Sistema di Interscambio.

Tutti questi file finiscono in un **archivio protetto** unico: accetta solo alcuni tipi di file, controlla che il contenuto sia davvero quello che il nome dice, non li cancella mai e li fa solo **scaricare**, mai aprire dentro il gestionale, perché possono contenere dati personali.

## Chi lo fa e quando
- **Ufficio, Amministrazione, Titolare**: caricano e scaricano i file dalle pagine dove servono.
- **Amministrazione e Titolare**: sono i soli a caricare e scaricare gli attestati di formazione HACCP e i documenti dei soci della cooperativa.
- Tutto l'anno, quando arriva un documento.

## Prima di iniziare
- Il file deve essere di un tipo ammesso (R2) e non più grande di 10 MB (R5); il logo biologico al massimo di 4096 pixel per lato (R18).

## Come si svolge
1. Nella pagina dove serve (per esempio un'analisi nella pagina «Qualità»), si sceglie il file dal computer.
2. Il sistema controlla tipo, contenuto e dimensione, e lo conserva.
3. Più tardi, dalla stessa pagina, si preme il collegamento del file: il browser lo **salva** sul computer, con il suo nome.

| Dove si carica | Che cosa | Tipi proposti dalla finestra di scelta |
|---|---|---|
| «Qualità», analisi | Rapporto di prova del laboratorio | PDF, firmato (P7M), PNG, JPEG, XML |
| «Fatture elettroniche» | Ricevute del Sistema di Interscambio; l'XML delle fatture lo crea il gestionale | XML, firmato (P7M) |
| «Sottoprodotti», sansa e acque di vegetazione | Formulario dei rifiuti, verbale d'inventario | PDF, PNG, JPEG, XML (formulario); PDF, PNG, JPEG (verbale) |
| «Sottoprodotti», spandimento | Relazione tecnica | PDF, firmato (P7M) |
| «HACCP» | Allegati delle registrazioni, documenti di conformità, attestati di formazione | tutti i tipi di R2 |
| «Acquisti» | Contratti firmati; fatture e documenti dei fornitori | PDF, PNG, JPEG (contratti); PDF, XML, PNG, JPEG (documenti) |
| «Soci» | Domande di ammissione e delibere | nessun filtro: si sceglie qualsiasi file, poi vale R2 |
| «Prodotto finito», articoli | Logo biologico dell'UE per l'etichetta | PNG, JPEG |

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Il file ha un nome senza estensione | Il sistema la deduce dal contenuto (PDF, PNG, JPEG, ZIP, XML); se non la riconosce lo rifiuta. |
| V2 | Il nome del file è molto lungo o ha caratteri strani | Il nome viene ripulito e accorciato a 200 caratteri, tenendo l'estensione. |
| V3 | Si scarica un PDF creato dal gestionale (ricevute, DDT, etichette) | Quello sì si apre in una nuova scheda per la stampa: non è un file caricato (vedi R12). |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Tutti i file caricati e quelli da conservare stanno in un unico archivio protetto, dentro il gestionale e non in una cartella del computer: si salvano con il backup del gestionale. | Automatico |
| R2 | I tipi ammessi sono solo: PDF, XML, P7M (file firmato), PNG, JPG/JPEG, CSV, TXT, ZIP. Ogni altro tipo si rifiuta con «Tipo di file non ammesso.» | Blocco |
| R3 | Il contenuto deve corrispondere all'estensione: un PDF deve essere davvero un PDF, un'immagine davvero PNG o JPEG, un XML deve iniziare come un XML, un testo non deve avere caratteri binari. Altrimenti: «Il contenuto del file non corrisponde alla sua estensione.» | Blocco |
| R4 | Un file vuoto si rifiuta con «Il file è vuoto.» | Blocco |
| R5 | Un file oltre 10 MB si rifiuta con «File troppo grande.» | Blocco |
| R6 | Il controllo del tipo è lo stesso in tutte le pagine; la finestra di scelta di ogni pagina propone solo i tipi della tabella, ma il sistema accetterebbe anche gli altri tipi di R2. | Calcolo |
| R7 | Per il logo biologico si accettano solo PNG e JPEG: «Il logo è un'immagine PNG o JPEG.» | Blocco |
| R8 | Il tipo con cui il file viene conservato e riscaricato è quello della sua estensione, non quello dichiarato dal computer che lo carica. | Calcolo |
| R9 | Un file conservato non si modifica e non si cancella: per correggerlo se ne carica un altro. Neanche annullando un documento il file sparisce. | Blocco |
| R10 | Nessun file si cancella da solo. Gli anni di conservazione delle impostazioni (rapporti di prova, fatture, HACCP) sono un minimo: allo scadere non si cancella nulla. Per l'HACCP la pagina delle regole conta quanto è oltre il periodo. Per la qualità gli amministratori vedono nella pagina delle regole «Documenti oltre la conservazione»: campioni, analisi e rapporti di prova allegati delle campagne finite da oltre gli anni scelti, solo conteggi, con «Il gestionale non cancella nulla in automatico.» | Automatico · configurabile · cambiata il 29/12/2026 |
| R11 | Scaricano i file ufficio, amministratori e titolare; gli attestati di formazione HACCP e i documenti dei soci solo amministratori e titolare. Tablet, mulettista e sola lettura mai. | Permesso |
| R12 | Un file caricato si scarica sempre sul computer: non si apre mai in una scheda del gestionale, perché un file confezionato male potrebbe agire dentro il gestionale con l'utente collegato. | Blocco |
| R13 | Il browser non tiene copie del file scaricato nella sua memoria temporanea. | Automatico |
| R14 | Ogni caricamento e ogni download restano nel registro attività («File archiviato (archivio protetto)», «File scaricato (archivio protetto)») con chi, quando e il tipo di documento, senza il nome del file, che può contenere il nome di una persona. | Registro |
| R15 | Per ogni file il sistema calcola un'impronta digitale che ne prova l'integrità: due file con la stessa impronta sono identici. | Calcolo |
| R16 | La conservazione a norma delle fatture elettroniche non la fa il gestionale: la fanno l'intermediario o l'Agenzia delle Entrate. | Permesso |
| R17 | Le voci «File archiviato (archivio protetto)» e «File scaricato (archivio protetto)» non si cancellano mai da sole: la cancellazione notturna del registro tocca solo le voci tecniche ([UC-CTR-03](UC-CTR-03-registro-attivita.md) R17, R18). Solo l'installatore le può cancellare a mano, dopo almeno 10 anni solari interi ([UC-CTR-03](UC-CTR-03-registro-attivita.md) R28). | Registro · cambiata il 29/12/2026 |
| R18 | Il logo biologico ha al massimo 4096 pixel per lato: un'immagine più grande si rifiuta con «L'immagine è troppo grande: al massimo 4096 pixel per lato.» | Blocco · cambiata il 31/12/2026 |

## Che cosa resta registrato
- Ogni file con tipo di documento, nome ripulito, dimensione, impronta, data e chi l'ha caricato.
- Nel registro attività: caricamenti e download, senza scadenza (R17).

## Impostazioni che cambiano il comportamento
| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Anni di conservazione» dei rapporti di prova (Regole amministrative › Qualità) | 5 anni dalla fine della campagna («Dalla fine della campagna.») | Un minimo: «Documenti oltre la conservazione» conta i documenti oltre il periodo, nulla si cancella (R10). |
| «Anni di conservazione dei file» delle fatture elettroniche (Regole amministrative › Fatturazione elettronica) | 10 anni | Mostrato nella fattura («File conservati per 10 anni, fino al …»); nulla si cancella (R10). |
| «Conservazione dei registri (anni)» (Regole amministrative › HACCP) | 5 anni | «Un minimo: nulla si cancella da solo.»; il riquadro «Conservazione» conta quanto è oltre il periodo (R10). |

## Casi d'uso collegati
- [UC-QUA-01 · Campioni, analisi e classificazione dell'olio](../qualita/UC-QUA-01-analisi-classificazione.md): i rapporti di prova.
- [UC-FIS-01 · Emettere una fattura elettronica](../fatture/UC-FIS-01-fattura-elettronica.md): XML e ricevute.
- [UC-SOT-02 · Tenere il registro della sansa](../sottoprodotti/UC-SOT-02-sansa.md), [UC-SOT-03 · Gestire le acque di vegetazione](../sottoprodotti/UC-SOT-03-acque-vegetazione.md), [UC-SOT-04 · Pianificare e comunicare lo spandimento](../sottoprodotti/UC-SOT-04-spandimento.md): formulari, inventari, relazioni tecniche.
- [UC-QUA-04 · Tenere i registri HACCP](../qualita/UC-QUA-04-haccp.md): allegati e documenti di conformità.
- [UC-PRP-01 · Comprare olive](../conto-proprio/UC-PRP-01-acquistare-olive.md), [UC-PRP-05 · Pagare i fornitori e le autofatture](../conto-proprio/UC-PRP-05-pagare-fornitori.md), [UC-COO-01 · Libro soci e quote](../cooperativa/UC-COO-01-libro-soci.md), [UC-PRO-03 · Preparare e stampare le etichette](../prodotto/UC-PRO-03-etichette.md).

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Vi capita di ricevere documenti in formati diversi da quelli ammessi (Word, Excel, foto dal telefono in formato HEIC)? | Amministrazione, Ufficio | Oggi si rifiutano (R2): vanno convertiti in PDF prima di caricarli. |
| D2 | 10 MB per file bastano? Le scansioni dei contratti o dei formulari sono più grandi? | Amministrazione | Oltre i 10 MB il file si rifiuta (R5). |
| D3 | Volete che allo scadere degli anni di conservazione il gestionale proponga di eliminare i file, o preferite tenerli per sempre? | Titolare | Oggi non si cancella nulla (R10). |
| D4 | Serve una pagina unica dove vedere tutti i documenti caricati, per tipo e per data? | Amministrazione | Oggi ogni file si trova solo nella pagina dove è stato caricato. |

<!-- tecnico -->
## Riferimenti tecnici
- Servizio: `apps/backend/oilmill/services/archive.py` (`store`, `download`, `sniff`, `clean_filename`, `content_type_for`; `CONTENT_TYPES` con 9 estensioni, `_SIGNATURES`, `_SNIFF_ORDER`, `MAX_NAME=200`); limite `archive.max_bytes()` da `settings.PROTECTED_FILE_MAX_BYTES` (`OILMILL_PROTECTED_FILE_MAX_BYTES`, default 10 MiB in `config/settings.py:117`; da cd9bd8f7 senza il default ripetuto in `archive.py`). Errori 400 `file_empty`, `file_too_large`, `invalid_kind`, `invalid_file`, `file_type_not_allowed` (con `allowed`), `file_content_mismatch`.
- Modello: `ProtectedFile` (`content` binario nel database, mai sotto `MEDIA_ROOT`; `KIND_CHOICES`: `quality_certificate`, `einvoice_xml`, `sdi_receipt`, `technical_report`, `fir`, `inventory_report`, `haccp_attachment`, `compliance_document`, `contract`, `member_document`, `purchase_document`, `label_asset`, `other`; `sha256`, `size_bytes`; `PROTECT` dalle righe che lo citano).
- Download: `views/archive.py` (`file_response`: `Content-Disposition: attachment`, `Cache-Control: no-store`, `Pragma: no-cache`, `X-Content-Type-Options: nosniff`; `ProtectedFileView` STAFF). Sottoclassi: `views/quality.AnalysisCertificateView`, `views/einvoicing.EInvoiceXmlView`, `TransmissionXmlView`, `ReceiptFileView`, `views/spreading.NoticeReportView`, `views/pomace.MovementFirView`, `InventoryReportView`, `WaterFirView`, `views/haccp.EntryAttachmentView`, `DocumentFileView`, `TrainingFileView` (`haccp.training`, ADMINS), `views/purchases.ContractFileView`, `DocumentFileView`, `views/cooperative.MemberDocumentView` (`cooperative.members`, ADMINS), `views/labels.ArticleLogoView`.
- Chiamate a `archive.store`: `services/quality.py`, `services/einvoicing/issue.py`, `services/pomace.store_file`, `services/haccp.py`, `services/purchases.py`, `services/cooperative.py`, `services/labels.py` (`LOGO_EXTENSIONS`; da 9a74fd41 `attach_organic_logo` chiama prima `services/images.check_size`, che legge solo l'intestazione dell'immagine e risponde 400 `image_too_large` `{field, max_side}` oltre `MAX_SIDE = 4096`, R18; la pagina mostra il testo del server). Da a12780c5 `store` non riceve più `content_type`, che ignorava: il tipo è sempre quello dell'estensione (R8).
- UI: `apps/web-ui/src/lib/download.js` (`downloadApiFile`, `saveBlob` con `application/octet-stream`), `lib/print.js` (`openPdf` solo per `application/pdf` generati dal servizio); filtri `accept` dei `FileInput` e `FileButton` di Mantine nelle feature.
- Conservazione: `AdminPolicy.quality_document_retention_years=5`, `einvoice_retention_years=10`, `haccp_retention_years=5` (vincolo ≥ 1), nessun codice li usa per cancellare. Conteggi senza cancellazione: `haccp.retention_report` (UI in `HaccpPolicyPanel.jsx`), `quality.retention_report` (92c0335, `GET /api/v1/quality/retention/`, ADMINS; da c2e337a mostrato agli ADMINS sotto le regole da `features/quality/QualityPolicyPanel.jsx`, `policy-quality-retention`, riletto dopo ogni salvataggio, chiavi `quality.policy.retention_*`); data mostrata nella fattura: `einvoicing.issue.retention_until`.
- Registro: `archive.stored` e `archive.downloaded` non sono in `audit_retention.TECHNICAL_EVENT_TYPES` (`audit_retention.py:19-31`, commit ce8cc93): `retention_class=regulatory`, mai cancellati da `purge_expired_audit_events`; da df7d0430 li può cancellare solo `manage.py purge_regulatory_audit`, oltre almeno 10 anni solari. Da d54ca920 la famiglia `archive` è dello STAFF (`services/audit.AUDIT_FAMILIES`): l'ufficio legge anche le voci dei documenti dei soci e degli attestati HACCP, che non scarica (tipo e impronta, senza nome).
- Test: `apps/backend/oilmill/tests/test_archive.py`.
- Specifica: `docs/specs/parere-ondata-g.md` G0-8 (§0), §3.5 (conservazione delle fatture), §4 (HACCP). I termini di conservazione sono domande per commercialista e consulente HACCP (piano-ripresa §7).

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R6 | Il servizio accetta le 9 estensioni in ogni punto (`archive.store` non riceve i tipi ammessi del chiamante); solo i loghi hanno un controllo proprio. I filtri `accept` della UI sono più stretti ma si aggirano. | Passare a `store` l'elenco dei tipi ammessi per ogni tipo di documento. |
| X2 | R10, D3 | Le politiche `*_retention_years` si impostano ma nessun codice le usa: il testo «Anni di conservazione» fa pensare a una cancellazione che non avviene. **In parte risolta in 92c0335 il 29/12/2026**: i rapporti di prova hanno il loro rapporto di conservazione, solo conteggi, come l'HACCP; l'impostazione resta (R10). Resta che nessuna pagina mostra il conteggio della qualità, e che l'etichetta «Anni di conservazione» della qualità non dice che è un minimo. **In parte risolta anche in c2e337a il 29/12/2026**: le regole della qualità mostrano agli amministratori «Documenti oltre la conservazione», con «Il gestionale non cancella nulla in automatico.» (R10); resta che il campo «Anni di conservazione» e il suo aiuto «Dalla fine della campagna.» non dicono che è un minimo. | Chiarire nei testi che sono un minimo, o realizzare una proposta di scarto, secondo D3. |
| X3 | R14 | Gli eventi `archive.stored` e `archive.downloaded` cadono con la pulizia del registro dopo 30 giorni (UC-CTR-03 X1): chi ha scaricato un documento con dati personali non si sa più. **Risolta in ce8cc93 il 29/12/2026**: i due eventi non sono tecnici (`audit_retention.py:15-28`; oggi `:19-31`), quindi sono da conservare e la pulizia notturna non li tocca (R17). | Vedi UC-CTR-03 X1. |
