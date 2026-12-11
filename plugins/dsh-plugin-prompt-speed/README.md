# dsh-plugin-prompt-speed

A DSH client plugin that replaces the composer statistics `activity` pill with
one that shows prompt-processing speed beside token-generation speed:

```
1 turns 114 steps · Prompt 996 tok/s · 280 tok/s
```

It is the same reading as the desktop plugin, ported for the dsh-superagent
deployment (DSH **0.2.3-alpha.4**). The plugin now draws its gauge icon inline
and owns its outside-dismiss effect, so it imports no DSH UI package: the
0.2.3 client package root exports only the empty host entry.

## Reading

| Mode | Pill |
| --- | --- |
| Compact | `Prompt 996 tok/s · 280 tok/s` |
| Detailed | `1 turns 114 steps · Prompt 996 tok/s · 280 tok/s`, click opens the session statistics dialog with a **Prompt processing speed (new tokens)** row |

The replacement is registered on the global `conversation.composer.dock` slot,
so it applies to every agent preset, not just the main Session.

## Metric

| Quantity | Source |
| --- | --- |
| New prompt tokens | `tokenUsage`: `uncachedInputTokens + cacheWriteTokens` |
| Excluded cached input | `tokenUsage`: `cacheReadTokens` |
| Prompt-processing time | `sessionStats`: `ttftMs` (summed `step/start` → first token) |
| Prompt speed | new prompt tokens ÷ (`ttftMs` / 1000) |
| Generation speed | unchanged: `sessionStats.decodeTokens` ÷ `decodeMs` |

The two figures are whole-session folds, so paging and compaction do not change
them. Cache-read tokens are subtracted, which is what makes the reading the
**newly processed** prompt rate rather than total context prefill. TTFT includes
queueing and network time, so it approximates raw GPU prefill.

When the projection store is cleared (for example after a reconnect), the pill
falls back to a fold of the loaded transcript, pairing per-node
`inputTokens + cacheWriteTokens` with per-node TTFT, so both sides stay on one
scope.

## Install into the superagent profile

The plugin is a bundle: add the package to the profile and list it in the
profile's bundles.

```sh
dsh plugin --profile superagent add link:C:/Users/visha/gitcode/dsh-superagent-prototype/plugins/dsh-plugin-prompt-speed
```

Then in `~/.dsh/profiles/superagent/package.json`:

```json
{
  "dependencies": {
    "dsh-plugin-prompt-speed": "link:C:/Users/visha/gitcode/dsh-superagent-prototype/plugins/dsh-plugin-prompt-speed"
  },
  "dsh": {
    "profile": {
      "bundles": ["…", "dsh-plugin-prompt-speed"]
    }
  }
}
```

Restart the profile. The bundle patch inserts the empty host row that publishes
the browser bundle; no separate profile patch row is needed.

## Files

| File | Role |
| --- | --- |
| `src/client.js` | Hand-authored browser bundle (`window.__ModuleLoader__` lazy-CJS factory) that registers `conversation.composer.dock` with the shipped `activity` id, `order: 0`, `priority: -1`. |
| `src/index.js` | Empty host half; the Loader needs a host row before `dsh.client` publishes the browser bundle. |
| `cordis.patch.yml` | Bundle patch that inserts the host row. |
| `package.json` | Declares the bundle patch and the web client entry. |

## Test

`tests/prompt-speed-plugin.spec.ts` loads the shipped `src/client.js` factory
with a stubbed React and checks the cache subtraction, the fallback fold, and
the registered dock entry. Run it with:

```sh
pnpm vitest run tests/prompt-speed-plugin.spec.ts
```