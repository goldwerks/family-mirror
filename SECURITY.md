# Security and privacy

FamilyMirror is designed for a local host and paired phones on a trusted home LAN. It is not a hardened public internet service. Do not expose its ports with router forwarding or a public tunnel.

The app uses loopback Host/Origin validation, session cookies and CSRF checks. Phone access requires an expiring one-use pairing code and maintains revocable paired sessions. The phone API exposes chores and display controls, not Google credentials, calendar events or account details.

Google access is read-only. Credentials remain in the host's private data directory; events are cached in memory by the app. Disconnecting an account removes its local stored credentials and cached events. Use Google's account permissions page to revoke the grant at Google too.

Windows secret stores use current-user DPAPI. Linux relies on file permissions and the host account rather than application-level credential encryption. Backups of the private data directory need the same care as the live files. LAN phone traffic uses HTTP; pairing is not a substitute for trusting the network.

Do not post private configuration, OAuth JSON, cookies, tokens, browser profiles, actual calendar/chores screenshots, IP/SSID inventories or raw support archives in a public issue. A useful bug report can include versions, sanitized errors, a synthetic reproduction and whether the normal renderer still works.

The exact-build WebKit patch and diagnostic helpers are narrowly scoped references. Validate their documented hashes and ABI assumptions before use. No system library, board firmware or kernel is included or automatically replaced by this source package.

Until a private reporting channel is configured for the repository, do not disclose a live secret or exploitable account-specific detail through a public issue. Contact the repository owner privately through the account's published contact method.
