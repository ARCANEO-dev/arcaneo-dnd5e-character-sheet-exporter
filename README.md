# ARCANEO – DnD5e Character Sheet Exporter 2.0.0

Versione 2.0.0 per Foundry VTT **14.371** e D&D5e **6.1.2**. Node.js **24.24.0** nell'ambiente di collaudo; il modulo gira nel browser, senza dipendenze aggiuntive.

## Installazione

- In Foundry Setup, apri Add-on Modules → Install Module e inserisci il manifest della versione 2.0.0:
  `https://raw.githubusercontent.com/ARCANEO-dev/arcaneo-dnd5e-character-sheet-exporter/v14/module.json`.
- In alternativa, a Foundry spento, estrai lo ZIP nella cartella `Data/modules/arcaneo-dnd5e-character-sheet-exporter`. Il file `module.json` deve risultare direttamente nella cartella del modulo. Prima conserva una copia della versione installata fuori da `Data/modules`.
- Abilita il modulo nel mondo e scegli **ARCANEO Export Shareable Sheet (HTML)** nei controlli dell'intestazione di un PG.
- Le versioni V13 e V14 hanno lo stesso ID e non possono coesistere nello stesso User Data. Il manifest V14 usa il ramo dedicato `v14` per gli aggiornamenti di questa linea; gli utenti V13 mantengono il proprio manifest.

## Scheda HTML e riservatezza

È una scheda di consultazione, non un backup reimportabile. Funziona offline: testo, stile, navigazione e immagini sono nel file; senza JavaScript il testo resta leggibile. I due link fissi nel footer non caricano niente all’apertura. Solo un clic esplicito apre la relativa pagina esterna.

Gli oggetti non identificati mostrano, anche nell’export del Master, solo il nome e la descrizione pubblici, se impostati, e la quantità valida. Se il nome manca compare `Unidentified item`. D&D5e 6.1.2 non separa l’immagine pubblica da quella originale, che potrebbe rivelare l’identità: usiamo un segnaposto senza richiederla. Proprietà, valori, riferimenti, effetti legati e immagini riservate non sono esportati. Biografia privata ed effetti occultati dal sistema restano esclusi. L’export ricontrolla gli effetti prima del salvataggio e conserva solo le immagini effettivamente referenziate. Le descrizioni passano per una lista di tag senza attributi; contenuti eseguibili, media e collegamenti dalle descrizioni non vengono trasferiti come risorse attive. I comandi Foundry non vengono eseguiti. Chiunque abbia il file può leggerlo: controlla dati personali o segreti scritti in campi normalmente pubblici e regole di occultamento di altri moduli.

## Immagini remote: attive per impostazione predefinita

Per una configurazione nuova, **Remote images** è attivo e l’unico host autorizzato è `raw.githubusercontent.com`. Le impostazioni già salvate nei mondi esistenti non vengono sovrascritte. Da Master puoi disattivare l’opzione e sostituire i nomi esatti dei domini (separati da spazio o virgola) in **Configure Settings → Module Settings → ARCANEO**. Non viene assegnata alcuna immagine a un personaggio: il dominio viene contattato durante l’export soltanto se una risorsa ammessa è già associata a un elemento esportabile. Autorizzare un dominio non conferisce diritti sugli asset; usa soltanto immagini proprie o autorizzate.

- Solo URL HTTPS assoluti sul dominio esatto, porta standard, niente credenziali nell’URL, parametri, frammenti, wildcard, redirect o proxy. Il browser deve accettare CORS. Il modulo non allega cookie, Authorization, referrer o dati della scheda alle richieste remote.
- Il destinatario vede comunque il percorso richiesto, il momento, l’IP e normalmente l’header Origin del browser. Non mettere segreti o dati personali nel percorso. Un dominio fidato può cambiare gestore o risposta DNS: la lista non sostituisce le regole del browser o della rete.
- PNG, JPEG e WebP statici per fonti remote: MIME, firma, controllo delle dimensioni dichiarate (massimo 4.096 pixel su ciascun lato e 4.194.304 pixel complessivi). Supporto locale preesistente per GIF e AVIF conservato. Non è una scansione antivirus.
- Limiti: 10 MiB per file locale servito da Foundry, 5 MiB per file remoto autorizzato; per gli URL inline `data:` rimangono 2 MiB. Il totale per scheda è 20 MiB di raster distinti prima della codifica Base64 (circa 26,7 MiB di Base64 al massimo, oltre al markup). Invariati deduplicazione per sorgente, 4 letture concorrenti, fino a 256 sorgenti ammesse, 6 s per richiesta entro una finestra di 18 s. Il tetto sui raster incorporati non è un limite alla RAM: download concorrenti, conversione Base64 e decodifica possono richiederne di più. In caso di assenza o rifiuto si mostra il segnaposto; i motivi aggregati nel footer non riportano nomi né URL. Dopo il download l’HTML non contatta le sorgenti.

## Materiali e riferimenti

- `CHANGELOG.md` per le modifiche della 2.0.0 e lo storico della 1.0.9.
- [GitHub](https://github.com/ARCANEO-dev/arcaneo-dnd5e-character-sheet-exporter) · [Patreon](https://www.patreon.com/ARCANEO) · [Scheda Foundry VTT](https://foundryvtt.com/packages/arcaneo-dnd5e-character-sheet-exporter).
- [Installazione dei moduli Foundry](https://foundryvtt.com/article/modules/) · [API ClientSettings V14](https://foundryvtt.com/api/v14/classes/foundry.helpers.ClientSettings.html).

Software © 2026 ARCANEO. Si applica `LICENSE.txt`. ARCANEO è un modulo indipendente, non ufficiale. I contenuti di terzi e il loro eventuale riutilizzo rimangono soggetti ai rispettivi diritti e licenze.
