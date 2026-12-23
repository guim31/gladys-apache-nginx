# Security policy

## Reporting a vulnerability

Please do **not** report a security problem in a public issue, pull request or
forum post.

Report it privately through GitHub instead: open the **Security** tab of this
repository, then **Report a vulnerability**.

No such button? Private reporting is not enabled yet: open an issue that only
asks the maintainers for a private contact, without any detail of the problem,
and send the report there.

Include, when you can:

- the version of the integration and of Gladys;
- what an attacker can do, and the steps to reproduce it;
- the log lines that help (remove tokens, passwords and addresses first).

The fix ships as a new version of the integration, and the advisory is
published once users can update.

## Supported versions

Only the latest release receives security fixes: update the integration from
Gladys before reporting a problem.

## Scope

In scope: the code of this repository and the Docker image it publishes.

What the integration handles: the addresses of up to three web servers, and
for each an optional basic auth user and password, stored by Gladys in the
configuration of the integration and sent only to that server, in the
`Authorization` header (use HTTPS if the network is not trusted). An address
holding credentials (`http://user:password@host`) is refused, so they never
reach the logs. Redirects are not followed. The option "Accept self-signed
certificates" turns off the verification of the certificate of every
configured `https://` server. `/data` holds only the last state of each server
(reachable or not, since when, the request spike steps announced, the shape of
its device): no secret.

Out of scope: Gladys Assistant itself (see its
[security policy](https://github.com/GladysAssistant/Gladys/security/policy)),
and the web servers the integration reads.
