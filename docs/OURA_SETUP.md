# Connect Oura to your mirror

The public app supports two independently authorized Oura accounts, shown side by side beneath chores. Each owner supplies their own developer application and account authorization. No shared client credentials, tokens or example health records ship with the repository.

## Register your application

1. Start FamilyMirror and open **http://localhost:8792/** in a normal browser on the computer running the server. For an original-board mirror, use the SSH tunnel below.
2. Open [Oura applications](https://cloud.ouraring.com/oauth/applications) and create an OAuth application. Complete the required contact, website, privacy and terms fields for your own application.
3. Register this exact redirect URI: **`http://localhost:8792/oauth/oura/callback`**. Use the literal `localhost`, not `127.0.0.1`, for both the browser page and redirect.
4. Enable **Daily** access. The current app requests only `daily`; it does not request email, personal profile, workout or heart-rate scopes. Oura documents daily access for sleep, activity and readiness summaries in its [OAuth guide](https://cloud.ouraring.com/docs/authentication).
5. In FamilyMirror, open **Settings → Oura → Set up the Oura connection**. Enter the new client ID and secret and choose **Save Oura setup**. Enter your Oura password only on Oura's own sign-in page.
6. Enter the first person's display name and choose **Connect an Oura account**. Allow daily access, then repeat for the second person. Use the correct Oura account for each connection; sign out of Oura between people if necessary.

The callback address is a destination for the authorization response, not a page to open manually. Keep the same browser session and hostname throughout the flow. FamilyMirror uses a one-use session-bound state and PKCE; missing, expired or mismatched callbacks cannot connect an account.

## Authorizing an original-board mirror from a computer

Run this on your computer, replacing `MIRROR_ADDRESS` with the mirror's reachable address:

```sh
ssh -N -L 127.0.0.1:8792:127.0.0.1:8792 mirror@MIRROR_ADDRESS
```

Leave that terminal open and browse to **http://localhost:8792/** on that computer. Local port 8792 must be free: another local FamilyMirror server would otherwise receive the callback. The source server accepts the localhost hostname through this IPv4 tunnel.

The phone-control page is for daily use after pairing; it does not accept developer credentials or authorize accounts. A `localhost` link opened on a phone points to the phone itself, not the mirror.

## What appears and how it refreshes

| Metric | Meaning in this app |
| --- | --- |
| Readiness | Latest daily readiness score supplied by Oura |
| Steps | Latest daily activity step count supplied by Oura |
| Sleep | Main-night sleep duration |
| Sleep score | Daily sleep score |
| Wake ups | Awake segments between sleep stages in Oura's five-minute graph, excluding the awake periods before and after sleep; an estimate, not an exact awakening count |
| Stressed time | Daily physiological stress duration when available; not a live mood reading |

Sync the ring through the Oura app first. FamilyMirror reads Oura's cloud API, not the ring over Bluetooth. It attempts a provider refresh every 15 minutes; manual refresh has a 60-second throttle. Missing or unavailable optional metrics show a missing/stale state without removing the other metrics. The UI changes only values that actually changed and retains the existing cards.

Paired phones can read these summaries and request a refresh. Pair only phones whose owners should see both people's summaries. Phones cannot configure the developer application, add/disconnect accounts or obtain tokens. Disconnect unwanted phones in the local settings page.

## Storage and removal

Client configuration, tokens and cached summaries are stored in private `oura.dat`, outside the repository. Windows uses current-user DPAPI; Linux uses a private directory and mode-0600 files, not application-level encryption. See [security](../SECURITY.md).

Disconnect an account in local Oura settings to remove its credentials and cached summaries. Replacing the developer client clears connected accounts and requires authorization again. To revoke the provider grant as well, remove the application through your Oura account's connected-app controls.

## Troubleshooting

- **Daily access required:** reconnect and allow Daily. The app recognizes both `daily` and Oura's `extapi:daily` grant form.
- **Cannot reach callback:** check that the server or SSH tunnel is running, local port 8792 is free, and sign-in began at `localhost` in this browser.
- **Old or partial metrics:** sync the ring, inspect the metric's data date, and allow the normal refresh interval. An optional endpoint failure does not imply zero sleep or zero stress.
- **Account access unavailable:** check Oura account eligibility/access and the app grant. Do not publish tokens or raw account responses in a support issue.
