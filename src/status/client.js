// -----------------------------------------------------------------------------
// Reads the status page of one web server: Apache httpd (mod_status,
// `?auto`) or nginx (stub_status), the kind chosen in the configuration or
// recognized from the page.
//
// The address typed by the user may stop at the host (`http://192.0.2.10`):
// the usual paths are then tried in turn, Apache's `/server-status` first,
// then nginx's `/nginx_status`, `/stub_status` and `/basic_status` (the
// example of the nginx documentation). The path that answered is kept until
// it fails with a 404 or another page; then they are tried again.
//
// Errors are HTTP or network facts sorted by kind (ERROR_KINDS), for the
// messages of src/texts.js; their message never holds a password.
// -----------------------------------------------------------------------------

import { httpRequest } from './http.js';
import { KINDS, parseStatus } from './parse.js';

export const SERVER_KINDS = Object.freeze({ AUTO: 'auto', ...KINDS });

export const ERROR_KINDS = Object.freeze({
  UNREACHABLE: 'unreachable',
  TLS: 'tls',
  AUTH: 'auth',
  FORBIDDEN: 'forbidden',
  NOT_FOUND: 'not_found',
  NOT_STATUS: 'not_status',
  OTHER_KIND: 'other_kind',
  REDIRECT: 'redirect',
  HTTP: 'http',
});

export class StatusError extends Error {
  /**
   * @param {string} kind one of ERROR_KINDS
   * @param {string} message for the logs (never a secret)
   */
  constructor(kind, message) {
    super(message);
    this.name = 'StatusError';
    this.kind = kind;
  }
}

const TLS_CODES = new Set([
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'CERT_HAS_EXPIRED',
  'ERR_TLS_CERT_ALTNAME_INVALID',
]);

export const APACHE_PATH = '/server-status';
export const NGINX_PATHS = ['/nginx_status', '/stub_status', '/basic_status'];

// The machine-readable page of mod_status: `?auto`, added to the typed query.
const withAuto = (url) => {
  const target = new URL(url);
  const args = target.search.slice(1).split('&');
  if (!args.some((arg) => arg.toLowerCase() === 'auto' || arg.toLowerCase().startsWith('auto='))) {
    target.search = target.search ? `${target.search}&auto` : '?auto';
  }
  return target.toString();
};

const at = (base, path) => {
  const target = new URL(base);
  target.pathname = path;
  return target.toString();
};

/**
 * The URLs to try, in order, for an address and a kind.
 * @param {string} base `http(s)://host[:port][/path][?query]`
 * @param {string} kind one of SERVER_KINDS
 * @returns {string[]}
 */
export function candidates(base, kind) {
  const url = new URL(base);
  const typedPath = url.pathname !== '/' || url.search !== '';
  if (typedPath) {
    // nginx ignores the query of a stub_status location: `?auto` serves both.
    return [kind === KINDS.NGINX ? url.toString() : withAuto(url)];
  }
  const apache = [withAuto(at(url, APACHE_PATH))];
  const nginx = NGINX_PATHS.map((path) => at(url, path));
  if (kind === KINDS.APACHE) {
    return apache;
  }
  if (kind === KINDS.NGINX) {
    return nginx;
  }
  return [...apache, ...nginx];
}

export class StatusClient {
  /**
   * @param {object} options
   * @param {string} options.url base address (src/config.js parseServerUrl)
   * @param {string} [options.kind] one of SERVER_KINDS
   * @param {string} [options.username] basic auth, optional
   * @param {string} [options.password]
   * @param {boolean} [options.insecure] accept a self-signed certificate
   * @param {Function} [options.request] HTTP seam (src/status/http.js)
   * @param {number} [options.timeoutMs]
   */
  constructor({
    url,
    kind = SERVER_KINDS.AUTO,
    username = '',
    password = '',
    insecure = false,
    request = httpRequest,
    timeoutMs = 10_000,
  }) {
    this.url = url;
    this.kind = kind;
    this.insecure = insecure;
    this.request = request ?? httpRequest;
    this.timeoutMs = timeoutMs;
    this.headers = { accept: 'text/plain, */*', 'user-agent': 'gladys-apache-nginx' };
    if (username) {
      const token = Buffer.from(`${username}:${password}`, 'utf8').toString('base64');
      this.headers.authorization = `Basic ${token}`;
    }
    /** The URL that answered last, tried first and alone. */
    this.resolved = null;
    /** Requests answered so far: the server counts them in its own figures. */
    this.sent = 0;
  }

  static networkError(err) {
    const raw = err?.cause?.code ?? err?.code;
    const code = typeof raw === 'string' ? raw : null;
    if (TLS_CODES.has(code) || /certificate|self.signed/i.test(err?.message ?? '')) {
      return new StatusError(ERROR_KINDS.TLS, `Certificate refused (${code ?? err.message})`);
    }
    if (code === 'EPROTO' || code === 'ERR_SSL_WRONG_VERSION_NUMBER') {
      return new StatusError(ERROR_KINDS.UNREACHABLE, `TLS handshake failed (${code})`);
    }
    return new StatusError(ERROR_KINDS.UNREACHABLE, code ?? err?.message ?? 'Network error');
  }

  /** One GET, the status page parsed. Throws a StatusError. */
  async fetch(url) {
    let response;
    try {
      response = await this.request(url, {
        headers: this.headers,
        insecure: this.insecure,
        timeoutMs: this.timeoutMs,
      });
    } catch (err) {
      throw StatusClient.networkError(err);
    }
    // Only a request the server answered is in its figures.
    this.sent += 1;
    const { status, body } = response;
    if (status === 401) {
      throw new StatusError(ERROR_KINDS.AUTH, 'Credentials refused or missing (HTTP 401)');
    }
    if (status === 403) {
      throw new StatusError(ERROR_KINDS.FORBIDDEN, 'Access denied (HTTP 403)');
    }
    if (status === 404) {
      throw new StatusError(ERROR_KINDS.NOT_FOUND, 'No page at this path (HTTP 404)');
    }
    // A reverse proxy in front of a stopped server answers 502, 503 or 504.
    if (status === 502 || status === 503 || status === 504) {
      throw new StatusError(ERROR_KINDS.UNREACHABLE, `Gateway error (HTTP ${status})`);
    }
    if (status >= 300 && status < 400) {
      throw new StatusError(ERROR_KINDS.REDIRECT, `Redirected (HTTP ${status})`);
    }
    if (status < 200 || status >= 300) {
      throw new StatusError(ERROR_KINDS.HTTP, `Unexpected answer (HTTP ${status})`);
    }
    const kind = this.kind === SERVER_KINDS.AUTO ? null : this.kind;
    const parsed = parseStatus(body, kind);
    if (parsed) {
      return parsed;
    }
    const other = kind ? parseStatus(body) : null;
    if (other) {
      throw new StatusError(ERROR_KINDS.OTHER_KIND, `This is the status page of ${other.kind}`);
    }
    throw new StatusError(ERROR_KINDS.NOT_STATUS, 'The page is not a status page');
  }

  /**
   * Read the status page.
   * @returns {Promise<{ url: string, status: object }>}
   */
  async read() {
    if (this.resolved) {
      try {
        return { url: this.resolved, status: await this.fetch(this.resolved) };
      } catch (err) {
        // Another page at this path now: look again at the next read.
        if (err.kind === ERROR_KINDS.NOT_FOUND || err.kind === ERROR_KINDS.NOT_STATUS) {
          this.resolved = null;
        }
        throw err;
      }
    }
    let notStatus = null;
    let lastError = null;
    for (const url of candidates(this.url, this.kind)) {
      try {
        const status = await this.fetch(url);
        this.resolved = url;
        return { url, status };
      } catch (err) {
        if (!(err instanceof StatusError)) {
          throw err;
        }
        // Another path may hold the page; anything else stops the search.
        if (err.kind === ERROR_KINDS.NOT_FOUND) {
          lastError = lastError ?? err;
        } else if (err.kind === ERROR_KINDS.NOT_STATUS) {
          notStatus = err;
        } else {
          throw err;
        }
      }
    }
    throw notStatus ?? lastError;
  }
}
