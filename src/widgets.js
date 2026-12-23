// -----------------------------------------------------------------------------
// Dashboard widget (manifest `widgets`, Gladys 5.1+): `web_servers`.
//
// The use case: a glance at the wall tablet tells whether the web servers of
// the house answer, and how busy they are. Two tiles (requests per second and
// connections, summed over the servers online), then one row per server —
// offline first — with its figures or the reason it does not answer, and a
// Refresh button. The tiles and the button can be hidden in the settings.
//
// Every server by default, or the ones chosen in the widget settings
// (devices added to Gladys). The figures are sent as values, not bound to
// device features: the widget works before the devices are added.
//
// Budget (8 components, 2 texts): two tiles, one status list, one button;
// one text when nothing is configured.
// -----------------------------------------------------------------------------

import { WIDGET_COLORS, createLogger } from '@gladysassistant/integration-sdk';
import { WIDGET_KEY } from './hub.js';
import {
  ActionFailure,
  ERROR_TEXT,
  REPORT_TEXT,
  formatNumber,
  labelled,
  pick,
  userRead,
} from './texts.js';

const logger = createLogger({ name: 'apache-nginx-widget' });

// Action key of the button: permanent once published.
export const ACTIONS = Object.freeze({ REFRESH: 'refresh' });

export const TEXT = {
  pick: {
    en: 'Enter the address of an Apache or nginx server in the configuration of the integration.',
    fr: "Saisissez l'adresse d'un serveur Apache ou nginx dans la configuration de l'intégration.",
    de: 'Gib die Adresse eines Apache- oder nginx-Servers in der Konfiguration der Integration ein.',
    es: 'Introduzca la dirección de un servidor Apache o nginx en la configuración de la integración.',
  },
  requests: { en: 'Requests/s', fr: 'Requêtes/s', de: 'Anfragen/s', es: 'Peticiones/s' },
  connections: { en: 'Connections', fr: 'Connexions', de: 'Verbindungen', es: 'Conexiones' },
  refresh: { en: 'Refresh', fr: 'Actualiser', de: 'Aktualisieren', es: 'Actualizar' },
  refreshed: {
    en: 'Web servers read again.',
    fr: 'Serveurs web relus.',
    de: 'Webserver neu gelesen.',
    es: 'Servidores web leídos de nuevo.',
  },
};

const fit = (text, max) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);
const oneDecimal = (value) => Math.round(value * 10) / 10;

// A widget setting may arrive as a boolean or as its string.
const enabled = (value) => value !== false && value !== 'false';

/** The servers the widget shows: the chosen devices, or every server. */
export function selectRecords(hub, settings) {
  const chosen = [settings?.servers ?? []].flat().filter((id) => typeof id === 'string' && id);
  if (chosen.length === 0) {
    return [...hub.records.values()];
  }
  return [...new Set(chosen)].map((id) => hub.find(id)).filter(Boolean);
}

function row(hub, record, language) {
  const text = REPORT_TEXT[language] ?? REPORT_TEXT.en;
  const label = fit(hub.nameOf(record), 40);
  if (hub.isOnline(record) && !record.error) {
    const { requestsPerSecond, connections } = record.metrics;
    const parts = [];
    if (requestsPerSecond !== null) {
      parts.push(text.requests(formatNumber(oneDecimal(requestsPerSecond), language)));
    }
    parts.push(text.connections(connections));
    return {
      label,
      value: fit(parts.join(' · '), 40),
      icon: 'check-circle',
      color: WIDGET_COLORS.SUCCESS,
      rank: 2,
    };
  }
  if (record.error || !record.client) {
    const reason = record.error ? pick(ERROR_TEXT[record.error.kind], language) : text.offline;
    return {
      label,
      value: fit(reason, 40),
      icon: 'x-circle',
      color: WIDGET_COLORS.DANGER,
      rank: 0,
    };
  }
  return { label, value: text.waiting, icon: 'clock', color: WIDGET_COLORS.NEUTRAL, rank: 1 };
}

async function get(hub, { settings = {}, language = 'en' }) {
  if (hub.records.size === 0) {
    return {
      ttl_seconds: 300,
      components: [{ type: 'text', variant: 'body', text: pick(TEXT.pick, language) }],
    };
  }
  const records = selectRecords(hub, settings);
  const components = [];
  if (enabled(settings.show_totals)) {
    const online = records.filter((record) => hub.isOnline(record) && !record.error);
    const requests = online.reduce(
      (sum, record) => sum + (record.metrics.requestsPerSecond ?? 0),
      0,
    );
    const connections = online.reduce((sum, record) => sum + record.metrics.connections, 0);
    components.push(
      {
        type: 'value',
        value: oneDecimal(requests),
        label: pick(TEXT.requests, language),
        icon: 'activity',
        color: WIDGET_COLORS.NEUTRAL,
      },
      {
        type: 'value',
        value: connections,
        label: pick(TEXT.connections, language),
        icon: 'users',
        color: WIDGET_COLORS.NEUTRAL,
      },
    );
  }
  const rows = records
    .map((record) => row(hub, record, language))
    .sort((a, b) => a.rank - b.rank || a.label.localeCompare(b.label))
    .map(({ rank: _rank, ...item }) => item);
  if (rows.length > 0) {
    components.push({ type: 'status', items: rows });
  }
  if (enabled(settings.show_refresh)) {
    components.push({
      type: 'button',
      label: pick(TEXT.refresh, language),
      icon: 'refresh-cw',
      style: 'secondary',
      action: { key: ACTIONS.REFRESH },
    });
  }
  const failing = records.some((record) => record.error);
  return { ttl_seconds: failing ? 30 : 60, components };
}

async function action(hub, { actionKey }) {
  if (actionKey !== ACTIONS.REFRESH) {
    throw new Error(`Unknown action ${actionKey}`);
  }
  await userRead(() => hub.pollAll(), logger);
  const failing = [...hub.records.values()].filter((record) => record.error);
  if (failing.length > 0) {
    // Shown in red: which server does not answer, and why.
    const message = {};
    for (const language of Object.keys(TEXT.refreshed)) {
      message[language] = failing
        .map((record) =>
          labelled(hub.nameOf(record), pick(ERROR_TEXT[record.error.kind], language), language),
        )
        .join(' · ');
    }
    throw new ActionFailure(message);
  }
  return { message: TEXT.refreshed };
}

export const WIDGETS = {
  [WIDGET_KEY]: { get, action },
};
