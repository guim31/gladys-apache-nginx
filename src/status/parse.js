// -----------------------------------------------------------------------------
// The two status pages, parsed into plain objects. Real answers in
// test/fixtures/status (Apache httpd 2.4.72 event and prefork, nginx 1.31).
//
// Apache httpd, mod_status machine-readable page (`/server-status?auto`):
//
//   www.example.org                     (first line: the host name, 2.4.35+)
//   ServerVersion: Apache/2.4.72 (Unix)
//   ServerMPM: event
//   Load1: 3.45 / Load5 / Load15        (2.4.35+)
//   Total Accesses: 40                  (ExtendedStatus On, the default since 2.3.6)
//   Total kBytes: 7
//   Uptime: 11
//   BusyWorkers: 1
//   IdleWorkers: 74
//   ConnsTotal: 0                       (event and worker MPM only)
//   Scoreboard: ____W__....
//
// `ReqPerSec` and `BytesPerSec` are averages since the start of Apache: the
// hub computes the current rates from `Total Accesses` and `Total kBytes`
// between two reads instead.
//
// nginx, ngx_http_stub_status_module (`stub_status;`):
//
//   Active connections: 1
//   server accepts handled requests
//    41 41 41
//   Reading: 0 Writing: 1 Waiting: 0
// -----------------------------------------------------------------------------

export const KINDS = Object.freeze({ APACHE: 'apache', NGINX: 'nginx' });

const number = (text) => {
  if (typeof text !== 'string' || text.trim() === '') {
    return null;
  }
  // Apache writes ".545455" for 0.545455.
  const value = Number(text.trim());
  return Number.isFinite(value) && value >= 0 ? value : null;
};

/**
 * @param {string} text the body of `/server-status?auto`
 * @returns {object|null} null when the text is not that page
 */
export function parseApache(text) {
  if (typeof text !== 'string') {
    return null;
  }
  const fields = new Map();
  for (const line of text.split(/\r?\n/)) {
    const at = line.indexOf(':');
    if (at > 0) {
      fields.set(line.slice(0, at).trim(), line.slice(at + 1).trim());
    }
  }
  const busy = number(fields.get('BusyWorkers'));
  const idle = number(fields.get('IdleWorkers'));
  // BusyWorkers and the scoreboard are on the page with ExtendedStatus Off too.
  if (busy === null || idle === null || !fields.has('Scoreboard')) {
    return null;
  }
  return {
    kind: KINDS.APACHE,
    version: (fields.get('ServerVersion') ?? '').slice(0, 80),
    mpm: (fields.get('ServerMPM') ?? '').slice(0, 20),
    uptime: number(fields.get('ServerUptimeSeconds') ?? fields.get('Uptime')),
    accesses: number(fields.get('Total Accesses')),
    kbytes: number(fields.get('Total kBytes')),
    busy,
    idle,
    connections: number(fields.get('ConnsTotal')),
    load1: number(fields.get('Load1')),
    load5: number(fields.get('Load5')),
    load15: number(fields.get('Load15')),
  };
}

/**
 * @param {string} text the body of a `stub_status` location
 * @returns {object|null} null when the text is not that page
 */
export function parseNginx(text) {
  if (typeof text !== 'string') {
    return null;
  }
  const active = text.match(/^\s*Active connections:\s*(\d+)\s*$/m);
  const totals = text.match(/server accepts handled requests\s*\r?\n\s*(\d+)\s+(\d+)\s+(\d+)/);
  const states = text.match(/Reading:\s*(\d+)\s+Writing:\s*(\d+)\s+Waiting:\s*(\d+)/);
  if (!active || !totals) {
    return null;
  }
  return {
    kind: KINDS.NGINX,
    active: Number(active[1]),
    accepts: Number(totals[1]),
    handled: Number(totals[2]),
    requests: Number(totals[3]),
    reading: states ? Number(states[1]) : null,
    writing: states ? Number(states[2]) : null,
    waiting: states ? Number(states[3]) : null,
  };
}

/**
 * The page of `kind`, or whichever of the two it is when `kind` is null.
 * @returns {object|null}
 */
export function parseStatus(text, kind = null) {
  if (kind === KINDS.APACHE) {
    return parseApache(text);
  }
  if (kind === KINDS.NGINX) {
    return parseNginx(text);
  }
  return parseApache(text) ?? parseNginx(text);
}
