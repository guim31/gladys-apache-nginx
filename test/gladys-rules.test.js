// -----------------------------------------------------------------------------
// Conformity with the Gladys core, on every device discovered from the real
// status pages (test/fixtures/status: Apache httpd 2.4.72 event and prefork,
// nginx 1.31; Apache without ExtendedStatus and before 2.4.35, without load),
// in every feature-name language.
//
// The table (test/fixtures/gladys-feature-table.json) is extracted from the
// core code: a category/type couple missing there shows as "undefined" or
// without icon in Gladys, a poll frequency outside its list is a 400 on
// discovery, a feature without min/max is a 422 on "Add to Gladys".
// Do not loosen this test to make it pass: fix the integration.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { FIXTURES, FakeServer, FakeWeb, createWorld } from './helpers/world.js';

const table = JSON.parse(
  await readFile(new URL('./fixtures/gladys-feature-table.json', import.meta.url), 'utf8'),
);

// Apache with `ExtendedStatus Off` and before 2.4.35: no counters, no load.
const BARE_APACHE = FIXTURES.apachePrefork.replace(
  /^(Load\d+|Total [A-Za-z]+|CPU[A-Za-z]+|ReqPerSec|BytesPer[A-Za-z]+|DurationPerReq): .*\n/gm,
  '',
);

async function discover({ language, bodies }) {
  const web = new FakeWeb(
    Object.fromEntries(
      bodies.map(([kind, body], index) => [
        `192.0.2.${10 + index}`,
        new FakeServer(kind, { body }),
      ]),
    ),
  );
  const config = { language };
  bodies.forEach((_, index) => {
    config[`server_${index + 1}_url`] = `192.0.2.${10 + index}`;
  });
  const world = await createWorld({ web, config });
  // Two reads: the rates exist from the second one.
  await world.cycle();
  await world.app.stop();
  return world.fake.discoveredDevices;
}

const ALL = [
  ['apache', FIXTURES.apacheEvent],
  ['nginx', FIXTURES.nginx],
  ['apache', FIXTURES.apachePrefork],
];

const scenarios = [
  { label: 'English names', language: 'en', bodies: ALL },
  { label: 'French names', language: 'fr', bodies: ALL },
  { label: 'German names', language: 'de', bodies: ALL },
  { label: 'Spanish names', language: 'es', bodies: ALL },
  {
    label: 'Apache without ExtendedStatus nor load, French names',
    language: 'fr',
    bodies: [['apache', BARE_APACHE]],
  },
];
scenarios.forEach((scenario) => {
  scenario.models = scenario.bodies.map(([kind]) => (kind === 'apache' ? 'Apache httpd' : 'nginx'));
});

for (const scenario of scenarios) {
  test(`every discovered device follows the Gladys rules (${scenario.label})`, async () => {
    const devices = await discover(scenario);
    assert.deepEqual(
      devices.map((device) => device.model),
      scenario.models,
      'one device per server that answered',
    );
    assert.equal(
      new Set(devices.map((device) => device.external_id)).size,
      devices.length,
      'unique device external ids',
    );

    for (const device of devices) {
      const where = device.name;

      // should_poll: true if and only if poll_frequency is provided, in ms.
      if (device.poll_frequency === undefined) {
        assert.notEqual(device.should_poll, true, `${where}: should_poll without poll_frequency`);
      } else {
        assert.equal(device.should_poll, true, `${where}: poll_frequency without should_poll`);
        assert.ok(
          table.poll_frequencies_ms.includes(device.poll_frequency),
          `${where}: poll_frequency ${device.poll_frequency} is not one of ${table.poll_frequencies_ms}`,
        );
      }

      assert.ok(device.features.length > 0, `${where}: no feature`);
      const externalIds = new Set();
      const names = new Set();
      for (const feature of device.features) {
        const at = `${where} / ${feature.name}`;
        const pair = table.pairs[`${feature.category}/${feature.type}`];
        assert.ok(pair, `${at}: ${feature.category}/${feature.type} is not a couple Gladys knows`);
        assert.ok(
          pair.label_en && pair.label_fr && pair.icon,
          `${at}: couple without label or icon`,
        );

        assert.equal(typeof feature.min, 'number', `${at}: min must be a number`);
        assert.equal(typeof feature.max, 'number', `${at}: max must be a number`);
        assert.ok(
          Number.isFinite(feature.min) && Number.isFinite(feature.max),
          `${at}: finite min/max`,
        );
        assert.ok(feature.min <= feature.max, `${at}: min > max`);
        assert.equal(typeof feature.read_only, 'boolean', `${at}: read_only must be a boolean`);
        assert.equal(
          typeof feature.has_feedback,
          'boolean',
          `${at}: has_feedback must be a boolean`,
        );
        if (feature.unit !== undefined) {
          assert.ok(table.units.includes(feature.unit), `${at}: unknown unit ${feature.unit}`);
        }

        assert.ok(!externalIds.has(feature.external_id), `${at}: duplicate external_id`);
        externalIds.add(feature.external_id);
        assert.ok(!names.has(feature.name), `${at}: duplicate feature name on the device`);
        names.add(feature.name);
      }
    }
  });
}
