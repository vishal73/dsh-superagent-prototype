/** The Logs Source: reading service logs, fingerprinting repeated signatures, the memory file, and its plugin entry. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { appendFileSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Engine, type Assessor, type Executor, type Ticket, type Trigger } from '../src/core/index.ts'
import { Store } from '../src/app/store.ts'
import { SourceRegistry } from '../src/sources/registry.ts'
import { HealthBoard } from '../src/infra/health.ts'
import { Commands } from '../src/infra/commands.ts'
import { SettingsSchema, settingsPolicy } from '../src/policy.ts'
import { sourceContextOf, type SourceContextDeps } from '../src/app/source-context.ts'
import { testDeployment } from './fixtures/deployment.ts'
import { announceEnded, apply as applyLogs, checkIdle, ensureMemory, logFiles, logsKind, MEMORY_TEMPLATE, normalize, pollLogs, readLogFile,
  redact, type LogsConfig } from '../src/sources/logs.ts'
import { KV } from '../src/kv.ts'
import { telegramKind } from '../src/sources/telegram.ts'

const AT = '2026-12-08T01:00:00.000Z'
const TIME = Date.parse(AT)
const CHAT = '5555980193'
/** One pino line; the defaults are an info record that no scan counts. */
const line = (fields: Record<string, unknown> = {}, level = 30): string =>
  JSON.stringify({ level, time: TIME, msg: 'request failed', service: 'api', ...fields })
const warn = (msg: string, fields: Record<string, unknown> = {}, level = 40): string => line({ msg, ...fields }, level)
/** A JSON scan of one file's lines, as the Source reads them. */
const options = (overrides: Partial<Parameters<typeof readLogFile>[3]> = {}) => ({ now: TIME, lookbackMs: 3_600_000,
  maxReadBytes: 1_000_000, severity: 'warn' as const, textPattern: /\b(warn|error)\b/i, ...overrides })

const directories: string[] = []
const stores: Store[] = []
function directory(): string {
  const path = mkdtempSync(join(tmpdir(), 'logs-'))
  directories.push(path)
  return path
}
afterEach(() => {
  for (const store of stores.splice(0)) store.close()
  for (const path of directories.splice(0)) rmSync(path, { recursive: true, force: true })
  vi.useRealTimers()
})

/** A running Logs Source on a real Store, with the Engine it hands Triggers to. */
function host(config: Record<string, unknown> = {}, options: { mode?: 'auto' | 'observe' | 'off'; admission?: boolean; stateDir?: string
  register?: boolean; telegram?: boolean } = {}) {
  const dir = directory()
  const stateDir = options.stateDir ?? join(dir, 'state')
  const file = join(dir, 'app.log')
  writeFileSync(file, '')
  const store = new Store(join(dir, 'db.sqlite'))
  stores.push(store)
  store.saveSettings(SettingsSchema.parse({
    eval: { mode: options.mode ?? 'auto' },
    sources: { logs: { enabled: true, config: { sources: [{ name: 'api', path: file }], ...config } },
      ...options.telegram ? { telegram: { enabled: true, config: { questionsChat: CHAT } } } : {} },
    policy: { sources: { logs: { allowed: [], admission: options.admission === false ? {} : { logs: { unlistedUnaddressed: 'inferred' } } } } },
  }))
  const board = new HealthBoard()
  const sources = new SourceRegistry(() => store.settings(), board)
  if (options.register !== false) sources.register(logsKind)
  if (options.telegram) sources.register(telegramKind)
  const deployment = testDeployment({ stateDir })
  const assessor: Assessor = { request: vi.fn(async () => {}) }
  const executor: Executor = { start: vi.fn(async () => {}), deliver: vi.fn(async () => {}), stop: vi.fn(async () => {}) }
  const engine = new Engine({ repo: store, scope: sources, policy: () => settingsPolicy(store.settings(), sources), assessor, executor,
    outbox: { send: vi.fn(), status: () => undefined, withdraw: vi.fn() } })
  const commands = new Commands(() => deployment, {}, new AbortController().signal)
  const receive = vi.fn((trigger: Trigger) => { const result = engine.receive(trigger); engine.evaluateDue(); return result })
  const sent = vi.fn()
  const parts: SourceContextDeps = { store, engine, outbox: { send: sent }, commands, sources, deployment, ready: Promise.resolve(),
    configured: () => true, receive }
  const context = sourceContextOf(parts, logsKind)
  return { ...parts, context, contextBuilder: (kind: { kind: string; health: readonly string[] }) => sourceContextOf(parts, kind),
    store, engine, file, stateDir, board, receive, sent }
}

describe('log records', () => {
  it('groups records that differ only in ids, times, addresses and counts, and keeps credentials out of samples', () => {
    const first = normalize('Failed to fetch B0ABC123 at 2026-12-08T01:00:00Z after 3 attempts from 10.0.0.7:5432 (req 8f3a9c2e-1b4d-4c3a-9e7f-2a1b3c4d5e6f)')
    const second = normalize('Failed to fetch B0XYZ999 at 2026-12-08T02:00:00Z after 7 attempts from 10.0.1.9:6543 (req 1c2b8d7a-9e6f-4a5b-8c1d-3e2f4a5b6c7d)')
    expect(first).toBe(second)
    // A different message stays a different signature.
    expect(normalize('Database is read-only')).not.toBe(normalize('Database is gone'))
    expect(redact('Authorization: Bearer abcdef123456 password=hunter2')).toBe('Authorization: Bearer *** password=***')
    expect(redact('connect postgresql://scraperv3:hunter2@127.0.0.1:5432/scraperv3')).toBe('connect postgresql://scraperv3:***@127.0.0.1:5432/scraperv3')
    expect(redact('token ghp_abcdefghijklmnopqrstuvwxyz0123')).not.toContain('ghp_abcdefghijklmnopqrstuvwxyz0123')
  })
  it('reads warnings and errors from pino lines, ignoring lower levels', async () => {
    const dir = directory()
    const file = join(dir, 'app.log')
    const lines = [line(), warn('first failure', { err: { type: 'TypeError', message: 'x is not a function' } }),
      warn('again', { err: { type: 'DatabaseError', message: 'y is not a function' } }, 50)]
    writeFileSync(file, lines.join('\n') + '\n')
    const read = await readLogFile(file, 'json', undefined, options())
    expect(read.observations.map(observation => observation.level)).toEqual([40, 50])
    expect(read.observations[0]!.signature).toBe('typeerror|x is not a function')
    expect(read.next.offset).toBe(Buffer.byteLength(lines.join('\n') + '\n'))
  })
  it('groups structured event records by their event and reason, which carry no msg', async () => {
    const dir = directory()
    const file = join(dir, 'worker.log')
    const record = (fields: Record<string, unknown>): string => JSON.stringify({ level: 40, time: TIME, role: 'worker', app_version: 'x', ...fields })
    writeFileSync(file, [record({ event: 'job.transition', job_id: '777', trace_id: 'a', state: 'queued', operation: 'renew', outcome: 'stale_fence', reason_code: 'stale_fence' }),
      record({ event: 'job.transition', job_id: '778', trace_id: 'b', state: 'queued', operation: 'renew', outcome: 'stale_fence', reason_code: 'stale_fence' }),
      record({ level: 50, event: 'database.connection_lost', outcome: 'failed', reason_code: 'database_unavailable' })].join('\n') + '\n')
    const read = await readLogFile(file, 'json', undefined, options())
    expect(read.observations.map(observation => observation.signature))
      .toEqual(['job.transition|stale_fence', 'job.transition|stale_fence', 'database.connection_lost|database_unavailable'])
    expect(read.observations[0]!.message).toBe('job.transition stale_fence')
  })
  it('continues from the cursor, leaves a half-written line for the next read, and restarts a file that shrank', async () => {
    const dir = directory()
    const file = join(dir, 'app.log')
    writeFileSync(file, warn('one') + '\n')
    const first = await readLogFile(file, 'json', undefined, options())
    expect(first.observations.map(observation => observation.message)).toEqual(['one'])
    appendFileSync(file, warn('two') + '\n' + '{"level":40,"msg":"three"')
    const second = await readLogFile(file, 'json', first.next, options())
    expect(second.observations.map(observation => observation.message)).toEqual(['two'])
    expect(second.next.offset).toBe(first.next.offset + Buffer.byteLength(warn('two') + '\n'))
    // The unterminated line is read once its newline arrives.
    appendFileSync(file, '}\n')
    const third = await readLogFile(file, 'json', second.next, options())
    expect(third.observations.map(observation => observation.message)).toEqual(['three'])
    // A file shorter than its cursor was truncated, so it is read from its start.
    writeFileSync(file, warn('after rotation') + '\n')
    const fourth = await readLogFile(file, 'json', third.next, options())
    expect(fourth.observations.map(observation => observation.message)).toEqual(['after rotation'])
    expect(fourth.next.offset).toBe(Buffer.byteLength(warn('after rotation') + '\n'))
  })
  it('counts a first read only inside the lookback, and a text line only when it matches the pattern', async () => {
    const dir = directory()
    const file = join(dir, 'app.log')
    const old = JSON.stringify({ level: 50, time: TIME - 7_200_000, msg: 'old failure' })
    writeFileSync(file, [old, JSON.stringify({ level: 50, time: TIME - 60_000, msg: 'recent failure' })].join('\n') + '\n')
    const read = await readLogFile(file, 'json', undefined, options())
    expect(read.observations.map(observation => observation.message)).toEqual(['recent failure'])
    const text = join(dir, 'text.log')
    writeFileSync(text, ['2026-12-08T01:00:00Z WARN disk nearly full', '2026-12-08T01:01:00Z INFO listening on 3000',
      '2026-12-08T01:02:00Z ERROR write failed'].join('\n') + '\n')
    const lines = await readLogFile(text, 'text', undefined, options())
    expect(lines.observations.map(observation => observation.message)).toEqual(['2026-12-08T01:00:00Z WARN disk nearly full', '2026-12-08T01:02:00Z ERROR write failed'])
    expect(lines.observations.map(observation => observation.level)).toEqual([40, 50])
  })
  it('lists a directory of rotating logs and skips unrelated files', async () => {
    const dir = directory()
    for (const name of ['app.log', 'app.log.1', 'worker.jsonl', 'notes.txt', 'app.log.gz']) writeFileSync(join(dir, name), '')
    expect(await logFiles(dir)).toEqual([join(dir, 'app.log'), join(dir, 'app.log.1'), join(dir, 'worker.jsonl')].sort())
    expect(await logFiles(join(dir, 'app.log'))).toEqual([join(dir, 'app.log')])
    await expect(logFiles(join(dir, 'missing'))).rejects.toThrow()
  })
})

describe('logs source', () => {
  // pollLogs reads the clock itself, so pin it to the fixed TIME the fixtures write; a real clock moves those records out of its lookback.
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(TIME) })
  it('reports a repeated signature once, records it, describes its thread, and reports it again after the recheck window', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(TIME)
    const h = host({ repeatThreshold: 2, recheckHours: 1 })
    writeFileSync(h.file, [warn('database is locked'), warn('database is locked', { err: { type: 'DatabaseError' } }),
      warn('database is locked')].join('\n') + '\n')
    const round = await pollLogs(h.context, new AbortController().signal)
    expect(round).toMatchObject({ scanned: 3, repeated: 1, reported: 1 })
    expect(h.receive).toHaveBeenCalledTimes(1)
    const trigger = h.receive.mock.calls[0]![0]!
    expect(trigger).toMatchObject({ source: 'logs', human: false, actor: { source: 'logs', id: '' }, threads: [{ source: 'logs', id: expect.any(String) }] })
    expect(trigger.text).toContain('Repeated warn in api')
    expect(trigger.text).toContain('Memory file:')
    expect(trigger.text).toContain('Service memory:')
    expect(trigger.meta).toMatchObject({ service: 'api', signature: 'database is locked', count: 2, issueRepository: 'acme/widgets' })
    const findings = h.store.get(KV.logs.findings)!
    expect(findings[String(trigger.meta.fingerprint)]).toMatchObject({ total: 2, service: 'api', signature: 'database is locked', reportedAt: AT })
    expect(h.store.threads.get(`logs:${String(trigger.meta.fingerprint)}`)).toMatchObject({ meta: { label: expect.stringContaining('api: database is locked') } })
    // An admitted machine event is an inferred candidate, never an explicit request.
    expect(h.engine.candidate(trigger.id)?.strength).toBe('inferred')
    // Nothing new: no second report, and no new cursor movement.
    expect(await pollLogs(h.context, new AbortController().signal)).toMatchObject({ scanned: 0, repeated: 0, reported: 0 })
    // A recurrence inside the recheck window counts, but opens no ticket.
    appendFileSync(h.file, warn('database is locked') + '\n')
    expect(await pollLogs(h.context, new AbortController().signal)).toMatchObject({ scanned: 1, repeated: 0, reported: 0 })
    expect(h.store.get(KV.logs.findings)![String(trigger.meta.fingerprint)]!.total).toBe(3)
    // Past the window the same signature reports again, as a distinct event.
    vi.setSystemTime(TIME + 2 * 3_600_000)
    appendFileSync(h.file, warn('database is locked') + '\n' + warn('database is locked') + '\n')
    expect(await pollLogs(h.context, new AbortController().signal)).toMatchObject({ repeated: 1, reported: 1 })
    const again = h.receive.mock.calls[1]![0]!
    expect(again.id).not.toBe(trigger.id)
    expect(again.meta.fingerprint).toBe(trigger.meta.fingerprint)
  })
  it('accumulates a signature that appears once per scan until it reaches the threshold', async () => {
    const h = host({ repeatThreshold: 3, recheckHours: 24 })
    for (let scan = 0; scan < 2; scan++) {
      appendFileSync(h.file, warn('slow query') + '\n')
      expect(await pollLogs(h.context, new AbortController().signal)).toMatchObject({ scanned: 1, repeated: 0, reported: 0 })
    }
    appendFileSync(h.file, warn('slow query') + '\n')
    expect(await pollLogs(h.context, new AbortController().signal)).toMatchObject({ scanned: 1, repeated: 1, reported: 1 })
    expect(h.receive).toHaveBeenCalledTimes(1)
    expect(h.receive.mock.calls[0]![0]!.text).toContain('3 since its last report')
  })
  it('does not report a signature below the threshold or one an ignore pattern matches, but counts both', async () => {
    const h = host({ repeatThreshold: 3, ignore: [{ pattern: 'disk|locked' }] })
    writeFileSync(h.file, [warn('database is locked'), warn('database is locked'), warn('database is locked'),
      warn('disk quota'), warn('disk quota'), warn('disk quota')].join('\n') + '\n')
    const round = await pollLogs(h.context, new AbortController().signal)
    expect(round).toMatchObject({ scanned: 6, repeated: 2, reported: 0 })
    expect(h.receive).not.toHaveBeenCalled()
    expect(Object.values(h.store.get(KV.logs.findings)!).map(finding => finding.total).sort()).toEqual([3, 3])
  })
  it('writes the memory template when its file is missing and injects the memory into the candidate', async () => {
    const dir = directory()
    const memory = join(dir, 'notes', 'memory.md')
    expect(await ensureMemory(memory)).toEqual({ text: MEMORY_TEMPLATE, created: true })
    expect(await ensureMemory(memory)).toMatchObject({ text: MEMORY_TEMPLATE, created: false })
    const h = host({ memory, repeatThreshold: 2 })
    writeFileSync(h.file, warn('one') + '\n' + warn('one') + '\n')
    await pollLogs(h.context, new AbortController().signal)
    const trigger = h.receive.mock.calls[0]![0]!
    expect(trigger.text).toContain('## Service scope')
    expect(trigger.text).toContain(`Memory file: ${memory}`)
    expect(trigger.meta.memory).toBe(memory)
  })
  it('truncates a memory file too long for one candidate and points at the file', async () => {
    const dir = directory()
    const memory = join(dir, 'memory.md')
    writeFileSync(memory, `# Logs memory\n${'fact '.repeat(3000)}`)
    const h = host({ memory, repeatThreshold: 2 })
    writeFileSync(h.file, warn('one') + '\n' + warn('one') + '\n')
    await pollLogs(h.context, new AbortController().signal)
    const trigger = h.receive.mock.calls[0]![0]!
    expect(trigger.text).toContain('[memory truncated; read ')
    expect(trigger.text.length).toBeLessThan(12_000)
  })
  it('filters a machine event when the admission table does not admit it, and reads the other files when one fails', async () => {
    const unfiltered = host({ repeatThreshold: 2 }, { admission: false })
    writeFileSync(unfiltered.file, warn('one') + '\n' + warn('one') + '\n')
    expect(await pollLogs(unfiltered.context, new AbortController().signal)).toMatchObject({ reported: 1 })
    // The Trigger is stored, but the gate admits no candidate without the admission cell.
    expect(unfiltered.engine.candidate(unfiltered.receive.mock.calls[0]![0]!.id)).toBeUndefined()
    // A configured file that cannot be read leaves the readable ones scanned and shows in the health detail.
    const dir = directory()
    const file = join(dir, 'app.log')
    writeFileSync(file, warn('one') + '\n' + warn('one') + '\n')
    const partial = host({ sources: [{ name: 'api', path: file }, { name: 'gone', path: join(dir, 'missing.log') }], repeatThreshold: 2 })
    const round = await pollLogs(partial.context, new AbortController().signal)
    expect(round.reported).toBe(1)
    expect(round.warnings.join(' ')).toContain('gone')
  })
  it('keeps its cursors and findings in the store, so a new context reads nothing twice', async () => {
    const h = host({ repeatThreshold: 2, memory: join(directory(), 'memory.md') })
    writeFileSync(h.file, warn('one') + '\n' + warn('one') + '\n')
    await pollLogs(h.context, new AbortController().signal)
    const cursors = h.store.get(KV.logs.cursor('logs'))
    expect(cursors && Object.values(cursors)).toHaveLength(1)
    expect(await pollLogs(h.contextBuilder(logsKind), new AbortController().signal)).toMatchObject({ scanned: 0, reported: 0 })
  })
  it('tells Telegram with the issue URL when a Logs ticket completes, and ignores other tickets', async () => {
    const h = host({ repeatThreshold: 2 }, { telegram: true })
    writeFileSync(h.file, warn('one') + '\n' + warn('one') + '\n')
    await pollLogs(h.context, new AbortController().signal)
    const trigger = h.receive.mock.calls[0]![0]!
    const ticket: Ticket = { id: 't1', title: 'Diagnose the repeated error', decisionId: 'd1', channels: [], inputs: [], undelivered: [],
      mandate: { strength: 'inferred', policyVersion: 'v1',
        basis: { via: 'admission', scope: trigger.meta, cell: 'unlistedUnaddressed' }, actor: trigger.actor, scope: 'small' },
      assignments: [{ id: 'a1', state: 'ended', createdAt: AT, report: { state: 'ready', at: AT,
        summary: 'https://github.com/acme/widgets/issues/9\nRoot cause: the pool was exhausted.' } }],
      createdAt: AT, updatedAt: AT, origin: { triggerId: trigger.id, triggerIds: [trigger.id] },
      execution: { name: 't1', directory: '/work/t1', assignment: 'Diagnose it.' }, ended: { at: AT, by: 'executor', outcome: 'completed' } }
    announceEnded(h.context, ticket)
    expect(h.sent).toHaveBeenCalledTimes(1)
    const message = h.sent.mock.calls[0]![0]!
    expect(message.channel).toMatchObject({ source: 'telegram', address: { chatId: CHAT } })
    expect(message.text).toContain('https://github.com/acme/widgets/issues/9')
    expect(message.text).toContain('api: one')
    // A ticket of another Source, or one that did not complete with a ready report, is not announced.
    announceEnded(h.context, { ...ticket, origin: { triggerId: 'elsewhere', triggerIds: ['elsewhere'] } })
    announceEnded(h.context, { ...ticket, ended: { at: AT, by: 'executor', outcome: 'dropped' } })
    expect(h.sent).toHaveBeenCalledTimes(1)
  })
  it('tells Telegram once when a service stops writing logs for the idle window, and once more when it recovers', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(TIME)
    const h = host({ idleMinutes: 30 }, { telegram: true })
    writeFileSync(h.file, warn('one') + '\n')
    utimesSync(h.file, new Date(TIME - 2 * 3_600_000), new Date(TIME - 2 * 3_600_000))
    const config = h.context.config<LogsConfig>('logs')!
    // The first check only records the baseline.
    expect(await checkIdle(h.context, config, new AbortController().signal)).toMatchObject({ notices: 0, recovered: 0 })
    vi.setSystemTime(TIME + 60_000)
    expect(await checkIdle(h.context, config, new AbortController().signal)).toMatchObject({ notices: 1, recovered: 0 })
    expect(await checkIdle(h.context, config, new AbortController().signal)).toMatchObject({ notices: 0 })
    expect(h.sent).toHaveBeenCalledTimes(1)
    const idle = h.sent.mock.calls[0]![0]!
    expect(idle.channel).toMatchObject({ source: 'telegram', address: { chatId: CHAT } })
    expect(idle.text).toContain('no log line for 30 min')
    // A new write closes the outage with one recovery notice.
    utimesSync(h.file, new Date(TIME), new Date(TIME))
    vi.setSystemTime(TIME + 120_000)
    expect(await checkIdle(h.context, config, new AbortController().signal)).toMatchObject({ notices: 0, recovered: 1 })
    expect(h.sent).toHaveBeenCalledTimes(2)
    expect(h.sent.mock.calls[1]![0]!.text).toContain('writes logs again')
    expect(await checkIdle(h.context, config, new AbortController().signal)).toMatchObject({ notices: 0, recovered: 0 })
  })
  it('registers the kind and its ticket-ended listener, and disposes both without leaving an unhandled rejection behind', async () => {
    const h = host({ sources: [] }, { register: false })
    const disposers: (() => unknown)[] = []
    const listeners: ((ticket: Ticket) => void)[] = []
    applyLogs({ orchestrator: { sources: h.sources, context: () => h.context,
      onTicketEnded: (listener: (ticket: Ticket) => void) => { listeners.push(listener); return () => { listeners.pop() } } },
    effect: (effect: () => () => unknown) => { disposers.push(effect()) } } as never)
    expect(h.sources.kind('logs')).toBe(logsKind)
    expect(listeners).toHaveLength(1)
    for (const dispose of disposers) await dispose()
    expect(h.sources.kind('logs')).toBeUndefined()
    expect(listeners).toHaveLength(0)
  })
})
