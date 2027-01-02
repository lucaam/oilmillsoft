---
id: UC-ACC-02
titolo: Gestire utenti e ruoli
area: Accesso, ruoli e funzionamento senza rete
attori: [Titolare, Amministrazione]
revisori: [Titolare]
stato: da revisionare
versione: 8
aggiornato: 2027-01-02
codice: 8299aad4
---

# UC-ACC-02 · Gestire utenti e ruoli

## In breve
Ogni persona che usa il gestionale ha un account con **un solo ruolo**. Il ruolo decide quali pagine vede e quali operazioni può fare. Gli account si creano, si cambiano, si disattivano e si eliminano dalla pagina «Utenti», che è solo del titolare e degli amministratori.

I ruoli sono sei: «Superuser» (il titolare), «Amministratore», «Ufficio», «Tablet» (la molitura), «Mulettista» e «Visualizzatore».

## Chi lo fa e quando
- **Titolare** (ruolo «Superuser») e **Amministrazione** (ruolo «Amministratore»).
- Prima della campagna, per preparare gli account del personale stagionale; durante la campagna, quando arriva o va via qualcuno, o quando una persona dimentica la password.

## Prima di iniziare
- Serve il collegamento alla rete: la gestione degli utenti non funziona senza rete.
- Per creare un account servono un nome utente e una password iniziale da comunicare alla persona.

## Come si svolge
1. L'amministratore apre «Utenti»: vede l'elenco delle persone, con i filtri «Attivi» e «Disattivati» e il filtro per ruolo.
2. Per un account nuovo preme «Nuovo utente», scrive «Username», «Password», e se vuole «Nome», «Cognome» ed «Email», sceglie il «Ruolo» e preme «Crea utente».
3. Per cambiare ruolo preme «Cambia ruolo»: il sistema mostra il ruolo attuale e la frase «Mario passa da Ufficio a Amministratore.»; si preme «Conferma il cambio di ruolo».
4. Dal menu di ogni riga si può anche «Reimposta password», «Disattiva» o «Attiva», «Elimina».
5. Dopo ogni operazione, tranne l'eliminazione, il sistema offre di annullarla.

## Varianti
| ID | Situazione | Che cosa cambia |
|---|---|---|
| V1 | Si eliminano più account insieme con «Elimina selezionati» | Il sistema salta il proprio account e, per un amministratore, i superuser. Se non resta nessuno compare «Nessuno degli utenti selezionati può essere eliminato.» |
| V2 | L'account entra con l'SSO | Il suo ruolo viene dai gruppi dell'account aziendale e si riscrive a ogni accesso: un cambio fatto qui dura fino al suo prossimo accesso (vedi [UC-ACC-01](UC-ACC-01-accedere.md) R22). |
| V3 | L'account è stato creato dall'SSO | Non ha una password: entra con la password solo dopo che un amministratore gliene ha data una con «Reimposta password». |
| V4 | Manca la rete | Tutte le azioni sono spente con il motivo «Gestione utenti non disponibile offline». |
| V5 | Si elimina un account che ha fatto operazioni da conservare | Il sistema non lo elimina e propone di disattivarlo: «Utente da disattivare», «Mario ha operazioni da conservare e non si può eliminare: disattivarlo? Le sue sessioni vengono chiuse.» (R35). Con «Elimina selezionati» questi account sono elencati a parte: «Da disattivare, con operazioni da conservare: …». |

## Le pagine di ogni ruolo
Le pagine come compaiono nel menu. «Sì» vuol dire che il ruolo apre la pagina; dentro la pagina alcune azioni possono essere riservate agli amministratori.

| Pagina | Superuser | Amministratore | Ufficio | Tablet | Mulettista | Visualizzatore |
|---|---|---|---|---|---|---|
| «Dashboard», «Statistiche», «Clienti», «Botti», «Registro attività», «Ricavi di oggi» | Sì | Sì | Sì | — | — | — |
| «Acquisti», «Soci», «Autoconsumo», «Qualità», «Confezionamento», «Prodotto finito», «Sottoprodotti», «HACCP» | Sì | Sì | Sì | — | — | — |
| «Listino», «Crediti aperti», «Fatture elettroniche», «Banco», «Riconciliazione», «Registro SIAN» | Sì | Sì | Sì | — | — | — |
| «Pesate» | Sì | Sì | Sì | — | Sì | — |
| «Coda», «Prenotazioni» | Sì | Sì | Sì | Sì | — | — |
| «Vista tablet» | Sì | Sì | Sì | Sì | Sì | — |
| «Vista pubblica», «Impostazioni» | Sì | Sì | Sì | Sì | Sì | Sì |
| «Utenti», «Regole amministrative», «Modelli di notifica» | Sì | Sì | — | — | — | — |
| «Configurazione» | Sì | — | — | — | — | — |

## Regole
| ID | Regola | Tipo |
|---|---|---|
| R1 | Ogni account ha uno e un solo ruolo tra «Superuser», «Amministratore», «Ufficio», «Tablet», «Mulettista» e «Visualizzatore». | Permesso |
| R2 | Il «Superuser» può fare tutto quello che fa l'«Amministratore», e l'«Amministratore» tutto quello che fa l'«Ufficio». | Permesso |
| R3 | Solo «Superuser» e «Amministratore» aprono «Utenti». | Permesso |
| R4 | Solo un superuser può creare un altro superuser o dare il ruolo di superuser: l'amministratore non lo vede tra i ruoli. | Permesso |
| R5 | Un amministratore non può cambiare, disattivare, eliminare né cambiare la password di un superuser, né dare il ruolo di superuser: compare «Solo un superuser gestisce gli account superuser e il loro ruolo.» | Blocco · cambiata il 29/12/2026 |
| R6 | Un amministratore può creare altri amministratori, e cambiare ruolo, password e stato agli altri amministratori, fino a eliminarli. | Permesso |
| R7 | Nessuno può cambiare il proprio ruolo o disattivarsi: compare «Non puoi cambiare ruolo o disattivare il tuo stesso account.» | Blocco |
| R8 | Nessuno può eliminare il proprio account: compare «Non puoi eliminare te stesso.» | Blocco |
| R9 | Deve restare sempre almeno un superuser attivo: togliergli il ruolo, disattivarlo o eliminarlo è rifiutato con «Deve restare almeno un superuser attivo.» | Blocco |
| R10 | Un account nuovo deve avere un nome utente non già usato («Username già in uso.») e una password che rispetta le regole di [UC-ACC-01](UC-ACC-01-accedere.md) R17. Nome, cognome ed email sono facoltativi. | Blocco |
| R11 | Il ruolo proposto per un account nuovo è «Visualizzatore». | Automatico |
| R12 | Il nome utente distingue le maiuscole: «Mario» e «mario» possono essere due account diversi. | Automatico |
| R13 | Dopo la creazione non si possono più cambiare nome utente, nome, cognome ed email: si cambiano solo ruolo, stato e password. | Blocco |
| R14 | Il cambio di ruolo mostra il ruolo di partenza e quello di arrivo e chiede «Conferma il cambio di ruolo». | Conferma |
| R15 | Il nuovo ruolo vale subito su tutti i dispositivi della persona, senza che debba rientrare. | Automatico |
| R16 | «Disattiva» chiede «Disattivare l'utente Mario? Le sue sessioni vengono chiuse.»; dopo la conferma la persona esce subito da tutti i dispositivi e non può più entrare. | Conferma |
| R17 | Un account disattivato resta nell'elenco, filtro «Disattivati», e si riattiva con «Attiva». | Permesso |
| R18 | «Reimposta password» chiede la nuova password con le stesse regole di un account nuovo; la persona esce da tutti i dispositivi e rientra con la nuova. Un amministratore può reimpostare anche la propria. | Automatico |
| R19 | «Elimina» chiede «Eliminare l'utente Mario?» e non si può annullare. Vale solo per un account senza operazioni da conservare (R35). | Conferma · cambiata il 29/12/2026 |
| R20 | Si eliminano solo gli account che non hanno fatto nulla, o soltanto movimenti della coda, prenotazioni, link pubblici e invii di avvisi (R35). Dopo l'eliminazione, in quei dati il nome di chi li ha fatti resta vuoto; il registro attività conserva il nome utente. | Registro · cambiata il 29/12/2026 |
| R21 | Dopo una creazione, un cambio di ruolo, una disattivazione o una riattivazione il sistema offre di annullarla; annullare una creazione elimina l'account. | Automatico |
| R22 | Un account nuovo riceve le notifiche previste per il suo ruolo. Un cambio di ruolo **non** cambia le notifiche scelte: chi passa da «Tablet» a «Ufficio» non riceve gli avvisi dell'ufficio finché non li accende in «Impostazioni». | Automatico |
| R23 | Gli account della bilancia e del muletto non compaiono in «Utenti»: li gestisce il tecnico (vedi [UC-ACC-05](UC-ACC-05-dispositivi.md)). | Automatico |
| R24 | Il «Superuser» apre tutte le pagine, compresa «Configurazione». | Permesso |
| R25 | L'«Amministratore» apre tutte le pagine tranne «Configurazione». | Permesso |
| R26 | L'«Ufficio» apre tutte le pagine di lavoro, ma non «Utenti», «Regole amministrative», «Modelli di notifica» e «Configurazione». | Permesso |
| R27 | Il «Tablet» apre solo «Coda», «Prenotazioni», «Vista tablet», «Vista pubblica» e «Impostazioni», e parte da «Coda». Non vede prezzi né importi. | Permesso |
| R28 | Il «Mulettista» apre solo «Pesate», «Vista tablet», «Vista pubblica» e «Impostazioni», e parte da «Vista tablet». Scrive pesate senza prezzi, e il prezzo delle pesate non gli arriva (vedi [UC-CON-01](../conferimento/UC-CON-01-registrare-pesata.md)). | Permesso · cambiata il 29/12/2026 |
| R29 | Il «Mulettista» può creare un cliente nuovo mentre assegna una pesata, ma solo con il nome: senza codice fiscale, senza cellulare e mai come socio (vedi [UC-CLI-01](../clienti/UC-CLI-01-registrare-cliente.md)). | Permesso |
| R30 | Il «Visualizzatore» apre solo «Impostazioni» e «Vista pubblica», e parte da «Impostazioni»: non vede nessun dato del frantoio. | Permesso |
| R31 | Una pagina non permessa mostra «Accesso non autorizzato»; chi non può aprire la «Dashboard» viene portato alla pagina iniziale del suo ruolo. | Blocco |
| R32 | Sei operazioni sono degli amministratori, ma nelle «Regole amministrative» si possono estendere a tutto l'ufficio (vedi la tabella delle impostazioni). | Permesso · configurabile |
| R33 | Nella pagina di amministrazione tecnica, usata dall'installatore, un superuser può modificare gli account direttamente: lì non valgono i controlli di questa pagina (R7, R9) e non resta niente nel registro attività. Anche lì però un account con operazioni da conservare non si elimina, e non c'è l'eliminazione di più account insieme. | Permesso · cambiata il 29/12/2026 |
| R34 | Creazione, cambio di ruolo, attivazione o disattivazione, eliminazione e cambio di password restano nel «Registro attività», con chi li ha fatti. | Registro |
| R35 | Un account che compare come autore di operazioni da conservare (pesate, clienti, olio, incassi, documenti, registrazioni SIAN e tutto ciò che non è un movimento della coda, una prenotazione, un link pubblico o un invio di avvisi), o che ha confermato registrazioni SIAN, non si elimina: «L'utente ha operazioni da conservare: si disattiva, non si elimina.». Se è attivo, il sistema propone subito di disattivarlo (V5). | Blocco |
| R36 | «Tablet» e «Mulettista» vedono dei clienti solo numero, nome, comune e provincia, anche nelle pesate e nelle partite, e li cercano solo per numero, nome o comune (vedi [UC-CLI-04](../clienti/UC-CLI-04-consensi-privacy.md) R12, R13). | Permesso |
| R37 | Mentre una creazione, un cambio di ruolo, una disattivazione o una riattivazione è in corso, «Annulla ultima azione» non offre più l'operazione di prima: l'annullamento della nuova (per esempio «Riporta Mario al ruolo Ufficio») compare con la risposta. Se la nuova non riesce, torna quello di prima. | Automatico |

## Che cosa resta registrato
- Nel «Registro attività»: «Utente creato» (con il ruolo), «Ruolo cambiato» (da quale a quale ruolo), «Utente attivato o disattivato», «Password reimpostata», «Utente eliminato». Ogni riga dice chi l'ha fatta.
- La password non compare mai, né nel registro né altrove.

## Impostazioni che cambiano il comportamento
Tutte nelle «Regole amministrative», con due scelte: solo gli amministratori, oppure anche l'ufficio.

| Impostazione (dove si trova) | Valore iniziale | Effetto |
|---|---|---|
| «Chi corregge» (Regole amministrative › Conformità) | Amministratori | Chi corregge l'olio dopo la molitura ([UC-MOL-05](../molitura/UC-MOL-05-correggere-olio.md)) |
| «Possono rettificare» (Regole amministrative › Giacenze) | Solo gli amministratori | Chi registra perdite e giacenze iniziali e storna i movimenti delle botti ([UC-OLI-03](../olio/UC-OLI-03-botti-giacenze.md)); dal 02/01/2027 anche chi registra rotture e omaggi del prodotto confezionato ([UC-PRO-04](../prodotto/UC-PRO-04-magazzino-confezionato.md)) |
| «Chi chiude i punti» (Regole amministrative › Crediti e incassi) | Amministratori | Chi chiude i punti della riconciliazione ([UC-PAG-06](../pagamenti/UC-PAG-06-riconciliazione.md)) |
| «Chi conferma» (Regole amministrative › Registro SIAN) | Amministratori | Chi conferma, scarta e invia le registrazioni SIAN ([UC-SIA-02](../sian/UC-SIA-02-rivedere-confermare.md)) |
| «Chi storna un pagamento a un fornitore» (Regole amministrative › Conto proprio) | Amministratori | [UC-PRP-05](../conto-proprio/UC-PRP-05-pagare-fornitori.md) |
| «Chi annulla e registra i resi» (Regole amministrative › Banco) | Amministratori | Annulli e resi della vendita al banco ([UC-PRO-05](../prodotto/UC-PRO-05-vendita-banco.md)) |

## Casi d'uso collegati
- [UC-ACC-01 · Accedere al gestionale](UC-ACC-01-accedere.md): password, blocchi e accesso SSO.
- [UC-ACC-05 · Collegare e controllare i dispositivi](UC-ACC-05-dispositivi.md): gli account della bilancia e del muletto.
- [UC-CTR-03 · Il registro attività](../controllo/UC-CTR-03-registro-attivita.md): dove si leggono i cambi degli account.
- [UC-CTR-04 · Regole amministrative e soglie di legge](../controllo/UC-CTR-04-regole-soglie.md): le altre regole riservate agli amministratori.
- [UC-COM-03 · Notifiche per l'ufficio](../comunicazione/UC-COM-03-notifiche-ufficio.md): le notifiche di ogni ruolo.

## Domande per il frantoio
| ID | Domanda | Per chi | Perché la chiediamo |
|---|---|---|---|
| D1 | Chi dovrebbe usare il ruolo «Visualizzatore», e che cosa dovrebbe poter guardare (per esempio statistiche, coda, giacenze, senza poter cambiare nulla)? | Titolare | Oggi il visualizzatore non vede nessun dato (R30): la «Vista pubblica» si apre anche senza account. |
| D2 | Un amministratore deve poter creare altri amministratori, cambiare la loro password ed eliminarli? | Titolare | Oggi può (R6): reimpostando la password di un altro amministratore può entrare al suo posto. |
| D3 | Il programma ora fa così: un account che ha fatto operazioni da conservare non si elimina e il sistema propone di disattivarlo; si eliminano solo gli account che non hanno fatto nulla, o hanno toccato soltanto la coda, le prenotazioni, i link pubblici o gli avvisi (R20, R35). Va bene? | Titolare | Decisa dall'integratore il 30/12/2026 (scelta 38 del piano di ripresa): il titolare può cambiarla. Prima si poteva eliminare qualsiasi account, e nei dati si perdeva il nome di chi aveva fatto le operazioni. |
| D4 | Al banco e alla pesa lavorano persone che dovrebbero vedere meno dell'ufficio (per esempio niente crediti, SIAN, listino)? | Titolare | Oggi chi vende al banco o assegna i clienti alle pesate deve avere il ruolo «Ufficio», che apre quasi tutto (R26). |
| D5 | Vi serve poter correggere nome, cognome o email di un account dopo averlo creato? | Titolare | Oggi non si può (R13): bisogna eliminarlo e ricrearlo. |
| D6 | Quando una persona cambia ruolo, le sue notifiche devono diventare quelle del nuovo ruolo? | Titolare | Oggi restano quelle di prima (R22). |
| D7 | Va bene che tutto l'ufficio, e non solo gli amministratori, apra «Botti», «Listino», «Crediti aperti», «Registro SIAN» e «Registro attività»? | Titolare | Oggi l'ufficio vede tutte le pagine di lavoro (R26); le pagine non hanno un'impostazione per restringerle. |

<!-- tecnico -->
## Riferimenti tecnici
- Gestione utenti: `UserManagementViewSet` in `apps/backend/oilmill/views/users.py` (`GET/POST /api/v1/users/`, `PATCH /api/v1/users/{id}/update-role/` con `role` e `is_active`, `DELETE /api/v1/users/{id}/delete/`, `POST /api/v1/users/{id}/reset-password/`); dal commit b6e8b53 `permission_classes = [ManagesAccounts]` (`permissions.py`: ADMINS; il ruolo `superuser` nel corpo e un bersaglio superuser solo per un superuser, come permesso di oggetto in `_target`; 403 `superuser_required` con `SUPERUSER_ONLY`); dal commit 73c01c30 un `code` su ogni rifiuto (`username_taken`, `not_found`, `invalid_role`, `own_account`, `last_superuser`, `user_in_use`, `invalid_password`), con i testi in `offline.codes.*` per chi non usa l'italiano (ff28c3cf); dal commit 40d71018 `username_taken` è 409 (prima 400) e la creazione è in `transaction.atomic`: di due creazioni contemporanee dello stesso nome utente l'`IntegrityError` dell'indice unico dà 409 «Username già in uso.» alla seconda, non più un 500; gli audit con `services/audit.record` (fac4e8ad, al posto di `views/common._record_audit_event`); `_manageable_profiles` esclude gli utenti con `device_token`; `_is_last_active_superuser` conta solo `role=superuser`. `CreateUserSerializer` in `serializers.py` (password con `validate_password`, ruolo di default `viewer`). Ruolo e flag Django: `is_superuser` solo per superuser, `is_staff` per ADMINS.
- Disconnessione: `realtime.disconnect_user` (codice 4000 per il cambio di ruolo, 4401 per disattivazione, reset ed eliminazione). Il ruolo si legge dal database a ogni richiesta (`permissions.user_role` → `services/profiles._get_or_create_profile`, spostato da `views/common` nel commit 6001c2fd, che forza `superuser` se `User.is_superuser`).
- Matrice: `apps/backend/oilmill/permissions.py` (`ADMINS`, `STAFF`, `QUEUE_OPERATORS`, `INTAKE`, `CUSTOMER_READERS`, `CAPABILITIES`, `policy_roles`) e `apps/web-ui/src/capabilities.js` (`users.manage_superusers`, `POLICY_DEFAULTS`); pagine e pagina iniziale in `apps/web-ui/src/routes.jsx` (`ROUTES`, `LANDING_PAGE_BY_ROLE`, `canAccess`). Campi configurabili: `AdminPolicy.ROLE_FIELDS` (`oil_correction_roles`, `stock_adjustment_roles`, `reconciliation_close_roles`, `sian_confirm_roles`, `retail_void_roles`, `supplier_payment_void_roles`, tutti `db_default="admins"`), sezioni `compliance`, `stock`, `credits`, `sian`, `own_account`, `retail`. Dal commit 3215ee6c (#168) `stock_adjustment_roles` vale anche per rotture e omaggi del prodotto confezionato (`finished_goods.ADJUSTMENT_KINDS`, `MovementsView.get_permissions` in `views/labels.py`; la pagina non li offre senza `can(user, 'stock.adjust')`).
- Mulettista che crea un cliente: `POST /api/v1/weighings/{id}/assign-customer/` con `create_customer` (test `test_forklift_creates_customers_with_a_name_only`). Prezzo (R28): `WeighingSerializer.staff_only_fields` comprende `applied_price_per_kg` e `price_source` (commit 9038a21); il rifiuto di scriverlo è la classe `permissions.ForkliftSetsNoPrices` (commit 9a74fd41, prima `_forbid_forklift_pricing` dentro `views/weighings.py`), aggiunta da `WeighingViewSet.get_permissions` per `partial_update` e `manual_create`, con lo stesso 403 `permission_denied`. Clienti (R36): `CustomerSerializer.OPERATIONAL_FIELDS` e i filtri ridotti di `CustomerViewSet` (commit d22339b).
- Notifiche: `notification_prefs.default_preferences_for` alla creazione (`users.create`, `signals.create_user_profile`, che dal commit 3c85007b, #171, chiama `services/profiles._get_or_create_profile`); `services/accounts.ensure_user` le riallinea al cambio di ruolo, `update_role` e `sso._apply_role` no.
- Admin Django: `apps/backend/oilmill/admin.py` registra modelli di dominio; `Group` resta registrato da `django.contrib.auth.admin`; `User` dal commit ce8cc93 è `HistoryAwareUserAdmin` (sottoclasse di `UserAdmin`: niente eliminazione con `has_regulatory_history`, niente azione `delete_selected`), per il resto modificabile come prima.
- Account con storico (R19, R20, R35; commit ce8cc93, 613fb39): `services/audit.has_regulatory_history` (eventi con `retention_class=regulatory` e attore l'utente, o `SianOperation.confirmed_by`/`second_confirmed_by`) e `refuse_deleting_history` (409 `user_has_regulatory_history`, `suggested_action: deactivate`), chiamato in `UserManagementViewSet.delete`; elenco degli eventi tecnici in `audit_retention.TECHNICAL_EVENT_TYPES`. UI `UsersPage.jsx` (`KEPT_FOR_HISTORY`, conferma `keep`, `bulk_keep`), chiavi `users.codes.*`, `users.keep_*`, `users.bulk_keep_*`.
- UI: `apps/web-ui/src/pages/UsersPage.jsx` (`ROLES`, `grantableRoles`, `canManageUser`, `isSelf`, undo con `undoStore` e, dal commit b60c8748, dentro `withUndo` per creazione, ruolo e attivazione (R37), `OnlineOnly`); chiavi `users.*`, `role_*`, `nav.*`.
- Test: `apps/backend/oilmill/tests/test_permissions.py` (`test_role_matrix`, `test_superuser_cannot_lock_themselves_out`, `test_deactivated_user_loses_access_immediately_even_with_an_open_session`), `test_users.py` (caratterizzazione dei permessi, bb52a1e, e i `code`), `test_roles_devices.py`, `test_policy_roles.py`, `test_first_run.py`, `test_weighing_price.py` (prezzo assente per il mulettista); E2E `tests/e2e/users.spec.js`, `roles-and-shell.spec.js`.
- Specifiche: `docs/specs/fase-2-ux-offline.md` §2.3 (WP8) e §3.1 (gestione utenti mai offline); `docs/specs/amministrazione-sian-pacchetti.md` §1.3 (campi `*_roles`).

## Differenze trovate
| ID | Dove | Differenza | Proposta |
|---|---|---|---|
| X1 | R30 | `CLAUDE.md` e `attori.md` descrivono il viewer come «sola lettura» («guarda senza modificare»), ma in `routes.jsx` apre solo `settings` e `public_queue` (che è anche anonima) e il backend gli rifiuta ogni lettura di dominio (`test_role_matrix`: pesate e audit 403). Di fatto il ruolo non serve a nulla. | Definire con D1 un insieme di pagine in sola lettura (con capability `*.read` che includano `viewer`), oppure togliere il ruolo dalla scelta in «Utenti». |
| X2 | R33 | Nell'admin Django `User` e `Group` sono modificabili: si cambiano `is_superuser`, `is_active`, password ed eliminazioni senza audit, senza il controllo dell'ultimo superuser e senza aggiornare `UserProfile.role`. Togliendo `is_superuser` il ruolo resta `superuser` (i permessi pure); mettendolo, `_get_or_create_profile` forza il ruolo a `superuser`. **In parte risolta in ce8cc93 il 29/12/2026**: `HistoryAwareUserAdmin` non elimina gli account con operazioni da conservare e toglie l'eliminazione multipla; restano modificabili `is_superuser`, `is_active` e password, senza audit e senza il controllo dell'ultimo superuser, e si elimina ancora un account senza storico. | `admin.site.unregister(User, Group)`, oppure un `UserAdmin` in sola lettura; ogni modifica passa da `views/users.py`. |
| X3 | R12 | L'unicità del nome utente è controllata con `filter(username=...)` esatto, e `create_user` non applica `UnicodeUsernameValidator` (il serializer ha solo `CharField(max_length=150)`): si possono creare «Mario» e «mario», o nomi con spazi. Il contatore degli errori li tratta come lo stesso nome (casefold), l'SSO usa `iexact`. | Unicità `iexact` e validatore del nome utente in `CreateUserSerializer`; vedi [UC-ACC-01](UC-ACC-01-accedere.md) X4. |
| X4 | R22 | `update_role` e `sso._apply_role` non toccano `notification_preferences`, mentre `ensure_user` le riallinea al ruolo nuovo: un tablet promosso a ufficio non riceve `STAFF_TYPES` (crediti scaduti, scadenze SIAN, prenotazioni). | Riallineare ai default del nuovo ruolo, o aggiungere i tipi nuovi conservando le scelte; da decidere con D6. |
| X5 | R20 | 122 riferimenti a `User` sono `SET_NULL` (per esempio `Weighing.validated_by`): eliminare un account cancella l'attribuzione nei dati; resta solo `AuditEvent.actor_username`. Da verificare l'effetto sui controlli a quattro occhi del SIAN quando chi ha preparato una bozza viene eliminato. **Risolta in ce8cc93 e 613fb39 il 29/12/2026**, come nella proposta: il server rifiuta l'eliminazione di chi è attore di eventi regolatori o ha confermato registrazioni SIAN, e la pagina propone la disattivazione (R35). Restano eliminabili gli account con soli eventi tecnici, e i loro riferimenti `SET_NULL` si svuotano come prima. Da confermare con D3. | Rifiutare l'eliminazione di chi ha eventi di audit come attore (proponendo la disattivazione), da decidere con D3. |
| X6 | R6 | Un admin può reimpostare la password di un altro admin ed entrare al suo posto; l'evento `user.password_reset` resta, ma nessun avviso arriva alla persona. | Da decidere con D2: riservare ai superuser la gestione degli admin, come già per i superuser. |
| X7 | R28 | Il prezzo delle pesate arriva anche al mulettista: `WeighingSerializer` (`serializers.py`) ha `applied_price_per_kg` tra i campi e `StaffReaderMixin` toglie ai non STAFF solo `compliance` e `customer_credit`. Il mulettista non può scrivere il prezzo (`_forbid_forklift_pricing`), ma lo legge in ogni risposta di `GET /weighings/` e delle azioni; lo nasconde solo la colonna di `WeighingsPage.jsx`. **Risolta in 9038a21 il 29/12/2026**, come nella proposta: al mulettista la risposta non porta più `applied_price_per_kg` né `price_source` (R28). | Togliere `applied_price_per_kg` (e gli importi collegati) dalla risposta per chi non è STAFF, come già per `compliance`; test di matrice sul corpo della risposta. |
| X8 | R27, R28 | Tablet e mulettista ricevono l'anagrafica completa dei clienti (codice fiscale, partita IVA, telefoni, email, indirizzo, data di nascita): da `GET /customers/` e annidata in pesate e partite (`CustomerSerializer` toglie ai non STAFF solo codice SIAN, dati FatturaPA, commerciante e regime IVA). Dettagli in [UC-CLI-04](../clienti/UC-CLI-04-consensi-privacy.md). **Risolta in d22339b (Vista tablet in 8532b502) il 29/12/2026**, come nella proposta: numero, nomi, comune e provincia (R36); vedi UC-CLI-04 X1. | Una proiezione ridotta del cliente per i ruoli non STAFF (numero, nome, comune); da decidere con le domande di UC-CLI-04. |
| X9 | R1-R9 | `UserManagementViewSet` (`views/users.py`) dichiara solo `permissions.IsAuthenticated` e controlla il ruolo dentro ogni metodo (`_require_user_manager`), contro la regola di `CLAUDE.md` («i controlli stanno solo in `permissions.py`»). Il comportamento è giusto (403 per chi non è ADMINS), ma un metodo nuovo senza la chiamata resterebbe aperto a ogni utente. `CustomerViewSet` e `WeighingViewSet` invece dichiarano già `roles_required` (`views/customers.py:33`, `views/weighings.py:68`) e ripetono i controlli dentro i metodi: lì i controlli sono doppi, non l'unica difesa (vedi [UC-CLI-01](../clienti/UC-CLI-01-registrare-cliente.md) X8). **Risolta in b6e8b53 il 29/12/2026** (caratterizzazione in bb52a1e), come nella proposta: `ManagesAccounts` per i ruoli e il controllo sul bersaglio superuser come permesso di oggetto; stessi stati, il testo del rifiuto è quello del permesso (R5). | `permission_classes = [roles_required(*ADMINS)]` e i controlli sul bersaglio (superuser) in una permission di oggetto. |
| X10 | R32 | Quando un amministratore cambia nelle «Regole amministrative» chi può fare una delle sei operazioni, il server applica la regola subito, ma solo la pagina di chi ha salvato si aggiorna (`AdminPoliciesPage` → `refreshUser`). Gli altri utenti continuano a vedere o a non vedere i pulsanti come prima finché non ricaricano la pagina (`user.policy_roles` letto da `/auth/state/` all'avvio): pulsanti che poi danno «Permessi insufficienti», o pulsanti nascosti a chi ora può. | Un evento websocket `policy.changed` che fa rileggere `/auth/state/`, oppure rileggerlo a ogni ritorno sulla scheda del browser. |
