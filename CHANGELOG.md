# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

### Added

- Apache httpd (`mod_status`) and nginx (`stub_status`) web servers in Gladys,
  up to three, through their status pages: the kind recognized from the page,
  the usual paths tried for a bare host, optional basic auth, self-signed
  HTTPS certificates on request.
- One device per server: online, active connections, requests per second;
  for Apache also busy and idle workers, traffic, uptime and load averages.
- Scene triggers: a web server is unreachable, answers again, request spike.
- Scene action "State of a web server", with a ready-made sentence.
- Dashboard widget "Web servers".
- Texts and documentation in English, French, German and Spanish.
