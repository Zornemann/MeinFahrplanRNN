require('dotenv').config();

const express = require('express');
const path = require('path');
const cors = require('cors');
const { searchStops, planTrip, getStopBoard } = require('./services/trias');
const { getStopPhoto } = require('./services/googlePlaces');

const app = express();
const port = Number(process.env.PORT || 3000);
const baseUrl = process.env.BASE_URL || `http://localhost:${port}`;

app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    app: process.env.APP_NAME || 'RNN Bus App',
    hasTriasKey: Boolean(process.env.TRIAS_API_KEY),
    hasGooglePlacesKey: Boolean(process.env.GOOGLE_PLACES_API_KEY)
  });
});

app.get('/api/config', (_req, res) => {
  res.json({
    appName: process.env.APP_NAME || 'RNN Bus App',
    features: {
      stopPhotos: Boolean(process.env.GOOGLE_PLACES_API_KEY),
      tripPlanning: Boolean(process.env.TRIAS_API_KEY)
    },
    shareUrl: baseUrl
  });
});

app.get('/api/stops/search', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    if (!q || q.length < 2) {
      return res.status(400).json({ error: 'Bitte mindestens 2 Zeichen eingeben.' });
    }
    const stops = await searchStops(q);
    return res.json({ stops });
  } catch (error) {
    return res.status(500).json({ error: error.message || 'Haltestellen konnten nicht geladen werden.' });
  }
});

app.get('/api/trips', async (req, res) => {
  try {
    const from = String(req.query.from || '').trim();
    const to = String(req.query.to || '').trim();
    const dateTime = String(req.query.dateTime || '').trim();

    if (!from || !to) {
      return res.status(400).json({ error: 'Start und Ziel werden benötigt.' });
    }

    const trips = await planTrip({ from, to, dateTime });
    return res.json({ trips });
  } catch (error) {
    return res.status(500).json({ error: error.message || 'Verbindungen konnten nicht geladen werden.' });
  }
});

app.get('/api/stop-board', async (req, res) => {
  try {
    const stopName = String(req.query.stopName || '').trim();
    if (!stopName) {
      return res.status(400).json({ error: 'Haltestellenname fehlt.' });
    }

    const departures = await getStopBoard({ stopName });
    return res.json({ departures });
  } catch (error) {
    return res.status(500).json({ error: error.message || 'Abfahrten konnten nicht geladen werden.' });
  }
});

app.get('/api/stop-photo', async (req, res) => {
  try {
    const stopName = String(req.query.stopName || '').trim();
    const lat = String(req.query.lat || '').trim();
    const lng = String(req.query.lng || '').trim();

    if (!stopName) {
      return res.status(400).json({ error: 'Haltestellenname fehlt.' });
    }

    const photo = await getStopPhoto({ stopName, lat, lng });
    return res.json(photo);
  } catch (error) {
    return res.status(500).json({ error: error.message || 'Foto konnte nicht geladen werden.' });
  }
});

app.get('*', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(port, () => {
  console.log(`RNN Bus App läuft auf ${baseUrl}`);
});
