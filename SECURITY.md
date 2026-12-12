# Security and privacy

FamilyMirror is designed for a local host and paired phones on a trusted home LAN. It is not a hardened public internet service. Do not expose its ports with router forwarding or a public tunnel.

The app uses loopback Host/Origin validation, session cookies and CSRF checks. Phone access requires an expiring one-use pairing code and maintains revocable paired sessions. The phone API exposes chores, display controls and Oura health summaries to paired devices. It does not expose Google calendars, Google/Oura credentials, or account-authorization endpoints. Pairing grants access to both connected people's Oura summaries; pair only trusted devices and revoke them when no longer wanted.

Oura access reads daily summaries for up to two independently authorized accounts. Developer credentials, rotating tokens and cached summaries stay in the host's private `oura.dat`; the loopback settings page controls authorization and removal. Local camera-wake processing uses frames in memory and neither records nor uploads them. The USB service provides a separate local management network with ordinary SSH authentication; it does not install shared login credentials or share the Wi-Fi password.

Google access is read-only. Credentials remain in the host's private data directory; events are cached in memory by the app. Disconnecting an account removes its local stored credentials and cached events. Use Google's account permissions page to revoke the grant at Google too.

Windows secret stores use current-user DPAPI. Linux relies on file permissions and the host account rather than application-level credential encryption. Backups of the private data directory need the same care as the live files. LAN phone traffic uses HTTP; pairing is not a substitute for trusting the network.

Do not post private configuration, OAuth JSON, cookies, tokens, browser profiles, actual calendar/chores screenshots, IP/SSID inventories or raw support archives in a public issue. A useful bug report can include versions, sanitized errors, a synthetic reproduction and whether the normal renderer still works.

The exact-build WebKit patch and diagnostic helpers are narrowly scoped references. Validate their documented hashes and ABI assumptions before use. No system library, board firmware or kernel is included or automatically replaced by this source package.

Until a private reporting channel is configured for the repository, do not disclose a live secret or exploitable account-specific detail through a public issue. Contact the repository owner privately through the account's published contact method.
