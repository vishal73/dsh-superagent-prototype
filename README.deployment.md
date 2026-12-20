# This deployment

Where the dsh-superagent instance runs, what it currently does, and how to change
it.

## Where it runs

| Part | Value |
| --- | --- |
| Development checkout | `/Users/vishal/gitcode/dsh-superagent-prototype` (Mac), tip of `main` |
| Runtime deployment | `C:\Users\visha\gitcode\dsh-superagent-prototype` (Windows), the same commit, rebuilt there |
| DeepSeek Harness profile | `superagent` (`dsh --profile superagent --no-open`) |
| Harness runtime | dsh **0.2.3-alpha.4**, installed globally under Node v24.22.0 (`…\fnm\node-versions\v24.22.0\installation\node_modules\@deepseek-ai\dsh`). Computer Use needs the 0.2.3-alpha line; the previous 0.2.2-rc.1 install was replaced ([Computer Use](#computer-use)) |
| Panel / API | `http://127.0.0.1:3082` — reachable from the Mac through the SSH tunnel `127.0.0.1:3082 → Windows 3082`; open the token URL printed in the log. On the tailnet it is `http://vishal.taile57eb7.ts.net:3082/` through `tailscale serve` (see [Tailnet access](#tailnet-access-for-mobile)) |
| State directory | `C:\Users\visha\.dsh\state\superagent` — `orchestrator.sqlite`, `work/`, `worker-bin/`, `worker-gitconfig` |
| Launcher | `C:\Users\visha\.dsh\run-superagent.cmd` (reads `TELEGRAM_BOT_TOKEN` from `C:\Users\visha\.hermes\.env`; exports `DSH_SUPERAGENT_TRUSTED_HOSTS`; runs headless with `--no-open --trusted-host vishal.taile57eb7.ts.net` and stdin from `NUL`) |
| Autostart | Scheduled task `DSH-Superagent` — at system startup with a 30 s delay, S4U as `vishal`, restarts on failure. A host reboot no longer leaves the agent down. |
| Startup log | `C:\Users\visha\.dsh\state\superagent.log` |
| Telegram | bot `@Wini7Bot`; direct messages only; allowed operator `5555980193` |
| GitHub | `vishal73/product-finder-v2`, agent account `vis-yadav` (the Windows user's default `gh` account), CLI `gh` |
| Deploy helper | `.codex/windows-deploy.json` (SSH `vishal@100.105.105.124`, helper state under `~/.codex/windows-deploy/`) |

The helper’s saved state still names an old remote path
(`C:/Users/visha/gitcode/dsh-superagent`); the live checkout is the
`-prototype` directory above.

Start, stop and inspect the runtime:

```powershell
schtasks /Run   /TN DSH-Superagent        # start
schtasks /Query /TN DSH-Superagent /V     # state, trigger, last result
Get-Content C:\Users\visha\.dsh\state\superagent.log -Tail 40
```

`schtasks /End` is not a stop for this task. It ends `cmd.exe` and leaves the
`node.exe` host running: the panel keeps answering on 3082 with the old build, and
the next `schtasks /Run` exits at once with `Last Result: 1` because the port is
still taken. Stop the host, then start:

```powershell
schtasks /End /TN DSH-Superagent
Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
  Where-Object { $_.CommandLine -like '*--profile superagent*' } |
  ForEach-Object { taskkill /F /T /PID $_.ProcessId }
while (Get-NetTCPConnection -LocalPort 3082 -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.LocalAddress -eq '127.0.0.1' }) { Start-Sleep 1 }
Remove-Item C:\Users\visha\.dsh\state\superagent.lock -ErrorAction SilentlyContinue
schtasks /Run /TN DSH-Superagent
while (-not (Get-NetTCPConnection -LocalPort 3082 -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.LocalAddress -eq '127.0.0.1' })) { Start-Sleep 1 }
```

The first loop waits for the old host, the second for the new one; both look at the
loopback listener only, because `tailscale serve` also listens on 3082 for the
tailnet name. A fresh start takes about 30-45 s. Do not start while a host still
listens, and do not start
inside the 30 s window when the previous run left a stale
`C:\Users\visha\.dsh\state\superagent.lock`: a start that loses the lock still
serves the panel, but neither Source mounts and the API answers without an
Orchestrator. Delete the lock only once nothing listens.

Reopen the tunnel:

```bash
ssh -N -L 3082:127.0.0.1:3082 vishal@100.105.105.124
```

All panel API calls need `x-orchestrator-request: 1` and a loopback or trusted host.

### Tailnet access for mobile

The panel also answers on the tailnet at `https://vishal.taile57eb7.ts.net:3082/`, so a
phone on Tailscale needs no tunnel. `tailscale serve` proxies that name to the loopback
panel, which keeps the Web server on `127.0.0.1` and keeps the management routes'
loopback-only guard satisfied. Four pieces make it work:

1. The launcher passes `--trusted-host vishal.taile57eb7.ts.net` to `dsh`, because
   `dsh web` refuses an untrusted Host on its own `/api` routes. The flag feeds the
   `connection` plugin's `trustedHosts`; the bind IP alone would not cover the name.
2. The launcher exports `DSH_SUPERAGENT_TRUSTED_HOSTS=vishal.taile57eb7.ts.net`.
   `sameOrigin()` accepts that authority (a port-less entry matches any port) with an
   `http` or `https` Origin naming it; loopback stays accepted and every other
   authority is still 403. The launcher needs both: `--trusted-host` for the harness
   shell's `/api`, the variable for the panel's `/orchestrator/api`.
3. HTTPS Certificates are enabled for the tailnet, so `tailscale serve` publishes the
   name over HTTPS:

```powershell
tailscale serve --bg --https=3082 http://127.0.0.1:3082
tailscale serve status
tailscale serve --https=3082 off   # stop publishing
```

   The port is HTTPS-only now: a plain HTTP request to 3082 gets a 400 from the TLS
   listener. Funnel is not enabled; `tailscale serve status` says tailnet only.
4. [`scripts/tailnet-owner-auth.mjs`](scripts/tailnet-owner-auth.mjs) is a profile
   plugin: the profile's `cordis.patch.yml` inserts it and passes the allowed login
   and Host. It registers a `connection.authentication` provider. Tailscale Serve
   strips any client-supplied identity headers and sets `Tailscale-User-Login` only
   for tailnet traffic. When that login is `vishalyadav733@gmail.com` and the Host
   is `vishal.taile57eb7.ts.net`, the provider returns the shared owner Peer, so a
   tailnet browser opens the app without a token or cookie. Loopback, every other
   Host and every other login keep the normal token / pairing auth (loopback `/`
   still answers 401). Remove the row, then save the patch (hot reload) or restart,
   to restore the token gate.

Anyone who can reach the tailnet with the owner's Tailscale login can drive the
agent without a token. Keep the tailnet to the operator's own devices, or add an
ACL that limits `tcp:3082` to the phone.

## What it does

- **Telegram source**: long-polls `getUpdates`; accepts direct messages from the
  allowed operator; replies in the same chat. Group chats are off (`otherChats:
  none`). Telegram replies use ASD-STE100 Simplified Technical English (short
  sentences, one fact or instruction each, active voice, consistent terms),
  built into the replies guidance.
- **GitHub source**: watches `vishal73/product-finder-v2` notifications of
  `@vis-yadav`; the agent comments, commits and opens pull requests as
  `vis-yadav`, so a mention of that account is what starts work.
- **Logs source** (optional, off by default): once a day it tails the service
  log files the Logs settings name, groups warnings and errors by signature,
  and treats a signature that repeats at least `repeatThreshold` times since
  its last report as an inferred candidate, so an error that appears once an
  hour accumulates too. A worker for that candidate loads the `diagnose` skill,
  proves the root cause, files a GitHub issue with reproduction and
  verification steps, and appends durable facts to the memory file. It runs
  work only with accept mode `auto` and the Logs row of the admission table set
  to *inferred*. It tells you on Telegram when a diagnosis files its issue, and
  when a service writes no log line for 30 minutes, with one more message when
  it recovers.
- **Flow**: Trigger → Eval → Ticket → worker Session + ticket directory → reply
  or pull request. Accepted work is acknowledged once, worked silently, and
  reported when a result, question or blocker exists.
- **Tickets**: each gets a `worker-<id>` Session and a directory under
  `...\state\superagent\work`. The prepare command is
  `git clone --depth 1 https://github.com/vishal73/product-finder-v2 $env:DSH_SUPERAGENT_DIR`.
- **Policy**: accept mode `observe`; rules *Copy fixes* and *Visual fixes* are
  recorded, not executed. Explicit requests from the allowed operator always run.
- **Chat commands**: `/new` starts a fresh main conversation; model changes are
  applied by `orchestrator_model_set`; status questions are answered from the
  ticket store.
- **Panel**: Overview, Source, Trigger, Eval, Execution, Settings — retry, stop,
  pause, dropped replies, decisions, prompt history.
- **Skills**: built-ins `github`, `telegram`, `desktop`, `browser`, `logs`; team skill
  `codex-on-windows`, which maps Codex model requests to the `openai-codex`
  provider and points at the `codex` tool and its CLI wrapper.
- **Codex plugin**: `plugins/dsh-plugin-codex` mounts a `codex` tool that
  delegates one bounded task to a Codex CLI run in the Session's working
  directory (shorthands `sol`, `astra`, `luna`, `terra`, plus an effort such as
  `sol xhigh`). It also ships `bin/codex-wrap.mjs` for shell use. Install it
  into a profile with `dsh plugin --profile <name> add link:<checkout>/plugins/dsh-plugin-codex`.
- **Prompt-speed plugin**: `plugins/dsh-plugin-prompt-speed` replaces the composer
  statistics `activity` pill with `counts · Prompt <new-input> tok/s · <generation>
  tok/s`. Prompt speed is `uncachedInputTokens + cacheWriteTokens` over summed
  TTFT, so cached input is subtracted; the reading is in both statistics modes
  and the dialog. It is installed as its own profile bundle (see
  [Prompt-speed plugin](#prompt-speed-plugin)).
- **Models**: `openai-codex` (`gpt-6.1-sol`, `gpt-6-sol`, `gpt-6-astra`,
  `gpt-6-luna`, `gpt-6.1-terra`) through the ChatGPT account signed in to the
  Codex CLI, plus `deepseek-official` and `local-strata`. The OAuth grant is
  stored in `~/.dsh/.credentials.yaml` under `llm-pi-ai/openai-codex`.
- **Model order**: both roles run DeepSeek `deepseek-flash`. The Eval role — the
  main Session that assesses work — runs it because a stalled assessor is what
  silenced Telegram. The Executor role names the same route explicitly, so every
  new worker starts on DeepSeek; it does not inherit the profile default, which
  the main Session's own selection rewrites. A request DeepSeek cannot serve
  falls to the local Strata model, because Codex sits earlier in the fallback
  chain and is used only when a role names it. When a provider reports an
  exhausted quota (`QUOTA` or `ACCOUNT_QUOTA`) or a rejected credential
  (`AUTH`/`CREDENTIAL`, such as a reused Codex refresh token),
  `src/app/model-fallback.ts` retries the step on the next route and skips the
  failed provider for 30 minutes.
  A role model changed in Settings or with `orchestrator_model_set` now also
  retargets the running main Session (through DSH's session controller, which
  records it as the profile default like DSH's own model picker); a changed
  worker model applies to the workers created after it. Workers pass the same
  route to `subagent` as `provider`/`model`/`reasoning_effort`.
  The local endpoint runs Qwen3.8-Flash-Next IQ3_S on the Windows host through
  Strata. Its pinned versions and commits, model hashes, launch configuration and
  supervision are recorded in [009 Windows Qwen3.8-Flash-Next (Strata)](docs/009-windows-qwen-strata.md).
- **Windows specifics**: workers run as `vishal` without per-command approval;
  the host is headless (session 0). Codex GUI apps cannot open; the bundled CLI
  needs `--ignore-user-config` (the user config's `service_tier` is rejected by
  CLI 0.130) and `--sandbox danger-full-access` — the `codex-on-windows` team
  skill and wrapper encode this. Prefer the native provider; an older CLI can
  answer `model_not_found` for these models.
- **Not available**: group chats, merging without a person's approval; desktop GUI automation is
  registered but cannot run on this headless host (see [Computer Use](#computer-use)).

## Computer Use

The profile mounts `@deepseek-ai/dsh-cua-bundle` **0.2.3-alpha.4**, enabled by its
entry in `dsh.profile.bundles` in
`C:\Users\visha\.dsh\profiles\superagent\package.json`. The composed tree adds
`cua-provider-registry` (`@deepseek-ai/dsh-computer-use`), `cua-windows`
(`@deepseek-ai/dsh-cua-windows`, gated to `process.platform === 'win32'`),
`cua-macos` (gated to darwin) and `ui-cua` (`@deepseek-ai/dsh-cua`, the permission
page). Sessions receive `cua_run_code`; PTC sessions get the raw `cua` binding
through `run_code`.

Only the 0.2.3-alpha line ships a Windows provider — `dsh-cua-bundle` 0.2.2-*
carries a macOS provider only — and `dsh-cua-windows` pins `dsh-agent`/`dsh-tools`
at its own exact version. That is why the runtime is 0.2.3-alpha.4 and why the
computer-use packages cannot be mixed into a 0.2.2 profile.

The native helper is `dsh-cua-windows.exe` under
`…\profiles\superagent\node_modules\@deepseek-ai\dsh-cua-windows\native\bin\win-x64`.
It ships prebuilt, so no compiler is needed.

**It cannot drive this host yet.** The helper fails to bind in the service
session, reproducibly (twice in one session):

```
Error: code run failed (exception): ToolCallError: NATIVE_IO: Writing a helper
request failed at bindingFailure (…/dsh-cua/lib/bridge.js)
```

`qwinsta` shows `services` (session 0, disconnected) and `console` (session 1,
connected, no user), and the scheduled task runs in session 0. Computer Use
operates a logged-in desktop, so registering the tool is as far as a headless
start gets. Expect the same result from any service-session start. Re-checked
2026-12-07 after the move to the global 0.2.3-alpha.4 install: identical error,
with the helper paths under the global install.

To retest when a person is logged in at the console:

```powershell
schtasks /End /TN DSH-Superagent                  # free the port and state lock
dsh --profile superagent --no-open
```

Then ask a session to run `cua_run_code` with
`console.log(JSON.stringify(await cua.getCapabilities()))`. Capabilities report
`permissions.accessibility`, `permissions.screenRecording` and `sessionLocked`;
grant the helper Accessibility and Screen Recording from the Computer Use
permission page in Settings. Stop that instance and `schtasks /Run /TN
DSH-Superagent` to return the agent to session 0.

Rollback: restore `package.json`, `cordis.patch.yml`, `pnpm-lock.yaml` and
`run-superagent.cmd` from `C:\Users\visha\.dsh\cua-upgrade-backup-20261207`, then
restart. That returns the profile to the previous runtime.

## Browser

The profile mounts `@deepseek-ai/dsh-browser-use` and
`@deepseek-ai/dsh-experimental-browser-use-chrome-devtools-mcp` **0.2.3-alpha.4**
from its own `cordis.patch.yml`, because the CUA bundle does not ship them. The
provider runs Chrome DevTools MCP with `mode: launch` and `headless: true`.

This works on the headless host: the browser is a child of the Host process, not a
desktop application, so it needs no interactive session — unlike Computer Use.
`chrome-devtools-mcp@1.9.0` arrives as a dependency of the provider, so no global
install and no MCP configuration are involved. Upstream discovery found Chrome at
`C:\Program Files\Google\Chrome\Application\chrome.exe`; set `executablePath` only
to override that. `mode: attach` with `endpoint` drives an existing browser
instead.

Verified 2026-12-07: a Session opened `https://example.com`, reported the title
`Example Domain`, and described the screenshot it received.

Behaviour to remember:

- `browser-use` is an exclusive registry. Mount the pair, never one alone, and do
  not enable a second browser provider beside it.
- A Session claims its browser during creation or resume. The provider does not
  adopt Sessions that are already active, so a mount or config change needs a new
  Session.
- The `playwright` skill stays available and is independent of these tools.

## Prompt-speed plugin

`plugins/dsh-plugin-prompt-speed` replaces the DSH composer statistics
`activity` pill with a reading that adds prompt-processing speed:

```text
1 turns 114 steps · Prompt 996 tok/s · 280 tok/s
```

It is independent of the superagent panel: it registers on DSH's global
`conversation.composer.dock` slot, so it appears in every Session and every
agent preset, including the main Session's chat. Compact statistics mode shows
the two speeds; Detailed adds turn/step counts and opens the session statistics
dialog with a **Prompt processing speed (new tokens)** row.

The prompt figure is `tokenUsage.uncachedInputTokens + tokenUsage.cacheWriteTokens`
divided by `sessionStats.ttftMs` / 1000. `cacheReadTokens` is deliberately
excluded: a 99%-cache-hit Session must show the newly processed prompt rate, not
the total context size. The denominator is summed TTFT, so it includes queueing
and network latency and approximates raw GPU prefill.

The plugin is a bundle, like `dsh-plugin-codex`. Install it once into the
profile and list it in the profile's bundles:

```powershell
$env:PATH = 'C:\Users\visha\AppData\Roaming\fnm\node-versions\v24.22.0\installation;' + $env:PATH
dsh plugin --profile superagent add link:C:/Users/visha/gitcode/dsh-superagent-prototype/plugins/dsh-plugin-prompt-speed
```

In `C:\Users\visha\.dsh\profiles\superagent\package.json`, the result looks like:

```json
{
  "dependencies": {
    "dsh-plugin-prompt-speed": "link:C:/Users/visha/gitcode/dsh-superagent-prototype/plugins/dsh-plugin-prompt-speed"
  },
  "dsh": {
    "profile": {
      "bundles": ["@deepseek-ai/dsh-base", "@deepseek-ai/dsh-web-app", "dsh-superagent",
        "dsh-plugin-codex", "@deepseek-ai/dsh-cua-bundle", "dsh-plugin-github-backlog",
        "dsh-plugin-prompt-speed"]
    }
  }
}
```

The bundle patch inserts the empty host row that publishes the browser bundle;
there is no separate profile patch row to add. Restart the profile after the
install. The plugin's client half needs DSH 0.2.3's global dock slot; it draws
its own gauge icon and owns its outside-dismiss effect, so it does not depend on
a UI package's client export.

## Logs watcher

The Logs Source is a third Source plugin, mounted by the bundle but disabled
like Telegram. It reads local files, so it runs on the host that writes them.

1. Enable the plugin row in the profile's `cordis.patch.yml`:

   ```yaml
   - id: dsh-superagent-logs
     disabled: false
   ```

   Rebuild and restart after a bundle update; the row only exists once the new
   bundle is installed.
2. Open **Settings → Sources → Logs** and fill in:
   - **Log files**: one row per service. The service name separates
     signatures. The path is a file or a directory of rotating logs; a
     directory reads its `.log`, `.jsonl` and `.ndjson` files. JSON is pino,
     one object per line; text matches the configured regular expression.
   - **Memory file**: absolute path, empty for
     `<stateDir>/logs-memory.md`. The first scan writes a template. It records
     the service scope, where the logs are, the database, how to reproduce and
     what earlier runs discovered; the agent appends to it.
     [examples/logs-memory.scraperv3.md](examples/logs-memory.scraperv3.md) is
     the ScraperV3 example; copy it to the path and replace `<runtime>` and
     `<port>`.
   - **Issue repository**: `owner/name`; empty uses the deployment repository.
3. In **Settings → Eval**, add a rule that covers log triage, set the accept
   mode to `auto`, and set the Logs row of the admission table to *inferred*.
   An inferred candidate is only executed in `auto` mode with an enabled rule
   that its assessment matches.
4. Set the Telegram Source's **Chat for questions** to the chat that should get
   notices, for example your direct chat with the bot, whose ID is your user ID.
   The Logs Source sends its notices there: it has no conversation of its own.
   Without it the Source still scans, but tells nobody.
5. Check the Source page after the first scan: it shows the records read, the
   repeated signatures and how many tickets were opened. `repeatThreshold`
   (default 3), `recheckHours` (default 72) and `maxReportsPerRun` (default 3)
   bound reporting, so one persistent error files one issue per window.

Two Telegram notices do not wait for a ticket:

- **Issue filed**: when a Logs ticket completes, its worker's summary starts
  with the issue URL, and the Source sends that URL and the signature to the
  Telegram chat. This is the Source's own notice, so it does not depend on the
  main Session replying.
- **Service silent**: between scans the Source stats the newest log file every
  minute. A service that has written no line for `idleMinutes` (default 30)
  sends one notice, and one more when it writes again. A quiet service with no
  traffic counts as idle, so set `idleMinutes` to `0` if that is too noisy for
  you.

The deployment currently runs accept mode `observe`, so log candidates are
recorded but not executed. Switch to `auto` only when the rule and the allowed
explicit work are where they should be, because `auto` also executes inferred
candidates from the other Sources.

The worker's issue must carry the fingerprint marker
`<!-- dsh-superagent-logs:<fingerprint> -->`; the `dsh-superagent-logs` skill
tells it to search for that marker before opening another issue.

## Change behaviour without code

1. **Settings → Sources / Eval / Execution** — repository, `gh` CLI, chats, DMs,
   allowed lists, admission table, accept mode, worker model, concurrency,
   prepare command, blocked commands. Saves are revisioned and audited.
2. **Settings → Prompts** — team sections (communication, scope, delivery),
   built-in part overrides, and team skills. Saving a prompt revision is
   delivered to Sessions without a code change; new Sessions mount the latest.
3. **Pause processing** on Execution stops new Evals and deliveries while
   Sources keep recording.

Use this route first: most “the agent should …” requests are a prompt, skill or
setting, not code.

## Add or fix a feature in code

Map:

| Area | Path |
| --- | --- |
| Runtime, Sources wiring, tools, HTTP API, views | `src/app/` (`runtime.ts`, `tools/`, `api.ts`, `http.ts`, `views/`) |
| Domain engine: Eval, Tickets, Replies, Assignments | `src/core/` |
| Source implementations | `src/sources/` (`telegram-*`, `github-*`) |
| Panel client | `src/client/` |
| Built-in prompts and skills | `prompts/`, `skills/` |
| Tests | `tests/*.spec.ts`, fixtures in `tests/fixtures/` |

Recipes:

- **A main-Session tool**: `src/app/tools/main.ts` (schema + execute), extend
  `MainToolsHost`, wire it in `Runtime`, add a test.
- **A worker tool**: `src/app/tools/executor.ts`.
- **A Source**: follow `docs/008-cookbook.md`; implement the kind in
  `src/sources/`, register it in `cordis.patch.yml`, test it in `tests/`.
- **Behaviour text**: edit `prompts/*.md` or a `skills/dsh-superagent-*/SKILL.md`
  for a built-in change (rebuild + deploy), or Settings → Prompts for a live team
  change.
- **A setting**: extend the block in `src/app/settings.ts`, the panel view, and
  add tests; account/environment fields go through `SETUP_FIELDS`.

Workflow:

```bash
pnpm vitest run tests/<area>.spec.ts   # focused, red first
pnpm check                             # typecheck + tests + build
```

Tests are the contract; add a regression test for every bug. A behaviour change
without a test or a recorded live reproduction is not ready.

## Deploy and verify

1. Commit and push the change from the Mac.
2. On Windows, update the checkout and rebuild. A plain SSH session has no
   `pnpm` on `PATH`; put the launcher's Node first:

   ```powershell
   $env:PATH = 'C:\Users\visha\AppData\Roaming\fnm\node-versions\v24.22.0\installation;' + $env:PATH
   cd C:\Users\visha\gitcode\dsh-superagent-prototype
   git checkout main
   git pull --ff-only
   pnpm install --frozen-lockfile
   pnpm run build
   ```

   On the first deploy that carries `dsh-plugin-prompt-speed`, install it into
   the profile and add it to `dsh.profile.bundles` (see
   [Prompt-speed plugin](#prompt-speed-plugin)). The profile's
   `package.json` is outside the checkout, so the dependency and bundle entry
   survive later `git pull`s and need no repeat.

3. Restart with the stop-and-start sequence under [Where it runs](#where-it-runs).
   `scripts/dsh-superagent` is the macOS/tmux launcher and does not run on
   Windows. After a forced kill, wait for the 30 s stale-lock window or delete
   `C:\Users\visha\.dsh\state\superagent.lock` before starting: a fresh lock
   makes the new process give up with `Lock file is already being held`.
4. Verify with the panel API:

```bash
curl -H 'x-orchestrator-request: 1' http://127.0.0.1:3082/orchestrator/api/state
curl -H 'x-orchestrator-request: 1' http://127.0.0.1:3082/orchestrator/api/sources
```

Require `health.runtime = ready`, the Sources `ready`, and an empty `dropped`
list before calling the deploy good.

## Diagnose a live problem

- **No reply**: check `threads`, `sources.dropped` and the ticket stage; a
  `channelIgnored` drop means the Source no longer listens to that chat.
  A turn cut off by a restart produces no outbox row at all — the answer was
  never queued. See the main Session transcript under
  `C:\Users\visha\.dsh\sessions\--C-Users-visha-.dsh-state-superagent--\`.
  When the assessor's model cannot answer (a rejected credential, or every route
  failing), the held Eval now ends at once with
  `Model provider failed: <the provider's message>` in `overview.problems`; it no
  longer waits 6 minutes to report `Assessment timed out`. The cause is also in
  the main Session transcript as a `turn/end` error.
- **Stuck queue**: `overview.flow` (received/judged/accepted/evaluating/dropped)
  and the `reply`/`delivery` health entries.
- **Worker failure**: ticket detail (`assignments`, `report`), the ticket
  directory, and `superagent.log`.
- **Two processes / lock held**: `orchestrator` health and the lock file in the
  state directory; never start a second instance on the same state directory.
  A lock left by a killed process is treated as live for 30 s (`stale: 30000`),
  so the next start fails until it is old or removed.
- **Codex on Windows**: `timed out after 15000ms connecting runner pipe-in` is
  the known Windows SSH sandbox bug — use `--sandbox danger-full-access` for
  trusted prompts; never `read-only`/`workspace-write` there. The old CLI also
  rejects the global `service_tier`, so pass `--ignore-user-config`, and it can
  answer `model_not_found` for `gpt-6.1-sol`; the native `openai-codex` route
  is the supported path there.

## Known issues

- The Codex OAuth grant belongs to one host. Windows holds its own, re-issued
  2026-11-16 (access token valid to about 2026-11-26). Never copy
  `~/.dsh/.credentials.yaml` between the Mac and Windows: Codex rotates the
  refresh token on every refresh, so a shared copy is invalidated by whichever
  host refreshes first. That is what stopped Telegram replies on 2026-11-16 —
  every assessment turn failed with `refresh_token_reused` and nothing answered
  the person. Sign in again per host with the headless device flow.
- Restarting while a reply turn is in flight can lose that reply; the notice is
  already marked delivered and is not replayed. Deploy when idle, and check the
  panel afterwards.
- `run-superagent.cmd` contains a hardcoded `DEEPSEEK_API_KEY`; move it to the
  environment file like `TELEGRAM_BOT_TOKEN`.
- The profile registers `gpt-6.2-sol` and `gpt-6.2-astra` routes, but the
  bundle's `codex` plugin maps `sol` to `gpt-6.1-sol` and `astra` to
  `gpt-6-astra`. The edits that added the 6.2 shorthands were uncommitted since
  2026-11-20 and were kept in `git stash@{0}` in the Windows checkout when
  f15e85a was deployed; reapply them on the branch that should carry them.
- The deploy helper’s state points at the nonexistent
  `C:/Users/visha/gitcode/dsh-superagent`; fix it to the `-prototype` path
  before relying on the helper for sync/run.
- The Telegram bot cannot message itself: an end-to-end Telegram test needs a
  human account to send the message.
- The Windows host is headless: Codex GUI apps, desktop skills and Computer Use's
  native helper are unavailable; use the CLI and native tools. See
  [Computer Use](#computer-use).
- The runtime is an alpha (0.2.3-alpha.4) while the bundle under test was built
  against dsh 0.2.2 and cordis 4.0.5. Health, both Sources and one live session
  pass, but attribute a behaviour change to the runtime before the bundle. Restore
  `C:\Users\visha\.dsh\cua-upgrade-backup-20261207` to fall back.
- Starting a host that does not match the profile's installed packages logs
  `disabling profile plugin row …` for `llm`, `storage-domain` and `cua-*`, and the
  agent runs without those rows. Restart with the matching dsh instead of granting
  an exact-version exemption.
- The runtime satisfies dsh's `engines` only loosely: 0.2.3-alpha.4 asks for Node
  `^24.22.3 || >=26.13.1` while the launcher's fnm build is v24.22.0, so npm prints
  `EBADENGINE` at install. The host starts and passes health on v24.22.0; install
  Node 24.22.3 or newer in fnm and update the launcher `PATH` if a runtime error
  ever points at Node.

## Further reading

- `SETUP.md` — guided setup.
- `docs/006-deployment.md` — operating, upgrades, troubleshooting.
- `docs/007-architecture.md` — how the pieces fit.
- `docs/008-cookbook.md` — adding a Source.
- `docs/009-windows-qwen-strata.md` — the Windows local Qwen3.8-Flash-Next deployment: pinned versions, config and rebuild steps.
