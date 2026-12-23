// -----------------------------------------------------------------------------
// Integration configuration: defaults (they mirror the `default` values of the
// manifest `config_schema`, see test/manifest.test.js) and normalization, so
// the rest of the code never deals with strings, blanks or `undefined`.
//
// Up to three web servers, each in its own slot. The slot number is part of
// the device identity: changing the address of a slot (a new IP, a name
// instead of an IP, HTTPS) keeps the device and its history.
// (Adapted from guim31/gladys-glances.)
// -----------------------------------------------------------------------------

import { SERVER_KINDS } from './status/client.js';

export const LANGUAGES = ['en', 'fr', 'de', 'es'];

export const SLOTS = [1, 2, 3];

export const KIND_VALUES = Object.values(SERVER_KINDS);

// Refresh intervals offered in the configuration, in seconds.
export const POLL_INTERVALS = ['15', '30', '60', '120', '300'];

export const DEFAULT_CONFIG = {
  ...Object.fromEntries(
    SLOTS.flatMap((slot) => [
      [`server_${slot}_url`, ''],
      [`server_${slot}_type`, SERVER_KINDS.AUTO],
      [`server_${slot}_username`, ''],
      [`server_${slot}_password`, ''],
      [`server_${slot}_name`, ''],
    ]),
  ),
  poll_interval: '30',
  allow_self_signed: false,
  language: 'fr',
};

export const MAX_NAME_LENGTH = 40;

/**
 * Parse the address typed by the user into a base URL: a bare host or IP
 * (`192.0.2.10`), `host:port`, or the URL of the status page copied from
 * the browser (`http://192.0.2.10/server-status`). HTTP by default. The path
 * and the query are kept, the fragment dropped.
 * @param {unknown} raw
 * @returns {string|null} `http(s)://host[:port][/path][?query]`, null when unusable
 */
export function parseServerUrl(raw) {
  if (typeof raw !== 'string') {
    return null;
  }
  const text = raw.trim();
  if (!text) {
    return null;
  }
  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text);
  let url;
  try {
    url = new URL(hasScheme ? text : `http://${text}`);
  } catch {
    return null;
  }
  if (!['http:', 'https:'].includes(url.protocol) || !url.hostname) {
    return null;
  }
  // Credentials in the address would end up in the logs and the messages:
  // they have their own fields.
  if (url.username || url.password) {
    return null;
  }
  url.hash = '';
  return url.toString();
}

/** The address shown to the user: host, port and path, never a query or a scheme. */
export const displayAddress = (url) => {
  const target = new URL(url);
  const path = target.pathname === '/' ? '' : target.pathname;
  return `${target.host}${path}`.slice(0, 60);
};

/**
 * @param {Record<string, unknown>} raw the configuration returned by the SDK
 */
export function normalizeConfig(raw = {}) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const text = (key) => (typeof source[key] === 'string' ? source[key].trim() : '');
  const pollInterval = POLL_INTERVALS.includes(String(source.poll_interval))
    ? String(source.poll_interval)
    : DEFAULT_CONFIG.poll_interval;
  const servers = [];
  for (const slot of SLOTS) {
    const typed = text(`server_${slot}_url`);
    if (!typed) {
      continue;
    }
    const kind = source[`server_${slot}_type`];
    servers.push({
      slot,
      // null when what was typed is unusable: reported, never read.
      url: parseServerUrl(typed),
      typed: typed.slice(0, 60),
      kind: KIND_VALUES.includes(kind) ? kind : SERVER_KINDS.AUTO,
      username: text(`server_${slot}_username`),
      // A password may legitimately start or end with a space: kept as typed.
      password:
        typeof source[`server_${slot}_password`] === 'string'
          ? source[`server_${slot}_password`]
          : '',
      name: text(`server_${slot}_name`).slice(0, MAX_NAME_LENGTH),
    });
  }
  return {
    servers,
    pollIntervalMs: Number(pollInterval) * 1000,
    allowSelfSigned: source.allow_self_signed === true || source.allow_self_signed === 'true',
    language: LANGUAGES.includes(source.language) ? source.language : DEFAULT_CONFIG.language,
  };
}
