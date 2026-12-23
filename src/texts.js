// -----------------------------------------------------------------------------
// Texts the integration sends to Gladys outside the widget (src/widgets.js):
// connection status, errors, the "Test the connection" report, scene outputs.
// Four languages, the four of the Gladys interface; German says "du",
// Spanish "usted". test/i18n.test.js checks every table.
// -----------------------------------------------------------------------------

import { ERROR_KINDS } from './status/client.js';

export const INIT_FAILED = {
  en: 'Initialization failed, check the integration logs.',
  fr: "L'initialisation a échoué, consultez les logs de l'intégration.",
  de: 'Initialisierung fehlgeschlagen, sieh dir die Protokolle der Integration an.',
  es: 'La inicialización ha fallado, consulte los registros de la integración.',
};

export const CONNECTION_TEXT = {
  noServer: {
    en: 'Enter the address of an Apache or nginx server in the configuration.',
    fr: "Saisissez l'adresse d'un serveur Apache ou nginx dans la configuration.",
    de: 'Gib die Adresse eines Apache- oder nginx-Servers in der Konfiguration ein.',
    es: 'Introduzca la dirección de un servidor Apache o nginx en la configuración.',
  },
  invalidUrl: {
    en: 'Address not understood, e.g. http://192.168.1.2/server-status',
    fr: 'Adresse incomprise, ex. http://192.168.1.2/server-status',
    de: 'Adresse nicht verstanden, z. B. http://192.168.1.2/server-status',
    es: 'Dirección no válida, p. ej. http://192.168.1.2/server-status',
  },
};

// One short explanation per error kind (src/status/client.js).
export const ERROR_TEXT = {
  [ERROR_KINDS.UNREACHABLE]: {
    en: 'the server does not answer',
    fr: 'le serveur ne répond pas',
    de: 'der Server antwortet nicht',
    es: 'el servidor no responde',
  },
  [ERROR_KINDS.TLS]: {
    en: 'certificate refused: tick "Accept self-signed certificates"',
    fr: 'certificat refusé : cochez « Accepter les certificats auto-signés »',
    de: 'Zertifikat abgelehnt: Aktiviere „Selbstsignierte Zertifikate akzeptieren“',
    es: 'certificado rechazado: marque «Aceptar certificados autofirmados»',
  },
  [ERROR_KINDS.AUTH]: {
    en: 'user or password refused or missing',
    fr: 'utilisateur ou mot de passe refusé ou manquant',
    de: 'Benutzer oder Passwort abgelehnt oder fehlend',
    es: 'usuario o contraseña rechazados o ausentes',
  },
  [ERROR_KINDS.FORBIDDEN]: {
    en: 'access denied (403): allow the address of Gladys on the status page',
    fr: "accès refusé (403) : autorisez l'adresse de Gladys sur la page de statut",
    de: 'Zugriff verweigert (403): Erlaube die Adresse von Gladys auf der Statusseite',
    es: 'acceso denegado (403): autorice la dirección de Gladys en la página de estado',
  },
  [ERROR_KINDS.NOT_FOUND]: {
    en: 'no status page found (404): enable mod_status or stub_status',
    fr: 'aucune page de statut trouvée (404) : activez mod_status ou stub_status',
    de: 'keine Statusseite gefunden (404): Aktiviere mod_status oder stub_status',
    es: 'no se encuentra la página de estado (404): active mod_status o stub_status',
  },
  [ERROR_KINDS.NOT_STATUS]: {
    en: 'this page is not a status page of Apache or nginx',
    fr: "cette page n'est pas une page de statut Apache ou nginx",
    de: 'diese Seite ist keine Statusseite von Apache oder nginx',
    es: 'esta página no es una página de estado de Apache o nginx',
  },
  [ERROR_KINDS.OTHER_KIND]: {
    en: 'this is the other kind of server: change the type in the configuration',
    fr: "c'est l'autre type de serveur : changez le type dans la configuration",
    de: 'das ist der andere Servertyp: Ändere den Typ in der Konfiguration',
    es: 'es el otro tipo de servidor: cambie el tipo en la configuración',
  },
  [ERROR_KINDS.REDIRECT]: {
    en: 'the address redirects: enter the https:// address',
    fr: "l'adresse redirige : saisissez l'adresse en https://",
    de: 'die Adresse leitet um: Gib die https://-Adresse ein',
    es: 'la dirección redirige: introduzca la dirección https://',
  },
  [ERROR_KINDS.HTTP]: {
    en: 'unexpected answer, see the logs',
    fr: 'réponse inattendue, voir les logs',
    de: 'unerwartete Antwort, sieh in den Protokollen nach',
    es: 'respuesta inesperada, consulte los registros',
  },
};

// Pieces of the "Test the connection" report, of the widget rows and of the
// sentences of the scene actions.
export const REPORT_TEXT = {
  en: {
    online: 'online',
    offline: 'offline',
    waiting: 'not read yet',
    requests: (value) => `${value} req/s`,
    connections: (count) => `${count} connection(s)`,
  },
  fr: {
    online: 'en ligne',
    offline: 'hors ligne',
    waiting: 'pas encore lu',
    requests: (value) => `${value} req/s`,
    connections: (count) => `${count} connexion(s)`,
  },
  de: {
    online: 'online',
    offline: 'offline',
    waiting: 'noch nicht gelesen',
    requests: (value) => `${value} Anfr./s`,
    connections: (count) => `${count} Verbindung(en)`,
  },
  es: {
    online: 'en línea',
    offline: 'fuera de línea',
    waiting: 'aún no leído',
    requests: (value) => `${value} pet./s`,
    connections: (count) => `${count} conexión(es)`,
  },
};

export const ACTION_TEXT = {
  failed: {
    en: 'Reading the servers failed, see the integration logs.',
    fr: "La lecture des serveurs a échoué, consultez les logs de l'intégration.",
    de: 'Das Lesen der Server ist fehlgeschlagen, sieh dir die Protokolle der Integration an.',
    es: 'La lectura de los servidores ha fallado, consulte los registros de la integración.',
  },
  unknownServer: {
    en: 'This device is not a web server of this integration.',
    fr: "Cet appareil n'est pas un serveur web de cette intégration.",
    de: 'Dieses Gerät ist kein Webserver dieser Integration.',
    es: 'Este dispositivo no es un servidor web de esta integración.',
  },
};

export const LANGUAGE_FALLBACK = 'en';

/** "Name: text", with the space French puts before a colon. */
export const labelled = (name, text, language) =>
  `${name}${language === 'fr' ? ' : ' : ': '}${text}`;
export const pick = (text, language) => text[language] ?? text[LANGUAGE_FALLBACK];

/** A number written the way the language writes it (decimal comma in fr, de, es). */
export const formatNumber = (value, language) =>
  language === 'en' ? String(value) : String(value).replace('.', ',');

/**
 * A failure of a scene action or of a manifest action: Gladys shows what a
 * handler throws in red, with this multi-language message.
 */
export class ActionFailure extends Error {
  constructor(text) {
    super(text.en);
    this.message = text;
  }
}

/**
 * Run a read for a user action: an unexpected error (a bug, not a server
 * answer) becomes a readable failure in red instead of a raw message.
 */
export async function userRead(fn, log) {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof ActionFailure) {
      throw err;
    }
    log?.error('Reading the servers failed', err);
    throw new ActionFailure(ACTION_TEXT.failed);
  }
}
