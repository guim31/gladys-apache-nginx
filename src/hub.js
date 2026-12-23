// -----------------------------------------------------------------------------
// The hub: the status pages of the configured servers read on a timer of the
// container (the interval chosen in the configuration); the states of the
// added devices published when they change, the scene events fired on
// transitions, and the views the widget and the scene actions read.
//
// Gladys never polls these devices (should_poll: false): the interval goes up
// to 5 minutes, beyond the fixed list of the core scheduler, the rates need
// two reads at a known interval, and a device created without should_poll is
// never polled on Gladys 5.2 (Gladys#3198). The scene events fire for every
// configured server, added to Gladys or not.
//
// Per server, /data keeps the shape of its device (proposed again while the
// server is down), whether it answered and since when, and the request spike
// steps already announced (src/store.js).
// -----------------------------------------------------------------------------

import { DEVICE_TRANSPORTS, createLogger } from '@gladysassistant/integration-sdk';
import { displayAddress, normalizeConfig } from './config.js';
import {
  MODELS,
  buildServerDevice,
  serverIds,
  serverName,
  serverValues,
  shapeOf,
  slotOf,
} from './devices.js';
import { ProblemLog } from './problems.js';
import { StatusClient, StatusError } from './status/client.js';
import { KINDS } from './status/parse.js';
import {
  ActionFailure,
  CONNECTION_TEXT,
  ERROR_TEXT,
  REPORT_TEXT,
  formatNumber,
  labelled,
  pick,
  userRead,
} from './texts.js';

const logger = createLogger({ name: 'apache-nginx-hub' });

export const WIDGET_KEY = 'web_servers';

// Scene trigger keys (manifest `scene_triggers`): permanent once published.
export const TRIGGERS = Object.freeze({
  UNREACHABLE: 'server_unreachable',
  REACHABLE_AGAIN: 'server_reachable_again',
  REQUEST_SPIKE: 'request_spike',
});

// Steps of the "Request spike" trigger, in requests per second: the scene
// filters only compare for equality, so the user picks a step (manifest
// options, tied by test/manifest.test.js) and one event fires per step
// crossed. A step is announced again once the rate went 20 % below it.
export const SPIKE_STEPS = [10, 50, 100, 500, 1000, 5000];
export const SPIKE_REARM_RATIO = 0.8;

export const HUB_TIMINGS = {
  // An unchanged value is sent again this often: Gladys shows "no recent
  // value" after 48 hours.
  heartbeatMs: 12 * 3600_000,
  // A scene action reads the server again when the last read is older.
  freshMs: 15_000,
};

// Failed reads in a row before a server counts as unreachable: a restart (a
// few seconds) does not fire the scenes.
export const FAILURES_BEFORE_UNREACHABLE = 2;

// Shortest time between two reads for a rate (requests, traffic).
export const MIN_RATE_WINDOW_MS = 5_000;

const object = (value) => (value && typeof value === 'object' ? value : {});

// A hand-edited or damaged /data file must not block the reads.
function savedServer(entry) {
  const value = object(entry);
  const shape = object(value.shape);
  return {
    url: typeof value.url === 'string' ? value.url : null,
    shape: Object.values(KINDS).includes(shape.kind)
      ? { kind: shape.kind, counters: shape.counters === true, load: shape.load === true }
      : null,
    reachable: typeof value.reachable === 'boolean' ? value.reachable : null,
    since: Number.isFinite(value.since) ? value.since : null,
    spikes: Array.isArray(value.spikes)
      ? value.spikes.filter((step) => SPIKE_STEPS.includes(step))
      : [],
    spikesKnown: value.spikesKnown === true,
    // Whether "unreachable" was announced for the current outage: "answers
    // again" only follows an announced outage.
    announced: value.announced === true,
  };
}

const emptySaved = (url) => ({ ...savedServer({}), url });

export class WebHub {
  /**
   * @param {object} options
   * @param {object} options.gladys GladysIntegration (or the SDK's fake Gladys)
   * @param {object} options.store persistence (src/store.js)
   * @param {Function} [options.request] HTTP seam (src/status/http.js)
   * @param {boolean} [options.timers] the reading timer (off in tests)
   * @param {object} [options.timings] HUB_TIMINGS overrides
   * @param {() => number} [options.now]
   */
  constructor({ gladys, store, request, timers = true, timings, now }) {
    this.gladys = gladys;
    this.store = store;
    this.request = request;
    this.timersEnabled = timers;
    this.timings = { ...HUB_TIMINGS, ...timings };
    this.now = now ?? (() => Date.now());
    // Defaults until start(): a handler reached after a failed start still
    // answers with a readable message.
    this.config = normalizeConfig({});
    /** @type {Map<number, object>} the configured servers, by slot */
    this.records = new Map();
    this.saved = { servers: {} };
    this.transports = new Map();
    this.connection = null;
    this.discovered = null;
    this.pollTimer = null;
    this.stopped = false;
    // What fails again at every cycle (Gladys refusing, the reading loop):
    // one line when it starts, one when it ends.
    this.problems = new ProblemLog(logger);
  }

  // --- Lifecycle -------------------------------------------------------------

  async start(config) {
    const saved = object(object(await this.store.load()).servers);
    this.saved = {
      servers: Object.fromEntries(
        Object.entries(saved)
          .filter(([slot]) => /^\d$/.test(slot))
          .map(([slot, entry]) => [slot, savedServer(entry)]),
      ),
    };
    await this.reconfigure(config);
  }

  /** Gladys reconnected (it restarted): send everything again. */
  async resync(config) {
    this.gladys.forgetPublishedStates?.();
    this.transports.clear();
    this.connection = null;
    this.discovered = null;
    await this.reconfigure(config);
  }

  async reconfigure(config) {
    if (this.config.language !== config.language) {
      this.discovered = null; // new feature names for Discovery
    }
    this.config = config;
    const slots = new Set();
    for (const server of config.servers) {
      slots.add(server.slot);
      const signature = JSON.stringify([
        server.url,
        server.kind,
        server.username,
        server.password,
        config.allowSelfSigned,
      ]);
      const record = this.records.get(server.slot);
      if (record && record.signature === signature) {
        record.server = server; // a new name only
        continue;
      }
      this.records.set(server.slot, this.newRecord(server, signature));
      const key = String(server.slot);
      // Another machine in this slot: what was known about the previous one
      // means nothing (an http/https change is the same machine).
      const place = server.url ? displayAddress(server.url) : null;
      if (place && this.saved.servers[key]?.url !== place) {
        this.saved.servers[key] = emptySaved(place);
        this.store.save(this.saved);
      }
    }
    for (const slot of [...this.records.keys()]) {
      if (!slots.has(slot)) {
        this.records.delete(slot);
      }
    }
    for (const key of Object.keys(this.saved.servers)) {
      if (!slots.has(Number(key))) {
        delete this.saved.servers[key];
        this.store.save(this.saved);
      }
    }
    try {
      await this.pollAll({ publish: true });
    } finally {
      this.schedulePoll();
    }
  }

  newRecord(server, signature) {
    return {
      server,
      signature,
      client: server.url
        ? new StatusClient({
            url: server.url,
            kind: server.kind,
            username: server.username,
            password: server.password,
            insecure: this.config.allowSelfSigned,
            request: this.request,
          })
        : null,
      status: null,
      metrics: null,
      counters: null,
      error: null,
      failures: 0,
      readAt: 0,
      polling: null,
    };
  }

  async stop() {
    this.stopped = true;
    clearTimeout(this.pollTimer);
    await this.store.flush();
  }

  schedulePoll() {
    clearTimeout(this.pollTimer);
    if (this.stopped || !this.timersEnabled || this.records.size === 0) {
      return;
    }
    this.pollTimer = setTimeout(async () => {
      try {
        await this.pollAll();
        this.problems.recover('poll', 'Reading the servers works again');
      } catch (err) {
        this.problems.fail('poll', `Poll failed: ${err.message}`, 'error');
      }
      this.schedulePoll();
    }, this.config.pollIntervalMs);
  }

  // --- Reading the servers -----------------------------------------------------

  /** Read every server now and publish what changed. */
  async pollAll({ publish = false } = {}) {
    const changed = await Promise.all(
      [...this.records.values()].map((record) => this.poll(record)),
    );
    await this.afterChanges(changed.some(Boolean), { publish });
  }

  /** Read one server again when its last read is older than `freshMs` (scene actions). */
  async refreshIfStale(record) {
    if (record.client && this.now() - record.readAt >= this.timings.freshMs) {
      const changed = await this.poll(record);
      await this.afterChanges(changed);
    }
  }

  /**
   * Read one server and apply what changed. Concurrent calls share the read.
   * @returns {Promise<boolean>} whether the widget shows something new
   */
  poll(record) {
    if (!record.client) {
      return Promise.resolve(false);
    }
    if (!record.polling) {
      record.polling = this.read(record).finally(() => {
        record.polling = null;
      });
    }
    return record.polling;
  }

  async read(record) {
    let result;
    try {
      result = await record.client.read();
    } catch (err) {
      if (!(err instanceof StatusError)) {
        throw err;
      }
      return this.isCurrent(record) && this.applyFailure(record, err);
    }
    return this.isCurrent(record) && this.applySuccess(record, result.status);
  }

  /** A read of a server reconfigured meanwhile is stale. */
  isCurrent(record) {
    return this.records.get(record.server.slot) === record;
  }

  savedOf(record) {
    const key = String(record.server.slot);
    this.saved.servers[key] ??= emptySaved(
      record.server.url ? displayAddress(record.server.url) : null,
    );
    return this.saved.servers[key];
  }

  /**
   * The figures of a page, the rates computed from the counters of the
   * previous read. The reads of the integration itself are left out: its
   * requests, and its own connection on nginx (prefork Apache: its busy
   * worker).
   */
  metricsOf(record, status, now) {
    const apache = status.kind === KINDS.APACHE;
    const total = apache ? status.accesses : status.requests;
    const kbytes = apache ? status.kbytes : null;
    const uptime = apache ? status.uptime : null;
    const previous = record.counters;
    const seconds = previous ? (now - previous.at) / 1000 : 0;
    // Two reads a moment apart ("Test the connection" after a timer read):
    // too short a window for a rate, the last rates stand. A clock set back
    // (seconds < 0) starts the window again instead.
    const tooClose =
      previous &&
      previous.kind === status.kind &&
      seconds >= 0 &&
      seconds < MIN_RATE_WINDOW_MS / 1000;
    if (!tooClose) {
      record.counters = {
        kind: status.kind,
        at: now,
        total,
        kbytes,
        uptime,
        sent: record.client.sent,
      };
    }
    const keep = (key) => (tooClose ? (record.metrics?.[key] ?? null) : undefined);
    // A restart starts the counters again from zero.
    const comparable =
      previous &&
      previous.kind === status.kind &&
      seconds > 0 &&
      !(total !== null && previous.total !== null && total < previous.total) &&
      !(kbytes !== null && previous.kbytes !== null && kbytes < previous.kbytes) &&
      !(uptime !== null && previous.uptime !== null && uptime < previous.uptime);
    // Our own requests since the previous read (several when paths were tried).
    const own = previous ? record.client.sent - previous.sent : 0;
    const rate = (key, current, before, ownRequests = 0) =>
      keep(key) ??
      (comparable && !tooClose && current !== null && before !== null
        ? Math.max(0, current - before - ownRequests) / seconds
        : null);
    if (!apache) {
      return {
        connections: Math.max(0, status.active - 1),
        requestsPerSecond: rate('requestsPerSecond', total, previous?.total, own),
        busyWorkers: null,
        idleWorkers: null,
        trafficKbps: null,
        uptime: null,
        load1: null,
        load5: null,
        load15: null,
      };
    }
    return {
      connections: status.connections ?? Math.max(0, status.busy - 1),
      requestsPerSecond: rate('requestsPerSecond', total, previous?.total, own),
      busyWorkers: status.busy,
      idleWorkers: status.idle,
      trafficKbps: rate('trafficKbps', kbytes, previous?.kbytes),
      uptime,
      load1: status.load1,
      load5: status.load5,
      load15: status.load15,
    };
  }

  async applySuccess(record, status) {
    // Everything below up to the scene events is synchronous: a configuration
    // change cannot slip between the reading and the saved state it updates.
    const now = this.now();
    const saved = this.savedOf(record);
    const name = this.nameOf(record);
    let dirty = false;
    let widgetChanged = record.error !== null || record.readAt === 0;
    const events = [];

    const shape = shapeOf(status);
    if (JSON.stringify(shape) !== JSON.stringify(saved.shape)) {
      logger.info(
        `${name}: ${status.kind} status page read (${displayAddress(record.server.url)})`,
      );
      saved.shape = shape;
      dirty = true;
    } else if (record.error) {
      logger.info(`${name} answers again`);
    }
    if (record.status && record.status.kind !== status.kind) {
      record.counters = null;
    }
    record.status = status;
    record.metrics = this.metricsOf(record, status, now);
    record.error = null;
    record.failures = 0;
    record.readAt = now;

    if (saved.reachable !== true) {
      if (saved.reachable === false && saved.announced) {
        const minutes = Math.max(0, Math.round((now - (saved.since ?? now)) / 60_000));
        logger.info(`${name} is reachable again after ${minutes} min`);
        events.push([
          TRIGGERS.REACHABLE_AGAIN,
          { server: this.deviceId(record), server_name: name, downtime_minutes: minutes },
        ]);
      }
      saved.reachable = true;
      saved.announced = false;
      saved.since = now;
      dirty = true;
      widgetChanged = true;
    }

    const rps = record.metrics.requestsPerSecond;
    if (rps !== null) {
      dirty = this.spikeTransitions(record, saved, rps, name, events) || dirty;
    }
    logger.debug(`${name}: ${JSON.stringify(record.metrics)}`);

    // Written only when something changed: no wear of the SD card at every read.
    if (dirty) {
      this.store.save(this.saved);
    }
    for (const [key, data] of events) {
      await this.fire(key, data);
    }
    await this.publishStates(record);
    // The figures move at every read: the widget shows them.
    return widgetChanged || record.metrics.requestsPerSecond !== null;
  }

  /**
   * The request spike steps crossed upwards (announced) and downwards
   * (re-armed). The first rate ever computed for a server only sets the steps.
   * @returns {boolean} whether the saved state changed
   */
  spikeTransitions(record, saved, rps, name, events) {
    let changed = false;
    for (const step of SPIKE_STEPS) {
      const above = saved.spikes.includes(step);
      if (!above && rps >= step) {
        saved.spikes.push(step);
        changed = true;
        if (saved.spikesKnown) {
          // A figure crossing a step is no lifecycle event: debug only.
          logger.debug(`${name}: ${Math.round(rps)} requests per second (step ${step})`);
          events.push([
            TRIGGERS.REQUEST_SPIKE,
            {
              server: this.deviceId(record),
              threshold: step,
              server_name: name,
              requests_per_second: Math.round(rps * 10) / 10,
            },
          ]);
        }
      } else if (above && rps < step * SPIKE_REARM_RATIO) {
        saved.spikes = saved.spikes.filter((value) => value !== step);
        changed = true;
      }
    }
    if (!saved.spikesKnown) {
      saved.spikesKnown = true;
      changed = true;
    }
    return changed;
  }

  async applyFailure(record, err) {
    const saved = this.savedOf(record);
    const name = this.nameOf(record);
    const wasError = record.error?.kind;
    record.error = { kind: err.kind, message: err.message };
    record.failures += 1;
    record.readAt = this.now();
    if (wasError !== err.kind) {
      logger.warn(`${name}: ${err.message}`);
    }
    if (record.failures >= FAILURES_BEFORE_UNREACHABLE && saved.reachable !== false) {
      const wasReachable = saved.reachable === true;
      saved.reachable = false;
      saved.announced = wasReachable;
      saved.since = this.now();
      this.store.save(this.saved);
      if (wasReachable) {
        logger.info(`${name} is unreachable`);
        await this.fire(TRIGGERS.UNREACHABLE, {
          server: this.deviceId(record),
          server_name: name,
          error: pick(ERROR_TEXT[err.kind], this.config.language),
        });
      }
    }
    // "online" 0 once unreachable, and its heartbeat during a long outage
    // (the SDK skips the repeats).
    await this.publishStates(record);
    return wasError !== err.kind;
  }

  async fire(key, data) {
    try {
      await this.gladys.publishSceneEvent(key, data);
    } catch (err) {
      logger.warn(`Scene event ${key} refused: ${err.message}`);
    }
  }

  // --- Views of a server ---------------------------------------------------------

  deviceId(record) {
    return serverIds(this.gladys, record.server.slot).device;
  }

  createdDevice(record) {
    const id = this.deviceId(record);
    return (this.gladys.devices ?? []).find((device) => device.external_id === id) ?? null;
  }

  /** The name the user gave the device in Gladys, else the configured or default one. */
  nameOf(record) {
    const created = this.createdDevice(record);
    if (created?.name) {
      return String(created.name).slice(0, 60);
    }
    return serverName(record.server, this.savedOf(record).shape);
  }

  /** The model of a server: from its last page, else from /data, '' when never read. */
  modelOf(record) {
    const kind = record.status?.kind ?? this.savedOf(record).shape?.kind;
    return kind ? MODELS[kind] : '';
  }

  /** Whether the server counts as online (after a few failed reads in a row). */
  isOnline(record) {
    return record.status !== null && this.savedOf(record).reachable === true;
  }

  /** The record of a device external id, null when it is not one of ours. */
  find(externalId) {
    const slot = slotOf(this.gladys, externalId);
    return slot === null ? null : (this.records.get(slot) ?? null);
  }

  // --- Publishing to Gladys ----------------------------------------------------

  discoveredDevices() {
    const devices = [];
    for (const record of this.records.values()) {
      const shape = this.savedOf(record).shape;
      if (shape && record.server.url) {
        devices.push(buildServerDevice(this.gladys, record.server, shape, this.config.language));
      }
    }
    return devices;
  }

  /** Publish the Discovery list when it changed (a server read, a language…). */
  async publishDevices({ force = false } = {}) {
    const devices = this.discoveredDevices();
    const key = JSON.stringify(devices);
    if (!force && key === this.discovered) {
      return;
    }
    try {
      await this.gladys.publishDiscoveredDevices(devices);
      this.discovered = key;
      this.problems.recover('discovered', 'Discovered devices accepted again');
    } catch (err) {
      this.problems.fail('discovered', `Discovered devices refused: ${err.message}`);
    }
  }

  /** "Search" in the Discovery tab: read every server, publish the list again. */
  async rediscover() {
    await this.pollAll({ publish: true });
  }

  /**
   * The user added (or updated) a device: its states sent before were dropped
   * by Gladys, and a device deleted then added again needs its badge.
   */
  async onDeviceCreated(device) {
    this.transports.delete(device.external_id);
    this.gladys.forgetPublishedStates?.(device.external_id);
    for (const record of this.records.values()) {
      await this.publishStates(record);
    }
    await this.publishTransports();
    this.gladys.requestWidgetRefresh(WIDGET_KEY);
  }

  /** A device renamed or deleted: the widget shows the names given in Gladys. */
  onDeviceChanged() {
    this.gladys.requestWidgetRefresh(WIDGET_KEY);
  }

  /**
   * The states of a server, when its device is added. The SDK skips the
   * values Gladys already has (and sends an unchanged one again after
   * `heartbeatMs`).
   */
  async publishStates(record) {
    const shape = this.savedOf(record).shape;
    if (!shape || !this.createdDevice(record) || record.readAt === 0) {
      return;
    }
    const metrics = this.isOnline(record) ? record.metrics : null;
    // The first failed read keeps the last values: nothing to send.
    if (!metrics && this.savedOf(record).reachable !== false) {
      return;
    }
    const states = serverValues(this.gladys, record.server.slot, shape, metrics);
    try {
      await this.gladys.publishChangedStates(states, { heartbeat: this.timings.heartbeatMs });
      this.problems.recover('states', 'States accepted again');
    } catch (err) {
      this.problems.fail('states', `States refused: ${err.message}`);
    }
  }

  async afterChanges(widgetChanged, { publish = false } = {}) {
    await this.publishDevices({ force: publish });
    await this.publishTransports();
    await this.publishConnectionStatus();
    if (widgetChanged) {
      this.gladys.requestWidgetRefresh(WIDGET_KEY);
    }
  }

  /** The badge of the added devices: local, or unreachable. */
  async publishTransports() {
    const entries = [];
    for (const record of this.records.values()) {
      if (record.readAt === 0 || !this.createdDevice(record)) {
        continue;
      }
      const transport = this.isOnline(record)
        ? DEVICE_TRANSPORTS.LOCAL
        : DEVICE_TRANSPORTS.UNREACHABLE;
      // The first failed read keeps the badge, like the values.
      if (!this.isOnline(record) && this.savedOf(record).reachable !== false) {
        continue;
      }
      const externalId = this.deviceId(record);
      if (this.transports.get(externalId) !== transport) {
        entries.push({ external_id: externalId, transport });
      }
    }
    if (entries.length === 0) {
      return;
    }
    try {
      await this.gladys.publishTransports(entries);
      for (const entry of entries) {
        this.transports.set(entry.external_id, entry.transport);
      }
      this.problems.recover('transports', 'Transports accepted again');
    } catch (err) {
      this.problems.fail('transports', `Transports refused: ${err.message}`);
    }
  }

  /**
   * The status under the integration name: connected as soon as one server
   * answers (the badge of each device tells the others).
   */
  connectionStatus() {
    const records = [...this.records.values()];
    if (records.length === 0) {
      return { connected: false, message: CONNECTION_TEXT.noServer };
    }
    if (records.some((record) => !record.client)) {
      return { connected: false, message: CONNECTION_TEXT.invalidUrl };
    }
    if (records.some((record) => record.readAt > 0 && !record.error)) {
      return { connected: true };
    }
    const failing = records.find((record) => record.error);
    if (failing) {
      return { connected: false, message: ERROR_TEXT[failing.error.kind] };
    }
    return { connected: true };
  }

  /**
   * One line per server, in every language: its state and its figures.
   * @returns {Record<string, string>}
   */
  report(record) {
    const message = {};
    const name = this.nameOf(record);
    for (const [language, text] of Object.entries(REPORT_TEXT)) {
      if (!record.client) {
        message[language] = labelled(name, pick(CONNECTION_TEXT.invalidUrl, language), language);
        continue;
      }
      if (record.error) {
        message[language] = labelled(name, pick(ERROR_TEXT[record.error.kind], language), language);
        continue;
      }
      if (!record.status) {
        message[language] = labelled(name, text.waiting, language);
        continue;
      }
      const parts = [MODELS[record.status.kind], text.online];
      const { requestsPerSecond, connections } = record.metrics;
      if (requestsPerSecond !== null) {
        parts.push(text.requests(formatNumber(Math.round(requestsPerSecond * 10) / 10, language)));
      }
      parts.push(text.connections(connections));
      message[language] = labelled(name, parts.join(', '), language);
    }
    return message;
  }

  /** "Test the connection": read every server now, one line each. */
  async testConnection() {
    if (this.records.size === 0) {
      throw new ActionFailure(CONNECTION_TEXT.noServer);
    }
    await userRead(() => this.pollAll({ publish: true }), logger);
    const records = [...this.records.values()];
    const lines = records.map((record) => this.report(record));
    const message = Object.fromEntries(
      Object.keys(REPORT_TEXT).map((language) => [
        language,
        lines.map((line) => line[language]).join(' · '),
      ]),
    );
    // Gladys shows a returned message in green, a thrown one in red.
    if (records.some((record) => !record.client || record.error)) {
      throw new ActionFailure(message);
    }
    return message;
  }

  async publishConnectionStatus() {
    const status = this.connectionStatus();
    const key = JSON.stringify(status);
    if (key === this.connection) {
      return;
    }
    try {
      await this.gladys.setConnectionStatus(status.connected, status.message);
      this.connection = key;
      this.problems.recover('connection', 'Connection status accepted again');
    } catch (err) {
      this.problems.fail('connection', `Connection status refused: ${err.message}`);
    }
  }
}
