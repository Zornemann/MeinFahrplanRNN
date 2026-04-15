# RNN Bus App

Mobile Web-App (PWA) für Busverbindungen im RNN-/VRN-Gebiet mit optionalem Foto der Zielhaltestelle über Google Places.

## Was enthalten ist

- responsive Oberfläche für Smartphone und Desktop
- Verbindungssuche über VRN Open Service / TRIAS
- Haltestellen-Autocomplete über TRIAS
- nächste Abfahrten an einer Haltestelle
- optionales Zielhaltestellenfoto über Google Places API (New)
- PWA-Setup mit Manifest + Service Worker
- Render-Konfiguration (`render.yaml`)

## Was du noch brauchst

### 1) VRN / RNN API-Key
Beantrage einen API-Key für den VRN Open Service.

Danach setzt du in Render oder lokal:

```env
TRIAS_URL=https://www.vrn.de/service/entwickler/trias-live/
TRIAS_API_KEY=...
TRIAS_REQUESTOR_REF=RNNBusApp
```

### 2) Optional: Google Places API-Key
Für Haltestellenfotos:

```env
GOOGLE_PLACES_API_KEY=...
```

## Lokal starten

```bash
npm install
cp .env.example .env
npm start
```

Dann öffnen:

```text
http://localhost:3000
```

## Deployment auf Render

1. Repo nach GitHub pushen
2. In Render `New +` → `Web Service`
3. GitHub-Repo verbinden
4. Render erkennt `render.yaml`
5. Env Vars setzen:
   - `BASE_URL`
   - `TRIAS_URL`
   - `TRIAS_API_KEY`
   - `TRIAS_REQUESTOR_REF`
   - optional `GOOGLE_PLACES_API_KEY`
6. Deploy starten

## Für den Play Store

Diese Version ist eine PWA. Du kannst sie später als Android-App verpacken, zum Beispiel per Trusted Web Activity oder Capacitor.

## Wichtige Hinweise

- Die eigentliche Fahrtauskunft läuft über VRN/TRIAS. Ohne gültigen API-Key gibt es keine echten Verbindungsergebnisse.
- Die Foto-Funktion ist optional und hängt von passenden Google-Places-Treffern ab.
- Prüfe vor Livegang die Pflichtangaben und Attributionen der verwendeten Datenquellen.
