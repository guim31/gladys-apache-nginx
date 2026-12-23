# Apache & nginx

Verfolge deine Webserver **Apache httpd** und **nginx** in Gladys, über ihre offiziellen Statusseiten:
`mod_status` für Apache, `stub_status` für nginx (das freie nginx, nicht nginx Plus). Für jeden Server: online
oder nicht, aktive Verbindungen, Anfragen pro Sekunde, und für Apache die belegten und freien Worker, der
Datenverkehr, die Laufzeit und die Last des Rechners. Szenen-Alarme, wenn ein Server nicht mehr antwortet oder
seine Anfragen in die Höhe schießen, ein Dashboard-Widget und eine Szenen-Aktion, die die Zahlen in eine
Nachricht schreibt.

Die Integration liest nur und ändert nichts an deinen Servern. Gelesen wird in deinem lokalen Netz, nichts
geht über das Internet.

Getestet mit echten Apache httpd 2.4 und nginx 1.31 (offizielle Docker-Images), noch nicht in einer echten
Gladys-Installation: Feedback ist willkommen auf [GitHub](https://github.com/guim31/gladys-apache-nginx/issues).

## Was du brauchst

- Gladys Assistant 5.1 oder neuer.
- Bis zu drei Server mit Apache httpd 2.4 oder nginx, die Gladys im Netz erreicht.
- Deren Statusseite aktiviert und für die Adresse von Gladys freigegeben (siehe unten).

## Erste Schritte

### 1. Die Statusseite aktivieren

**Apache httpd** (`mod_status`, auf den meisten Systemen standardmäßig geladen):

```apache
<Location "/server-status">
    SetHandler server-status
    Require ip 192.168.1.0/24
</Location>
```

Unter Debian und Ubuntu aktiviert `a2enmod status` es, und `/etc/apache2/mods-enabled/status.conf` enthält
diesen Block mit `Require local`: Füge die Adresse von Gladys hinzu. Lass `ExtendedStatus On` (Standard seit
Apache 2.3.6): Ohne es gibt es weder Anfragen pro Sekunde noch Datenverkehr.

**nginx** (`stub_status`, in den offiziellen Paketen enthalten; `nginx -V` zeigt
`--with-http_stub_status_module`):

```nginx
location = /nginx_status {
    stub_status;
    allow 192.168.1.0/24;
    deny all;
}
```

Eine Basic-Authentifizierung (`AuthType Basic` für Apache, `auth_basic` für nginx) funktioniert auch: Trage
Benutzer und Passwort in der Konfiguration ein.

### 2. Die Integration konfigurieren

Für jeden Server (bis zu drei):

- **Adresse**: nur der Host (`192.168.1.2`, `web.lan:8080`), dann probiert die Integration `/server-status`,
  `/nginx_status`, `/stub_status` und `/basic_status`; oder die URL der Statusseite wie im Browser
  (`http://192.168.1.2/server-status`). Nutze `https://` für HTTPS.
- **Server**: standardmäßig „Erkennen“, oder Apache httpd oder nginx.
- **Benutzer** und **Passwort**: nur für eine Statusseite hinter einer Basic-Authentifizierung.
- **Name**: der Name des Geräts, im Widget und in den Nachrichten. Leer: Typ und Host.

Optionen: das **Aktualisierungsintervall** (standardmäßig 30 Sekunden), **Selbstsignierte Zertifikate
akzeptieren** (nur für deine eigenen Server mit HTTPS) und die **Sprache der Namen** der Funktionen.

Die Schaltfläche **Verbindung testen** liest alle Server auf einmal und sagt, was sie gefunden hat oder was
nicht stimmt.

### 3. Die Geräte anlegen

Öffne den Tab **Entdecken** der Integration: Jeder Server, der einmal geantwortet hat, wird vorgeschlagen. Lege
die an, die du verfolgen willst.

## Die Geräte

Ein Gerät pro Server. Für alle:

- **Online**: 1, wenn die Statusseite antwortet, 0 nach zwei fehlgeschlagenen Abfragen in Folge.
- **Aktive Verbindungen**: die offenen Verbindungen des Servers, ohne die der Integration. Apache: `ConnsTotal`
  (MPM event und worker) oder die belegten Worker (prefork).
- **Anfragen pro Sekunde**: zwischen zwei Abfragen berechnet, ohne die Abfragen der Integration.

Nur Apache httpd:

- **Belegte Worker** und **Freie Worker**: so, wie Apache sie angibt (der Worker, der die Abfrage beantwortet,
  zählt als belegt).
- **Datenverkehr**: gesendete Kilobyte pro Sekunde, zwischen zwei Abfragen.
- **Laufzeit**: in Tagen, seit dem letzten Start oder Neustart von Apache.
- **Last (1 Min.)**, **Last (5 Min.)**, **Last (15 Min.)**: die durchschnittliche Last des Rechners (Apache
  2.4.35 oder neuer).

Die Raten erscheinen ab der zweiten Abfrage. Nach einem Neustart des Servers fehlen sie bei einer Abfrage.

## Dashboard

Das Widget **Webserver** zeigt die Anfragen pro Sekunde und die Verbindungen der Server, die online sind, dann
eine Zeile pro Server, die nicht antwortenden zuerst, mit dem Grund. Seine Einstellungen: die angezeigten Server
(standardmäßig alle) und zwei Kästchen, um die Summen und die Schaltfläche **Aktualisieren** auszublenden.

## Szenen

### Auslöser

- **Ein Webserver ist nicht erreichbar**: Seine Statusseite antwortet nicht mehr, zwei Abfragen in Folge.
  Informationen: der Name des Servers und der Grund.
- **Ein Webserver antwortet wieder**: mit der Dauer des Ausfalls in Minuten.
- **Anfragespitze**: Die Anfragen pro Sekunde eines Servers erreichen die gewählte Stufe (10, 50, 100, 500,
  1.000 oder 5.000). Erneut gemeldet, wenn die Rate 20 % unter die Stufe gefallen ist. Informationen: der Name,
  die Rate, die Stufe.

Jeder Auslöser lässt sich auf bestimmte Server beschränken (leer: alle, ob zu Gladys hinzugefügt oder nicht).

### Aktionen

- **Zustand eines Webservers**: liest einen Server für die nächsten Aktionen: online oder nicht, der Servertyp,
  die Verbindungen, die Anfragen pro Sekunde, die belegten Worker (Apache) und einen fertigen Satz wie
  `Blog: nginx, online, 12,5 Anfr./s, 3 Verbindung(en).` Ein Server, der nicht antwortet, ist eine Antwort,
  kein Fehler: Der Satz sagt, warum.

### Szenen-Ideen

- Eine Telegram-Nachricht, wenn der Server deines Blogs nicht mehr antwortet, und wenn er wieder antwortet.
- Eine Anfragespitze nachts auf einem Heimserver: eine Benachrichtigung, vielleicht ein Crawler oder ein Angriff.
- Jeden Morgen der Zustand deiner Server in einer Nachricht.

## Fehlerbehebung

- **Keine Statusseite gefunden (404)**: Die Statusseite ist unter diesem Pfad nicht aktiviert. Gib ihre
  vollständige URL ein.
- **Zugriff verweigert (403)**: Die Statusseite lehnt die Adresse von Gladys ab. Füge sie zu `Require ip`
  (Apache) oder `allow` (nginx) hinzu.
- **Benutzer oder Passwort abgelehnt oder fehlend**: Die Seite verlangt eine Basic-Authentifizierung; prüfe
  Benutzer und Passwort.
- **Diese Seite ist keine Statusseite von Apache oder nginx**: Die Adresse führt zu einer anderen Seite, etwa
  der Startseite. Gib die URL der Statusseite ein.
- **Zertifikat abgelehnt**: ein selbstsigniertes Zertifikat; aktiviere „Selbstsignierte Zertifikate
  akzeptieren“.
- **Keine Anfragen pro Sekunde bei Apache**: `ExtendedStatus Off` in der Apache-Konfiguration.

## Grenzen

- Bis zu drei Server. nginx Plus (seine API) und andere Webserver (Caddy, Traefik, lighttpd…) werden nicht
  gelesen.
- Die Anfragen pro Sekunde sind ein Mittelwert über das Aktualisierungsintervall: Eine kurze Spitze zwischen
  zwei Abfragen wird geglättet.
- Die Zahlen von Apache gelten für den ganzen Server, alle virtuellen Hosts zusammen.
- Die Integration sendet bei jeder Abfrage eine Anfrage pro Server, die in den Protokollen des Servers erscheint.
