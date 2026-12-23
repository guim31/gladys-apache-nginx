// -----------------------------------------------------------------------------
// The status client on the real pages of Apache httpd 2.4.72 (event and
// prefork MPM) and nginx 1.31: parsing, the paths tried for a bare host, the
// kind recognized or chosen, and every error kind the Docker test met.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseServerUrl } from '../src/config.js';
import { ERROR_KINDS, StatusClient, candidates } from '../src/status/client.js';
import { parseApache, parseNginx, parseStatus } from '../src/status/parse.js';
import { APACHE_HOST, FIXTURES, FakeServer, FakeWeb, NGINX_HOST } from './helpers/world.js';

test('the machine-readable page of Apache httpd 2.4 (event MPM)', () => {
  assert.deepEqual(parseApache(FIXTURES.apacheEvent), {
    kind: 'apache',
    version: 'Apache/2.4.72 (Unix)',
    mpm: 'event',
    uptime: 11,
    accesses: 40,
    kbytes: 7,
    busy: 1,
    idle: 74,
    connections: 0,
    load1: 3.45,
    load5: 2.5,
    load15: 1.93,
  });
});

test('the prefork MPM has no ConnsTotal', () => {
  const status = parseApache(FIXTURES.apachePrefork);
  assert.equal(status.mpm, 'prefork');
  assert.equal(status.connections, null);
  assert.equal(status.idle, 4);
});

test('the stub_status page of nginx', () => {
  assert.deepEqual(parseNginx(FIXTURES.nginx), {
    kind: 'nginx',
    active: 1,
    accepts: 41,
    handled: 41,
    requests: 41,
    reading: 0,
    writing: 1,
    waiting: 0,
  });
});

test('each page is recognized, and nothing else is', () => {
  assert.equal(parseStatus(FIXTURES.apacheEvent).kind, 'apache');
  assert.equal(parseStatus(FIXTURES.nginx).kind, 'nginx');
  assert.equal(parseStatus(FIXTURES.nginx, 'apache'), null);
  assert.equal(parseStatus('<html><h1>Apache Server Status</h1></html>'), null);
  assert.equal(parseStatus('<html>Welcome to nginx!</html>'), null);
  assert.equal(parseStatus(''), null);
});

test('the address typed: a bare host, a copied URL, never credentials', () => {
  assert.equal(parseServerUrl('192.0.2.10'), 'http://192.0.2.10/');
  assert.equal(parseServerUrl(' web.lan:8080 '), 'http://web.lan:8080/');
  assert.equal(
    parseServerUrl('https://web.lan/server-status?refresh=5#top'),
    'https://web.lan/server-status?refresh=5',
  );
  assert.equal(parseServerUrl('http://user:pw@web.lan/'), null);
  assert.equal(parseServerUrl('ftp://web.lan'), null);
  assert.equal(parseServerUrl('http://'), null);
});

test('the paths tried: the usual ones for a bare host, the typed one otherwise', () => {
  assert.deepEqual(candidates('http://192.0.2.10/', 'auto'), [
    'http://192.0.2.10/server-status?auto',
    'http://192.0.2.10/nginx_status',
    'http://192.0.2.10/stub_status',
    'http://192.0.2.10/basic_status',
  ]);
  assert.deepEqual(candidates('http://192.0.2.10/', 'apache'), [
    'http://192.0.2.10/server-status?auto',
  ]);
  assert.deepEqual(candidates('http://192.0.2.10/status', 'auto'), [
    'http://192.0.2.10/status?auto',
  ]);
  assert.deepEqual(candidates('http://192.0.2.10/s?auto', 'apache'), ['http://192.0.2.10/s?auto']);
  assert.deepEqual(candidates('http://192.0.2.10/s?x=1', 'apache'), [
    'http://192.0.2.10/s?x=1&auto',
  ]);
  assert.deepEqual(candidates('http://192.0.2.10/ngx', 'nginx'), ['http://192.0.2.10/ngx']);
});

const clientFor = (web, host, options = {}) =>
  new StatusClient({ url: `http://${host}/`, request: web.request, ...options });

test('a bare host finds the page of either server, then keeps its path', async () => {
  const web = new FakeWeb({
    [APACHE_HOST]: new FakeServer('apache'),
    [NGINX_HOST]: new FakeServer('nginx', { path: '/stub_status' }),
  });
  const apache = await clientFor(web, APACHE_HOST).read();
  assert.equal(apache.status.kind, 'apache');
  const nginx = clientFor(web, NGINX_HOST);
  assert.equal((await nginx.read()).url, `http://${NGINX_HOST}/stub_status`);
  assert.equal(nginx.sent, 3, 'Apache path (index page), /nginx_status, /stub_status');
  await nginx.read();
  assert.equal(nginx.sent, 4, 'the path that answered, alone');
});

async function errorOf(promise) {
  try {
    await promise;
  } catch (err) {
    return err;
  }
  assert.fail('no error');
}

test('every failure has its kind, and no message holds the password', async () => {
  const server = new FakeServer('apache', { auth: 'gladys:s3cret' });
  server.catchAll = false;
  const web = new FakeWeb({ [APACHE_HOST]: server });

  const ok = await clientFor(web, APACHE_HOST, { username: 'gladys', password: 's3cret' }).read();
  assert.equal(ok.status.kind, 'apache');
  const noAuth = await errorOf(clientFor(web, APACHE_HOST).read());
  assert.equal(noAuth.kind, ERROR_KINDS.AUTH);
  const wrong = await errorOf(
    clientFor(web, APACHE_HOST, { username: 'gladys', password: 'nope' }).read(),
  );
  assert.equal(wrong.kind, ERROR_KINDS.AUTH);
  assert.ok(!/nope|s3cret|Basic/.test(wrong.message));

  server.failure = 403;
  assert.equal((await errorOf(clientFor(web, APACHE_HOST).read())).kind, ERROR_KINDS.FORBIDDEN);
  server.failure = 404;
  assert.equal((await errorOf(clientFor(web, APACHE_HOST).read())).kind, ERROR_KINDS.NOT_FOUND);
  server.failure = 503;
  assert.equal((await errorOf(clientFor(web, APACHE_HOST).read())).kind, ERROR_KINDS.UNREACHABLE);
  server.failure = 301;
  assert.equal((await errorOf(clientFor(web, APACHE_HOST).read())).kind, ERROR_KINDS.REDIRECT);
  server.failure = 500;
  assert.equal((await errorOf(clientFor(web, APACHE_HOST).read())).kind, ERROR_KINDS.HTTP);
  server.failure = 'down';
  assert.equal((await errorOf(clientFor(web, APACHE_HOST).read())).kind, ERROR_KINDS.UNREACHABLE);
  const unknown = await errorOf(clientFor(web, '198.51.100.1').read());
  assert.equal(unknown.kind, ERROR_KINDS.UNREACHABLE);
  assert.equal(unknown.message, 'ENOTFOUND');
});

test('a page that is not a status page, or of the other server', async () => {
  const web = new FakeWeb({
    [APACHE_HOST]: new FakeServer('apache'),
    [NGINX_HOST]: new FakeServer('nginx'),
  });
  const index = await errorOf(
    new StatusClient({ url: `http://${NGINX_HOST}/index.html`, request: web.request }).read(),
  );
  assert.equal(index.kind, ERROR_KINDS.NOT_STATUS);
  const other = await errorOf(clientFor(web, NGINX_HOST, { kind: 'apache' }).read());
  // Apache's path on the nginx test server is its index page.
  assert.equal(other.kind, ERROR_KINDS.NOT_STATUS);
  const chosen = await errorOf(
    new StatusClient({
      url: `http://${NGINX_HOST}/nginx_status`,
      kind: 'apache',
      request: web.request,
    }).read(),
  );
  assert.equal(chosen.kind, ERROR_KINDS.OTHER_KIND);
});

test('HTTPS: a self-signed certificate only with the option', async () => {
  const web = new FakeWeb({ [NGINX_HOST]: new FakeServer('nginx', { https: 'self-signed' }) });
  const url = `https://${NGINX_HOST}/nginx_status`;
  const refused = await errorOf(new StatusClient({ url, request: web.request }).read());
  assert.equal(refused.kind, ERROR_KINDS.TLS);
  const accepted = await new StatusClient({ url, request: web.request, insecure: true }).read();
  assert.equal(accepted.status.kind, 'nginx');
  assert.equal(web.log.at(-1).insecure, true);
});

test('a path that stops answering is looked for again at the next read', async () => {
  const server = new FakeServer('nginx', { path: '/stub_status' });
  const web = new FakeWeb({ [NGINX_HOST]: server });
  const client = clientFor(web, NGINX_HOST);
  await client.read();
  server.path = '/nginx_status';
  server.catchAll = false;
  assert.equal((await errorOf(client.read())).kind, ERROR_KINDS.NOT_FOUND);
  assert.equal((await client.read()).url, `http://${NGINX_HOST}/nginx_status`);
});
