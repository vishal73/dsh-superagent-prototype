# DSH system switcher

A DeepSeek Harness client plugin that adds a compact live status dot and **Chevron Down** menu beside the sidebar wordmark for instantaneous switching between **Local** and remote DSH systems (such as **Windows**).

The default list is:

| System | URL |
| --- | --- |
| Local | The current page's origin and path |
| Windows | `https://vishal.taile57eb7.ts.net:3082/` |

## Features

- **Instant kept-alive switching & background caching (DSH Desktop):** Remote systems stay mounted in a kept-alive Electron `<webview>` pool hosted in `shell.overlay` (surviving sidebar collapse and session switches). Returning to **Local** hides the remote view with `visibility: hidden` + `inert` instead of tearing it down, so switching back to **Windows** is instantaneous.
- **Background pre-warming:** When **Keep loaded in background** is enabled (default on in Desktop, saved under `dsh-plugin-system-switcher:prefs:v1`), remote systems warm up silently ~1.2 s after startup and retry automatically on `online` events if previously offline.
- **Compact status icon:** A single live status dot sits beside the switcher chevron (`Cached` green, `Loading…` pulsing blue, `Offline` red, `Idle` muted) — click it directly to jump straight to Windows, or click the chevron to open the menu for **Reload**, **Unload**, **Edit**, and the **Keep loaded in background** toggle.
- **Remote view header:** Displays **Back to Local**, the live status dot next to the system name, and compact **Reload** / **Unload** icon buttons.

## Local checks

```sh
node --check src/client.js
node --test tests/core.test.mjs
```
