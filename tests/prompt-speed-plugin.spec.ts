import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'
import { expect, it } from 'vitest'
import {
  apply as applyHost,
  firstTokenTimeOf,
  promptSpeedProjectionDefinition,
  promptSpeedStateSchema,
  promptSpeedViewSchema,
} from '../plugins/dsh-plugin-prompt-speed/src/index.js'

type Factory = (require: (id: string) => unknown) => Record<string, any>
type Metrics = {
  newlyProcessedInputTokens: (usage: Record<string, number>) => number
  promptTokensPerSecond: (stats: Record<string, number>, usage: Record<string, number> | undefined, projected: unknown) => number | null
  formatPromptTokensPerSecond: (value: number) => string
  formatTokensPerSecond: (value: number) => string
}

const clientPath = fileURLToPath(new URL('../plugins/dsh-plugin-prompt-speed/src/client.js', import.meta.url))

function loadPlugin(): Record<string, any> {
  let factory: Factory | undefined
  runInNewContext(readFileSync(clientPath, 'utf8'), {
    window: { __ModuleLoader__: { load: (entry: { factory: Factory }) => { factory = entry.factory } } },
    document: undefined,
    console,
  })
  if (factory === undefined) throw new Error('plugin bundle did not register a module')
  const React = {
    memo: <T>(component: T): T => component,
    createElement: (...args: unknown[]): { args: unknown[] } => ({ args }),
    useState: (value: unknown): [unknown, () => void] => [value, () => {}],
    useRef: (value: unknown): { current: unknown } => ({ current: value }),
    useEffect: (): void => {},
    useLayoutEffect: (): void => {},
    useMemo: (factory: () => unknown): unknown => factory(),
  }
  return factory((id: string) => {
    if (id === 'react') return React
    if (id === 'react-dom') return { createPortal: (): null => null }
    throw new Error('unexpected client dependency: ' + id)
  })
}

const stats = { turns: 1, steps: 1, llmMs: 0, toolMs: 0, ttftMs: 2_000, ttftSteps: 1, decodeMs: 0, decodeTokens: 0, promptTokens: 0 }
const usage = { uncachedInputTokens: 1_000, cacheReadTokens: 900_000, cacheWriteTokens: 200, outputTokens: 10 }

it('subtracts cached input from prompt-processing speed', () => {
  const metrics = loadPlugin().__test as Metrics
  expect(metrics.newlyProcessedInputTokens(usage)).toBe(1_200)
  expect(metrics.promptTokensPerSecond(stats, usage, {})).toBe(600)
  expect(metrics.promptTokensPerSecond(stats, usage, {})).not.toBe(501_000)
})

it('pairs the transcript fallback with its own TTFT and prompt tokens', () => {
  const metrics = loadPlugin().__test as Metrics
  expect(metrics.promptTokensPerSecond({ ...stats, promptTokens: 500 }, undefined, undefined)).toBe(250)
})

it('hides the reading without a measured TTFT or newly processed tokens', () => {
  const metrics = loadPlugin().__test as Metrics
  expect(metrics.promptTokensPerSecond({ ...stats, ttftMs: 0 }, usage, {})).toBeNull()
  expect(metrics.promptTokensPerSecond(stats, { uncachedInputTokens: 0, cacheReadTokens: 900_000, cacheWriteTokens: 0, outputTokens: 1 }, {})).toBeNull()
})

it('formats prompt speeds compactly and generation speeds as the shipped pill does', () => {
  const metrics = loadPlugin().__test as Metrics
  expect(metrics.formatPromptTokensPerSecond(1_500)).toBe('1.5k')
  expect(metrics.formatPromptTokensPerSecond(2_000_000)).toBe('2M')
  expect(metrics.formatTokensPerSecond(9.84)).toBe('9.8')
  expect(metrics.formatTokensPerSecond(280.4)).toBe('280')
})

it('registers the replacement activity entry in the composer dock', () => {
  const plugin = loadPlugin()
  const entries: { options: Record<string, unknown>; component: unknown }[] = []
  const ctx = {
    effect: (effect: () => unknown): unknown => effect(),
    locale: { register: (): void => {}, bind: () => (key: string) => key },
    slots: {
      inject: (_name: string, register: () => void): void => register(),
      register: (options: Record<string, unknown>, component: unknown): (() => void) => {
        entries.push({ options, component })
        return () => {}
      },
    },
    configForms: undefined,
  }
  plugin.apply(ctx)
  expect(entries).toHaveLength(1)
  expect(entries[0]?.options).toMatchObject({ name: 'conversation.composer.dock', id: 'activity', order: 0, priority: -1 })
})

it('renders prompt and decode speeds when ChatSnapshot omits legacy (DSH 0.4.x)', () => {
  const plugin = loadPlugin()
  let Component: ((props: Record<string, unknown>) => unknown) | undefined
  const ctx = {
    effect: (effect: () => unknown): unknown => effect(),
    locale: { register: (): void => {}, bind: () => (key: string) => key },
    slots: {
      inject: (_name: string, register: () => void): void => register(),
      register: (_options: Record<string, unknown>, component: (props: Record<string, unknown>) => unknown): (() => void) => {
        Component = component
        return () => {}
      },
    },
    configForms: undefined,
  }
  plugin.apply(ctx)
  expect(Component).toBeTypeOf('function')

  const modernChatSnapshot = { order: [], nodes: { values: () => [] }, locations: {}, navigation: {}, timeline: {} }
  const t = (key: string, params?: Record<string, unknown>): string => {
    const dict: Record<string, string> = {
      'stats.counts': '{turns} turns {steps} steps',
      'stats.promptSpeed': 'Prompt {tps} tok/s',
      'message.tokensPerSecond': '{tps} tok/s',
      'stats.dialog.title': 'Session statistics',
      'stats.dialog.llmTime': 'LLM time',
      'stats.dialog.toolTime': 'Tool time',
      'stats.dialog.ttft': 'Avg time to first token (TTFT)',
      'stats.dialog.promptSpeed': 'Prompt processing speed (new tokens)',
      'stats.dialog.speed': 'Tokens per second (TPS)',
      'duration.compactSeconds': '{seconds}s',
      'duration.compactMinutes': '{minutes}m{seconds}s',
    }
    return (dict[key] ?? key).replace(/\{(\w+)\}/g, (_m, k) => String(params?.[k] ?? ''))
  }
  const rendered = Component!({
    useChat: (selector: (s: unknown) => unknown) => selector(modernChatSnapshot),
    useProjection: (key: string) => {
      if (key === 'sessionStats') {
        return { turns: 2, steps: 3, llmMs: 5_000, toolMs: 1_000, ttftMs: 2_000, ttftSteps: 1, decodeMs: 2_000, decodeTokens: 200 }
      }
      if (key === 'tokenUsage') return usage
      return undefined
    },
    usePerformanceUsage: (selector: (m: string) => string) => selector('detailed'),
    t,
  }) as { args: unknown[] }

  expect(rendered).not.toBeNull()
  const props = rendered.args[1] as { text?: string; stat?: string }
  expect(props.stat).toBe('activity')
  expect(props.text).toBe('2 turns 3 steps · Prompt 600 tok/s · 100 tok/s')
})

it('host promptSpeed projection matches non-retried usage-bearing steps, skips cancelled/tiny/retried steps, and preserves view identity', () => {
  const def = promptSpeedProjectionDefinition
  let state = def.init()
  const initialView = def.wire.view(state)

  // Step 1: substantial non-retried step (2000 new tokens + 10000 cacheRead in 2000ms => 1000 tok/s)
  state = def.apply(state, { type: 'step/start', time: 1000, data: { turn: 1, step: 1 } })
  expect(def.wire.view(state)).toBe(initialView)
  state = def.apply(state, {
    type: 'assistant/message',
    time: 5000,
    data: {
      turn: 1,
      step: 1,
      usage: { inputTokens: 1800, cacheWriteTokens: 200, cacheReadTokens: 10000, outputTokens: 50 },
      stream: [{ type: 'reasoning-chunks', time0: 3000, dt: [10], texts: ['hi', ' there'] }],
    },
  })
  expect(state.view.substantialTokens).toBe(2000)
  expect(state.view.substantialTtftMs).toBe(2000)
  expect(state.view.substantialSteps).toBe(1)
  expect(state.view.lastSubstantialTokens).toBe(2000)
  expect(state.view.lastSubstantialTtftMs).toBe(2000)

  // Step 2: cancelled / usage-less step must NOT add TTFT without tokens
  const viewAfterStep1 = def.wire.view(state)
  state = def.apply(state, { type: 'step/start', time: 6000, data: { turn: 1, step: 2 } })
  state = def.apply(state, {
    type: 'assistant/message',
    time: 26000,
    data: {
      turn: 1,
      step: 2,
      stream: [{ type: 'text-chunks', time0: 25000, dt: [], texts: ['partial'] }],
    },
  })
  expect(def.wire.view(state)).toBe(viewAfterStep1)

  // Step 3: retried step resets attemptStartTime on llm/retry-started and stays separate from clean non-retried fold
  state = def.apply(state, { type: 'step/start', time: 30000, data: { turn: 1, step: 3 } })
  state = def.apply(state, { type: 'llm/retry-started', time: 70000, data: { turn: 1, step: 3 } })
  state = def.apply(state, {
    type: 'assistant/message',
    time: 72000,
    data: {
      turn: 1,
      step: 3,
      usage: { inputTokens: 500, cacheReadTokens: 20000, outputTokens: 20 },
      stream: [{ type: 'chunk', time: 71000, chunk: { type: 'text-delta', text: 'ok' } }],
    },
  })
  expect(state.view.substantialSteps).toBe(1)
  expect(state.view.matchedSteps).toBe(1)
  expect(state.view.retriedSteps).toBe(1)
  expect(state.view.retriedTokens).toBe(500)
  expect(state.view.retriedTtftMs).toBe(1000)

  // Step 4: tiny cached step (36 new tokens in 720ms => 50 tok/s) does NOT dilute substantial fold
  state = def.apply(state, { type: 'step/start', time: 80000, data: { turn: 1, step: 4 } })
  state = def.apply(state, {
    type: 'assistant/message',
    time: 82000,
    data: {
      turn: 1,
      step: 4,
      usage: { inputTokens: 36, cacheReadTokens: 33000, outputTokens: 100 },
      stream: [{ type: 'tool-call-chunks', time0: 80720, name: 'bash', dt: [], args: ['{}'] }],
    },
  })
  expect(state.view.substantialTokens).toBe(2000)
  expect(state.view.substantialTtftMs).toBe(2000)
  expect(state.view.matchedTokens).toBe(2036)
  expect(state.view.matchedTtftMs).toBe(2720)
  expect(state.view.lastTokens).toBe(36)
  expect(state.view.lastTtftMs).toBe(720)
  // Latest substantial step stays at step 3 (500 tok / 1000ms = 500 tok/s)
  expect(state.view.lastSubstantialTokens).toBe(500)
  expect(state.view.lastSubstantialTtftMs).toBe(1000)

  // Schemas validate round-tripped JSON and reject invalid payloads
  expect(promptSpeedStateSchema.parse(JSON.parse(JSON.stringify(state)))).toEqual(state)
  expect(promptSpeedViewSchema.parse(def.wire.view(state))).toEqual(state.view)
  expect(promptSpeedViewSchema.safeParse({ ...state.view, extra: 1 }).success).toBe(false)

  // firstTokenTimeOf skips empty leading fragments using run.dt offsets
  expect(firstTokenTimeOf([
    { type: 'text-chunks', time0: 100, dt: [15, 25], texts: ['', 'a', 'b'] },
  ])).toBe(115)
})

it('host apply registers promptSpeed projection via ctx.inject without throwing when absent', async () => {
  const registered: unknown[] = []
  applyHost({
    inject: (_deps: string[], fn: (scope: { sessionProjections: { register: (d: unknown) => Promise<void> } }) => Promise<void>) => {
      void fn({
        sessionProjections: {
          register: async (def: unknown) => { registered.push(def) },
        },
      })
    },
  })
  expect(registered).toEqual([promptSpeedProjectionDefinition])
  expect(() => applyHost(undefined)).not.toThrow()
})

it('PromptSpeedPill prefers promptSpeed projection over polluted sessionStats/tokenUsage and adds latest-step row', () => {
  const plugin = loadPlugin()
  let Component: ((props: Record<string, unknown>) => unknown) | undefined
  plugin.apply({
    effect: (effect: () => unknown): unknown => effect(),
    locale: { register: (): void => {}, bind: () => (key: string) => key },
    slots: {
      inject: (_name: string, register: () => void): void => register(),
      register: (_options: Record<string, unknown>, component: (props: Record<string, unknown>) => unknown): (() => void) => {
        Component = component
        return () => {}
      },
    },
    configForms: undefined,
  })
  const t = (key: string, params?: Record<string, unknown>): string => {
    const dict: Record<string, string> = {
      'stats.counts': '{turns} turns {steps} steps',
      'stats.promptSpeed': 'Prompt {tps} tok/s',
      'message.tokensPerSecond': '{tps} tok/s',
      'stats.dialog.title': 'Session statistics',
      'stats.dialog.llmTime': 'LLM time',
      'stats.dialog.toolTime': 'Tool time',
      'stats.dialog.ttft': 'Avg time to first token (TTFT)',
      'stats.dialog.promptSpeed': 'Prompt processing speed (new tokens)',
      'stats.dialog.lastPromptSpeed': 'Latest step prompt speed',
      'stats.dialog.speed': 'Tokens per second (TPS)',
      'duration.compactSeconds': '{seconds}s',
      'duration.compactMinutes': '{minutes}m{seconds}s',
    }
    return (dict[key] ?? key).replace(/\{(\w+)\}/g, (_m, k) => String(params?.[k] ?? ''))
  }

  const rendered = Component!({
    useChat: (selector: (s: unknown) => unknown) => selector({ order: [], nodes: {} }),
    useProjection: (key: string) => {
      if (key === 'sessionStats') {
        // Polluted by a cancelled 50s step: naive formula would report 2000/52s = 38 tok/s
        return { turns: 1, steps: 2, llmMs: 55_000, toolMs: 0, ttftMs: 52_000, ttftSteps: 2, decodeMs: 2_000, decodeTokens: 100 }
      }
      if (key === 'tokenUsage') {
        return { uncachedInputTokens: 2_000, cacheReadTokens: 50_000, cacheWriteTokens: 0, outputTokens: 100 }
      }
      if (key === 'promptSpeed') {
        // Clean matched fold: 2000 tok / 2s = 1k tok/s; latest step: 500 tok / 1s = 500 tok/s
        return {
          substantialTokens: 2_000,
          substantialTtftMs: 2_000,
          substantialSteps: 1,
          matchedTokens: 2_036,
          matchedTtftMs: 2_720,
          matchedSteps: 2,
          retriedTokens: 0,
          retriedTtftMs: 0,
          retriedSteps: 0,
          lastTokens: 36,
          lastTtftMs: 720,
          lastSubstantialTokens: 500,
          lastSubstantialTtftMs: 1_000,
        }
      }
      return undefined
    },
    usePerformanceUsage: (selector: (m: string) => string) => selector('detailed'),
    t,
  }) as { args: unknown[] }

  const props = rendered.args[1] as { text?: string; children?: { args: unknown[] } }
  expect(props.text).toBe('1 turns 2 steps · Prompt 1k tok/s · 50 tok/s')
  const dlRows = props.children?.args[2] as { args: unknown[] }[]
  const rowKeys = dlRows.map(r => (r.args[1] as { key?: string })?.key)
  expect(rowKeys).toContain('prompt')
  expect(rowKeys).toContain('last-prompt')
})