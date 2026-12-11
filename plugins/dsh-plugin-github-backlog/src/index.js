/**
 * dsh-plugin-github-backlog: the open-Issue backlog of dsh-superagent's GitHub Source, as a DSH plugin.
 *
 * The plugin injects dsh-superagent's `orchestrator` service and runs its own polling loop, so it needs no
 * configuration of its own beyond the optional `intervalMs`/`slots` overrides: it reads the GitHub Source's
 * account, repository and switches, lists that repository's open Issues with the same CLI, offers the oldest free
 * ones through the Engine exactly as the built-in poller would, and writes the same state key.
 *
 * Offering an Issue does not authorize work by itself: the Source's Policy still decides, and an Issue by someone
 * on the GitHub allowed list becomes an explicit request that the main Session routes as the operator configured.
 */
import { pollBacklog } from './backlog.js'

export const name = 'github-backlog'
export const inject = ['orchestrator']

/** How often the loop runs. Each run lists GitHub only when the shared state says a listing is due. */
const DEFAULT_INTERVAL_MS = 60_000
/** The upper bound of the built-in `openIssueSlots` setting. */
const MAX_SLOTS = 16

/**
 * Mount the polling loop.
 * @param {import('@deepseek-ai/cordis').Context} ctx - the plugin context.
 * @param {{ intervalMs?: number, slots?: number, preAuthorized?: string[] }} [config] - overrides; by default the GitHub
 * Source's `openIssueSlots`, and no pre-authorized labels.
 */
export function apply (ctx, config = {}) {
  const options = readOptions(config)
  const runtime = ctx.orchestrator
  ctx.effect(() => {
    const controller = new AbortController()
    const running = watch(ctx, runtime, options, controller.signal)
      .catch(error => { ctx.logger.warn(`github-backlog: polling stopped: ${String(error)}`) })
    return async () => { controller.abort(); await running }
  }, 'github-backlog: polling loop')
}

/** Validates the plugin's Cordis config; an absent override keeps the GitHub Source's own setting. */
export function readOptions (config = {}) {
  const intervalMs = config.intervalMs ?? DEFAULT_INTERVAL_MS
  if (!Number.isInteger(intervalMs) || intervalMs < 5_000 || intervalMs > 3_600_000) {
    throw new Error('github-backlog: intervalMs must be an integer between 5000 and 3600000')
  }
  const slots = config.slots
  if (slots !== undefined && (!Number.isInteger(slots) || slots < 1 || slots > MAX_SLOTS)) {
    throw new Error(`github-backlog: slots must be an integer between 1 and ${MAX_SLOTS}`)
  }
  const preAuthorized = config.preAuthorized ?? []
  if (!Array.isArray(preAuthorized) || preAuthorized.some(label => typeof label !== 'string' || label.trim() === '')) {
    throw new Error('github-backlog: preAuthorized must be an array of label names')
  }
  return { intervalMs, slots, preAuthorized: preAuthorized.map(label => label.trim()) }
}

/**
 * The loop: wait for dsh-superagent to be ready, then poll until the plugin is unloaded. A failed poll is logged and
 * retried next interval; it never ends the loop, and nothing is offered while dsh-superagent is paused or still
 * setting up.
 */
async function watch (ctx, runtime, options, signal) {
  await runtime.ready
  let announced = false
  while (!signal.aborted) {
    try {
      const state = await tick(ctx, runtime, options, signal)
      if (state && !announced) {
        announced = true
        ctx.logger.info(`github-backlog: watching ${state.repository}, ${state.slots} slot(s), listing the oldest free open Issues`)
      }
    } catch (error) {
      if (!signal.aborted) ctx.logger.warn(`github-backlog: poll failed: ${String(error)}`)
    }
    await sleep(options.intervalMs, signal)
  }
}

/** One poll, or undefined while it does not apply; the first defined result announces the loop. */
async function tick (ctx, runtime, options, signal) {
  // Setup must have resolved the deployment: the GitHub Source's account and repository are what the poll reads.
  if (!runtime.configured()) return undefined
  if (runtime.store.settings().paused) return undefined
  const instance = runtime.sources.instance('github')
  if (!instance?.enabled) return undefined
  const slots = Math.min(options.slots ?? instance.config.openIssueSlots ?? 1, MAX_SLOTS)
  const at = new Date().toISOString()
  const picked = await pollBacklog(runtime, { slots, at, signal, logger: ctx.logger, preAuthorized: options.preAuthorized })
  if (picked.length) ctx.logger.info(`github-backlog: offered ${picked.map(number => `#${number}`).join(', ')}`)
  return { repository: runtime.deployment.repository, slots }
}

/** Resolves after `ms` or when `signal` aborts, whichever comes first. */
function sleep (ms, signal) {
  return new Promise(resolve => {
    if (signal.aborted) return resolve()
    const timer = setTimeout(finish, ms)
    function finish () { clearTimeout(timer); signal.removeEventListener('abort', finish); resolve() }
    signal.addEventListener('abort', finish, { once: true })
  })
}
