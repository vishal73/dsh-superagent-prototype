/**
 * The open-Issue backlog: which open Issues are free to work on, the Trigger that offers one, and the poll that
 * offers the oldest free ones while a slot is open.
 *
 * It mirrors dsh-superagent's built-in `src/sources/github-backlog.ts` (commit f15e85a) rule for rule: the same
 * holding rules, the same Trigger ID, the same `addressed: 'backlog'` basis, the same `github-backlog-offers` state
 * key and the same Trigger shape. A Trigger this plugin offers is therefore indistinguishable from one the built-in
 * poller offers, and the two coordinate through that shared state key instead of offering the same Issue twice.
 * Keep this file in step with the built-in file when either changes.
 */
import { createHash } from 'node:crypto'

/** State key the built-in poller uses (`KV.github.backlog` in `src/kv.ts`), shared so either poller sees the other's offers. */
export const OFFERS_KEY = 'github-backlog-offers'
/** How often the open Issues are listed while a slot is free (the built-in `BACKLOG_INTERVAL_MS`). */
export const BACKLOG_INTERVAL_MS = 5 * 60_000
/** Store key this plugin owns: the attempt each offered Issue is on, so a lost offer can be retried with a fresh Trigger. */
export const ATTEMPTS_KEY = 'github-backlog-attempts'
/** Attempts one Issue may get: its first offer and two retries after a timed-out one. */
export const MAX_ATTEMPTS = 3
/** How long a timed-out offer waits before its next attempt, so a busy main Session can drain first. */
export const RETRY_AFTER_MS = 10 * 60_000
/** Labels that hold an Issue back: it waits on something or someone, or is not work. */
export const HELD_LABEL = /\b(blocked|on[ -]?hold|waiting|wontfix|won'?t[ -]fix|duplicate|invalid|needs[ -](decision|info|design|discussion))\b/i
/** A dependency written in an Issue's body on another Issue or PR, such as "Depends on #12" or "Blocked by #12". */
const DEPENDS = /\b(?:blocked by|depends on|requires)\s+#(\d+)/gi
/** The Source the offered Trigger belongs to, so the existing GitHub Policy, Channel and Thread reading apply unchanged. */
const SOURCE = 'github'

export const sameName = (a, b) => a.toLowerCase() === b.toLowerCase()
/** True when GitHub reports the account as a regular user rather than a bot or GitHub App (the built-in `isHumanLogin`). */
export const isHumanLogin = user => !/\[bot\]$/.test(user.login) && (!user.type || user.type === 'User')

/**
 * The Trigger ID of an Issue's offer, computed exactly as dsh-superagent's `key('github-backlog', <number>)` does:
 * SHA-256 over the JSON argument list, first 32 hex characters. The built-in poller and this plugin must agree on it,
 * because an existing Trigger ID is what keeps an Issue from being offered again.
 */
export function backlogTriggerId (number, attempt = 0) {
  const values = attempt > 0 ? ['github-backlog-retry', String(number), String(attempt)] : ['github-backlog', String(number)]
  return createHash('sha256').update(JSON.stringify(values)).digest('hex').slice(0, 32)
}

/** The GitHub Channel of an Issue: what its replies use and what the Executor binds its pull request to. */
export const githubChannel = (number, url) => ({ source: SOURCE, thread: `${SOURCE}:${number}`,
  address: { number: String(number), ...(url ? { url } : {}) } })

/**
 * The Trigger offering an open Issue: its author's request, addressed to the agent by the operator's backlog switch.
 *
 * `preAuthorized` marks an Issue the agent itself filed while carrying one of the labels the operator pre-authorized.
 * Such an Issue cannot be its own author's request, so the Trigger records the operator's standing authorization as a
 * person's (`human`) and takes the dedicated `logs-triage` admission row: the Policy's cell for that row decides
 * whether it runs, and that cell never widens another sender's authorization.
 */
export function backlogTrigger (issue, agent, at, preAuthorized = false, attempt = 0) {
  return { id: backlogTriggerId(issue.number, attempt), source: SOURCE, threads: [{ source: SOURCE, id: String(issue.number) }],
    actor: { source: SOURCE, id: issue.user.login }, human: preAuthorized || (isHumanLogin(issue.user) && !sameName(issue.user.login, agent)), at,
    text: `${issue.title}\n\n${issue.body ?? ''}`, addressed: 'backlog',
    channel: githubChannel(issue.number, issue.html_url), url: issue.html_url,
    meta: { number: issue.number, isPr: false, kind: preAuthorized ? 'logs-triage' : 'backlog' } }
}

/** An Issue's label names, whether GitHub returned them as strings or as objects. */
export const labelsOf = issue => (issue.labels ?? []).map(item => typeof item === 'string' ? item : item?.name ?? '').filter(Boolean)

/**
 * Whether an Issue is agent-filed work the operator pre-authorized by label: it is the agent's own, and it carries one
 * of the configured labels (matched without case). Every other agent-filed Issue stays excluded, so the agent cannot
 * create work for itself beyond the class the operator named.
 */
export function preAuthorizedBy (issue, agent, labels) {
  if (!labels.length || !sameName(issue.user.login, agent)) return false
  const carried = labelsOf(issue).map(name => name.toLowerCase())
  return labels.some(label => carried.includes(label.toLowerCase()))
}

/**
 * Why an open Issue is not offered, or undefined when it is free to work on: a held label, an assignee other than the
 * agent, open sub-issues, an open GitHub "blocked by" dependency, or a written dependency on an Issue or PR still in `open`.
 */
export function heldBy (issue, open, agent) {
  const label = (issue.labels ?? []).map(item => typeof item === 'string' ? item : item?.name ?? '').find(name => HELD_LABEL.test(name))
  if (label) return `label ${label}`
  const assignees = issue.assignees ?? []
  if (assignees.length && !assignees.some(user => sameName(user.login, agent))) return 'assigned to someone else'
  const sub = issue.sub_issues_summary
  if (sub && sub.total > sub.completed) return 'open sub-issues'
  if ((issue.issue_dependencies_summary?.blocked_by ?? 0) > 0) return 'blocked by another Issue'
  for (const [, number] of (issue.body ?? '').matchAll(DEPENDS)) {
    if (Number(number) !== issue.number && open.has(Number(number))) return `depends on #${number}`
  }
  return undefined
}

/**
 * One item of `GET /repos/:owner/:repo/issues`, kept only when it has what a Trigger needs.
 * Unknown fields are dropped; an unreadable item is skipped rather than failing the whole listing.
 */
export function parseIssue (value) {
  if (!value || typeof value !== 'object') return undefined
  if (!Number.isInteger(value.number) || value.number <= 0) return undefined
  if (typeof value.title !== 'string' || typeof value.html_url !== 'string' || typeof value.state !== 'string') return undefined
  if (!value.user || typeof value.user.login !== 'string') return undefined
  const labels = Array.isArray(value.labels) ? value.labels.flatMap(label => typeof label === 'string' ? [label]
    : typeof label?.name === 'string' ? [{ name: label.name }] : []) : []
  const assignees = Array.isArray(value.assignees) ? value.assignees.flatMap(user => typeof user?.login === 'string' ? [{ login: user.login }] : []) : []
  const sub = value.sub_issues_summary
  const blocked = value.issue_dependencies_summary
  return { number: value.number, title: value.title, body: typeof value.body === 'string' ? value.body : '', state: value.state,
    created_at: typeof value.created_at === 'string' ? value.created_at : '', html_url: value.html_url,
    user: { login: value.user.login, ...(typeof value.user.type === 'string' ? { type: value.user.type } : {}) },
    ...(value.pull_request ? { pull_request: { url: typeof value.pull_request.url === 'string' ? value.pull_request.url : '' } } : {}),
    labels, assignees,
    ...(sub && Number.isFinite(sub.total) && Number.isFinite(sub.completed) ? { sub_issues_summary: { total: sub.total, completed: sub.completed } } : {}),
    ...(blocked && Number.isFinite(blocked.blocked_by) ? { issue_dependencies_summary: { blocked_by: blocked.blocked_by } } : {}) }
}

/** Lists every open Issue, oldest first, through the GitHub Source's own CLI account and repository scoping. */
export async function listOpenIssues (runtime, signal) {
  const raw = await runtime.commands.withSignal(signal)
    .api('issues?state=open&sort=created&direction=asc&per_page=100', '--paginate', '--slurp')
  let pages
  try { pages = JSON.parse(raw) } catch { throw new Error('GitHub returned unreadable JSON for the open Issues') }
  if (!Array.isArray(pages)) throw new Error('GitHub returned no page array for the open Issues')
  const issues = []
  let skipped = 0
  for (const page of pages) {
    if (!Array.isArray(page)) { skipped += 1; continue }
    for (const value of page) {
      const issue = parseIssue(value)
      if (issue) issues.push(issue)
      else skipped += 1
    }
  }
  return { issues, skipped }
}

const latestAssignment = ticket => (ticket.assignments ?? []).at(-1)

/** Mirrors `waitsForPerson` in dsh-superagent's core model: a blocked/failed report with no newer human message. */
function waitsForPerson (ticket) {
  const report = latestAssignment(ticket)?.report
  if (report?.state !== 'blocked' && report?.state !== 'failed') return false
  return !(ticket.inputs ?? []).some(input => input.kind === 'trigger' && input.human && !input.context && input.at > report.at)
}

/** Mirrors the `person` stage of `ticketStage`: that ticket's slot is free for the next Issue. */
function waitsForPersonStage (ticket) {
  if (ticket.ended) return true
  if (ticket.delivery || ticket.attention) return true
  const report = latestAssignment(ticket)?.report
  return report?.state === 'ready' || waitsForPerson(ticket)
}

/**
 * Offers the oldest open Issues nothing holds back until `slots` backlog Issues are in hand: an Issue counts while its
 * offer waits for or is in an Eval, and while an open ticket that started from an offer works on it, not while that
 * ticket waits for a person. Lists the open Issues at most every {@link BACKLOG_INTERVAL_MS}, and only while a slot is
 * free. Skips pull requests, an Issue with a ticket of its own, and an Issue offered before; it also skips the agent's
 * own Issues unless one carries a label in `preAuthorized` (see {@link preAuthorizedBy}).
 * @returns the numbers of the Issues offered.
 */
export async function pollBacklog (runtime, { slots, at, signal, logger, preAuthorized = [] }) {
  const { login } = runtime.deployment.github
  const { store } = runtime
  const threadOf = number => store.threads.get(`${SOURCE}:${number}`)
  const attempts = { ...(store.get(ATTEMPTS_KEY) ?? {}) }
  const attemptOf = number => Number.isInteger(attempts[number]?.attempt) ? attempts[number].attempt : undefined
  const offerId = number => backlogTriggerId(number, attemptOf(number) ?? 0)
  const inEval = number => {
    const thread = threadOf(number)
    const id = offerId(number)
    return !!thread && (thread.pending?.includes(id) || !!thread.evaluating?.triggerIds?.includes(id))
  }
  // A ticket that waits for a person, for an answer, a review or after a blocker, frees its slot so the next Issue moves on.
  const fromBacklog = ticket => {
    const kind = store.triggers.get(ticket.origin.triggerId)?.meta?.kind
    return kind === 'backlog' || kind === 'logs-triage'
  }
  const working = store.tickets.open().filter(ticket => fromBacklog(ticket) && !waitsForPersonStage(ticket)).length
  const stored = store.get(OFFERS_KEY)
  const waiting = (stored?.offered ?? []).filter(inEval)
  let free = slots - working - waiting.length
  const due = !stored?.checkedAt || Date.parse(at) - Date.parse(stored.checkedAt) >= BACKLOG_INTERVAL_MS
  if (free <= 0 || !due) { store.set(OFFERS_KEY, { ...stored, offered: waiting }); return [] }
  const { issues, skipped } = await listOpenIssues(runtime, signal)
  if (skipped) logger?.warn(`github-backlog: skipped ${skipped} unreadable Issue(s)`)
  const open = new Set(issues.map(issue => issue.number))
  const picked = []
  for (const issue of issues) {
    if (free <= 0) break
    if (signal?.aborted) throw new Error('github-backlog: stopped during the poll')
    if (issue.pull_request) continue
    // The agent's own Issues are offered only for the pre-authorized label classes; every other one cannot authorize itself.
    const own = sameName(issue.user.login, login)
    const authorized = own && preAuthorizedBy(issue, login, preAuthorized)
    if (own && !authorized) continue
    if (threadOf(issue.number)?.subscriptions?.length) continue
    if (heldBy(issue, open, login)) continue
    const attempt = attemptOf(issue.number)
    const id = backlogTriggerId(issue.number, attempt ?? 0)
    if (store.triggers.get(id)) {
      // Only an offer this plugin made is retried; one whose Eval timed out gets a fresh Trigger after the backoff.
      const next = retryAttempt(store, issue.number, attempt, id, at)
      if (next === undefined) continue
      await runtime.receive(backlogTrigger(issue, login, at, authorized, next))
      attempts[issue.number] = { attempt: next, offeredAt: at }
      logger?.info(`github-backlog: retrying #${issue.number}, attempt ${next + 1} after a timed-out offer`)
      picked.push(issue.number)
      if (inEval(issue.number)) { waiting.push(issue.number); free -= 1 }
      continue
    }
    await runtime.receive(backlogTrigger(issue, login, at, authorized, attempt ?? 0))
    attempts[issue.number] = { attempt: attempt ?? 0, offeredAt: at }
    picked.push(issue.number)
    if (inEval(issue.number)) { waiting.push(issue.number); free -= 1 }
  }
  // Forget Issues that are no longer open, so the record stays small.
  for (const number of Object.keys(attempts)) if (!open.has(Number(number))) delete attempts[number]
  store.set(ATTEMPTS_KEY, attempts)
  store.set(OFFERS_KEY, { checkedAt: at, offered: waiting })
  return picked
}

/**
 * The attempt to retry a lost offer with, or undefined when it must not be retried: only an offer this plugin recorded
 * is retried, only while attempts remain, and only after its Eval ended `unavailable` and the backoff passed. An
 * accepted, ignored or stopped offer is a decision to respect, and an Eval still running is not lost yet.
 */
function retryAttempt (store, number, attempt, id, at) {
  if (attempt === undefined || attempt >= MAX_ATTEMPTS - 1) return undefined
  const decisions = store.decisions.byThread(`${SOURCE}:${number}`)
  const decision = decisions.find(item => (item.triggerIds ?? []).includes(id))
  if (!decision || decision.kind !== 'unavailable') return undefined
  return Date.parse(at) - Date.parse(decision.at) >= RETRY_AFTER_MS ? attempt + 1 : undefined
}
