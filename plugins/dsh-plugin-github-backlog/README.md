# dsh-plugin-github-backlog

The open-Issue backlog of **dsh-superagent**, as a DeepSeek Harness plugin.

While mounted, it lists the GitHub repository that dsh-superagent watches, oldest Issue first, and offers the oldest
open Issues that nothing blocks to the agent as explicit `backlog` Triggers — a few at a time — until each one's pull
request merges and the Issue closes. Offering an Issue does not authorize work: the GitHub Source's Policy still
decides, and an Issue opened by someone on its allowed list becomes that person's explicit request.

It packages the rule set of dsh-superagent's built-in backlog (commit `f15e85a`) as a plugin: which Issues are held
back, the Trigger shape, the Trigger ID and the `github-backlog-offers` state key are the same, so an offer from this
plugin is indistinguishable from an offer by the built-in poller, and the main Session, the Policy, the Channel and
the Executor see no difference.

## Why a plugin

A deployment can take the backlog without changing its `github` Source settings: install the plugin and it runs
alongside the existing Source. Its own state and Trigger IDs match the built-in implementation, so installing it next
to a deployment that has **Work through open Issues** switched on is safe — the two coordinate through that state key
and offer each Issue once. Use one or the other; the plugin is the way to take the backlog without toggling the
Source setting.

## Requirements

- A running `dsh-superagent` entry in the same profile. The plugin injects its `orchestrator` service, so it mounts
  only where `dsh-superagent` is installed.
- The GitHub Source enabled and its setup complete: the plugin reuses that Source's `cli` wrapper, repository, account,
  Policy, Channel and Thread reading. It needs no credential of its own.
- Nothing else. The plugin has no dependencies.

## Install

```sh
dsh plugin --profile <profile> add link:/absolute/path/to/plugins/dsh-plugin-github-backlog
```

Then add the bundle to that profile's `package.json` so its patch layer is composed:

```json
{
  "dsh": {
    "profile": {
      "bundles": ["@deepseek-ai/dsh-base", "…", "dsh-plugin-github-backlog"]
    }
  }
}
```

Restart the profile. The plugin's bundle layer inserts one row, `github-backlog`; set `disabled: true` on that row (or
remove the bundle) to stop it.

## Configure

No configuration is required. Three optional Cordis config values override the deployment defaults:

| Key | Default | Meaning |
| --- | --- | --- |
| `intervalMs` | `60000` | How often the loop runs. GitHub is listed at most every 5 minutes, and only while a slot is free. |
| `slots` | the GitHub Source's `openIssueSlots` (`1`) | How many backlog Issues are held at once. |
| `preAuthorized` | `[]` | Label names that pre-authorize work the agent filed itself, such as `logs-triage`. |

For example, in the profile's patch layer:

```yaml
- insert:
    - id: github-backlog
      name: dsh-plugin-github-backlog
      config:
        slots: 2
        preAuthorized: [logs-triage]
```

## Pre-authorized triage

An Issue the agent filed is never its own request, so by default it is never offered. `preAuthorized` names an
exception: an Issue is offered when the agent filed it **and** it carries one of those labels. Nothing else changes,
so the agent cannot create work for itself beyond the class the operator named.

The offer takes the GitHub Source's **Open Issues · log triage** admission row instead of **Open Issues**. Set that
row's unlisted-addressed cell to **explicit** in the Policy: that cell is the operator's standing authorization.
Because the rows are separate, opening this one cannot widen the authorization for another sender or scope.

`logs-triage` matches the label dsh-superagent's Logs Source puts on its diagnostic Issues, so once both are
configured a repeated log signature becomes a Ticket without a person asking again.

## What it offers, and what it holds back

Oldest open Issue first. It skips a pull request, the agent's own Issue (except a pre-authorized one, above), an Issue
that already has a Ticket, an Issue offered before, and an Issue held back by:

- a holding label: `blocked`, `on hold`, `waiting`, `needs decision`, `wontfix`, `duplicate` or `invalid`;
- an assignee other than the agent;
- open sub-issues, or a GitHub "blocked by" dependency;
- a body that says `Depends on #N`, `Blocked by #N` or `Requires #N` while `#N` is still open.

An Issue that waits for a person — an answer, a review approval, after a blocker — frees its slot, so the next Issue
moves on. An Issue with a holding label is offered once the label is removed.

## Verify

The loop logs one line when it starts, one line per offer, and a warning for a failed poll:

```text
github-backlog: watching acme/widgets, 1 slot(s), listing the oldest free open Issues
github-backlog: offered #51
```

`dsh`'s log for the profile carries those lines. The state is visible in the deployment's SQLite store under the
`github-backlog-offers` key: `checkedAt` is the last listing, and `offered` the Issue numbers whose offer still waits
for or is in an Eval. `github-backlog-attempts` records the attempt each offered Issue is on, so a timed-out offer can
be retried. The plugin has no health entry of its own in the panel; failures go to the log, because the
`github` health entry belongs to the Source.

## Limits

- The holding rules and the Trigger ID are a mirror of dsh-superagent's `src/sources/github-backlog.ts`. If that file
  changes, update `src/backlog.js` with it; the ID mirror matters most, because a different ID would let the same Issue
  be offered twice.
- An offer whose Eval timed out is retried: after a 10-minute backoff the plugin offers the Issue again with a fresh
  Trigger ID, up to three attempts, recorded under `github-backlog-attempts`. The Engine would reject a repeated
  Trigger ID as a duplicate, so the retry needs its own. An offer the main Session or a person ignored, accepted or
  stopped is a decision and is never retried.
- Offers made before this rule existed, or by the built-in poller, have no attempt record and stay "offered before";
  a person's mention on the Issue is what retries one.
- Blocked work asks where the Ticket started unless the Telegram Source's **Chat for questions** is set. That setting
  and the answer routing belong to `dsh-superagent`, not to this plugin.
- It does not merge pull requests, close Issues or change the Policy. A Ticket it starts ends as any other Ticket does,
  under the Delivery requirements and the Executor's instructions.
