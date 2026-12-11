/** The open-Issue backlog plugin: its bundle layer, holding rules, Trigger shape, and slot accounting. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect, it } from 'vitest'

const plugin = join(import.meta.dirname, '..', 'plugins', 'dsh-plugin-github-backlog')
const lib = (file: string): string => pathToFileURL(join(plugin, 'src', file)).href

interface Issue {
  number: number
  title: string
  body?: string
  state?: string
  created_at?: string
  html_url: string
  user: { login: string; type?: string }
  pull_request?: { url?: string }
  labels?: (string | { name?: string })[]
  assignees?: { login: string }[]
  sub_issues_summary?: { total: number; completed: number }
  issue_dependencies_summary?: { blocked_by: number }
}
interface Trigger {
  id: string
  source: string
  threads: { source: string; id: string }[]
  actor: { source: string; id: string }
  human: boolean
  at: string
  text: string
  addressed?: string
  channel: { source: string; thread: string; address: Record<string, string> }
  url?: string
  meta: Record<string, unknown>
}
interface Backlog {
  OFFERS_KEY: string
  ATTEMPTS_KEY: string
  backlogTriggerId: (number: number, attempt?: number) => string
  backlogTrigger: (issue: Issue, agent: string, at: string, preAuthorized?: boolean) => Trigger
  heldBy: (issue: Issue, open: Set<number>, agent: string) => string | undefined
  labelsOf: (issue: Issue) => string[]
  parseIssue: (value: unknown) => Issue | undefined
  preAuthorizedBy: (issue: Issue, agent: string, labels: string[]) => boolean
  pollBacklog: (runtime: unknown, options: { slots: number; at: string; signal?: AbortSignal; logger?: { warn: (text: string) => void }; preAuthorized?: string[] }) => Promise<number[]>
}
interface Options { intervalMs?: number; slots?: number; preAuthorized?: string[] }

const backlog = await import(lib('backlog.js')) as unknown as Backlog
const pluginEntry = await import(lib('index.js')) as unknown as { readOptions: (config?: Options) => { intervalMs: number; slots?: number; preAuthorized: string[] } }

const issue = (number: number, fields: Partial<Issue> = {}): Issue => ({ number, title: `Issue ${number}`, body: 'details',
  state: 'open', created_at: '2026-10-01T00:00:00Z', html_url: `https://github.com/acme/widgets/issues/${number}`,
  user: { login: 'carol', type: 'User' }, ...fields })

/** A stand-in for dsh-superagent's Runtime: only what the poll reads, with a gh listing that records its own arguments. */
function runtimeFor (options: { issues: unknown[]; login?: string; tickets?: Record<string, unknown>[]; threads?: Record<string, any>; triggers?: Record<string, any>; decisions?: Record<string, unknown[]> }) {
  const threads: Record<string, any> = options.threads ?? {}
  const triggers: Record<string, any> = options.triggers ?? {}
  const decisions: Record<string, unknown[]> = options.decisions ?? {}
  const state = new Map<string, unknown>()
  const received: Trigger[] = []
  const listings: string[] = []
  const runtime = {
    deployment: { github: { login: options.login ?? 'agent-bot' } },
    store: {
      get: (key: string) => state.get(key),
      set: (key: string, value: unknown) => { if (value === undefined) state.delete(key); else state.set(key, value) },
      threads: { get: (key: string) => threads[key] },
      tickets: { open: () => options.tickets ?? [] },
      triggers: { get: (id: string) => triggers[id] },
      decisions: { byThread: (key: string) => decisions[key] ?? [] }
    },
    commands: { withSignal: () => ({ api: async (path: string, ...flags: string[]) => {
      listings.push([path, ...flags].join(' '))
      return JSON.stringify([options.issues])
    } }) },
    // The Engine records the offer on its Thread before the next slot is counted.
    receive: async (trigger: Trigger) => {
      received.push(trigger)
      triggers[trigger.id] = trigger
      const key = `github:${String(trigger.meta.number)}`
      threads[key] = { ...(threads[key] ?? { subscriptions: [] }), pending: [trigger.id] }
      return 'stored'
    }
  }
  return { runtime, received, listings, state, threads, decisions }
}

it('ships a bundle layer that mounts the backlog plugin', () => {
  const pkg = JSON.parse(readFileSync(join(plugin, 'package.json'), 'utf8')) as { dsh: { bundle: { patch: string } } }
  expect(pkg.dsh.bundle.patch).toBe('./cordis.patch.yml')
  const patch = readFileSync(join(plugin, 'cordis.patch.yml'), 'utf8')
  expect(patch).toContain('id: github-backlog')
  expect(patch).toContain('name: dsh-plugin-github-backlog')
})

it('computes the Trigger ID the built-in poller uses, so one Issue is never offered twice', () => {
  // The built-in `backlogTriggerId(51)` from `key('github-backlog', '51')`; changing this would re-offer offered Issues.
  expect(backlog.backlogTriggerId(51)).toBe('104754a9da9d87164a410690c6eac014')
  expect(backlog.OFFERS_KEY).toBe('github-backlog-offers')
})

it('offers an Issue as its author\'s request on the Issue thread, addressed from the backlog', () => {
  const trigger = backlog.backlogTrigger(issue(7, { body: '@agent-bot please fix' }), 'agent-bot', '2026-12-08T00:00:00.000Z')
  expect(trigger).toEqual({ id: backlog.backlogTriggerId(7), source: 'github', threads: [{ source: 'github', id: '7' }],
    actor: { source: 'github', id: 'carol' }, human: true, at: '2026-12-08T00:00:00.000Z', text: 'Issue 7\n\n@agent-bot please fix',
    addressed: 'backlog', channel: { source: 'github', thread: 'github:7',
      address: { number: '7', url: 'https://github.com/acme/widgets/issues/7' } },
    url: 'https://github.com/acme/widgets/issues/7', meta: { number: 7, isPr: false, kind: 'backlog' } })
  const bot = backlog.backlogTrigger(issue(7, { user: { login: 'dependabot[bot]', type: 'Bot' } }), 'agent-bot', 't')
  expect(bot.human).toBe(false)
})

it('holds back a labeled, assigned, sub-issued, blocked or dependent Issue', () => {
  const open = new Set([1, 9])
  expect(backlog.heldBy(issue(1, { labels: [{ name: 'Blocked' }] }), open, 'agent-bot')).toBe('label Blocked')
  expect(backlog.heldBy(issue(1, { labels: ['needs decision'] }), open, 'agent-bot')).toBe('label needs decision')
  expect(backlog.heldBy(issue(1, { assignees: [{ login: 'bob' }] }), open, 'agent-bot')).toBe('assigned to someone else')
  expect(backlog.heldBy(issue(1, { assignees: [{ login: 'agent-bot' }] }), open, 'agent-bot')).toBeUndefined()
  expect(backlog.heldBy(issue(1, { sub_issues_summary: { total: 2, completed: 1 } }), open, 'agent-bot')).toBe('open sub-issues')
  expect(backlog.heldBy(issue(1, { issue_dependencies_summary: { blocked_by: 1 } }), open, 'agent-bot')).toBe('blocked by another Issue')
  expect(backlog.heldBy(issue(1, { body: 'Depends on #9 first.' }), open, 'agent-bot')).toBe('depends on #9')
  // A dependency on itself, a closed dependency and an unrelated "fixes #9" do not hold the Issue back.
  expect(backlog.heldBy(issue(1, { body: 'Depends on #1 first.' }), open, 'agent-bot')).toBeUndefined()
  expect(backlog.heldBy(issue(1, { body: 'Refs #99, fixes #9' }), open, 'agent-bot')).toBeUndefined()
})

it('keeps only the Issues a Trigger can be built from', () => {
  expect(backlog.parseIssue(null)).toBeUndefined()
  expect(backlog.parseIssue({ number: 1 })).toBeUndefined()
  expect(backlog.parseIssue({ number: 1, title: 'x', html_url: 'u', state: 'open', user: {} })).toBeUndefined()
  expect(backlog.parseIssue({ ...issue(4), extra: 'dropped' })).toMatchObject({ number: 4, user: { login: 'carol' }, body: 'details' })
})

it('offers the oldest free open Issues up to its slots and skips the ones it may not offer', async () => {
  const threads = { 'github:9': { subscriptions: ['ticket-1'], pending: [] } }
  const triggers = { [backlog.backlogTriggerId(10)]: { id: 'offered-before' } }
  const issues = [
    { ...issue(1), pull_request: { url: 'https://api.github.com/repos/acme/widgets/pulls/1' } },
    issue(2, { user: { login: 'agent-bot', type: 'User' } }),
    issue(3, { labels: [{ name: 'blocked' }] }),
    issue(4, { assignees: [{ login: 'bob' }] }),
    issue(5, { body: 'Blocked by #8' }),
    issue(6, { sub_issues_summary: { total: 2, completed: 1 } }),
    issue(7, { issue_dependencies_summary: { blocked_by: 1 } }),
    issue(8),
    issue(9),
    issue(10),
    issue(11),
    issue(12)
  ]
  const { runtime, received, listings, state } = runtimeFor({ issues, threads, triggers })
  const picked = await backlog.pollBacklog(runtime, { slots: 2, at: '2026-12-08T00:00:00.000Z' })
  expect(picked).toEqual([8, 11])
  expect(received.map(trigger => trigger.meta.number)).toEqual([8, 11])
  expect(listings).toEqual(['issues?state=open&sort=created&direction=asc&per_page=100 --paginate --slurp'])
  expect(state.get(backlog.OFFERS_KEY)).toEqual({ checkedAt: '2026-12-08T00:00:00.000Z', offered: [8, 11] })
})

it('lists the open Issues at most once per interval, through the state key the built-in poller shares', async () => {
  const { runtime, listings, state } = runtimeFor({ issues: [issue(8, { labels: [{ name: 'waiting' }] })] })
  expect(await backlog.pollBacklog(runtime, { slots: 1, at: '2026-12-08T00:00:00.000Z' })).toEqual([])
  expect(listings).toHaveLength(1)
  expect(state.get(backlog.OFFERS_KEY)).toEqual({ checkedAt: '2026-12-08T00:00:00.000Z', offered: [] })
  // A second run inside the interval keeps the first listing's state and does not call GitHub again.
  expect(await backlog.pollBacklog(runtime, { slots: 1, at: '2026-12-08T00:01:00.000Z' })).toEqual([])
  expect(listings).toHaveLength(1)
  expect(await backlog.pollBacklog(runtime, { slots: 1, at: '2026-12-08T00:05:00.000Z' })).toEqual([])
  expect(listings).toHaveLength(2)
})

it('counts a working Ticket against its slot and frees it when the Ticket waits for a person', async () => {
  // Each runtime gets its own offer store: an offer recorded by one poll would otherwise block the next fixture.
  const triggers = () => ({ 'trigger-1': { meta: { kind: 'backlog' } } })
  const ticket = (fields: Record<string, unknown>) => ({ id: 'ticket-1', origin: { triggerId: 'trigger-1', triggerIds: [] },
    assignments: [], inputs: [], ...fields })
  const working = runtimeFor({ issues: [issue(8)], triggers: triggers(), tickets: [ticket({ assignments: [{ id: 'a1', state: 'running' }] })] })
  expect(await backlog.pollBacklog(working.runtime, { slots: 1, at: '2026-12-08T00:00:00.000Z' })).toEqual([])
  expect(working.listings).toHaveLength(0)
  // A question for a person, a ready report for review or a blocker with no newer human message frees the slot.
  for (const fields of [{ attention: { id: 'a1', question: 'Stack or hide?' } }, { delivery: { error: 'x', at: '2026-12-08T00:00:00.000Z' } },
    { assignments: [{ id: 'a1', state: 'ended', report: { state: 'ready', at: '2026-12-08T00:00:00.000Z' } }] }]) {
    const waiting = runtimeFor({ issues: [issue(8)], triggers: triggers(), tickets: [ticket(fields)] })
    expect(await backlog.pollBacklog(waiting.runtime, { slots: 1, at: '2026-12-08T00:00:00.000Z' })).toEqual([8])
  }
})

it('retries an offer whose Eval timed out, with a fresh Trigger after the backoff, and never after a decision', async () => {
  const lost = runtimeFor({ issues: [issue(340, { labels: [{ name: 'enhancement' }] })] })
  expect(await backlog.pollBacklog(lost.runtime, { slots: 1, at: '2026-12-12T00:00:00.000Z' })).toEqual([340])
  const first = lost.received[0]!
  // The Eval ends `unavailable`: the router never decided, so the offer was lost rather than refused.
  lost.threads['github:340'] = { ...lost.threads['github:340'], pending: [], evaluating: undefined }
  lost.decisions['github:340'] = [{ kind: 'unavailable', triggerIds: [first.id], at: '2026-12-12T00:06:00.000Z' }]
  expect(await backlog.pollBacklog(lost.runtime, { slots: 1, at: '2026-12-12T00:10:00.000Z' })).toEqual([])
  expect(lost.received).toHaveLength(1)
  // After the backoff the next attempt uses a fresh Trigger ID, because the Engine would reject the old one as a duplicate.
  expect(await backlog.pollBacklog(lost.runtime, { slots: 1, at: '2026-12-12T00:17:00.000Z' })).toEqual([340])
  expect(lost.received).toHaveLength(2)
  expect(lost.received[1]!.id).toBe(backlog.backlogTriggerId(340, 1))
  expect(lost.received[1]!.id).not.toBe(first.id)
  expect(lost.state.get(backlog.ATTEMPTS_KEY)).toEqual({ 340: { attempt: 1, offeredAt: '2026-12-12T00:17:00.000Z' } })
  // An offer the router ignored is a decision to respect: no retry, ever.
  const ignored = runtimeFor({ issues: [issue(340)], decisions: { 'github:340': [{ kind: 'ignore', triggerIds: [backlog.backlogTriggerId(340)], at: '2026-12-12T00:06:00.000Z' }] },
    triggers: { [backlog.backlogTriggerId(340)]: { id: backlog.backlogTriggerId(340) } } })
  expect(await backlog.pollBacklog(ignored.runtime, { slots: 1, at: '2026-12-12T02:00:00.000Z' })).toEqual([])
  expect(ignored.received).toEqual([])
})

it('stops retrying an Issue after its last attempt', async () => {
  const id = backlog.backlogTriggerId(340, 2)
  const runtime = runtimeFor({ issues: [issue(340)], triggers: { [id]: { id } },
    decisions: { 'github:340': [{ kind: 'unavailable', triggerIds: [id], at: '2026-12-12T00:06:00.000Z' }] } })
  ;(runtime.state as Map<string, unknown>).set(backlog.ATTEMPTS_KEY, { 340: { attempt: 2, offeredAt: '2026-12-12T00:00:00.000Z' } })
  expect(await backlog.pollBacklog(runtime.runtime, { slots: 1, at: '2026-12-12T02:00:00.000Z' })).toEqual([])
  expect(runtime.received).toEqual([])
})

it('does not retry an offer it did not make', async () => {
  // An offer left behind by the built-in poller has no attempt record here, so it stays offered-before, as before.
  const runtime = runtimeFor({ issues: [issue(340)], triggers: { [backlog.backlogTriggerId(340)]: { id: backlog.backlogTriggerId(340) } },
    decisions: { 'github:340': [{ kind: 'unavailable', triggerIds: [backlog.backlogTriggerId(340)], at: '2026-12-12T00:06:00.000Z' }] } })
  expect(await backlog.pollBacklog(runtime.runtime, { slots: 1, at: '2026-12-12T02:00:00.000Z' })).toEqual([])
  expect(runtime.received).toEqual([])
})

it('validates its optional config overrides', () => {
  expect(pluginEntry.readOptions({})).toEqual({ intervalMs: 60_000, slots: undefined, preAuthorized: [] })
  expect(pluginEntry.readOptions({ intervalMs: 30_000, slots: 2, preAuthorized: [' logs-triage '] }))
    .toEqual({ intervalMs: 30_000, slots: 2, preAuthorized: ['logs-triage'] })
  expect(() => pluginEntry.readOptions({ intervalMs: 100 })).toThrow('between 5000 and 3600000')
  expect(() => pluginEntry.readOptions({ slots: 0 })).toThrow('between 1 and 16')
  expect(() => pluginEntry.readOptions({ preAuthorized: [''] })).toThrow('array of label names')
})

it('pre-authorizes only its own labeled Issues, so the agent never authorizes arbitrary work', async () => {
  const own = issue(374, { user: { login: 'vis-yadav', type: 'User' }, labels: [{ name: 'logs-triage' }] })
  const unlabeled = issue(375, { user: { login: 'vis-yadav', type: 'User' }, labels: [{ name: 'bug' }] })
  const human = issue(376, { labels: [{ name: 'logs-triage' }] })
  expect(backlog.labelsOf(own)).toEqual(['logs-triage'])
  expect(backlog.preAuthorizedBy(own, 'vis-yadav', ['logs-triage'])).toBe(true)
  expect(backlog.preAuthorizedBy(unlabeled, 'vis-yadav', ['logs-triage'])).toBe(false)
  expect(backlog.preAuthorizedBy(human, 'vis-yadav', ['logs-triage'])).toBe(false)
  expect(backlog.preAuthorizedBy(own, 'vis-yadav', [])).toBe(false)
  // The pre-authorized Trigger speaks with the operator's standing authorization, on its own admission row.
  const trigger = backlog.backlogTrigger(own, 'vis-yadav', '2026-12-12T00:00:00.000Z', true)
  expect(trigger).toMatchObject({ actor: { source: 'github', id: 'vis-yadav' }, human: true, addressed: 'backlog',
    meta: { number: 374, isPr: false, kind: 'logs-triage' } })
  expect(backlog.backlogTrigger(own, 'vis-yadav', 't', false).meta.kind).toBe('backlog')
})

it('offers an agent-filed Issue only when it carries a pre-authorized label', async () => {
  const issues = [issue(374, { user: { login: 'vis-yadav', type: 'User' }, labels: [{ name: 'logs-triage' }] }),
    issue(375, { user: { login: 'vis-yadav', type: 'User' }, labels: [{ name: 'bug' }] })]
  const skippedOwn = runtimeFor({ issues, login: 'vis-yadav' })
  expect(await backlog.pollBacklog(skippedOwn.runtime, { slots: 2, at: '2026-12-12T00:00:00.000Z' })).toEqual([])
  expect(skippedOwn.received).toEqual([])
  const allowed = runtimeFor({ issues, login: 'vis-yadav' })
  expect(await backlog.pollBacklog(allowed.runtime, { slots: 2, at: '2026-12-12T00:00:00.000Z', preAuthorized: ['logs-triage'] }))
    .toEqual([374])
  expect(allowed.received.map(trigger => trigger.meta)).toEqual([{ number: 374, isPr: false, kind: 'logs-triage' }])
})
