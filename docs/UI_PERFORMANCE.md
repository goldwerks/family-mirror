# Current dashboard update behavior

The public application now includes the UI/data changes running on the reference mirror. These reduce unnecessary work without changing the 1080 × 1920 layout, transparent pills or native video route.

| Area | Current behavior |
| --- | --- |
| Oura cards | Keep existing cards and metric elements; change only differing text, attributes and properties. Adding/removing an account still updates the list. |
| Oura provider reads | Fifteen-minute cache interval, with a sixty-second manual refresh throttle. Each account's credentials/data persist promptly; the batch emits one UI notification. |
| Calendar | Schedule the next normal read at the server's cache deadline. Local clock and meeting-boundary updates continue independently; manual refresh and change notifications remain immediate. |
| Next meeting | A steady brighter outline and small inward glow replace the continuous pulse. All-day events are excluded, and an in-progress timed event suppresses the next highlight. |
| Cyan/Cinematic | Simplified artwork with two small moving accents per style, rather than full-screen moving tracks and layered effects. Existing motion/reduced-motion gates remain. |
| Chores | Keep the compact two-column layout. Completed repeating chores remain hidden until their final 24 hours; the phone's Timers view keeps them available for editing. |
| Video edges | Current full-resolution backgrounds contain the black rounded edge offline. Native CSS suppresses a duplicate mask; transparency on the smaller reading pills remains. |

The same clock timestamp supplies minutes and seconds. Hidden-page and sleep handling suspend unnecessary client work and catch up on return; losing the event stream retains bounded fallback reads. No background API timer performs a full-page reload.

Tests use synthetic accounts and clocks: incremental Oura DOM updates, account lifecycle, cache deadlines, phone authorization, media routes and the existing calendar/chores behavior. The public package does not contain the real account responses used by the running household mirror.

These changes complement [native reload recovery](RELOAD_RECOVERY_FIX.md). Browser UI update counts are not video FPS: the native decoder/compositor can advance video while most UI pixels remain unchanged. Hardware performance figures belong to the bounded device qualification records, not to desktop unit tests.
