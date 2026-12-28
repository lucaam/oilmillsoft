# Esiti delle revisioni

Qui vanno i file scaricati dai fascicoli di revisione, uno per persona e per giro di revisione.

**Nome del file**: `AAAA-MM-GG-<ruolo>-<iniziali>.md`, per esempio `2027-01-10-ufficio-mr.md`.

**Contenuto**: quello generato dal pulsante «Scarica le risposte».

```markdown
---
revisore: Ufficio MR
ruolo: Ufficio
data: 2027-01-10
codice: 3d385a0
---

# Esiti della revisione · Ufficio

## UC-CON-01 · Registrare la pesata delle olive (versione 1)

| ID | Esito | Nota o risposta |
|---|---|---|
| R11 | Da cambiare | Da noi il muletto pesa i cassoni vuoti a parte |
| D3 | Risposta | La assegna l'ufficio subito, dal tablet in pesa |
```

Se la revisione è su carta, chi la raccoglie ricopia le risposte in questo formato.

**Regole**
- Gli esiti non si modificano dopo la consegna: una persona che cambia idea consegna un nuovo file.
- Nessun dato personale dei clienti nelle note. Il nome di chi risponde basta in sigla.
- Quando un esito è stato esaminato, il caso d'uso cambia `stato` (vedi [README](../README.md#dalla-revisione-alla-modifica)); il file di esiti resta come storico.
