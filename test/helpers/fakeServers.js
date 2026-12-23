// -----------------------------------------------------------------------------
// In-memory Apache and nginx servers behind the `request` seam of the client,
// starting from the real status pages of test/fixtures/status (Apache httpd
// 2.4.72 event and prefork, nginx 1.31), with the helpers the tests need to
// break things the way the Docker test did: traffic, a restart, the server
// down, the status page missing (404), forbidden (403), behind basic auth,
// a self-signed certificate.
// -----------------------------------------------------------------------------

import { readFileSync } from 'node:fs';

export const fixture = (name) =>
  readFileSync(new URL(`../fixtures/status/${name}`, import.meta.url), 'utf8');

export const FIXTURES = {
  apacheEvent: fixture('apache-2.4-event.txt'),
  apachePrefork: fixture('apache-2.4-prefork.txt'),
  nginx: fixture('nginx-1.31.txt'),
};

export const APACHE_HOST = '192.0.2.10';
export const NGINX_HOST = '192.0.2.20';
export const PREFORK_HOST = '192.0.2.30';

/** One web server: its kind, its counters, and how it fails. */
export class FakeServer {
  constructor(kind, { body, path, auth = null, https = false } = {}) {
    this.kind = kind;
    this.template = body ?? (kind === 'apache' ? FIXTURES.apacheEvent : FIXTURES.nginx);
    this.path = path ?? (kind === 'apache' ? '/server-status' : '/nginx_status');
    /** 'user:password' required in basic auth, or null. */
    this.auth = auth;
    this.https = https;
    /** 'down': nothing answers; a number: that HTTP status everywhere. */
    this.failure = null;
    this.requests = 0;
    this.kbytes = 7;
    this.active = 1;
    this.uptime = 11;
    this.busy = 1;
    this.idle = 74;
    // Index pages answer 200 at every other path (as the nginx test did).
    this.catchAll = true;
  }

  /** `count` requests (and `kbytes`) served since the last read, `seconds` later. */
  traffic(count, { kbytes = 0, seconds = 30 } = {}) {
    this.requests += count;
    this.kbytes += kbytes;
    this.uptime += seconds;
  }

  restart() {
    this.requests = 0;
    this.kbytes = 0;
    this.uptime = 1;
  }

  page() {
    if (this.kind === 'nginx') {
      return this.template
        .replace(/Active connections: \d+/, `Active connections: ${this.active}`)
        .replace(/\n \d+ \d+ \d+ \n/, `\n ${this.requests} ${this.requests} ${this.requests} \n`);
    }
    return this.template
      .replace(/^Total Accesses: \d+$/m, `Total Accesses: ${this.requests}`)
      .replace(/^Total kBytes: \d+$/m, `Total kBytes: ${this.kbytes}`)
      .replace(/^ServerUptimeSeconds: \d+$/m, `ServerUptimeSeconds: ${this.uptime}`)
      .replace(/^Uptime: \d+$/m, `Uptime: ${this.uptime}`)
      .replace(/^BusyWorkers: \d+$/m, `BusyWorkers: ${this.busy}`)
      .replace(/^IdleWorkers: \d+$/m, `IdleWorkers: ${this.idle}`);
  }

  answer(url, headers) {
    if (this.failure === 'down') {
      const error = new Error('connect ECONNREFUSED');
      error.code = 'ECONNREFUSED';
      throw error;
    }
    if (url.protocol === 'https:' && !this.https) {
      const error = new Error('wrong version number');
      error.code = 'ERR_SSL_WRONG_VERSION_NUMBER';
      throw error;
    }
    if (typeof this.failure === 'number') {
      return { status: this.failure, headers: {}, body: '<html>error</html>' };
    }
    if (url.pathname !== this.path) {
      return this.catchAll
        ? { status: 200, headers: {}, body: '<html>Welcome</html>' }
        : { status: 404, headers: {}, body: 'Not Found' };
    }
    if (this.auth) {
      const expected = `Basic ${Buffer.from(this.auth).toString('base64')}`;
      if (headers.authorization !== expected) {
        return { status: 401, headers: {}, body: 'Unauthorized' };
      }
    }
    if (this.kind === 'apache' && !url.search.includes('auto')) {
      return { status: 200, headers: {}, body: '<html><h1>Apache Server Status</h1></html>' };
    }
    // Like the real servers: the read itself is counted.
    this.requests += 1;
    return { status: 200, headers: {}, body: this.page() };
  }
}

/** Several servers by host, behind one `request` function. */
export class FakeWeb {
  constructor(servers = {}) {
    this.servers = new Map(Object.entries(servers));
    /** Every request: { url, headers, insecure }. */
    this.log = [];
    this.request = async (url, { headers = {}, insecure = false } = {}) => {
      const target = new URL(url);
      this.log.push({ url, headers, insecure });
      const server = this.servers.get(target.hostname);
      if (!server) {
        const error = new Error(`getaddrinfo ENOTFOUND ${target.hostname}`);
        error.code = 'ENOTFOUND';
        throw error;
      }
      if (target.protocol === 'https:' && server.https === 'self-signed' && !insecure) {
        const error = new Error('self-signed certificate');
        error.code = 'DEPTH_ZERO_SELF_SIGNED_CERT';
        throw error;
      }
      return server.answer(target, headers);
    };
  }

  get(host) {
    return this.servers.get(host);
  }
}
