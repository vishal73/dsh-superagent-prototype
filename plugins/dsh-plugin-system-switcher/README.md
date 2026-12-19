# DSH system switcher

A DeepSeek Harness client plugin that adds a small **Chevron Down** button beside the sidebar's deepseek harness title, immediately above **New Session**. It opens a menu of DSH systems and loads the selected system's URL; in DSH Desktop the selected system replaces the local UI inside the app window.

The default list is:

| System | URL |
| --- | --- |
| Local | The current page's origin and path |
| Windows | `https://vishal.taile57eb7.ts.net:3082/` |

## Use

- Select **Chevron Down** beside the title. The arrow is the Heroicons `chevron-down` outline icon shown on [shadcn.io](https://www.shadcn.io/icon/heroicons-chevron-down): a 24 px viewBox with a `1.5` stroke and path `m19.5 8.25-7.5 7.5-7.5-7.5`.
- Choose a system row to **replace the current UI** with that system. The current page is marked **Current** with a check. Clicking the current row simply closes the menu. In DSH Desktop, the chosen system opens inside the app window as a full-window in-app view (using the shell's browser-guest bridge), with a small top bar containing **Back to Local** and the system name. In the browser Web GUI, the same action replaces the current page in the same tab.
- Use the pencil action to edit a system's name and URL. Local is dynamic and is not stored or editable, so it keeps following the current origin. Adding or removing systems is intentionally not exposed in the menu; it is left for a future update.
- The menu supports Enter/Space to open, Up/Down/Home/End to move and Escape or Tab to leave. Focus returns to the title arrow after keyboard dismissal.

The `sidebar.brand.name` occupant is a full-width flex row: the shipped deepseek-harness wordmark sits at the left end and the chevron button at the right end, with `justify-content: space-between` and an 8 px minimum gap distributing the sidebar's spare width. The whale mark remains the shipped `sidebar.brand.mark` occupant. The custom trigger uses `-webkit-app-region: no-drag` so it remains clickable in the macOS Desktop titlebar drag area. The slot owner's nearest `aria-hidden` wrapper is temporarily released while this occupant is mounted so the new button is not hidden from assistive technology.

The open menu is the same width as the sidebar column and starts at the sidebar's left edge, so it overlays the sidebar rather than spilling into the conversation. Its height is capped to the viewport and the URL text wraps when a longer address needs more room.

On the Web build and Windows Desktop, the host wraps the brand row in its own **New session** button. Nesting another interactive control in that button would be invalid, so the plugin temporarily repurposes that outer button as the switcher trigger: it updates the accessible name, popup state, and click handling, then restores the host's original attributes and behavior when the plugin unloads. The dedicated **New session** button below the title is unchanged.

## System list

The menu has no **Add system** action. The list is seeded with **Local** and **Windows** from `DEFAULT_SYSTEMS`; any previously stored entries are still read from `localStorage` under `dsh-plugin-system-switcher:v1` and can be edited:

```json
{ "version": 1, "systems": [{ "id": "system-…", "name": "Linux", "url": "https://linux.example:3082/" }] }
```

When more systems are needed in a future update, edit `DEFAULT_SYSTEMS` at the top of `src/client.js` (the seed is used only while this origin has no saved list) or extend the plugin with an add-system flow again.

URLs must be absolute `http://` or `https://` addresses. Credentials in the URL are rejected. Names are limited to 80 characters and URLs to 2048 characters.

## Installation

The package is a local DSH bundle:

```sh
dsh plugin --profile desktop add /absolute/path/to/dsh-superagent-prototype/plugins/dsh-plugin-system-switcher
```

The bundle patch inserts the row:

```yaml
- insert:
    - id: system-switcher
      name: dsh-plugin-system-switcher
```

Installing into a profile through DSH makes the row active without restarting when Client HMR is available. The bundle supports DSH `^0.3.0-rc.4` and is a Web-platform client plugin. It requires the shipped sidebar and locale clients.

## Limits

- Each origin has its own browser storage. Installing the switcher on another DSH host gives it an independent list; add the other hosts there as needed. A remote host only shows this menu if this bundle is installed and enabled there too.
- Local always means the origin the page is currently on. It is an in-memory entry, not a saved URL.
- In the browser Web GUI, loading a URL is a normal same-tab navigation. Use browser Back when you need to return from a host that does not have the switcher installed.
- DSH Desktop's main window blocks ordinary cross-origin navigation and would hand an HTTP(S) URL to the system browser. The plugin avoids that path by opening the system in a browser-guest webview inside the app window, using `window.dshDesktop.browser`. The guest uses a persistent partition keyed by `dsh-plugin-system-switcher`, so remote sign-in can persist for the life of the desktop process. The overlay is a modal dialog and its top bar is the window drag surface.
- If the desktop browser bridge is unavailable (plain browser Web GUI), the plugin falls back to ordinary same-tab navigation.

## Files

| File | Purpose |
| --- | --- |
| `src/client.js` | Hand-authored `window.__ModuleLoader__` client bundle: wordmark, dropdown, editor, persistence, icon components and token-based styles. |
| `src/index.js` | Empty Host half; lets the Loader publish `./client`. |
| `cordis.patch.yml` | Inserts the bundle row into a DSH profile. |
| `locale/en.json` | Plugin Manager title and description. |
| `icon.svg` | Original switcher artwork: two server rows with a downward chevron. |
| `THIRD_PARTY_NOTICES.md` | Attribution for the Heroicons geometry and the shipped DSH wordmark. |
| `tests/core.test.mjs` | Pure URL, migration and storage behavior tests. |

## Local checks

```sh
node --test tests/core.test.mjs
```

`tests/harness.html` mounts the real `src/client.js` bundle with React 18 from a public CDN for interaction checks (open, edit, validation, persistence, keyboard, menu sizing/placement, same-tab navigation, the Web/Windows host-button handoff, and the mocked desktop webview bridge). It is a test surface only; it is not served by DSH. Serve the package directory on loopback and open `/tests/harness.html`; add `?platform=web` for the non-macOS host-button path, `?desktop=1` for the in-app webview flow, or `?desktop=1&desktopFail=1` for its error state.
