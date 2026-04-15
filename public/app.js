const state = {
  config: null,
  deferredPrompt: null,
  selectedTrip: null
};

const $ = (selector) => document.querySelector(selector);
const tripResults = $('#tripResults');
const photoPanel = $('#photoPanel');
const statusBadge = $('#statusBadge');

async function init() {
  await loadConfig();
  setupDateTimeDefault();
  setupAutocomplete('#fromStop', '#fromSuggestions');
  setupAutocomplete('#toStop', '#toSuggestions');
  bindEvents();
  registerServiceWorker();
}

async function loadConfig() {
  const response = await fetch('/api/config');
  state.config = await response.json();
  $('#appTitle').textContent = state.config.appName || 'RNN Bus App';
}

function setupDateTimeDefault() {
  const now = new Date();
  now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
  $('#dateTime').value = now.toISOString().slice(0, 16);
}

function bindEvents() {
  $('#tripForm').addEventListener('submit', onTripSubmit);
  $('#swapBtn').addEventListener('click', () => {
    const from = $('#fromStop').value;
    $('#fromStop').value = $('#toStop').value;
    $('#toStop').value = from;
  });
  $('#boardBtn').addEventListener('click', onBoardSearch);
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    state.deferredPrompt = event;
    $('#installBtn').classList.remove('hidden');
  });
  $('#installBtn').addEventListener('click', installApp);
}

async function onTripSubmit(event) {
  event.preventDefault();
  const params = new URLSearchParams({
    from: $('#fromStop').value.trim(),
    to: $('#toStop').value.trim(),
    dateTime: $('#dateTime').value
  });

  setStatus('lädt');
  tripResults.className = 'stack';
  tripResults.innerHTML = '';

  try {
    const response = await fetch(`/api/trips?${params.toString()}`);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Verbindungen konnten nicht geladen werden.');

    renderTrips(data.trips || []);
    setStatus(`${(data.trips || []).length} Treffer`);
  } catch (error) {
    renderError(tripResults, error.message);
    setStatus('Fehler');
  }
}

function renderTrips(trips) {
  if (!trips.length) {
    tripResults.className = 'stack empty-state';
    tripResults.textContent = 'Keine Verbindungen gefunden.';
    return;
  }

  const template = $('#tripTemplate');
  tripResults.innerHTML = '';
  tripResults.className = 'stack';

  trips.forEach((trip) => {
    const node = template.content.firstElementChild.cloneNode(true);
    node.querySelector('.trip-time').textContent = `${formatTime(trip.departureTime)} → ${formatTime(trip.arrivalTime)}`;
    node.querySelector('.trip-route').textContent = `${trip.from || 'Start'} → ${trip.to || 'Ziel'}`;
    node.querySelector('.trip-meta').textContent = `${trip.interchangeCount ?? 0} Umstiege`;

    const legsContainer = node.querySelector('.legs');
    trip.legs.forEach((leg) => {
      const div = document.createElement('div');
      div.className = 'leg-item';
      div.innerHTML = leg.type === 'ride'
        ? `<div><strong>${escapeHtml(leg.line || 'Bus')}</strong><div class="muted">${escapeHtml(leg.origin)} → ${escapeHtml(leg.destination)}</div></div><div>${formatTime(leg.departureTime)} - ${formatTime(leg.arrivalTime)}</div>`
        : `<div><strong>Fußweg</strong><div class="muted">${escapeHtml(leg.origin)} → ${escapeHtml(leg.destination)}</div></div><div>${formatDuration(leg.durationSeconds)}</div>`;
      legsContainer.appendChild(div);
    });

    node.querySelector('.show-photo-btn').addEventListener('click', () => {
      state.selectedTrip = trip;
      loadPhotoForTrip(trip);
    });
    tripResults.appendChild(node);
  });
}

async function loadPhotoForTrip(trip) {
  const lastRide = [...trip.legs].reverse().find((leg) => leg.type === 'ride');
  const stopName = lastRide?.destination || trip.to;
  if (!stopName) return;

  photoPanel.className = 'photo-panel empty-state';
  photoPanel.textContent = 'Foto wird geladen...';

  try {
    const params = new URLSearchParams({ stopName });
    const response = await fetch(`/api/stop-photo?${params.toString()}`);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Foto konnte nicht geladen werden.');

    if (!data.available) {
      photoPanel.className = 'photo-panel empty-state';
      photoPanel.textContent = data.reason || 'Kein Foto verfügbar.';
      return;
    }

    photoPanel.className = 'photo-panel';
    photoPanel.innerHTML = `
      <img src="${data.photoUrl}" alt="Haltestellenfoto für ${escapeHtml(data.placeName)}" />
      <div class="photo-meta">
        <strong>${escapeHtml(data.placeName)}</strong>
        <span class="muted">${escapeHtml(data.address || '')}</span>
        <span class="muted">${escapeHtml(data.attribution || '')}</span>
      </div>
    `;
  } catch (error) {
    photoPanel.className = 'photo-panel empty-state';
    photoPanel.textContent = error.message;
  }
}

async function onBoardSearch() {
  const stopName = $('#boardStop').value.trim();
  const boardResults = $('#boardResults');
  boardResults.innerHTML = '';

  if (!stopName) {
    renderError(boardResults, 'Bitte eine Haltestelle eingeben.');
    return;
  }

  try {
    const response = await fetch(`/api/stop-board?stopName=${encodeURIComponent(stopName)}`);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Abfahrten konnten nicht geladen werden.');

    const departures = data.departures || [];
    if (!departures.length) {
      boardResults.className = 'stack empty-state';
      boardResults.textContent = 'Keine Abfahrten gefunden.';
      return;
    }

    const template = $('#departureTemplate');
    boardResults.className = 'stack';
    departures.forEach((dep) => {
      const node = template.content.firstElementChild.cloneNode(true);
      node.querySelector('.dep-line').textContent = dep.line || 'Linie';
      node.querySelector('.dep-destination').textContent = dep.destination || 'Ziel unbekannt';
      node.querySelector('.dep-time').textContent = formatTime(dep.estimatedTime || dep.plannedTime);
      boardResults.appendChild(node);
    });
  } catch (error) {
    renderError(boardResults, error.message);
  }
}

function setupAutocomplete(inputSelector, suggestionsSelector) {
  const input = $(inputSelector);
  const container = $(suggestionsSelector);
  let debounce;

  input.addEventListener('input', () => {
    clearTimeout(debounce);
    const query = input.value.trim();
    if (query.length < 2) {
      container.innerHTML = '';
      return;
    }

    debounce = setTimeout(async () => {
      try {
        const response = await fetch(`/api/stops/search?q=${encodeURIComponent(query)}`);
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Haltestellen konnten nicht geladen werden.');

        renderSuggestions(container, data.stops || [], (stop) => {
          input.value = stop.name;
          container.innerHTML = '';
        });
      } catch (_error) {
        container.innerHTML = '';
      }
    }, 250);
  });

  document.addEventListener('click', (event) => {
    if (!container.contains(event.target) && event.target !== input) {
      container.innerHTML = '';
    }
  });
}

function renderSuggestions(container, items, onSelect) {
  if (!items.length) {
    container.innerHTML = '';
    return;
  }

  const list = document.createElement('div');
  list.className = 'suggestions-list';
  items.forEach((item) => {
    const button = document.createElement('div');
    button.className = 'suggestion-item';
    button.textContent = item.name;
    button.addEventListener('click', () => onSelect(item));
    list.appendChild(button);
  });
  container.innerHTML = '';
  container.appendChild(list);
}

function setStatus(text) {
  statusBadge.textContent = text;
}

function renderError(target, message) {
  target.className = 'stack empty-state';
  target.textContent = message;
}

async function installApp() {
  if (!state.deferredPrompt) return;
  await state.deferredPrompt.prompt();
  state.deferredPrompt = null;
  $('#installBtn').classList.add('hidden');
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
}

function formatTime(value) {
  if (!value) return '--:--';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value).slice(11, 16) || String(value);
  return date.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
}

function formatDuration(seconds) {
  const num = Number(seconds || 0);
  if (!Number.isFinite(num) || num <= 0) return 'zu Fuß';
  const minutes = Math.round(num / 60);
  return `${minutes} Min`;
}

function escapeHtml(value) {
  return String(value || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

init();
