# Changelog ARCANEO

## 2.0.0

- Prima release della linea Foundry V14 (14.371) / D&D5e 6.1.2. La candidata 1.0.10 collaudata diventa 2.0.0; comportamento del modulo invariato. Manifest dedicato al ramo `v14`, download della release versionato, linea V13 separata.

## 1.0.10 (candidata non pubblicata)

- **Immagini:** fino a 10 MiB per file locale di Foundry e 5 MiB per file remoto già autorizzato, inclusi i valori esatti. Il limite è applicato sia al `Content-Length` quando presente sia ai byte effettivamente ricevuti. Gli URL inline `data:` rimangono a 2 MiB.
- **Budget:** 20 MiB per scheda, conteggiati sui raster distinti prima della codifica. Permette due locali da 10 MiB o un locale da 10 MiB più due remoti da 5 MiB, senza eliminare il tetto complessivo. Oltre i limiti resta il segnaposto. Restano invariati tempi, concorrenza, vincoli remoti su formato e dimensioni, riservatezza, autorizzazioni e apertura offline.
- **Consegna:** manifest con compatibilità verificata per Foundry 14.371 e D&D5e 6.1.2; URL di installazione e download dedicati alla release. Nessuna modifica grafica, nuova dipendenza, migrazione o altra modifica funzionale. Versione 1.0.9 preservata.

## 1.0.9

Candidata conclusiva derivata dal pacchetto 1.0.8 immutato. Nessuna nuova dipendenza, migrazione, telemetria, proxy o modifica all’identità grafica.

- **Oggetti non identificati:** scheda minimale in inventario, uguale per GM e proprietario. Solo alias e descrizione pubblici bonificati, quantità valida e icona generica. Nessun recupero dell’immagine originale, proprietà segreta, riferimento al documento, dettaglio di equipaggiamento, rarità, collegamento al contenitore o valore. Per prevenire deduzioni resta nascosto il peso totale se include oggetti non esposti integralmente.
- **Protezione da cambi di visibilità:** annulla il salvataggio se un oggetto presente all’inizio cambia tra identificato, non identificato o nascosto; ricontrolla e rimuove effetti legati tramite origine a oggetti privati. Il registro conserva solo immagini usate.
- **Immagini remote:** predefinita l’opzione attiva con solo `raw.githubusercontent.com`. Le impostazioni esistenti restano rispettate. Invariati HTTPS, CORS, blocco di redirect/credenziali/referrer/parametri, deduplicazione, soglie, segnaposto e funzionamento offline.
- **Riferimenti e attacchi senz’armi:** resa leggibile degli arricchimenti legacy senza esecuzione; il danno numerico zero non scompare quando D&D5e lo rappresenta come formula vuota con un tipo di danno.
- **Consegna:** manifest del collaudo senza certificazione anticipata e manifest inattivo per l’approvazione esatta 14.371 / 6.1.2. Licenza proprietaria e attribuzioni invariate.
