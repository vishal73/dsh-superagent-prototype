/** Reading a logs Source's files: incremental tailing, severity filtering, secret redaction, and stable fingerprints. */
import { open, readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'

export const SOURCE = 'logs'
/** Pino's numeric levels, which JSON logs use, and the words text logs write. */
export const LEVELS = { trace: 10, debug: 20, info: 30, warn: 40, error: 50, fatal: 60 } as const
export type Severity = 'warn' | 'error' | 'fatal'
/** Severity the Source reports at; records below it are read and dropped. */
export const SEVERITY_LEVEL: Readonly<Record<Severity, number>> = { warn: LEVELS.warn, error: LEVELS.error, fatal: LEVELS.fatal }
export const severityOf = (level: number): Severity => level >= LEVELS.fatal ? 'fatal' : level >= LEVELS.error ? 'error' : 'warn'
/** How a configured file is written: pino's JSON lines, or one message per text line. */
export type LogFormat = 'json' | 'text'
/** One severity-bearing record: its time, level, readable message, the normalized fingerprint source, and a redacted sample. */
export interface LogObservation { at: string; level: number; message: string; signature: string; sample: string }
/** How far a configured file has been read; a file that shrank is read again from its start. */
export interface LogCursor { offset: number; size: number; at: string }
/**
 * What one fingerprint has done so far: when it was first and last seen, how many records it has produced in total and
 * since its last report, and when a ticket last reported it (so the run inside `recheckHours` does not report it again).
 */
export interface LogFinding { service: string; signature: string; first: string; last: string; total: number; sinceReport: number
  reportedAt?: string }
export interface LogRead { observations: LogObservation[]; next: LogCursor }
export interface ReadOptions { now: number; lookbackMs: number; maxReadBytes: number; severity: Severity; textPattern: RegExp }

/** The files of names that a directory of rotating logs holds; a configured file is read alone. */
const LOG_FILE = /\.(?:log|jsonl|ndjson)(?:\.\d+)?$/i
/**
 * Lists the files a configured path names: the file itself, or every log file of a directory (rotated ones included),
 * sorted by name so a read is repeatable.
 * @throws when the path is neither a file nor a directory.
 */
export async function logFiles(path: string): Promise<string[]> {
  const info = await stat(path)
  if (info.isFile()) return [path]
  if (!info.isDirectory()) throw new Error(`${path} is neither a file nor a directory`)
  const entries = await readdir(path, { withFileTypes: true })
  return entries.filter(entry => entry.isFile() && LOG_FILE.test(entry.name)).map(entry => join(path, entry.name)).sort()
}

/** Pino's level field, or a word such as `warn`; undefined for a value that names no level. */
export function levelOf(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string') {
    const word = value.trim().toLowerCase()
    if (word in LEVELS) return LEVELS[word as keyof typeof LEVELS]
    return ({ warning: LEVELS.warn, err: LEVELS.error, critical: LEVELS.fatal, panic: LEVELS.fatal } as Record<string, number>)[word]
  }
  return undefined
}

/** Timestamps a body may carry, longest first; numbers are milliseconds or seconds since the epoch. */
function timeOf(value: unknown): string | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    // A ten-digit value is seconds; a thirteen-digit one is milliseconds.
    const ms = value < 1e12 ? value * 1000 : value
    return Number.isFinite(new Date(ms).getTime()) ? new Date(ms).toISOString() : undefined
  }
  if (typeof value === 'string') {
    const parsed = Date.parse(value)
    return Number.isFinite(parsed) ? new Date(parsed).toISOString() : undefined
  }
  return undefined
}
const ISO_TIME = /\b(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:[.,]\d+)?(?:Z|[+-]\d{2}:?\d{2})?)\b/
const string = (value: unknown): string => typeof value === 'string' ? value : ''

/** Volatile tokens replaced before a record is fingerprinted, so ids, times, ports and counts do not split one signature. */
const VOLATILE: [RegExp, string][] = [
  [/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '<uuid>'],
  [/\b\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:[.,]\d+)?(?:Z|[+-]\d{2}:?\d{2})?\b/g, '<time>'],
  [/\b0x[0-9a-f]+\b/gi, '<hex>'],
  [/\b[0-9a-f]{16,}\b/gi, '<hash>'],
  // A product id, request id or version: six or more characters that mix letters and digits, so short codes such as
  // P2025 stay readable in a signature.
  [/\b(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]{6,}\b/g, '<id>'],
  [/\b(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?\b/g, '<addr>'],
  [/\b\d+(?:\.\d+)?(?:ms|us|ns|s|m|h|kb|mb|gb|bytes?)\b/gi, '<amount>'],
  [/(["'])(?:[^"'\\]|\\.)*\1/g, '<text>'],
  [/\b\d+\b/g, '<n>'],
]
/** The stable form of a message: volatile tokens collapsed, whitespace collapsed, lowercased and bounded. */
export function normalize(text: string): string {
  let value = text
  for (const [pattern, replacement] of VOLATILE) value = value.replace(pattern, replacement)
  return value.replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 240)
}

/** Credential-shaped strings are replaced in every sample and message before they leave the Source. */
const SECRETS: [RegExp, string][] = [
  [/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, 'Bearer ***'],
  // A header or assignment keeps its name; a bare `Bearer` is left for the rule above rather than eaten as the value.
  [/\b(password|passwd|pwd|secret|token|api[_-]?key|authorization|credential)\b(\s*[=:]\s*)(?!Bearer\b)("[^"]*"|'[^']*'|\S+)/gi, '$1$2***'],
  [/(\b[a-z][a-z0-9+.-]*:\/\/[^:\s/@]+:)[^@\s/]+(@)/gi, '$1***$2'],
  [/\bgh[pousr]_[A-Za-z0-9]{20,}\b/g, 'gh***'],
  [/\bsk-[A-Za-z0-9_-]{16,}\b/g, 'sk-***'],
]
/** Replaces passwords, tokens and userinfo in URLs with `***` without changing the rest of the text. */
export function redact(text: string): string {
  let value = text
  for (const [pattern, replacement] of SECRETS) value = value.replace(pattern, replacement)
  return value
}

/**
 * A JSON record as an observation; a record below `min` or without a message names none. Pino's `msg` is used, and a
 * structured record (such as this deployment's product logs) uses its `event`, `outcome` and `reason_code`, so a record
 * written without `msg` is not lost.
 */
function jsonObservation(line: string, min: number, options: ReadOptions): LogObservation | undefined {
  let value: unknown
  try { value = JSON.parse(line) } catch { return undefined }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const level = levelOf(record.level) ?? levelOf(record.severity)
  if (level === undefined || level < min) return undefined
  const raw = record.err ?? record.error
  const error = raw && typeof raw === 'object' ? raw as Record<string, unknown> : undefined
  const event = string(record.event)
  const outcome = string(record.outcome) || string(record.state)
  const reason = string(record.reason_code) || string(record.code) || string(record.statusCode)
  const type = string(error?.type) || string(record.type)
  const summary = string(record.msg) || string(record.message)
  // The error's own message is the discriminating part; the log's `msg` often names the same operation every time.
  const detail = string(error?.message) || string(error?.stack).split('\n')[0]!
  const text = summary && detail && summary !== detail ? `${summary}: ${detail}` : summary || detail
  const message = event ? [event, outcome, reason && reason !== outcome ? `(${reason})` : ''].filter(Boolean).join(' ') : text
  if (!message) return undefined
  // A structured event groups by its reason (a reason code, else its outcome), not by ids, durations or counts.
  const signature = event
    ? [event, reason || outcome, type, detail && detail !== event ? normalize(detail) : ''].filter(Boolean).join('|').toLowerCase()
    : [type, reason, normalize(detail || text)].filter(Boolean).join('|').toLowerCase()
  const at = timeOf(record.time) ?? timeOf(record.timestamp) ?? timeOf(record.at) ?? new Date(options.now).toISOString()
  return { at, level, message: redact(message), signature, sample: redact(line).slice(0, 2000) }
}

/** A text line that names a severity as an observation; its time is the line's own ISO stamp when it has one. */
function textObservation(line: string, min: number, options: ReadOptions): LogObservation | undefined {
  if (!options.textPattern.test(line)) return undefined
  const level = /\b(fatal|panic|critical)\b/i.test(line) ? LEVELS.fatal : /\berror\b/i.test(line) ? LEVELS.error
    : /\bwarn(?:ing)?\b/i.test(line) ? LEVELS.warn : min
  if (level < min) return undefined
  const signature = normalize(line)
  if (!signature) return undefined
  const at = timeOf(ISO_TIME.exec(line)?.[1]) ?? new Date(options.now).toISOString()
  return { at, level, message: redact(line.trim()).slice(0, 2000), signature, sample: redact(line).slice(0, 2000) }
}

/** The newest write time of the log files a configured path names, in milliseconds; undefined when it names none. */
export async function newestWrite(path: string): Promise<number | undefined> {
  const files = await logFiles(path)
  let newest: number | undefined
  for (const file of files) {
    try {
      const info = await stat(file)
      if (newest === undefined || info.mtimeMs > newest) newest = info.mtimeMs
    } catch { /* A file that vanished between the listing and the stat has no write to report. */ }
  }
  return newest
}

/**
 * Reads what a configured file gained since its cursor, stopping at the last complete line so a line written while it is
 * read is read whole next time. A first read starts at the tail of the file and keeps only records inside the lookback.
 * @throws when the path is not a readable file.
 */
export async function readLogFile(path: string, format: LogFormat, cursor: LogCursor | undefined, options: ReadOptions): Promise<LogRead> {
  const info = await stat(path)
  if (!info.isFile()) throw new Error(`${path} is not a file`)
  const now = new Date(options.now).toISOString()
  let start = cursor?.offset ?? Math.max(0, info.size - options.maxReadBytes)
  // A file shorter than its cursor was truncated or replaced, so it is read again from its start.
  if (start > info.size) start = 0
  const length = Math.min(info.size - start, options.maxReadBytes)
  if (length <= 0) return { observations: [], next: { offset: start, size: info.size, at: now } }
  const handle = await open(path, 'r')
  let buffer: Buffer
  try {
    buffer = Buffer.alloc(length)
    let filled = 0
    while (filled < length) {
      const { bytesRead } = await handle.read(buffer, filled, length - filled, start + filled)
      if (bytesRead <= 0) break
      filled += bytesRead
    }
    buffer = buffer.subarray(0, filled)
  } finally { await handle.close() }
  const text = buffer.toString('utf8')
  const last = text.lastIndexOf('\n')
  // No complete line yet: keep the cursor so the whole line is read once it is terminated.
  if (last < 0) return { observations: [], next: { offset: start, size: info.size, at: now } }
  const offset = start + Buffer.byteLength(text.slice(0, last + 1), 'utf8')
  const first = cursor === undefined
  const since = options.now - options.lookbackMs
  const min = SEVERITY_LEVEL[options.severity]
  const observations: LogObservation[] = []
  for (const line of text.slice(0, last).split('\n')) {
    const value = line.endsWith('\r') ? line.slice(0, -1) : line
    if (!value.trim()) continue
    const observation = format === 'json' ? jsonObservation(value, min, options) : textObservation(value, min, options)
    if (!observation) continue
    // Earlier lines may still be in the tail of a first read; only the lookback is new work.
    if (first && Date.parse(observation.at) < since) continue
    observations.push(observation)
  }
  return { observations, next: { offset, size: info.size, at: now } }
}
