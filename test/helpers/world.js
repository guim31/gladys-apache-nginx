// -----------------------------------------------------------------------------
// A complete test world: the SDK's fake Gladys, fake web servers, a temporary
// /data and a manual clock, with the integration wired on top through
// registerHandlers. No timer runs: the tests read the servers with
// `world.hub.pollAll()` (or `world.cycle()`, which advances the clock first).
// -----------------------------------------------------------------------------

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { registerHandlers } from '../../src/app.js';
import { serverIds } from '../../src/devices.js';
import { Store } from '../../src/store.js';
import { APACHE_HOST, FakeServer, FakeWeb, NGINX_HOST } from './fakeServers.js';

// The integration logs every change; keep the test output readable.
process.env.LOG_LEVEL ??= 'silent';

/** A manual clock, shared by the hub and the tests. */
export function createClock(start = Date.UTC(2026, 11, 20, 10, 0, 0)) {
  const clock = {
    time: start,
    now: () => clock.time,
    advance(ms) {
      clock.time += ms;
    },
  };
  return clock;
}

export const defaultWeb = () =>
  new FakeWeb({
    [APACHE_HOST]: new FakeServer('apache'),
    [NGINX_HOST]: new FakeServer('nginx'),
  });

export const DEFAULT_CONFIG = {
  server_1_url: APACHE_HOST,
  server_2_url: `http://${NGINX_HOST}`,
  language: 'en',
};

export async function createWorld({
  clock = createClock(),
  web = defaultWeb(),
  config = DEFAULT_CONFIG,
  devices = [],
  connect = true,
  dataDir = mkdtempSync(join(tmpdir(), 'gladys-apache-nginx-')),
  timings = {},
  timers = false,
} = {}) {
  const gladys = createFakeGladys({ config, devices });
  const app = registerHandlers(gladys, {
    store: new Store(dataDir),
    request: web.request,
    timers,
    timings,
    now: clock.now,
  });
  if (connect) {
    await gladys.connect();
    await app.ready;
  }
  const world = { gladys, fake: gladys.fake, web, app, hub: app.hub, clock, dataDir };
  /** Advance the clock by one interval, then read every server. */
  world.cycle = async (ms = 30_000) => {
    clock.advance(ms);
    await app.hub.pollAll();
  };
  return world;
}

export const idsOf = (world, slot) => serverIds(world.gladys, slot);

/** Add discovered devices in Gladys, as the user would (all by default). */
export async function createDevices(world, filter = () => true) {
  for (const device of world.fake.discoveredDevices.filter(filter)) {
    await world.fake.deviceCreated(device);
  }
}

/** The last state published for a feature of a server, undefined if none. */
export function stateOf(world, slot, key) {
  const id = idsOf(world, slot).feature(key);
  const states = world.fake.states.filter((state) => state.device_feature_external_id === id);
  return states.at(-1)?.state;
}

export * from './fakeServers.js';
