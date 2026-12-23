# Apache & nginx

Follow your **Apache httpd** and **nginx** web servers in Gladys, through their official status pages:
`mod_status` for Apache, `stub_status` for nginx (the free nginx, not nginx Plus). For each server: online or
not, active connections, requests per second, and for Apache the busy and idle workers, the traffic, the uptime
and the load of the machine. Alerts in scenes when a server stops answering or when its requests spike, a
dashboard widget, and a scene action that puts the figures in a message.

The integration only reads: it changes nothing on your servers. It reads them on your local network, nothing
goes through the Internet.

Tested against a real Apache httpd 2.4 and nginx 1.31 (official Docker images), not yet in a real Gladys
installation: feedback welcome on [GitHub](https://github.com/guim31/gladys-apache-nginx/issues).

## What you need

- Gladys Assistant 5.1 or later.
- Up to three Apache httpd 2.4 or nginx servers that Gladys can reach on the network.
- Their status page enabled and open to the address of Gladys (see below).

## Getting started

### 1. Enable the status page

**Apache httpd** (`mod_status`, loaded by default on most systems):

```apache
<Location "/server-status">
    SetHandler server-status
    Require ip 192.168.1.0/24
</Location>
```

On Debian and Ubuntu, `a2enmod status` enables it, and `/etc/apache2/mods-enabled/status.conf` holds this
block with `Require local`: add the address of Gladys. Keep `ExtendedStatus On` (the default since Apache
2.3.6): without it, the requests per second and the traffic are not available.

**nginx** (`stub_status`, built in the official packages; `nginx -V` lists `--with-http_stub_status_module`):

```nginx
location = /nginx_status {
    stub_status;
    allow 192.168.1.0/24;
    deny all;
}
```

A basic auth (`AuthType Basic` for Apache, `auth_basic` for nginx) works too: fill in the user and the password
in the configuration.

### 2. Configure the integration

For each server (up to three):

- **Address**: the host alone (`192.168.1.2`, `web.lan:8080`), and the integration tries
  `/server-status`, `/nginx_status`, `/stub_status` and `/basic_status`; or the URL of the status page as in
  your browser (`http://192.168.1.2/server-status`). Use `https://` for HTTPS.
- **Server**: "Recognize" by default, or Apache httpd or nginx.
- **User** and **Password**: only for a status page behind a basic auth.
- **Name**: the name of the device, in the widget and the messages. Empty: the kind and the host.

Options: the **Refresh interval** (30 seconds by default), **Accept self-signed certificates** (only for your
own servers in HTTPS), and the **Language of the names** given to the features.

The **Test the connection** button reads every server at once and says what it found, or what is wrong.

### 3. Add the devices

Open the **Discover** tab of the integration: each server that answered once is proposed. Add the ones to follow.

## The devices

One device per server. Every server:

- **Online**: 1 when the status page answers, 0 after two failed reads in a row.
- **Active connections**: the connections open on the server, the read of the integration left out. Apache:
  `ConnsTotal` (event and worker MPM), or the busy workers (prefork).
- **Requests per second**: computed between two reads, the reads of the integration left out.

Apache httpd only:

- **Busy workers** and **Idle workers**: as shown by Apache (the worker answering the read counts as busy).
- **Traffic**: kilobytes per second sent, between two reads.
- **Uptime**: in days, since the last start or restart of Apache.
- **Load (1 min)**, **Load (5 min)**, **Load (15 min)**: the load averages of the machine (Apache 2.4.35 or
  later).

The rates appear from the second read. After a restart of the server, they skip one read.

## Dashboard

The **Web servers** widget shows the requests per second and the connections of the servers online, then one row
per server, the ones that do not answer first, with the reason. Its settings: the servers to show (all by
default), and two boxes to hide the totals and the **Refresh** button.

## Scenes

### Triggers

- **A web server is unreachable**: its status page no longer answers, two reads in a row. Information: the name
  of the server and the reason.
- **A web server answers again**: with the length of the outage, in minutes.
- **Request spike**: the requests per second of a server reach the step you choose (10, 50, 100, 500, 1,000 or
  5,000). Announced again once the rate went 20 % below the step. Information: the name, the rate, the step.

Each trigger can be limited to some servers (empty: any server, added to Gladys or not).

### Actions

- **State of a web server**: reads a server for the next actions: online or not, the kind of server, the
  connections, the requests per second, the busy workers (Apache), and a ready-made sentence such as
  `Blog: nginx, online, 12.5 req/s, 3 connection(s).` A server that does not answer is an answer, not a
  failure: the sentence says why.

### Scene ideas

- A message on Telegram when the server of your blog stops answering, and when it answers again.
- A spike of requests on a home server at night: a notification, it may be a crawler or an attack.
- Every morning, the state of your servers in a message.

## Troubleshooting

- **No status page found (404)**: the status page is not enabled at this path. Give its full URL.
- **Access denied (403)**: the status page refuses the address of Gladys. Add it to `Require ip` (Apache) or
  `allow` (nginx).
- **User or password refused or missing**: the page asks for a basic auth; check the user and the password.
- **This page is not a status page of Apache or nginx**: the address leads to another page, such as the home
  page of the site. Give the URL of the status page.
- **Certificate refused**: a self-signed certificate; tick "Accept self-signed certificates".
- **No requests per second for Apache**: `ExtendedStatus Off` in the Apache configuration.

## Limits

- Up to three servers. nginx Plus (its API) and the other web servers (Caddy, Traefik, lighttpd…) are not read.
- The requests per second are an average over the refresh interval: a short burst between two reads is smoothed.
- The figures of Apache are those of the whole server, all virtual hosts together.
- The integration sends one request per server at each read: it counts in the logs of the server.
