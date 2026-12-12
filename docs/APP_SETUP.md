# Install and configure the FamilyMirror application

This guide takes a computer or an **already working Linux mirror** from a source checkout to a saved calendar, shared chores and phone controls. It does not flash a stock mirror or install its display drivers. For that starting point, use [the installation roadmap](START_HERE.md). The public application includes calendar, weather, chores, styles, quotes and two-person Oura summaries. Follow [Oura setup](OURA_SETUP.md) for separate account authorization and [device services](DEVICE_SERVICES.md) for optional original-board camera wake and USB management.

## 1. Install and start the application

Install [Git](https://git-scm.com/downloads) and [Node.js](https://nodejs.org/en/download) **22 or later**, including npm, for your operating system and CPU. On an original-board Linux mirror this means Linux ARM64. Check the installed versions:

```sh
git --version
node --version
npm --version
```

Run as the ordinary account that will own the application and its data, not as root:

```sh
git clone https://github.com/goldwerks/family-mirror.git
cd family-mirror
npm ci
npm start
```

Keep that terminal open. The console should report `Family Mirror running at http://127.0.0.1:8792`. Open [the dashboard](http://127.0.0.1:8792) in a browser **on that same computer**. [The health endpoint](http://127.0.0.1:8792/health) should return `{"ok":true,"app":"FamilyMirror"}`. Stop a foreground server with Ctrl+C.

The original-board native runtime expects this checkout at `/home/mirror/family-mirror`, owned by the existing `mirror` account, and the application on port **8792**. Clone from `/home/mirror` when preparing that installation. The native runtime also expects that account to have UID 1000; a different account or path needs coordinated runtime changes, not just a different clone command.

On Windows, use `npm.cmd` if PowerShell policy blocks the `npm.ps1` shim. The included `Start Mirror.ps1` is an optional background launcher after `npm ci`; `Stop Mirror.ps1` stops its own launcher process. Neither configures Windows autostart. If script execution is restricted, use the terminal method rather than changing machine-wide policy.

**Checkpoint:** the empty dashboard loads, its clock advances, and Settings opens. Empty calendars before authorization and missing video before media installation are expected.

## 2. Choose the host and access it correctly

There is one application server and one saved household database. For a standalone mirror, both live on the mirror; the desktop is only an administration browser. Do not leave a second desktop server running on the same local port while trying to manage the mirror through a tunnel.

| Address | Open it where? | Purpose |
| --- | --- | --- |
| `http://127.0.0.1:8792/` | On the server itself, or on a computer with the SSH tunnel below | Administration, Google sign-in and full dashboard |
| `http://127.0.0.1:8792/?display=1` | On the display host | Portrait mirror view; Escape restores dashboard controls |
| `http://MIRROR_LAN_IP:8793/phone` | A paired phone on the same home LAN | Chores and supported display controls |

`127.0.0.1` and `localhost` refer to the device opening the link; sending either address to a phone does not reach the mirror. Both loopback hosts are supported for administration, but their browser sessions are separate. Keep the same host throughout an OAuth flow: use the numeric address in the Google examples here, and literal `localhost` for [Oura setup](OURA_SETUP.md). LAN hostnames, alternate tunnel ports and reverse proxies are not interchangeable with these validated origins.

### Administer a headless mirror from another computer

The mirror must already have SSH enabled and reachable. In a terminal on the computer where you will sign in, replace `MIRROR_ADDRESS` with that mirror's reachable LAN address or an already configured USB-network address:

```sh
ssh -N -L 127.0.0.1:8792:127.0.0.1:8792 -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 mirror@MIRROR_ADDRESS
```

Verify the SSH host key using your own installation records, authenticate, and leave the terminal open. Then open `http://127.0.0.1:8792/` on that computer. It now reaches the **mirror's** server. Use this same browser for the entire Google sign-in; the callback returns through the tunnel. Nothing needs to be forwarded through the home router.

If SSH reports that port 8792 is occupied, stop the local desktop preview or an old tunnel and retry. Do not change only the left-hand port: the application's callback and origin checks still use 8792. Closing the tunnel only ends desktop administration; the mirror continues running its own server.

## 3. Configure location, clock and appearance

Open **Settings → Weather and clock**. Search for your city, select the intended result, choose Fahrenheit or Celsius, check the IANA time zone (for example `America/New_York`), then choose **Save display settings**. The distributed defaults are London, Celsius and `Europe/London`. Correct the Linux system date/time as part of the operating-system setup too; the display setting cannot repair a wrong system clock.

Choose the shared mirror style and calendar view under Appearance or the paired phone's Mirror settings. Start with **Base Style 1** to verify layout. The fixed portrait dashboard is 1080 × 1920 and scales to the browser window. No background videos or posters ship with the repository: follow [media preparation](MEDIA.md) before selecting a video background. The phone's own style is a separate preference.

## 4. Connect Google Calendar

Use your own Google Cloud project and credentials. This repository does not supply a shared OAuth app, and publishing its source does not publish your Google consent configuration.

1. Open the [Google Cloud Console](https://console.cloud.google.com/), create/select your project, and enable **Google Calendar API** in its API library.
2. Open **Google Auth Platform → Branding**, supply the app name and your support/developer email addresses, and complete Google's consent setup. Use an **External** audience if multiple household accounts will authorize separately.
3. While the audience is **Testing**, add each signing-in account under **Audience → Test users**. In **Data Access**, include the read-only calendar-list and calendar-event scopes, plus identity scopes `openid` and email.
4. Under **Clients → Create client**, choose **Desktop app**, create it, and download the JSON file. Google's [desktop authorization documentation](https://developers.google.com/identity/protocols/oauth2/native-app) describes this client type and loopback flow.
5. In FamilyMirror, open **Settings → Google Calendar → Import the downloaded client JSON** and choose the downloaded file. Then choose **Connect a Google account**, sign in on Google's page and grant both calendar read permissions.
6. Select the calendars to include and choose **Save calendar selection**. Repeat authorization for another account if necessary. Alternatively, share the relevant calendars with the first account and select those calendars through that account's connection.

The importer explicitly requires the JSON's `installed` entry. **Web application credentials are rejected** by this public version. A Desktop client does not require manually registering JavaScript origins or the callback URI. The application's default callback is `http://127.0.0.1:8792/oauth/callback`; do not open it manually or send a pending authorization link to another browser/device.

Up to five Google accounts can be connected. To replace the OAuth client with a different one, disconnect existing accounts first, import the new client, reconnect and select calendars again. Merely changing the publishing status of the same project does not require a different client JSON.

Requested scopes are:

```text
openid
email
https://www.googleapis.com/auth/calendar.calendarlist.readonly
https://www.googleapis.com/auth/calendar.events.readonly
```

The app reads calendars and events; it cannot create or edit Google events. Edit appointments in Google Calendar. A shared calendar with only free/busy permission can show “Busy” instead of details; grant **See all event details** if you want titles displayed. See [Google's calendar-sharing instructions](https://support.google.com/calendar/answer/37082).

**Checkpoint:** a selected calendar shows an event that you recognize, in the correct local day/time. Use Refresh after changing calendar selection. If your chosen period contains no events, switch views or inspect a known upcoming day before diagnosing a connection failure.

### Avoid a weekly reconnection surprise

Google External/Testing refresh tokens normally expire after seven days when Calendar scopes are requested. Moving the appropriate household project to **Audience → In production** removes that particular Testing limitation; reconnect accounts after changing the publishing status. It does not make tokens permanent: revocation, inactivity and account policies can still invalidate them. See [Google's token-expiration rules](https://developers.google.com/identity/protocols/oauth2#expiration).

Production status and verification are separate. Google documents a limited-audience exception for fewer than 100 users, with an unverified-app warning and user cap; only proceed with the app/project you actually own. Meet the console's applicable branding/policy requirements using your own accurate information and URLs. Do not reuse the author's personal website or invent a privacy-policy page. [Google's verification exceptions](https://support.google.com/cloud/answer/13464323?hl=en) and [branding requirements](https://support.google.com/cloud/answer/10311615) explain the distinction.

## 5. Pair each phone and manage chores

The server must be on the home network before it starts. By default the terminal launcher selects a private IPv4 interface. On a machine with USB networking, VPNs or multiple adapters, that may not be the Wi-Fi/LAN address your phone can reach. The Windows background launcher only chooses an active **Private** network.

On the administration page, open **Settings → Phone controls** and choose **Pair a phone** to generate a code. Open the **displayed address** on the phone and enter that six-digit code. It expires in five minutes and works once; generate a separate code for the second phone. The phone interface does not expose calendar accounts or Google setup. It does show Oura health summaries for connected accounts and allows refresh; account setup/removal remains on the local administration page.

If the chosen interface is wrong, stop the server and explicitly bind the phone listener to the host's existing home-network IPv4 address. Replace the example `192.168.1.50` with your address; `0.0.0.0` is deliberately rejected.

Linux shell:

```sh
MIRROR_PHONE_HOST=192.168.1.50 npm start
```

Windows PowerShell, using the terminal launcher:

```powershell
$env:MIRROR_PHONE_HOST = '192.168.1.50'
npm.cmd start
```

Use `MIRROR_PHONE_HOST=off` to disable phone access. `MIRROR_PHONE_PORT` changes its default 8793 port if needed. If the host firewall blocks the phone, allow **TCP 8793 only on your trusted local network**; do not expose 8792 or forward either port from the internet. Guest Wi-Fi/client isolation can prevent two devices on the same Wi-Fi name from communicating. If DHCP changes the host's address, restart the app and use its new displayed URL; a router DHCP reservation keeps the shortcut stable.

Create a small test chore, complete it on the phone, and check that the mirror reflects the change. One-off chores stay finished; repeating chores restart their timer from completion and leave the main list until 24 hours before their next due time. Use **Timers** on the phone to edit running cycles. See [chore behavior](CONFIGURATION.md#repeating-chores).

For a Home Screen shortcut:

- **iPhone:** open the phone URL in Safari, use **Share → Add to Home Screen**, and enable **Open as Web App** if your iOS version offers it. [Apple's instructions](https://support.apple.com/guide/iphone/bookmark-a-website-iph42ab2f3a7/ios).
- **Android:** open it in your browser and use its **Add to Home screen** or shortcut option. This local HTTP page is a shortcut, not an offline application.

Open the saved icon to verify it works; pair again if that browser context has separate cookies. Both phones update the same server data. The host must remain powered, running and reachable; the shortcut cannot update chores while the server is offline.

## 6. Run the application automatically on Linux

This optional service starts **the Node application only**. It does not install Linux, drive the display, launch a browser or configure camera wake. The separate original-board kiosk service expects `family-mirror.service` to exist and orders itself after it. A desktop or Pi can use a normal browser after this app service is running.

For the original-board layout, first verify:

```sh
id mirror
command -v node
test -f /home/mirror/family-mirror/server.mjs
test -d /home/mirror/family-mirror/node_modules/google-auth-library
```

Stop any foreground or background preview of this same server. Create `/etc/systemd/system/family-mirror.service` with `sudoedit` and the following content. This example assumes `node` is `/usr/bin/node`, the existing account is `mirror`, and the checkout is at the path above. Adjust the executable path if `command -v node` differs; systemd does not load your interactive shell's version manager.

```ini
[Unit]
Description=FamilyMirror local application
Wants=network-online.target
After=network-online.target

[Service]
Type=simple
User=mirror
WorkingDirectory=/home/mirror/family-mirror
Environment=HOME=/home/mirror
Environment=XDG_DATA_HOME=/home/mirror/.local/share
Environment=MIRROR_PORT=8792
Environment=MIRROR_PHONE_HOST=off
ExecStart=/usr/bin/node /home/mirror/family-mirror/server.mjs
Restart=on-failure
RestartSec=5
UMask=0077

[Install]
WantedBy=multi-user.target
```

Phone access is deliberately `off` in this template until you replace that value with the mirror's actual reserved LAN IPv4 address. This prevents accidentally advertising a USB-only interface. Make that edit before enabling phone controls. A bind to an address absent at startup will fail; the restart policy retries, but `network-online.target` is only as reliable as the distribution's configured wait-online service.

Activate and check it:

```sh
sudo systemctl daemon-reload
sudo systemctl enable --now family-mirror.service
systemctl status family-mirror.service --no-pager
curl --fail http://127.0.0.1:8792/health
```

View startup failures with `journalctl -u family-mirror.service -n 80 --no-pager`. Use your tunnel to confirm saved settings and paired-phone availability. Only then install/enable the display runtime through its own guide. After application updates, wait for the health check before restarting an already installed `family-mirror-kiosk.service`; ordering alone does not prove the HTTP server is ready.

## 7. Back up, update and move an installation

Source and private data are separate. Run the server under the same account each time; starting it as root or another user selects a different private store and looks like a new installation.

| Host | Private data directory |
| --- | --- |
| Windows | `%LOCALAPPDATA%\FamilyMirror` |
| Linux, normal default | `~/.local/share/FamilyMirror` |
| Linux service above | `/home/mirror/.local/share/FamilyMirror` |
| Linux with a custom `XDG_DATA_HOME` | `$XDG_DATA_HOME/FamilyMirror` |

`settings.json` contains location, display settings, aliases and chores; `google.dat` contains OAuth configuration/tokens; `phone.dat` contains paired-phone credentials; `oura.dat` contains Oura client credentials, account tokens and cached health summaries; `weather.json` contains cached weather. Keep the entire directory out of Git and public issue attachments. [Storage details](CONFIGURATION.md) and [security boundaries](../SECURITY.md) explain the platform protection.

Stop the application before making or restoring a consistent backup. On Linux with the example service, run the following as `mirror` (use your configured data path instead if different):

```sh
sudo systemctl stop family-mirror.service
umask 077
mirror_backup="$HOME/family-mirror-data-$(date +%Y%m%d-%H%M%S).tar.gz"
tar -C "$HOME/.local/share" -czf "$mirror_backup" FamilyMirror
sudo systemctl start family-mirror.service
```

This archive contains account credentials. Store it privately and record which code commit it accompanies (`git rev-parse HEAD` from the checkout). To restore, stop the app, preserve the current data directory separately, extract the trusted archive into the correct data parent, then ensure the app user owns it, with directory mode 0700 and files mode 0600 before starting. On Windows, stop the launcher/foreground server and copy `%LOCALAPPDATA%\FamilyMirror` to a private backup location; restore under the same Windows user.

For an application update, inspect `git status` and save any local changes first. After the backup and with the app stopped, run from the checkout:

```sh
git pull --ff-only
npm ci
npm test
```

Restart the app and verify `/health`, then restart the existing kiosk if installed. `git pull` updates source; it **does not rebuild or deploy** native compositor binaries, patched libraries or systemd files. Follow [the native runtime update instructions](../hardware-tools/linux/live-dashboard-v1/README.md) and the relevant changelog for those changes. Keep your previous checkout and runtime backup until the new version passes the same checks.

For a Windows-to-Linux move, install the application afresh and copy `settings.json` only while both servers are stopped if you want to retain chores/preferences. Windows secret stores use current-user DPAPI and cannot simply be decrypted by the Linux service: import the Desktop OAuth JSON and authorize Google accounts on the new host, re-enter the Oura client configuration and authorize its accounts, then pair phones again. Phone shortcuts must use the new host's LAN URL. Media files must also be installed separately. Do not copy a browser profile or the Windows credential ciphertext as a substitute for reconnecting.

## Troubleshooting and completion checks

For an original-board installation, use the [installation acceptance checklist](INSTALL_ACCEPTANCE.md) after this application guide, the display runtime and any optional device services are complete. It separates a working web server from a verified picture, automatic startup, working phone controls and USB independence.

| Symptom | Check |
| --- | --- |
| Browser cannot reach the mirror | Is Node running? Does `/health` work on the host? For remote administration, is the SSH tunnel still open and local port 8792 free? |
| “Use the local mirror address” or session errors | Use `http://127.0.0.1:8792` or `http://localhost:8792` consistently in the same browser. Oura requires the localhost flow. Do not switch hosts mid-sign-in or use a LAN address for admin. |
| JSON import rejected | Download a **Desktop app** client JSON with an `installed` entry, not a Web client or service-account key. |
| Google 403 / access blocked | Enable Calendar API in the same project and add the signing-in account as a Testing user; authorize both read permissions. Workspace administrators may impose additional restrictions. |
| Google access expired/revoked | Reconnect in Settings. Review the Testing-mode expiry discussion above. |
| Account connected but no calendar events | Select calendars and save. Confirm event dates, chosen view, time zone and shared-calendar permissions. |
| Phone controls unavailable | Set the host to its actual LAN IPv4 address and restart; check firewall, guest-network isolation and whether the launcher disabled access on a Public Windows network. |
| Pairing code rejected | Generate a fresh code for that phone. Codes are one-use and expire after five minutes; repeated wrong attempts are rate-limited. |
| Video theme has no video | Assets are not bundled. Install the exact filenames from the media guide; validate Base Style first. |
| New empty household after restart | Check service user, `HOME`/`XDG_DATA_HOME`, data ownership and the directory being read. Do not overwrite the old store. |
| Weather is not fetching continuously | It is cached for twelve hours by design. Confirm city/units and connectivity; repeat polling is not necessary. |
| App works but screen is black, wrapped or slow | This is a separate display/runtime problem. Follow the native setup and [wrapping guide](DISPLAY_WRAP_FIX.md); do not change the app's port or lower UI resolution to diagnose it. |

Before calling the application installation complete, check that the dashboard uses your location/time zone, a selected calendar shows expected events, each phone can add and complete a synthetic chore, those changes survive an application restart, and your selected media exists. Test automatic startup on **your** completed installation when you can recover it locally; the project's bounded service-restart results are not a guarantee that every board will cold-boot successfully.
