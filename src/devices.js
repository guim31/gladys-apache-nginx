// -----------------------------------------------------------------------------
// Gladys devices, proposed in the Discovery tab once their server answered
// (the user adds the ones to follow, nothing is created on their behalf).
// One device per configured server, identified by its configuration slot:
//
//   every server
//     online               input/binary          1 the status page answers
//     active_connections   counter-sensor        Apache: ConnsTotal (event,
//                                                worker MPM), else BusyWorkers;
//                                                nginx: Active connections
//     requests_per_second  counter-sensor        between two reads, one decimal
//   Apache httpd only
//     busy_workers         counter-sensor        BusyWorkers
//     idle_workers         counter-sensor        IdleWorkers
//     traffic              datarate (kB/s)       between two reads (Total kBytes)
//     uptime               duration (days)       since the last (re)start
//     load_1/5/15          unknown               load averages of the machine
//                                                (Apache 2.4.35+)
//
// Requests per second and traffic need the counters of `ExtendedStatus On`
// (the default since Apache 2.3.6): without them the two features are left
// out. Category/type couples come from the core table (see
// test/gladys-rules.test.js); the core has no category for a load average:
// `unknown/unknown`, three of them, so their names show (the front shows the
// published name only when another feature of the device has the same type).
//
// Published with should_poll: false: the integration reads the servers on its
// own timer (src/hub.js), at the interval chosen in the configuration.
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES as CATEGORY,
  DEVICE_FEATURE_TYPES as TYPE,
  DEVICE_FEATURE_UNITS as UNIT,
} from '@gladysassistant/integration-sdk';
import { KINDS } from './status/parse.js';

export const SERVER_TYPE = 'server';

export const MODELS = Object.freeze({ [KINDS.APACHE]: 'Apache httpd', [KINDS.NGINX]: 'nginx' });
export const BRANDS = Object.freeze({ [KINDS.APACHE]: 'Apache', [KINDS.NGINX]: 'nginx' });

// Suffixes of the feature external ids: permanent once published.
export const KEYS = Object.freeze({
  ONLINE: 'online',
  ACTIVE_CONNECTIONS: 'active_connections',
  REQUESTS_PER_SECOND: 'requests_per_second',
  BUSY_WORKERS: 'busy_workers',
  IDLE_WORKERS: 'idle_workers',
  TRAFFIC: 'traffic',
  UPTIME: 'uptime',
  LOAD_1: 'load_1',
  LOAD_5: 'load_5',
  LOAD_15: 'load_15',
});

// Feature names, in the language chosen in the configuration (Gladys does not
// tell a device integration the user's language). Frozen at creation in Gladys.
export const NAMES = {
  en: {
    online: 'Online',
    active_connections: 'Active connections',
    requests_per_second: 'Requests per second',
    busy_workers: 'Busy workers',
    idle_workers: 'Idle workers',
    traffic: 'Traffic',
    uptime: 'Uptime',
    load_1: 'Load (1 min)',
    load_5: 'Load (5 min)',
    load_15: 'Load (15 min)',
  },
  fr: {
    online: 'En ligne',
    active_connections: 'Connexions actives',
    requests_per_second: 'Requêtes par seconde',
    busy_workers: 'Workers occupés',
    idle_workers: 'Workers libres',
    traffic: 'Trafic',
    uptime: 'Temps de fonctionnement',
    load_1: 'Charge (1 min)',
    load_5: 'Charge (5 min)',
    load_15: 'Charge (15 min)',
  },
  de: {
    online: 'Online',
    active_connections: 'Aktive Verbindungen',
    requests_per_second: 'Anfragen pro Sekunde',
    busy_workers: 'Belegte Worker',
    idle_workers: 'Freie Worker',
    traffic: 'Datenverkehr',
    uptime: 'Laufzeit',
    load_1: 'Last (1 Min.)',
    load_5: 'Last (5 Min.)',
    load_15: 'Last (15 Min.)',
  },
  es: {
    online: 'En línea',
    active_connections: 'Conexiones activas',
    requests_per_second: 'Peticiones por segundo',
    busy_workers: 'Workers ocupados',
    idle_workers: 'Workers libres',
    traffic: 'Tráfico',
    uptime: 'Tiempo de actividad',
    load_1: 'Carga (1 min)',
    load_5: 'Carga (5 min)',
    load_15: 'Carga (15 min)',
  },
};

// Display bounds (the core never applies them on write). Fixed: a bound that
// moves changes the device structure.
export const BOUNDS = Object.freeze({
  CONNECTIONS: 1_000_000,
  REQUESTS: 1_000_000,
  WORKERS: 100_000,
  TRAFFIC_KBPS: 10_000_000,
  UPTIME_DAYS: 36_500,
  LOAD: 1_000,
});

const namesOf = (language) => NAMES[language] ?? NAMES.en;

export const serverIds = (gladys, slot) => gladys.externalIds(SERVER_TYPE, String(slot));

/** The slot of a device external id, null when it is not one of ours. */
export function slotOf(gladys, externalId) {
  if (typeof externalId !== 'string') {
    return null;
  }
  const prefix = gladys.externalIds(SERVER_TYPE, '').device;
  const match = externalId.startsWith(prefix) && externalId.slice(prefix.length).match(/^(\d)$/);
  return match ? Number(match[1]) : null;
}

/**
 * What a server's device holds, from the last page read: its kind, and for
 * Apache whether the counters (ExtendedStatus) and the load are there.
 * Kept in /data, so the device is proposed again while the server is down.
 */
export function shapeOf(status) {
  if (status.kind === KINDS.NGINX) {
    return { kind: KINDS.NGINX, counters: true, load: false };
  }
  return {
    kind: KINDS.APACHE,
    counters: status.accesses !== null && status.kbytes !== null,
    load: status.load1 !== null && status.load5 !== null && status.load15 !== null,
  };
}

const feature = (name, externalId, category, type, min, max, unit) => ({
  name,
  external_id: externalId,
  category,
  type,
  read_only: true,
  has_feedback: false,
  keep_history: true,
  min,
  max,
  ...(unit ? { unit } : {}),
});

/**
 * The feature blueprints of a shape: [key, category, type, max, unit].
 * @returns {Array<[string, string, string, number, string?]>}
 */
function blueprints(shape) {
  const counter = (key, max) => [key, CATEGORY.COUNTER_SENSOR, TYPE.SENSOR.INTEGER, max];
  const list = [
    [KEYS.ONLINE, CATEGORY.INPUT, TYPE.SENSOR.BINARY, 1],
    counter(KEYS.ACTIVE_CONNECTIONS, BOUNDS.CONNECTIONS),
  ];
  if (shape.counters) {
    list.push(counter(KEYS.REQUESTS_PER_SECOND, BOUNDS.REQUESTS));
  }
  if (shape.kind !== KINDS.APACHE) {
    return list;
  }
  list.push(counter(KEYS.BUSY_WORKERS, BOUNDS.WORKERS), counter(KEYS.IDLE_WORKERS, BOUNDS.WORKERS));
  if (shape.counters) {
    list.push([
      KEYS.TRAFFIC,
      CATEGORY.DATARATE,
      TYPE.DATARATE.RATE,
      BOUNDS.TRAFFIC_KBPS,
      UNIT.KILOBYTES_PER_SECOND,
    ]);
  }
  list.push([KEYS.UPTIME, CATEGORY.DURATION, TYPE.DURATION.DECIMAL, BOUNDS.UPTIME_DAYS, UNIT.DAYS]);
  if (shape.load) {
    for (const key of [KEYS.LOAD_1, KEYS.LOAD_5, KEYS.LOAD_15]) {
      list.push([key, CATEGORY.UNKNOWN, TYPE.UNKNOWN.UNKNOWN, BOUNDS.LOAD]);
    }
  }
  return list;
}

/** The keys of the features a shape publishes. */
export const featureKeys = (shape) => blueprints(shape).map(([key]) => key);

/** The name of a server: the configured one, else the brand and the host. */
export function serverName(server, shape) {
  if (server.name) {
    return server.name;
  }
  const brand = shape ? BRANDS[shape.kind] : 'Web server';
  const host = server.url ? new URL(server.url).host : server.typed;
  return `${brand} ${host}`.slice(0, 60);
}

/** The discovery payload of a server. */
export function buildServerDevice(gladys, server, shape, language = 'en') {
  const ids = serverIds(gladys, server.slot);
  const names = namesOf(language);
  return {
    name: serverName(server, shape),
    external_id: ids.device,
    model: MODELS[shape.kind],
    should_poll: false,
    params: [],
    features: blueprints(shape).map(([key, category, type, max, unit]) =>
      feature(names[key], ids.feature(key), category, type, 0, max, unit),
    ),
  };
}

const round = (value, digits) => {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return null;
  }
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

/**
 * The values of a server device. `metrics` is null when the server does not
 * answer: only "online" (0) is sent, the others keep their last value.
 * @param {object|null} metrics src/hub.js metricsOf()
 */
export function serverValues(gladys, slot, shape, metrics) {
  const ids = serverIds(gladys, slot);
  const keys = new Set(featureKeys(shape));
  const values = { [KEYS.ONLINE]: metrics ? 1 : 0 };
  if (metrics) {
    Object.assign(values, {
      [KEYS.ACTIVE_CONNECTIONS]: metrics.connections,
      [KEYS.REQUESTS_PER_SECOND]: round(metrics.requestsPerSecond, 1),
      [KEYS.BUSY_WORKERS]: metrics.busyWorkers,
      [KEYS.IDLE_WORKERS]: metrics.idleWorkers,
      [KEYS.TRAFFIC]: round(metrics.trafficKbps, 1),
      [KEYS.UPTIME]: metrics.uptime === null ? null : round(metrics.uptime / 86_400, 2),
      [KEYS.LOAD_1]: round(metrics.load1, 2),
      [KEYS.LOAD_5]: round(metrics.load5, 2),
      [KEYS.LOAD_15]: round(metrics.load15, 2),
    });
  }
  return Object.entries(values)
    .filter(([key, state]) => keys.has(key) && state !== null && state !== undefined)
    .map(([key, state]) => ({ device_feature_external_id: ids.feature(key), state }));
}
