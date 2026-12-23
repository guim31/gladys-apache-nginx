# Apache & nginx for Gladys Assistant

An external integration for [Gladys Assistant](https://gladysassistant.com)
that follows [Apache httpd](https://httpd.apache.org) and
[nginx](https://nginx.org) web servers through their official status pages:
`mod_status` (`/server-status?auto`) and `stub_status`.

- **One device per server** (up to three): online, active connections,
  requests per second; for Apache also busy and idle workers, traffic (kB/s),
  uptime and the load averages of the machine.
- The kind of server is **recognized from the page** (or chosen), and a bare
  host is enough: the usual paths (`/server-status`, `/nginx_status`,
  `/stub_status`, `/basic_status`) are tried.
- The rates are computed between two reads, **the integration's own reads
  left out**.
- **Scene triggers**: a web server is unreachable (two failed reads in a row),
  answers again (with the outage length), request spike (steps from 10 to
  5,000 requests per second) — for any server, added to Gladys or not.
- **Scene action**: state of a web server, with a ready-made sentence.
- **Dashboard widget**: totals, then the servers that do not answer first.
- Optional basic auth, HTTPS with a self-signed certificate on request.
  Read-only, local network only.
- Texts in English, French, German and Spanish.

Tested against a real Apache httpd 2.4.72 (event and prefork MPM) and nginx
1.31 in Docker, with traffic, a stopped server, a missing status page (404),
a forbidden one (403), basic auth and a self-signed certificate — not yet in a
real Gladys installation: feedback welcome on
[the issues](https://github.com/guim31/gladys-apache-nginx/issues).

## Requirements

- Gladys Assistant 5.1.0 or later.
- Apache httpd 2.4 with `mod_status` (keep `ExtendedStatus On`, the default,
  for the rates), or nginx with `stub_status` (the free nginx; nginx Plus is
  not read).
- The status page open to the address of Gladys (`Require ip`, `allow`), or
  behind a basic auth.

## Installation

In Gladys: **Integrations → Install from GitHub**, then enter
`https://github.com/guim31/gladys-apache-nginx`. The
[documentation](docs/en.md) shows how to enable the status pages.

## How it works

The container reads every configured server at the chosen interval (15 s to
5 min) on its own timer: the devices are published with `should_poll: false`.
Only the values that changed are sent to Gladys (and an unchanged one every
12 hours). What the scene triggers compare with (the last state of each
server, the spike steps announced, the shape of each device) is kept in
`/data`, so a restart of the integration neither misses nor repeats an event.

## Limits

- Up to three servers; one status page per server.
- Read-only: nothing is changed on the servers.
- The requests per second are averaged over the refresh interval.
- Apache's figures cover the whole server, all virtual hosts together.

## Development

```bash
npm ci
npm run format:check && npm run lint && npm test
npx -y github:GladysAssistant/integration-store --skip-image-check .
```

See [CLAUDE.md](CLAUDE.md) for the project rules and the notes on the status
pages.

## Credits

- [Apache httpd](https://httpd.apache.org) by the Apache Software Foundation
  (Apache-2.0) and [nginx](https://nginx.org) by Igor Sysoev and contributors
  (BSD-2-Clause): the status pages in `test/fixtures/status` come from their
  official Docker images (`httpd:2.4-alpine`, `nginx:alpine`).
- Cover: the Apache HTTP Server logo by the Apache Software Foundation,
  [from Wikimedia Commons](<https://commons.wikimedia.org/wiki/File:Apache_HTTP_server_logo_(2019-present).svg>)
  (Apache-2.0), and the nginx logo,
  [from Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Nginx_logo.svg)
  (public domain), shown in white. Both are trademarks of their owners.
- Built from the official
  [Gladys integration template](https://github.com/GladysAssistant/integration-template-js)
  and on the architecture of
  [gladys-haproxy](https://github.com/guim31/gladys-haproxy) and
  [gladys-glances](https://github.com/guim31/gladys-glances).

Not affiliated with the Apache Software Foundation, nor with F5 or nginx.

## License

Apache-2.0, see [LICENSE](LICENSE).
