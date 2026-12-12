# Configuration and local data

The app stores private data outside this source tree. On Windows the directory is `%LOCALAPPDATA%\FamilyMirror`; on Linux it is `${XDG_DATA_HOME:-~/.local/share}/FamilyMirror`.

`settings.json` holds local display/weather preferences, calendar display aliases and chores. `google.dat` holds imported OAuth configuration and account credentials. `phone.dat` holds paired-phone state. `oura.dat` holds Oura client credentials, account tokens and cached health summaries. `weather.json` holds cached weather and request timing. These files are not release artifacts.

On Windows, secret stores use DPAPI for the current Windows user and the directory ACL is restricted. On Linux, the directory is mode 0700 and files are mode 0600; credentials are not encrypted at rest by this application. Protect the host account and backups. Google credentials must be authorized again after a Windows-to-Linux migration rather than copying DPAPI ciphertext.

## Environment

| Setting | Purpose |
| --- | --- |
| `MIRROR_PHONE_HOST` | Bind the paired-phone listener to a chosen local IPv4 address, or `off` to disable it. The Windows launcher selects an active Private network interface. |
| `MIRROR_PHONE_PORT` | Change the phone listener port from 8793. |

Keep the dashboard/setup endpoint on `127.0.0.1:8792`. The original-board runtime has additional device-specific environment contracts documented with its source; they are not general browser settings.

## Oura and device services

[Oura setup](OURA_SETUP.md) covers the localhost callback, two-person authorization, 15-minute provider refresh and 60-second manual refresh throttle. The paired-phone listener can read health summaries but cannot configure or disconnect accounts.

[Device services](DEVICE_SERVICES.md) connects the saved `config.display` brightness/wake settings to the physical backlight and camera. Saving these settings alone does not install the services. The USB network is separate from Wi-Fi; its default address is transport configuration, not a saved household network.

## Calendar display labels

`config.calendarLabels` contains entries shaped like:

```json
[{ "accountId": "local-account-id", "calendarId": "calendar-id", "label": "Family" }]
```

The protected local `POST /api/calendar-labels` endpoint accepts a `labels` array of these entries, validates calendar ownership, and saves aliases without changing Google data. Labels are at most 60 characters; an empty label removes the override. `calendarLabel` is applied when reading the agenda, while `calendarName` retains the original source name. Shared-event deduplication remains intact. This is configuration/API support, not a Google Calendar rename interface.

## Repeating chores

Choose One-off or Repeating in the chore editor. A repeating chore can run every 1–365 days or 1–52 weeks. Completing it restarts the interval from completion time. A supplied first due date controls its initial appearance; otherwise it starts ready.

During a completed cycle, the timer is hidden from the mirror and phone To do list while more than 24 hours remain, even if Show finished is enabled. It reappears in the final 24 hours and becomes unchecked when due. A daily chore can therefore reappear immediately. The phone's Timers view always exposes every running timer for management. Unchecking a timer undoes completion; one-off completed chores stay in Finished.

The local server owns chores, so paired phones share the same saved state. Display changes and chore updates propagate through the app's change notifications; clients retain fallback refresh behavior. No external task service or Home Assistant instance is required.
