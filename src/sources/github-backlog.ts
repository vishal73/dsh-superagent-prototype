/**
 * The open-Issue backlog: while the operator has switched backlog work on, offers the agent the oldest open Issues that
 * nothing blocks, a few at a time, as Triggers addressed to it (`backlog`); the Policy's gate still decides who may originate
 * work, and an Issue already offered, or with a ticket of its own, is never offered again.
 */
import { z } from 'zod'
import { key, threadKey, ticketStage, type Trigger } from '../core/index.ts'
import { sameName } from '../infra/text.ts'
import type { Tally } from '../infra/commands.ts'
import { KV } from '../kv.ts'
import { githubChannel, IssueSchema, isHumanLogin, SOURCE } from './github-trigger.ts'
import type { SourceContext } from './host.ts'

/** How often the open Issues are listed while a backlog slot is free. */
export const BACKLOG_INTERVAL_MS = 5 * 60_000
/** Labels that hold an Issue back: it waits on something or someone, or is not work. */
export const HELD_LABEL = /\b(blocked|on[ -]?hold|waiting|wontfix|won'?t[ -]fix|duplicate|invalid|needs[ -](decision|info|design|discussion))\b/i
/** A dependency written in an Issue's body on another Issue or PR, such as "Depends on #12" or "Blocked by #12". */
const DEPENDS = /\b(?:blocked by|depends on|requires)\s+#(\d+)/gi

export const BacklogIssueSchema = IssueSchema.extend({
  labels: z.array(z.union([z.string(), z.looseObject({ name: z.string().nullish() })])).nullish(),
  assignees: z.array(z.looseObject({ login: z.string() })).nullish(),
  sub_issues_summary: z.looseObject({ total: z.number(), completed: z.number() }).nullish(),
  issue_dependencies_summary: z.looseObject({ blocked_by: z.number() }).nullish(),
})
export type BacklogIssue = z.infer<typeof BacklogIssueSchema>

/**
 * Why an open Issue is not offered, or undefined when it is free to work on: a held label, an assignee other than the
 * agent, open sub-issues, an open GitHub "blocked by" dependency, or a written dependency on an Issue or PR still in `open`.
 */
export function heldBy(issue: BacklogIssue, open: ReadonlySet<number>, agent: string): string | undefined {
  const label = (issue.labels ?? []).map(item => typeof item === 'string' ? item : item.name ?? '').find(name => HELD_LABEL.test(name))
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
export const backlogTriggerId = (number: number): string => key('github-backlog', String(number))
/** The Trigger offering an open Issue: its author's request, addressed to the agent by the operator's backlog switch. */
export function backlogTrigger(issue: BacklogIssue, agent: string, at: string): Trigger {
  return { id: backlogTriggerId(issue.number), source: SOURCE, threads: [{ source: SOURCE, id: String(issue.number) }],
    actor: { source: SOURCE, id: issue.user.login }, human: isHumanLogin(issue.user) && !sameName(issue.user.login, agent), at,
    text: `${issue.title}\n\n${issue.body ?? ''}`, addressed: 'backlog',
    channel: githubChannel(issue.number, issue.html_url), url: issue.html_url, meta: { number: issue.number, isPr: false, kind: 'backlog' } }
}

/**
 * Offers the oldest open Issues nothing holds back until `slots` backlog Issues are in hand: an Issue counts while its
 * offer waits for or is in an Eval, and while an open ticket that started from an offer works on it, not while that ticket
 * waits for a person. Lists the open Issues
 * at most every {@link BACKLOG_INTERVAL_MS}, and only while a slot is free. Skips pull requests, the agent's own Issues, an
 * Issue with a ticket of its own, and an Issue offered before.
 * @returns the numbers of the Issues offered.
 */
export async function pollBacklog(ctx: SourceContext, options: { slots: number; at: string; signal?: AbortSignal | undefined; tally?: Tally }):
  Promise<number[]> {
  const { login } = ctx.deployment.github
  const threadOf = (number: number) => ctx.threads.get(threadKey({ source: SOURCE, id: String(number) }))
  const inEval = (number: number) => {
    const thread = threadOf(number)
    const id = backlogTriggerId(number)
    return !!thread && (thread.pending.includes(id) || !!thread.evaluating?.triggerIds.includes(id))
  }
  // A ticket that waits for a person, for an answer, a review or after a blocker, frees its slot so the next Issue moves on.
  const working = ctx.tickets.open().filter(ticket => ctx.triggers.get(ticket.origin.triggerId)?.meta.kind === 'backlog'
    && ticketStage(ticket).stage !== 'person').length
  const stored = ctx.state.get(KV.github.backlog)
  const waiting = (stored?.offered ?? []).filter(inEval)
  let free = options.slots - working - waiting.length
  const due = !stored?.checkedAt || Date.parse(options.at) - Date.parse(stored.checkedAt) >= BACKLOG_INTERVAL_MS
  if (free <= 0 || !due) { ctx.state.set(KV.github.backlog, { ...stored, offered: waiting }); return [] }
  const issues = await ctx.commands.withSignal(options.signal)
    .pages(BacklogIssueSchema, 'issues?state=open&sort=created&direction=asc&per_page=100', options.tally)
  const open = new Set(issues.map(issue => issue.number))
  const picked: number[] = []
  for (const issue of issues) {
    if (free <= 0) break
    if (options.signal?.aborted) throw new Error('The GitHub Source stopped during the poll')
    if (issue.pull_request || sameName(issue.user.login, login)) continue
    if (threadOf(issue.number)?.subscriptions.length) continue
    if (ctx.triggers.get(backlogTriggerId(issue.number)) || heldBy(issue, open, login)) continue
    await ctx.receive(backlogTrigger(issue, login, options.at))
    picked.push(issue.number)
    if (inEval(issue.number)) { waiting.push(issue.number); free -= 1 }
  }
  ctx.state.set(KV.github.backlog, { checkedAt: options.at, offered: waiting })
  return picked
}
