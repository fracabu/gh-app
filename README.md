# gh-app

Riesumare il profilo GitHub di fracabu e misurarlo in una schermata sola: pubblico, badge, npm e cose da fare.

## Usare la schermata

```
npm run collect
```

Poi apri `index.html` nel browser. Non serve un server e non ci sono dipendenze da installare: bastano Node e `gh` con il login fatto.

L'anello usa three.js dalla rete (WebGL). Ha un filo per ogni contributo reale: trascinalo per inclinarlo, passaci sopra per leggere il giorno. Senza rete o senza WebGL resta una versione 2D fissa con gli stessi dati.

## Da dove vengono i numeri

| Dato | Fonte |
|---|---|
| Follower, stelle, PR unite, contributi, pin | API GitHub |
| Visite e clone | API traffic di GitHub, solo 14 giorni: `data/history.json` li conserva giorno per giorno |
| Badge ottenuti | pagina pubblica `?tab=achievements`, perché non esiste un'API |
| Download e release | API npm e registry |
| Articoli | API pubblica di dev.to, senza chiave |
| Da fare | controllati sui file dei repo a ogni raccolta |

## Come leggerli

- **Download fuori dalle release:** per ogni pacchetto si tolgono il giorno di una release e quello dopo, che sono mirror e scanner. Quello che resta può comunque includere bot: circa 10-30 al mese è rumore di fondo di npm.
- **Non misurato non vuol dire zero:** una misura fallita resta vuota e viene segnalata in fondo alla pagina.
- **Soglie dei badge:** GitHub non le pubblica. Pull Shark, Galaxy Brain e la soglia base di Starstruck vengono da guide della community e possono cambiare. I livelli successivi di Starstruck non sono confermati e non vengono mostrati.
- **Pair Extraordinaire:** non si può misurare da qui.

## Raccolta automatica

`.github/workflows/collect.yml` raccoglie ogni giorno alle 05:00 UTC e salva in `data/`. Serve il secret `METRICS_TOKEN`, un token classico con scope `repo` e `read:user`: senza, il workflow salta la raccolta e lo segnala con un avviso.

## Cartella

I clone dei singoli repo (`fastify-api-key`, `fastify-webhook-verify`, `node-test-expect`, `fracabu`) stanno qui per comodità ma sono esclusi da git: ognuno ha il proprio remoto.
