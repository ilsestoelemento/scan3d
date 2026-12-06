# Scan3D Misure

Web app per Galaxy S26 Ultra (Chrome per Android) per prendere le misure di un pezzo da stampare.

| Modalità | Precisione | Uso |
|---|---|---|
| **Misura da foto** | ±0,3–0,5 mm | contorni, fori, distanze e angoli di pezzi piatti o di una faccia |
| **Profondità stereo** (2 foto) | ±0,5–1 mm | altezze, spessori, distanze 3D: visione binoculare con il foglio come calibrazione |
| **Metro AR** (ARCore/WebXR) | ±3–10 mm | oggetti grandi, altezze, distanze nello spazio |
| **Scansione 3D completa** | guida | fotogrammetria con app esterne e messa in scala in Bambu Studio |

## Avvio sul telefono

Apri in **Chrome** sul Galaxy: **https://ilsestoelemento.github.io/scan3d/**
Poi menu ⋮ → **Aggiungi a schermata Home**. Dopo la prima apertura funziona anche offline: tutti i calcoli avvengono sul telefono.
Per il Metro AR serve **Google Play Services per AR** (Play Store).

Sviluppo in locale (facoltativo): `python serve.py` serve la cartella in HTTPS sulla rete di casa.

## Misura da foto: come ottenere misure precise

1. Pezzo appoggiato **sul foglio A4** (o con una carta di credito accanto, sullo stesso piano).
2. Foto **dall'alto, parallela al tavolo**, da 40–60 cm con lo **zoom 3×**: meno prospettiva, meno errore sui bordi rialzati.
3. Nell'app: tocca i **4 angoli del foglio** (ordine libero) → calibrazione con correzione della prospettiva.
4. Pizzica per ingrandire. Strumenti: **Contorno** (tocca i vertici, poi il primo per chiudere), **Foro** (3 punti sul bordo), **Distanza**, **Angolo**. Tocca = nuovo punto; trascina un punto = correggilo (la lente mostra il dettaglio).
5. **Misure → 🤖 Testo per Claude**: incollalo in Claude sul PC e il pezzo viene progettato con `cad_build`, poi slicing e stampa con il server Bambu MCP.
   In alternativa: **SVG** (contorno + fori, importabile in Bambu Studio), **STL** (estrusione del contorno), **JSON**, **foto annotata**.

Limiti: si misura sul piano del foglio. Per pezzi spessi misura il bordo che tocca il foglio; lo spessore prendilo col calibro o con una seconda foto di profilo.

## Profondità stereo: come funziona

Come due occhi. Due foto dello stesso pezzo da posizioni distanti 10–20 cm, con i 4 angoli del foglio visibili in entrambe.
Dal foglio l'app ricava, per ogni scatto, dove si trovava il telefono e come era orientato (focale dagli EXIF).
Tocchi un punto nella foto 1: l'app traccia nella foto 2 la **linea epipolare** (dove il punto deve trovarsi) e cerca da sola la corrispondenza.
Poi incrocia i due raggi visivi e ottiene la posizione 3D: **altezza sopra il foglio**, distanze 3D tra punti.

- Precisione tipica ±0,5–1 mm a 40 cm con 14 cm di base: l'app la mostra per ogni punto.
- Sugli **spigoli** del pezzo la ricerca automatica è ambigua (metà finestra vede il pezzo, metà il foglio): l'app lo segnala e mostra i candidati in arancione; tocca quello giusto.
- Le fotocamere del telefono distano solo 1–2 cm e hanno la stabilizzazione ottica: per questo si usa lo spostamento del telefono, non due obiettivi insieme. Obiettivi diversi nei due scatti sono comunque accettati.

## File

`index.html`, `styles.css` interfaccia · `app.js` misura da foto ed esportazioni · `geom.js` omografia, cerchi, triangolazione, STL · `ar.js` metro AR · `stereo.js`, `stereo-geom.js` profondità stereo · `viewer.js` visualizzatore foto · `sw.js` cache offline · `serve.py` server HTTPS in rete locale.
