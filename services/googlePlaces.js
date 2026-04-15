function requiredEnv(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Umgebungsvariable ${name} fehlt.`);
  }
  return value;
}

async function getStopPhoto({ stopName, lat, lng }) {
  if (!process.env.GOOGLE_PLACES_API_KEY) {
    return {
      available: false,
      reason: 'Kein Google-Places-API-Key hinterlegt.'
    };
  }

  const apiKey = requiredEnv('GOOGLE_PLACES_API_KEY');
  const queryText = lat && lng
    ? `${stopName} bus stop near ${lat},${lng}`
    : `${stopName} bus stop`;

  const searchResponse = await fetch('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': apiKey,
      'X-Goog-FieldMask': 'places.id,places.displayName,places.formattedAddress,places.photos'
    },
    body: JSON.stringify({
      textQuery: queryText,
      pageSize: 3,
      languageCode: 'de'
    })
  });

  const searchJson = await searchResponse.json();
  if (!searchResponse.ok) {
    throw new Error(searchJson?.error?.message || 'Google Places Suche fehlgeschlagen.');
  }

  const place = (searchJson.places || []).find((item) => Array.isArray(item.photos) && item.photos.length > 0);
  if (!place) {
    return {
      available: false,
      reason: 'Kein passendes Foto gefunden.'
    };
  }

  const photo = place.photos[0];
  const photoUrl = `${photo.name}/media?maxHeightPx=900&key=${encodeURIComponent(apiKey)}`;

  return {
    available: true,
    placeId: place.id,
    placeName: place.displayName?.text || stopName,
    address: place.formattedAddress || '',
    photoUrl,
    attribution: 'Foto über Google Places API'
  };
}

module.exports = { getStopPhoto };
