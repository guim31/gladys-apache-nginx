// -----------------------------------------------------------------------------
// The hub against the SDK's fake Gladys and in-memory web servers built on
// the real status pages: discovery, states and rates, restarts, scene
// events (unreachable, back, request spikes), /data across restarts, the
// widget, the scene action, the connection status, calm logs, and the
// internal timer (Gladys#3198).
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { KEYS } from '../src/devices.js';
import { TRIGGERS, WIDGET_KEY } from '../src/hub.js';
import {
  APACHE_HOST,
  FIXTURES,
  FakeServer,
  FakeWeb,
  NGINX_HOST,
  createDevices,
  createWorld,
  idsOf,
  stateOf,
} from './helpers/world.js';

const keysOf = (device) => device.features.map((feature) => feature.external_id.split(':').pop());
const events = (world, key) => world.fake.sceneEvents.filter((event) => event.key === key);

test('one device per server, its features following what its page shows', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  const [apache, nginx] = world.fake.discoveredDevices;
  assert.equal(apache.name, `Apache ${APACHE_HOST}`);
  assert.equal(apache.external_id, idsOf(world, 1).device);
  assert.deepEqual(keysOf(apache), Object.values(KEYS));
  assert.equal(nginx.name, `nginx ${NGINX_HOST}`);
  assert.deepEqual(keysOf(nginx), ['online', 'active_connections', 'requests_per_second']);
  assert.ok(world.fake.discoveredDevices.every((device) => device.should_poll === false));

  const bare = FIXTURES.apachePrefork.replace(/^(Load\d+|Total [A-Za-z]+): .*\n/gm, '');
  const old = await createWorld({
    web: new FakeWeb({ [APACHE_HOST]: new FakeServer('apache', { body: bare }) }),
    config: { server_1_url: APACHE_HOST, server_1_name: 'Intranet' },
  });
  t.after(() => old.app.stop());
  const [device] = old.fake.discoveredDevices;
  assert.equal(device.name, 'Intranet');
  assert.deepEqual(keysOf(device), [
    'online',
    'active_connections',
    'busy_workers',
    'idle_workers',
    'uptime',
  ]);
  // French names by default.
  assert.equal(device.features[1].name, 'Connexions actives');
});

test('the states: everything at creation, then the rates between two reads', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  assert.equal(world.fake.states.length, 0, 'nothing for devices not added');
  await createDevices(world);
  assert.equal(stateOf(world, 1, KEYS.ONLINE), 1);
  assert.equal(stateOf(world, 1, KEYS.IDLE_WORKERS), 74);
  assert.equal(stateOf(world, 1, KEYS.LOAD_1), 3.45);
  assert.equal(stateOf(world, 2, KEYS.ONLINE), 1);
  assert.equal(stateOf(world, 2, KEYS.ACTIVE_CONNECTIONS), 0, 'its own connection left out');
  assert.equal(stateOf(world, 1, KEYS.REQUESTS_PER_SECOND), undefined, 'one read: no rate');

  world.web.get(APACHE_HOST).traffic(450, { kbytes: 915 });
  world.web.get(NGINX_HOST).traffic(61);
  world.web.get(NGINX_HOST).active = 8;
  await world.cycle(30_000);
  assert.equal(stateOf(world, 1, KEYS.REQUESTS_PER_SECOND), 15, 'its own reads left out');
  assert.equal(stateOf(world, 1, KEYS.TRAFFIC), 30.5);
  assert.equal(stateOf(world, 2, KEYS.REQUESTS_PER_SECOND), 2);
  assert.equal(stateOf(world, 2, KEYS.ACTIVE_CONNECTIONS), 7);

  // "Test the connection" a moment later keeps the rates.
  const ack = await world.fake.action('test_connection', {});
  assert.equal(ack.success, true);
  assert.match(ack.data.message.fr, /Apache 192\.0\.2\.10 : Apache httpd, en ligne, 15 req\/s/);
  assert.match(ack.data.message.de, /2 Anfr\.\/s, 7 Verbindung\(en\)$/);
});

test('a restart of the server gives no rate for one read, never a negative one', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  await createDevices(world);
  const apache = world.web.get(APACHE_HOST);
  apache.traffic(300);
  await world.cycle();
  const published = world.fake.states.length;
  apache.restart();
  await world.cycle();
  assert.ok(
    world.fake.states
      .slice(published)
      .every(
        (state) =>
          state.state >= 0 && !/requests_per_second/.test(state.device_feature_external_id),
      ),
  );
  apache.traffic(90);
  await world.cycle();
  assert.equal(stateOf(world, 1, KEYS.REQUESTS_PER_SECOND), 3);
});

test('a server down: two failed reads, then offline, an event, and back again', async (t) => {
  const world = await createWorld({ config: { server_1_url: NGINX_HOST, language: 'fr' } });
  t.after(() => world.app.stop());
  await createDevices(world);
  await world.fake.deviceUpdated({ ...world.fake.discoveredDevices[0], name: 'Blog' });
  const nginx = world.web.get(NGINX_HOST);
  nginx.failure = 'down';
  await world.cycle();
  assert.equal(stateOf(world, 1, KEYS.ONLINE), 1, 'one failed read is not an outage');
  assert.equal(events(world, TRIGGERS.UNREACHABLE).length, 0);
  await world.cycle();
  assert.equal(stateOf(world, 1, KEYS.ONLINE), 0);
  assert.deepEqual(events(world, TRIGGERS.UNREACHABLE)[0].data, {
    server: idsOf(world, 1).device,
    server_name: 'Blog',
    error: 'le serveur ne répond pas',
  });
  assert.equal(world.fake.transports.at(-1).transport, 'unreachable');
  assert.equal(world.fake.connectionStatus.connected, false);
  assert.equal(world.fake.connectionStatus.message.fr, 'le serveur ne répond pas');
  await world.cycle();
  assert.equal(events(world, TRIGGERS.UNREACHABLE).length, 1, 'announced once');

  nginx.failure = null;
  await world.cycle(10 * 60_000);
  assert.equal(stateOf(world, 1, KEYS.ONLINE), 1);
  assert.deepEqual(events(world, TRIGGERS.REACHABLE_AGAIN)[0].data, {
    server: idsOf(world, 1).device,
    server_name: 'Blog',
    downtime_minutes: 11,
  });
  assert.equal(world.fake.transports.at(-1).transport, 'local');
  assert.equal(world.fake.connectionStatus.connected, true);
});

test('request spikes: one event per step crossed, again once 20 % below', async (t) => {
  const world = await createWorld({ config: { server_1_url: NGINX_HOST } });
  t.after(() => world.app.stop());
  const nginx = world.web.get(NGINX_HOST);
  // The first rate ever computed only sets the steps (no announcement).
  nginx.traffic(30 * 20);
  await world.cycle();
  assert.equal(events(world, TRIGGERS.REQUEST_SPIKE).length, 0);
  nginx.traffic(30 * 120);
  await world.cycle();
  assert.deepEqual(
    events(world, TRIGGERS.REQUEST_SPIKE).map((event) => event.data.threshold),
    [50, 100],
  );
  assert.equal(events(world, TRIGGERS.REQUEST_SPIKE)[0].data.requests_per_second, 120);
  nginx.traffic(30 * 90);
  await world.cycle();
  assert.equal(events(world, TRIGGERS.REQUEST_SPIKE).length, 2, '90 is not 20 % below 100');
  nginx.traffic(30 * 70);
  await world.cycle();
  nginx.traffic(30 * 110);
  await world.cycle();
  assert.deepEqual(
    events(world, TRIGGERS.REQUEST_SPIKE).map((event) => event.data.threshold),
    [50, 100, 100],
  );
});

test('/data: an outage during a restart of the integration is still announced, once', async (t) => {
  const first = await createWorld({ config: { server_1_url: NGINX_HOST } });
  await first.app.stop();
  const web = first.web;
  web.get(NGINX_HOST).failure = 'down';
  const second = await createWorld({
    web,
    config: { server_1_url: NGINX_HOST },
    dataDir: first.dataDir,
  });
  t.after(() => second.app.stop());
  await second.cycle();
  assert.equal(events(second, TRIGGERS.UNREACHABLE).length, 1);
  // Its device is still proposed while it is down.
  assert.equal(second.fake.discoveredDevices.length, 1);

  // Another machine in the slot: nothing is known about it.
  web.servers.set('198.51.100.5', new FakeServer('apache'));
  await second.fake.configUpdated({ server_1_url: '198.51.100.5' });
  assert.equal(second.fake.discoveredDevices[0].model, 'Apache httpd');
  assert.equal(events(second, TRIGGERS.REACHABLE_AGAIN).length, 0);
});

test('a damaged /data file does not block the reads', async (t) => {
  const first = await createWorld();
  await first.app.stop();
  writeFileSync(
    join(first.dataDir, 'apache-nginx-state.json'),
    JSON.stringify({ servers: { 1: { shape: 'x', spikes: 'y' }, 9: null, x: 1 } }),
  );
  const second = await createWorld({ web: first.web, dataDir: first.dataDir });
  t.after(() => second.app.stop());
  assert.equal(second.fake.discoveredDevices.length, 2);
});

test('the widget: totals, offline servers first, within the budget, parts hidden', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  world.web.get(APACHE_HOST).traffic(150);
  await world.cycle();
  world.web.get(NGINX_HOST).failure = 403;
  await world.cycle();
  const ack = await world.fake.widgetGet(WIDGET_KEY, { settings: {}, language: 'fr' });
  assert.equal(ack.success, true, ack.error);
  const content = ack.data.content;
  validateWidgetContent(content);
  assert.equal(content.components.length, 4);
  const rows = content.components.find((component) => component.type === 'status').items;
  assert.deepEqual(
    rows.map((row) => [row.label, row.color]),
    [
      [`nginx ${NGINX_HOST}`, 'danger'],
      [`Apache ${APACHE_HOST}`, 'success'],
    ],
  );
  assert.match(rows[0].value, /^accès refusé \(403\)/);
  assert.ok(rows.every((row) => row.value.length <= 40));

  const bare = await world.fake.widgetGet(WIDGET_KEY, {
    settings: { show_totals: false, show_refresh: false, servers: [idsOf(world, 1).device] },
  });
  assert.deepEqual(
    bare.data.content.components.map((component) => component.type),
    ['status'],
  );

  const refresh = await world.fake.widgetAction(WIDGET_KEY, 'refresh', {}, { settings: {} });
  assert.equal(refresh.success, false);
  assert.match(refresh.error.fr, /^nginx 192\.0\.2\.20 : accès refusé/);
  world.web.get(NGINX_HOST).failure = null;
  const ok = await world.fake.widgetAction(WIDGET_KEY, 'refresh', {}, { settings: {} });
  assert.equal(ok.success, true, ok.error);
});

test('the scene action: figures, a server down is an answer, a foreign device a failure', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  world.web.get(APACHE_HOST).traffic(300);
  await world.cycle();
  const ok = await world.fake.sceneAction('get_server_status', { device: idsOf(world, 1).device });
  assert.deepEqual(ok.data.outputs, {
    reachable: true,
    server_type: 'Apache httpd',
    active_connections: 0,
    requests_per_second: 10,
    busy_workers: 1,
    sentence: `Apache ${APACHE_HOST}: Apache httpd, online, 10 req/s, 0 connection(s).`,
  });
  world.web.get(NGINX_HOST).failure = 'down';
  world.clock.advance(60_000);
  const down = await world.fake.sceneAction('get_server_status', {
    device: idsOf(world, 2).device,
  });
  assert.equal(down.data.outputs.reachable, false);
  assert.equal(down.data.outputs.sentence, `nginx ${NGINX_HOST}: the server does not answer.`);
  const foreign = await world.fake.sceneAction('get_server_status', { device: 'zigbee:lamp' });
  assert.equal(foreign.success, false);
  assert.equal(foreign.error.fr, "Cet appareil n'est pas un serveur web de cette intégration.");
});

test('the connection status says what to fix, as a multi-language object', async (t) => {
  const world = await createWorld({ config: {} });
  t.after(() => world.app.stop());
  assert.equal(world.fake.connectionStatus.connected, false);
  assert.match(world.fake.connectionStatus.message.fr, /^Saisissez l'adresse/);
  const ack = await world.fake.action('test_connection', {});
  assert.equal(ack.success, false);
  assert.match(ack.error.de, /^Gib die Adresse/);
  await world.fake.configUpdated({ server_1_url: 'http://user:pw@192.0.2.10/' });
  assert.match(world.fake.connectionStatus.message.en, /^Address not understood/);
});

async function captureLogs(t, level, fn) {
  const lines = [];
  const write = (chunk) => {
    lines.push(...String(chunk).split('\n').filter(Boolean));
    return true;
  };
  const before = process.env.LOG_LEVEL;
  process.env.LOG_LEVEL = level;
  const stdout = t.mock.method(process.stdout, 'write', write);
  const stderr = t.mock.method(process.stderr, 'write', write);
  try {
    await fn();
  } finally {
    stdout.mock.restore();
    stderr.mock.restore();
    process.env.LOG_LEVEL = before;
  }
  return lines;
}

test('a normal reading cycle writes nothing at the info level', async (t) => {
  const world = await createWorld();
  t.after(() => world.app.stop());
  await createDevices(world);
  const sent = world.fake.states.length;
  const lines = await captureLogs(t, 'info', async () => {
    for (let cycle = 0; cycle < 6; cycle += 1) {
      world.web.get(APACHE_HOST).traffic(100 + cycle * 7, { kbytes: 50 });
      world.web.get(NGINX_HOST).traffic(40 + cycle);
      await world.cycle();
    }
  });
  assert.ok(world.fake.states.length > sent, 'states were published');
  assert.deepEqual(lines, []);
});

test('a lasting failure writes one line, not one per read, and no credentials', async (t) => {
  const world = await createWorld({
    config: { server_1_url: APACHE_HOST, server_1_username: 'gladys', server_1_password: 'pw9' },
  });
  t.after(() => world.app.stop());
  world.web.get(APACHE_HOST).failure = 'down';
  const lines = await captureLogs(t, 'info', async () => {
    for (let cycle = 0; cycle < 5; cycle += 1) {
      await world.cycle();
    }
  });
  assert.equal(lines.length, 2, lines.join('\n')); // the error, then "unreachable"
  assert.ok(!/Basic|pw9|uthorization/.test(lines.join('\n')));
});

test('the internal timer reads the servers, without any poll from Gladys (Gladys#3198)', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const world = await createWorld({ timers: true });
  t.after(() => world.app.stop());
  await createDevices(world);
  const reads = world.web.log.length;
  world.web.get(NGINX_HOST).failure = 'down';
  for (let round = 0; round < 2; round += 1) {
    t.mock.timers.tick(30_000);
    // Let the reads and the publications settle.
    for (let i = 0; i < 20; i += 1) {
      await new Promise((resolve) => setImmediate(resolve));
    }
  }
  assert.ok(world.web.log.length >= reads + 4);
  assert.equal(stateOf(world, 2, KEYS.ONLINE), 0);
});

test('"answers again" only follows an announced outage (a server down at the first reads)', async (t) => {
  const web = new FakeWeb({ [NGINX_HOST]: new FakeServer('nginx') });
  web.get(NGINX_HOST).failure = 'down';
  const world = await createWorld({ web, config: { server_1_url: NGINX_HOST } });
  t.after(() => world.app.stop());
  await world.cycle();
  await world.cycle();
  web.get(NGINX_HOST).failure = null;
  await world.cycle();
  assert.equal(events(world, TRIGGERS.UNREACHABLE).length, 0);
  assert.equal(events(world, TRIGGERS.REACHABLE_AGAIN).length, 0);
  // From now on, an outage is announced, then its end.
  web.get(NGINX_HOST).failure = 'down';
  await world.cycle();
  await world.cycle();
  web.get(NGINX_HOST).failure = null;
  await world.cycle();
  assert.equal(events(world, TRIGGERS.UNREACHABLE).length, 1);
  assert.equal(events(world, TRIGGERS.REACHABLE_AGAIN).length, 1);
});

test('a clock set back starts the rate window again, without freezing the rates', async (t) => {
  const world = await createWorld({ config: { server_1_url: NGINX_HOST } });
  t.after(() => world.app.stop());
  await createDevices(world);
  const nginx = world.web.get(NGINX_HOST);
  nginx.traffic(300);
  await world.cycle();
  assert.equal(stateOf(world, 1, KEYS.REQUESTS_PER_SECOND), 10);
  world.clock.advance(-3600_000);
  nginx.traffic(600);
  await world.hub.pollAll();
  nginx.traffic(600);
  await world.cycle();
  assert.equal(stateOf(world, 1, KEYS.REQUESTS_PER_SECOND), 20);
});

test('an unexpected error during a user action is a readable failure', async (t) => {
  const world = await createWorld({ config: { server_1_url: NGINX_HOST } });
  t.after(() => world.app.stop());
  // A bug of the hub itself, not an answer of the server.
  world.hub.applySuccess = () => {
    throw new TypeError('boom');
  };
  world.clock.advance(60_000);
  const ack = await world.fake.sceneAction('get_server_status', { device: idsOf(world, 1).device });
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /^La lecture des serveurs a échoué/);
  const refresh = await world.fake.widgetAction(WIDGET_KEY, 'refresh', {}, { settings: {} });
  assert.match(refresh.error.en, /^Reading the servers failed/);
});
