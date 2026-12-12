/** Logs Source kind definition, scheduled scan loop, memory file, and Cordis plugin entry. */
import type { Context } from '@deepseek-ai/cordis'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { z } from 'zod'
import { key, latestAssignment, type Ticket, type Trigger } from '../core/index.ts'
import { KV } from '../kv.ts'
import { health, sourceContext, type SourceContext } from './host.ts'
import type { SourceKind } from './kind.ts'
import { logFiles, newestWrite, readLogFile, severityOf, SOURCE, type LogFinding, type LogObservation } from './logs-read.ts'
import { pause } from './poll.ts'

export { SOURCE } from './logs-read.ts'
export { levelOf, logFiles, normalize, readLogFile, redact, severityOf } from './logs-read.ts'

const FileSchema = z.object({
  name: z.string().trim().min(1).max(60).regex(/^[A-Za-z0-9_.-]+$/, 'Letters, digits, dots, dashes or underscores'),
  path: z.string().trim().min(1).max(500),
  format: z.enum(['json', 'text']).default('json'),
}).strict()
const IgnoreSchema = z.object({ pattern: z.string().trim().min(1).max(300) }).strict()
export const LogsConfigSchema = z.object({
  /** Service log files or directories of rotating logs, each named for the service that writes it. */
  sources: z.array(FileSchema).default([]),
  /** Markdown the agent keeps: service scope, where the logs are, the database and facts a run needs. */
  memory: z.string().trim().max(500).default(''),
  /** Repository that receives the issues; empty means the deployment's own repository. */
  issueRepository: z.string().trim().regex(/^([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)?$/, 'owner/name').default(''),
  intervalSeconds: z.number().int().min(300).max(86_400).default(86_400),
  lookbackMinutes: z.number().int().min(5).max(1440).default(60),
  repeatThreshold: z.number().int().min(2).max(1000).default(3),
  recheckHours: z.number().int().min(1).max(720).default(72),
  /** Telegram is told when a service writes no log line for this long; 0 disables the idle notice. */
  idleMinutes: z.number().int().min(0).max(1440).default(30),
  severity: z.enum(['warn', 'error', 'fatal']).default('warn'),
  textPattern: z.string().trim().min(1).max(400).default('\\b(warn|warning|error|fatal|panic|exception|traceback)\\b'),
  ignore: z.array(IgnoreSchema).default([]),
  maxReportsPerRun: z.number().int().min(1).max(20).default(3),
  maxFindings: z.number().int().min(10).max(5000).default(500),
  maxReadBytes: z.number().int().min(65_536).max(67_108_864).default(8_388_608),
  failuresBeforeError: z.number().int().min(1).max(20).default(3),
}).strict()
export type LogsConfig = z.infer<typeof LogsConfigSchema>

/** The memory file's first text; it is written once when the configured path does not exist yet. */
export const MEMORY_TEMPLATE = `# Logs memory

Facts every logs run reads before it diagnoses anything. The logs watcher injects this file into each
candidate, and the agent appends what it learns under "Discovered facts". Keep credentials out of it.

## Service scope

- Service: <name the product, the app and the worker roles>
- Runs on: <host, operating system, service manager, ports>
- Repository: <owner/name that fixes it and receives the issues>
- Related Sources: <the GitHub or Telegram Source whose tickets touch this service>

## Where the logs are

- App: <absolute path of the app log, or the directory of rotating logs>
- Worker: <absolute path of the worker log>
- Format: <pino JSON or text, and the fields that name an error, such as msg or event and reason_code>
- Read with: <the exact command or viewer a person uses, such as Get-Content <file> -Tail 200>

## Database

- Engine and version: <for example PostgreSQL 18.6, TimescaleDB 2.30.2>
- Connection: <host, port, database and role; never the password>
- Query with: <the command that opens it, such as psql -h 127.0.0.1 -p 5432 -U <role> <database>>

## Reproduction

- Start: <the command that starts the service>
- Reproduce: <what a person does to exercise the failing path>
- Verify a fix: <the signal to watch>

## Discovered facts

<!-- The agent appends one dated bullet per durable fact, for example: 2026-12-08 (ticket 3f2a): the worker log lives at ... -->
`
/** How much of the memory file one candidate carries; the rest stays readable through its path. */
const MEMORY_LIMIT = 8000

/** The configured memory path, or `<stateDir>/logs-memory.md`. */
export const memoryPath = (config: LogsConfig, stateDir: string): string => config.memory || join(stateDir, 'logs-memory.md')
/** Reads the memory file, writing the template first when it does not exist yet; `created` tells the health line so. */
export async function ensureMemory(path: string): Promise<{ text: string; created: boolean }> {
  try { return { text: await readFile(path, 'utf8'), created: false } }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, MEMORY_TEMPLATE, 'utf8')
    return { text: MEMORY_TEMPLATE, created: true }
  }
}

/** What one candidate carries: the finding, the records that repeated it, and where its memory and issues live. */
export interface LogsTriggerInput { fingerprint: string; finding: LogFinding; count: number; severity: 'warn' | 'error' | 'fatal'
  service: string; path: string; samples: string[]; threshold: number; memory: string; memoryPath: string; issueRepository: string; at: string }
/**
 * The Trigger of one repeated signature. It is a machine event (`human: false`, no actor), so the gate admits it only
 * through the admission table's unaddressed cell for the Logs row, never as an explicit request.
 */
export function logsTrigger(input: LogsTriggerInput): Trigger {
  const { finding, count, severity, service, path, at } = input
  const memory = input.memory.trim()
  const text = [
    `Repeated ${severity} in ${service} (${path}).`,
    `Signature: ${finding.signature}`,
    `Occurrences: ${count} in this scan, ${finding.sinceReport} since its last report, ${finding.total} in total; first ${finding.first}, last ${finding.last}.`,
    `Reporting threshold: ${input.threshold}.`,
    ...input.samples.length ? ['Samples:', ...input.samples.map(sample => `  ${sample}`)] : [],
    `Memory file: ${input.memoryPath}`,
    `Issue repository: ${input.issueRepository || '(the deployment repository)'}`,
    `Fingerprint: ${input.fingerprint}`,
    '', 'Service memory:',
    memory.length > MEMORY_LIMIT ? `${memory.slice(0, MEMORY_LIMIT)}\n[memory truncated; read ${input.memoryPath}]` : memory,
  ].join('\n')
  return { id: key(SOURCE, input.fingerprint, at), source: SOURCE, threads: [{ source: SOURCE, id: input.fingerprint }],
    actor: { source: SOURCE, id: '' }, human: false, at, text,
    meta: { fingerprint: input.fingerprint, signature: finding.signature, service, path, count, first: finding.first, last: finding.last,
      severity, memory: input.memoryPath, issueRepository: input.issueRepository } }
}

/** One signature's records in a scan, with the samples its candidate carries. */
interface Repeated { fingerprint: string; signature: string; service: string; path: string; count: number; level: number
  first: string; last: string; samples: string[] }
const SAMPLE_LIMIT = 3
const SAMPLE_CHARS = 700
/** Adds one observation to its signature's group, keeping the three newest bounded samples. */
function collect(groups: Map<string, Repeated>, service: string, path: string, observation: LogObservation): void {
  const fingerprint = key(SOURCE, service, observation.signature)
  const group = groups.get(fingerprint)
  if (!group) {
    groups.set(fingerprint, { fingerprint, signature: observation.signature, service, path, count: 1, level: observation.level,
      first: observation.at, last: observation.at, samples: [observation.sample.slice(0, SAMPLE_CHARS)] })
    return
  }
  group.count += 1
  group.level = Math.max(group.level, observation.level)
  group.first = observation.at < group.first ? observation.at : group.first
  group.last = observation.at > group.last ? observation.at : group.last
  if (group.samples.length < SAMPLE_LIMIT) group.samples.push(observation.sample.slice(0, SAMPLE_CHARS))
}
/** The outcome of one scan, shown on the Source page. */
export interface LogsRound { scanned: number; repeated: number; reported: number; warnings: string[] }

/**
 * One scheduled scan: reads every configured file after its cursor, groups the new warnings and errors by signature, records
 * how often each repeats, and hands the Engine one Trigger per signature that reached the threshold and is due.
 * Per-file failures are warnings that leave the other files read; a scan with nothing readable throws.
 */
export async function pollLogs(ctx: SourceContext, signal: AbortSignal): Promise<LogsRound> {
  const config = ctx.config<LogsConfig>(SOURCE)
  if (!config) return { scanned: 0, repeated: 0, reported: 0, warnings: [] }
  const now = Date.now()
  const at = new Date(now).toISOString()
  const textPattern = new RegExp(config.textPattern, 'i')
  const ignore = config.ignore.map(entry => new RegExp(entry.pattern, 'i'))
  const path = memoryPath(config, ctx.deployment.stateDir)
  const memory = await ensureMemory(path)
  const warnings: string[] = []
  if (memory.created) warnings.push(`created the memory file ${path}`)
  const cursors = { ...ctx.state.get(KV.logs.cursor(SOURCE)) }
  const stored = { ...ctx.state.get(KV.logs.findings) }
  const groups = new Map<string, Repeated>()
  let scanned = 0
  let readable = 0
  for (const source of config.sources) {
    if (signal.aborted) throw new Error('The Logs Source stopped during the scan')
    let files: string[]
    try { files = await logFiles(source.path) }
    catch (error) { warnings.push(`${source.name}: ${String(error)}`); continue }
    if (!files.length) { warnings.push(`${source.name}: no log files under ${source.path}`); continue }
    for (const file of files) {
      if (signal.aborted) throw new Error('The Logs Source stopped during the scan')
      const name = `${source.name}|${file}`
      try {
        const read = await readLogFile(file, source.format, cursors[name], { now, lookbackMs: config.lookbackMinutes * 60_000,
          maxReadBytes: config.maxReadBytes, severity: config.severity, textPattern })
        cursors[name] = read.next
        readable += 1
        scanned += read.observations.length
        for (const observation of read.observations) collect(groups, source.name, source.path, observation)
      } catch (error) { warnings.push(`${source.name} ${basename(file)}: ${String(error)}`) }
    }
  }
  if (!readable && config.sources.length) throw new Error(warnings.join('; ') || 'No log file could be read')
  const all = [...groups.values()].sort((a, b) => b.count - a.count || a.signature.localeCompare(b.signature))
  // Every observed signature carries its history forward. A signature that appears once a scan repeats just as one that
  // appears three times in one scan, so what counts is the occurrences accumulated since its last report.
  for (const group of all) {
    const previous = stored[group.fingerprint]
    stored[group.fingerprint] = { service: group.service, signature: group.signature, first: previous?.first ?? group.first,
      last: group.last, total: (previous?.total ?? 0) + group.count, sinceReport: (previous?.sinceReport ?? 0) + group.count,
      ...previous?.reportedAt ? { reportedAt: previous.reportedAt } : {} }
  }
  const eligible = all.filter(item => stored[item.fingerprint]!.sinceReport >= config.repeatThreshold)
  const report: Repeated[] = []
  for (const group of eligible) {
    const finding = stored[group.fingerprint]!
    if (ignore.some(pattern => pattern.test(group.signature))) continue
    if (report.length >= config.maxReportsPerRun) continue
    // One ticket per signature per recheck window keeps a persistent error from filing an issue every scan.
    if (finding.reportedAt && now - Date.parse(finding.reportedAt) < config.recheckHours * 3_600_000) continue
    const trigger = logsTrigger({ fingerprint: group.fingerprint, finding, count: group.count, severity: severityOf(group.level),
      service: group.service, path: group.path, samples: group.samples, threshold: config.repeatThreshold,
      memory: memory.text, memoryPath: path, issueRepository: config.issueRepository || ctx.deployment.repository, at })
    await ctx.receive(trigger)
    ctx.threads.describe(`logs:${group.fingerprint}`, { label: `${group.service}: ${group.signature.slice(0, 80)}`,
      facts: { occurrences: { value: String(finding.total) }, last: { value: group.last } } })
    stored[group.fingerprint] = { ...finding, sinceReport: 0, reportedAt: at }
    report.push(group)
  }
  const pruned = Object.fromEntries(Object.entries(stored).sort(([, a], [, b]) => Date.parse(b.last) - Date.parse(a.last)).slice(0, config.maxFindings))
  ctx.atomic(() => { ctx.state.set(KV.logs.cursor(SOURCE), cursors); ctx.state.set(KV.logs.findings, pruned) })
  return { scanned, repeated: eligible.length, reported: report.length, warnings }
}

/** The Telegram chat notices go to: the Telegram Source's questions chat, which the deployment already keeps for the operator. */
export function noticeChat(ctx: SourceContext): string | undefined {
  const chat = ctx.config<{ questionsChat?: string }>('telegram')?.questionsChat
  return chat || undefined
}
/** Queues one Telegram notice; its `id` keeps a repeated notice from going out twice. */
function tell(ctx: SourceContext, chat: string, id: string, text: string, ticketId?: string): void {
  ctx.notify({ id, channel: { source: 'telegram', thread: `telegram:${chat}`, address: { chatId: chat } }, text, kind: 'notice',
    ...ticketId ? { ticketId } : {} })
}
/**
 * Tells the operator on Telegram when a Logs ticket completes with its issue: the summary of a ready report starts with the
 * issue URL, which the Logs skill requires. Every ended Ticket reaches this, so it ignores other Sources and outcomes.
 */
export function announceEnded(ctx: SourceContext, ticket: Ticket): void {
  if (ticket.ended?.outcome !== 'completed') return
  const trigger = ctx.triggers.get(ticket.origin.triggerId)
  if (trigger?.source !== SOURCE) return
  const report = latestAssignment(ticket)?.report
  if (report?.state !== 'ready') return
  const chat = noticeChat(ctx)
  if (!chat) return
  const url = /https?:\/\/[^\s)>]+/.exec(report.summary)?.[0]?.replace(/[.,;:]+$/, '')
  const what = [trigger.meta.service, trigger.meta.signature].filter((value): value is string => typeof value === 'string' && !!value).join(': ')
  const text = url ? `Logs issue filed: ${url}${what ? `\n${what}` : ''}`
    : `Logs diagnosis: ${(report.summary.split('\n')[0] ?? '').slice(0, 300)}`
  tell(ctx, chat, key('logs-notice', ticket.id), text || 'Logs ticket completed.', ticket.id)
}
/** One idle check's outcome, shown on the Source page when it told someone. */
export interface IdleRound { notices: number; recovered: number; warnings: string[] }
/**
 * Checks that every configured service still writes logs. A source whose newest log file has not grown for `idleMinutes`
 * sends one Telegram notice, and a later write sends a recovery notice; the state in KV keeps a restart from repeating a
 * notice for the same silence. A path that cannot be read counts as no write, after the baseline.
 */
export async function checkIdle(ctx: SourceContext, config: LogsConfig, signal: AbortSignal): Promise<IdleRound> {
  const round: IdleRound = { notices: 0, recovered: 0, warnings: [] }
  if (config.idleMinutes <= 0) return round
  const now = Date.now()
  const stored = { ...ctx.state.get(KV.logs.activity) }
  const chat = noticeChat(ctx)
  let changed = false
  for (const source of config.sources) {
    if (signal.aborted) return round
    const previous = stored[source.name]
    let newest: number | undefined
    try { newest = await newestWrite(source.path) }
    catch (error) { round.warnings.push(`${source.name}: ${String(error)}`) }
    if (!previous) {
      // The first observation records a baseline only; a silence it finds is reported on the next check.
      stored[source.name] = { last: new Date(newest ?? now).toISOString() }
      changed = true
      continue
    }
    const last = Date.parse(previous.last)
    if (newest !== undefined && !(newest <= last)) {
      stored[source.name] = { last: new Date(newest).toISOString() }
      changed = true
      if (previous.notifiedAt) {
        round.recovered += 1
        if (chat) tell(ctx, chat, key('logs-resumed', source.name, new Date(newest).toISOString()), `Logs watchdog: ${source.name} writes logs again.`)
      }
      continue
    }
    // Without a Telegram chat there is nowhere to tell; the check runs again once one is configured.
    if (!chat || !Number.isFinite(last) || now - last < config.idleMinutes * 60_000 || previous.notifiedAt) continue
    const at = new Date(now).toISOString()
    stored[source.name] = { ...previous, notifiedAt: at }
    changed = true
    round.notices += 1
    tell(ctx, chat, key('logs-idle', source.name, at),
      `Logs watchdog: ${source.name} has written no log line for ${config.idleMinutes} min (last write ${previous.last}). Check the service.`)
  }
  if (changed) ctx.atomic(() => ctx.state.set(KV.logs.activity, stored))
  return round
}

/** The line the Source page shows after a scan. */
function detail(round: LogsRound): string {
  const head = `${round.scanned} new records; ${round.repeated} repeated signatures; ${round.reported} reported`
  return round.warnings.length ? `${head}; ${round.warnings.slice(0, 3).join('; ')}` : head
}

const FIELDS: SourceKind<LogsConfig>['fields'] = [
  { key: 'sources', type: 'rows', label: { zh: '日志文件', en: 'Log files' },
    hint: { zh: '每个服务一行：名字用于区分签名，路径是文件或轮转日志目录（读其中 .log、.jsonl、.ndjson 文件）。JSON 是 pino 每行一个对象；文本按下面的模式匹配警告和错误行。', en: 'One row per service: the name separates signatures, and the path is a file or a directory of rotating logs (its .log, .jsonl and .ndjson files are read). JSON is pino, one object per line; text matches the pattern below for warning and error lines.' },
    columns: [
      { key: 'name', type: 'text', label: { zh: '服务', en: 'Service' }, pattern: '[A-Za-z0-9_.-]+' },
      { key: 'path', type: 'text', label: { zh: '路径', en: 'Path' } },
      { key: 'format', type: 'select', label: { zh: '格式', en: 'Format' }, options: [
        { value: 'json', label: { zh: 'JSON（pino）', en: 'JSON (pino)' } }, { value: 'text', label: { zh: '文本', en: 'Text' } }] },
    ] },
  { key: 'severity', type: 'select', label: { zh: '最低级别', en: 'Lowest level' }, options: [
    { value: 'warn', label: { zh: '警告', en: 'Warning' } }, { value: 'error', label: { zh: '错误', en: 'Error' } },
    { value: 'fatal', label: { zh: '致命', en: 'Fatal' } }] },
  { key: 'memory', type: 'text', advanced: true, label: { zh: '记忆文件', en: 'Memory file' },
    hint: { zh: '绝对路径；留空是状态目录下的 logs-memory.md。它记录服务范围、日志位置、数据库和每次运行都要知道的事实，第一次扫描时按模板创建，智能体把新发现追加进去。', en: 'An absolute path; empty means logs-memory.md in the state directory. It records the service scope, where the logs are, the database and the facts every run needs; the first scan creates it from a template, and the agent appends what it discovers.' } },
  { key: 'issueRepository', type: 'text', advanced: true, pattern: '[A-Za-z0-9_.\\-]+/[A-Za-z0-9_.\\-]+', label: { zh: 'Issue 仓库', en: 'Issue repository' },
    hint: { zh: '诊断完成后在这些仓库里建 issue；留空用部署配置的仓库。', en: 'Issues are created in this repository after a diagnosis; empty uses the deployment\'s repository.' } },
  { key: 'intervalSeconds', type: 'number', advanced: true, min: 300, max: 86_400, label: { zh: '扫描间隔 / 秒', en: 'Scan interval / seconds' },
    hint: { zh: '默认每天一次。', en: 'The default is once a day.' } },
  { key: 'lookbackMinutes', type: 'number', advanced: true, min: 5, max: 1440, label: { zh: '首次回看 / 分钟', en: 'First lookback / minutes' },
    hint: { zh: '第一次读取每个文件时，只算这段时间之后的记录；之后从上次读到的位置继续。', en: 'A first read counts only the records inside this window; later reads continue from where the last one stopped.' } },
  { key: 'repeatThreshold', type: 'number', advanced: true, min: 2, max: 1000, label: { zh: '重复几次算重复错误', en: 'Occurrences before a signature repeats' },
    hint: { zh: '同一签名自上次报告以来累计出现这么多次，才成为候选；每次扫描出现一次的错误也会累计。', en: 'A signature must appear this many times since its last report to become a candidate; one occurrence per scan accumulates too.' } },
  { key: 'recheckHours', type: 'number', advanced: true, min: 1, max: 720, label: { zh: '再次报告的间隔 / 小时', en: 'Hours before reporting a signature again' },
    hint: { zh: '已经在 issue 里的错误持续出现时，这段时间内不再建新工单。', en: 'An error that keeps recurring after it was reported files no new ticket within this period.' } },
  { key: 'idleMinutes', type: 'number', advanced: true, min: 0, max: 1440, label: { zh: '静默提醒 / 分钟', en: 'Idle notice / minutes' },
    hint: { zh: '一个服务这么久没有写任何日志，就向 Telegram 的问题聊天发提醒；恢复写日志时再发一条。0 关闭。', en: 'Telegram\'s questions chat is told when a service has written no log line for this long, and once more when it recovers. 0 disables it.' } },
  { key: 'textPattern', type: 'text', advanced: true, label: { zh: '文本行匹配', en: 'Text line pattern' },
    hint: { zh: '文本格式的日志里，匹配这个正则的行才算警告或错误。', en: 'In text logs, only a line matching this regular expression counts as a warning or error.' } },
  { key: 'ignore', type: 'rows', advanced: true, label: { zh: '忽略的签名', en: 'Ignored signatures' },
    hint: { zh: '签名匹配这些正则的错误不报告；仍然计数。', en: 'A signature matching one of these regular expressions is not reported; it is still counted.' },
    columns: [{ key: 'pattern', type: 'text', label: { zh: '正则', en: 'Regular expression' } }] },
  { key: 'maxReportsPerRun', type: 'number', advanced: true, min: 1, max: 20, label: { zh: '每次最多报告几个', en: 'Reports per scan at most' },
    hint: { zh: '一次扫描最多开几个工单，按出现次数从多到少。', en: 'How many tickets one scan opens at most, most frequent first.' } },
  { key: 'maxReadBytes', type: 'number', advanced: true, min: 65_536, max: 67_108_864, label: { zh: '每次最多读 / 字节', en: 'Bytes read per scan at most' },
    hint: { zh: '一次读取每个文件的上限；更多的留给下一次，避免拖住每次扫描。', en: 'How much of each file one scan reads; the rest is left for the next scan, so each scan stays short.' } },
  { key: 'failuresBeforeError', type: 'number', advanced: true, min: 1, max: 20, label: { zh: '连续失败几次后报异常', en: 'Failed scans before reporting an error' },
    hint: { zh: '一次文件读失败会在下一次重试；所有文件都读不了才按连续失败计数。', en: 'A failed file read is retried by the next scan; consecutive failures count only when no file could be read.' } },
]

/**
 * The Logs Source: service log files scanned on a schedule for warnings and errors, a signature that repeats becoming an inferred
 * candidate whose ticket diagnoses it. It has no Channel and no sender, so it neither replies nor makes an explicit request.
 */
export const logsKind: SourceKind<LogsConfig> = {
  kind: SOURCE,
  title: { zh: '日志', en: 'Logs' },
  description: { zh: '每天读取这些服务的日志文件，按签名统计告警和错误；重复出现的错误成为候选工单，由执行器按 diagnose 技能诊断、开 GitHub issue，并把新发现写回记忆文件。', en: 'Reads these services\' log files once a day and counts warnings and errors by signature; a repeated error becomes a candidate ticket, which an Executor diagnoses with the diagnose skill, files as a GitHub issue, and records what it found in the memory file.' },
  schema: LogsConfigSchema,
  fields: FIELDS,
  health: ['logs'],
  // The Source observes every machine event it produces, so the admission table's unaddressed cell is the one that decides.
  scope: () => ({ listened: true, observed: true, row: 'logs' }),
  policy: {
    schema: z.object({ allowed: z.array(z.object({ id: z.string().regex(/^[A-Za-z0-9-]+$/) }).strict()).default([]) }).strict(),
    fields: [],
    explicit: { zh: '日志来源没有发送者，不会产生明确的请求；重复的签名只能按准入表成为推断的候选。', en: 'The Logs Source has no sender and makes no explicit request; a repeated signature can only become an inferred candidate through the admission table.' },
    rows: () => [{ id: 'logs', label: { zh: '日志', en: 'Logs' }, note: { zh: '重复的签名', en: 'Repeated signatures' },
      cells: { listedUnaddressed: false, unlistedAddressed: false, unlistedUnaddressed: true } }],
  },
}

export const name = 'dsh-superagent-logs'
export const inject = ['orchestrator']
export function apply(ctx: Context): void {
  ctx.effect(() => ctx.orchestrator.sources.register(logsKind), 'logs: source kind')
  // A Logs ticket has no Channel, so an issue it files is announced to the operator on Telegram from here.
  ctx.effect(() => {
    const source = sourceContext(ctx.orchestrator, logsKind)
    const off = ctx.orchestrator.onTicketEnded?.(ticket => { announceEnded(source, ticket) })
    return () => { off?.() }
  }, 'logs: ticket notices')
  ctx.effect(() => {
    const source = sourceContext(ctx.orchestrator, logsKind)
    const controller = new AbortController()
    // DSH ends its process on an unhandled rejection, so a failure that escapes the loop becomes the Source's health.
    const running = watch(source, controller.signal)
      .catch((error: unknown) => { source.report('logs', { state: 'error', detail: String(error) }) })
    return async () => { controller.abort(); await running }
  })
}
/** Reports an error once `failures` consecutive scans fail, or undefined so one unreadable file stays a warning. */
export function scanFailure(failures: number, threshold: number, error: unknown): ReturnType<typeof health> | undefined {
  return failures >= threshold ? health('error', 'pollFailures', { count: String(failures), error: String(error) }) : undefined
}
/** How often the loop wakes: fast enough to notice a service that has just crossed the idle threshold. */
const TICK_MS = 60_000
async function watch(ctx: SourceContext, signal: AbortSignal): Promise<void> {
  await ctx.ready
  // Setup restarts dsh-superagent once it resolves the accounts; until then the Source reads nothing.
  if (!ctx.configured()) { ctx.report('logs', health('paused', 'setupPending')); return }
  let failures = 0
  let nextScan = 0
  while (!signal.aborted) {
    const config = ctx.config<LogsConfig>(SOURCE)
    try {
      if (!config || !config.sources.length) {
        ctx.report('logs', { state: 'paused', detail: config ? 'No log files are configured' : 'Off' })
      } else if (Date.now() >= nextScan) {
        const round = await pollLogs(ctx, signal)
        failures = 0
        nextScan = Date.now() + config.intervalSeconds * 1000
        ctx.report('logs', { state: 'ready', detail: detail(round), at: new Date().toISOString() })
      } else {
        // Between scans the loop only stats the files, so a service that goes quiet is noticed within a minute.
        const idle = await checkIdle(ctx, config, signal)
        if (idle.notices || idle.recovered) {
          ctx.report('logs', { state: 'ready', detail: `${idle.notices} idle notices, ${idle.recovered} recoveries`, at: new Date().toISOString() })
        }
      }
    } catch (error) {
      failures += 1
      const failed = scanFailure(failures, config?.failuresBeforeError ?? 1, error)
      if (!signal.aborted && failed) ctx.report('logs', failed)
    }
    await pause(Math.min(TICK_MS, Math.max(1, (ctx.config<LogsConfig>(SOURCE)?.intervalSeconds ?? 86_400) * 1000)), signal)
  }
}
