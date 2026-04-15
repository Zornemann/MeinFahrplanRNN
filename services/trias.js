const { XMLParser } = require('fast-xml-parser');

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '',
  removeNSPrefix: true,
  trimValues: true,
  parseTagValue: true
});

function requiredEnv(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Umgebungsvariable ${name} fehlt.`);
  }
  return value;
}

function createTriasEnvelope(innerXml) {
  const requestorRef = process.env.TRIAS_REQUESTOR_REF || 'RNNBusApp';
  return `<?xml version="1.0" encoding="UTF-8"?>
<Trias version="1.2" xmlns="http://www.vdv.de/trias" xmlns:siri="http://www.siri.org.uk/siri">
  <ServiceRequest>
    <siri:RequestTimestamp>${new Date().toISOString()}</siri:RequestTimestamp>
    <siri:RequestorRef>${escapeXml(requestorRef)}</siri:RequestorRef>
    <RequestPayload>
      ${innerXml}
    </RequestPayload>
  </ServiceRequest>
</Trias>`;
}

async function callTrias(xml) {
  const endpoint = requiredEnv('TRIAS_URL');
  const apiKey = requiredEnv('TRIAS_API_KEY');

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/xml; charset=UTF-8',
      'Accept': 'application/xml,text/xml,*/*',
      'Authorization': apiKey,
      'X-Api-Key': apiKey
    },
    body: xml
  });

  const text = await response.text();
  if (!response.ok) {
    throw new Error(`TRIAS-Fehler (${response.status}): ${text.slice(0, 200)}`);
  }

  return parser.parse(text);
}

function asArray(value) {
  if (!value) return [];
  return Array.isArray(value) ? value : [value];
}

function getText(value) {
  if (value == null) return '';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  if (typeof value === 'object') {
    if (typeof value.Text === 'string') return value.Text;
    if (typeof value.text === 'string') return value.text;
    if (typeof value._ === 'string') return value._;
  }
  return '';
}

function buildLocationRef(stopName) {
  return `<LocationRef>
    <LocationName>
      <Text>${escapeXml(stopName)}</Text>
    </LocationName>
  </LocationRef>`;
}

function parsePlaces(doc) {
  const deliveries = asArray(doc?.Trias?.ServiceDelivery?.DeliveryPayload?.LocationInformationDelivery);
  const results = [];

  for (const delivery of deliveries) {
    const locations = asArray(delivery?.LocationResult);
    for (const item of locations) {
      const place = item?.StopPoint || item?.Address || item?.Poi;
      if (!place) continue;
      const stopPoint = place.StopPointRef || '';
      const locationName = getText(place.StopPointName || place.LocationName || item?.Complete ? item.Complete.StopPointName : '');
      const geoPosition = place?.GeoPosition || {};
      results.push({
        id: stopPoint || locationName,
        stopPointRef: stopPoint,
        name: locationName,
        lat: geoPosition?.Latitude || null,
        lng: geoPosition?.Longitude || null
      });
    }
  }

  const unique = new Map();
  for (const result of results) {
    const key = `${result.stopPointRef}|${result.name}`;
    if (!unique.has(key)) unique.set(key, result);
  }
  return Array.from(unique.values()).filter((item) => item.name);
}

async function searchStops(query) {
  const xml = createTriasEnvelope(`
<LocationInformationRequest>
  <InitialInput>
    <LocationName>
      <Text>${escapeXml(query)}</Text>
    </LocationName>
  </InitialInput>
  <Restrictions>
    <Type>stop</Type>
    <NumberOfResults>10</NumberOfResults>
  </Restrictions>
</LocationInformationRequest>`);

  const doc = await callTrias(xml);
  return parsePlaces(doc);
}

function parseTripLegs(legList) {
  const legs = asArray(legList?.TripLeg);
  return legs.map((leg) => {
    const timedLeg = leg?.TimedLeg || null;
    const transferLeg = leg?.TransferLeg || null;

    if (timedLeg) {
      const service = timedLeg.Service || {};
      const line = service.PublishedLineName || {};
      const departure = timedLeg.Board || {};
      const arrival = timedLeg.Alight || {};
      return {
        type: 'ride',
        line: getText(line),
        mode: getText(service.Mode),
        origin: getText(departure.StopPointName),
        destination: getText(arrival.StopPointName),
        departureTime: departure.ServiceDeparture?.TimetabledTime || departure.EstimatedDepartureTime || null,
        arrivalTime: arrival.ServiceArrival?.TimetabledTime || arrival.EstimatedArrivalTime || null,
        platform: getText(departure.StopPointRef),
        destinationDisplay: getText(service.DestinationText)
      };
    }

    if (transferLeg) {
      return {
        type: 'walk',
        durationSeconds: transferLeg.Duration || null,
        origin: getText(transferLeg.LegStart?.LocationName || transferLeg.LegStart?.StopPointName),
        destination: getText(transferLeg.LegEnd?.LocationName || transferLeg.LegEnd?.StopPointName)
      };
    }

    return null;
  }).filter(Boolean);
}

function parseTrips(doc) {
  const deliveries = asArray(doc?.Trias?.ServiceDelivery?.DeliveryPayload?.TripDelivery);
  const trips = [];

  for (const delivery of deliveries) {
    const tripResults = asArray(delivery?.TripResult);
    for (const result of tripResults) {
      const trip = result?.Trip;
      if (!trip) continue;
      const summary = trip?.TripLeg && asArray(trip.TripLeg).filter(Boolean);
      const firstTimedLeg = summary?.find((leg) => leg?.TimedLeg)?.TimedLeg;
      const lastTimedLeg = [...(summary || [])].reverse().find((leg) => leg?.TimedLeg)?.TimedLeg;
      trips.push({
        id: `trip-${trips.length + 1}`,
        durationSeconds: trip?.Duration || null,
        interchangeCount: trip?.InterchangeNumber ?? null,
        from: getText(firstTimedLeg?.Board?.StopPointName),
        to: getText(lastTimedLeg?.Alight?.StopPointName),
        departureTime: firstTimedLeg?.Board?.ServiceDeparture?.TimetabledTime || firstTimedLeg?.Board?.EstimatedDepartureTime || null,
        arrivalTime: lastTimedLeg?.Alight?.ServiceArrival?.TimetabledTime || lastTimedLeg?.Alight?.EstimatedArrivalTime || null,
        legs: parseTripLegs(trip),
      });
    }
  }

  return trips;
}

async function planTrip({ from, to, dateTime }) {
  const when = dateTime ? new Date(dateTime) : new Date();
  const xml = createTriasEnvelope(`
<TripRequest>
  <Origin>${buildLocationRef(from)}</Origin>
  <Destination>${buildLocationRef(to)}</Destination>
  <Params>
    <NumberOfResults>6</NumberOfResults>
    <IncludeTrackSections>false</IncludeTrackSections>
    <IncludeIntermediateStops>false</IncludeIntermediateStops>
  </Params>
  <DepArrTime>${when.toISOString()}</DepArrTime>
</TripRequest>`);

  const doc = await callTrias(xml);
  return parseTrips(doc);
}

function parseStopEvents(doc) {
  const deliveries = asArray(doc?.Trias?.ServiceDelivery?.DeliveryPayload?.StopEventDelivery);
  const items = [];

  for (const delivery of deliveries) {
    const events = asArray(delivery?.StopEventResult);
    for (const eventWrapper of events) {
      const stopEvent = eventWrapper?.StopEvent;
      if (!stopEvent) continue;
      items.push({
        line: getText(stopEvent?.Service?.PublishedLineName),
        destination: getText(stopEvent?.Service?.DestinationText),
        plannedTime: stopEvent?.ThisCall?.CallAtStop?.ServiceDeparture?.TimetabledTime || null,
        estimatedTime: stopEvent?.ThisCall?.CallAtStop?.EstimatedDepartureTime || null,
        stopName: getText(stopEvent?.ThisCall?.CallAtStop?.StopPointName)
      });
    }
  }

  return items;
}

async function getStopBoard({ stopName }) {
  const xml = createTriasEnvelope(`
<StopEventRequest>
  <Location>${buildLocationRef(stopName)}</Location>
  <Params>
    <NumberOfResults>10</NumberOfResults>
    <StopEventType>departure</StopEventType>
  </Params>
</StopEventRequest>`);

  const doc = await callTrias(xml);
  return parseStopEvents(doc);
}

function escapeXml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

module.exports = {
  searchStops,
  planTrip,
  getStopBoard
};
