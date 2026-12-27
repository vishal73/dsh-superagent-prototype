import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'
import { expect, it } from 'vitest'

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