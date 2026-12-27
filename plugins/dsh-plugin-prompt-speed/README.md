# dsh-plugin-prompt-speed

A DSH client + host plugin that replaces the composer statistics `activity` pill
with one that shows accurate prompt-processing speed (new tokens only, cache
reads excluded) beside token-generation speed:

```
1 turns 11 steps · Prompt 876 tok/s · 46 tok/s
```

## Reading

| Mode | Pill |
| --- | --- |
| Compact | `Prompt 876 tok/s · 46 tok/s` |
| Detailed | `1 turns 11 steps · Prompt 876 tok/s · 46 tok/s`, click opens the session statistics dialog with **Prompt processing speed (new tokens)** and **Latest step prompt speed** rows |

The replacement is registered on the global `conversation.composer.dock` slot,
so it applies to every agent preset, not just the main Session.

## Metric

The host half (`src/index.js`) registers a `promptSpeed` session projection on
`ctx.sessionProjections` so numerator and denominator stay strictly paired per
step:

| Quantity | Rule |
| --- | --- |
| New prompt tokens per step | `usage.inputTokens + (usage.cacheWriteTokens ?? 0)` (`cacheReadTokens` excluded) |
| Step TTFT | `firstTokenTime - attemptStartTime`, resetting `attemptStartTime` on `llm/retry-started` |
| Excluded steps | Cancelled/usage-less steps (`usage` absent or `newTokens <= 0`), failed/retried attempts (tracked separately as fallback if every step retried), and tiny cached steps (`< 128` new tokens, dominated by fixed request latency) when substantial steps exist |
| Session prompt speed | Matched new prompt tokens ÷ matched TTFT seconds (fallback to all non-retried matched steps, then retry-reset steps, then legacy `tokenUsage / sessionStats.ttftMs`) |
| Latest step prompt speed | Latest substantial qualifying step (or latest qualifying step), shown in the statistics dialog |
| Generation speed | Unchanged: `sessionStats.decodeTokens` ÷ `decodeMs` |

## Files

| File | Role |
| --- | --- |
| `src/index.js` | Host half: registers the zero-dependency `promptSpeed` session projection on `ctx.sessionProjections`. |
| `src/client.js` | Browser bundle (`window.__ModuleLoader__` factory) that replaces `conversation.composer.dock`'s `activity` pill (`order: 0`, `priority: -1`). |
| `cordis.patch.yml` | Bundle patch that inserts the host row. |
| `package.json` | Declares the bundle patch and web client entry. |

## Test

```sh
pnpm vitest run tests/prompt-speed-plugin.spec.ts
```
