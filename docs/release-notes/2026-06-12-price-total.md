# Release notes — 2026-06-12

Changes:

- Pesate: aggiunto campo `Prezzo/kg` modificabile e nuovo campo `Totale (€)` collegato.
  - L'utente può modificare sia il prezzo per kg che il totale; i due campi sono sincronizzati (modificando uno si aggiorna l'altro).
  - Il salvataggio aggiorna `applied_price_per_kg` sul backend (valore inviato calcolato dal `Totale / net_kg` se l'utente ha modificato il totale).
- Comportamento automatico dei prezzi:
  - Alla creazione o validazione di una pesata, se non è presente `applied_price_per_kg`, il sistema imposta automaticamente il prezzo di default in base alla configurazione (`member_price_per_kg` o `non_member_price_per_kg`).
- Vista pubblica: le moliture completate restano visibili come "Pronto" fino a quando non vengono contrassegnate come ritirate.
- Interfaccia molitura: dopo il salvataggio dei litri, il valore mostrato nell'input resta esattamente quello inserito dall'operatore.

Tests:
- Aggiunti test automatici backend e e2e per coprire i nuovi flussi prezzo/totale e salvataggio.

Notes:
- Il prezzo predefinito è gestito in `AppConfiguration` (campi `member_price_per_kg` e `non_member_price_per_kg`).
