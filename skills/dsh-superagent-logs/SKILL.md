---
name: dsh-superagent-logs
description: Diagnose a repeated log signature, prove its cause, reproduce it, and file a GitHub issue with how to verify the fix.
---

A Logs ticket is one log signature that repeated in the latest scan. Its trigger names the service, the log file, the
signature, the occurrence count and the fingerprints. It is not a request from a person: nobody is waiting on a
conversation, and the deliverable is a diagnostic issue, not a code change.

## Read before you diagnose

1. Read the trigger in full: the assignment cuts it, so read the rest through its read pointer first. It names the
   memory file; read that in full. The memory file records the service scope, where the logs are, the database, how to
   start and reproduce the service, and what earlier runs discovered. It is the first source of truth, so the issue and
   the diagnosis must stay consistent with it.
2. Read the log lines the trigger quotes, then the file around them: `Get-Content <file> -Tail 400` on Windows,
   `tail -n 400 <file>` elsewhere. A single sample hides whether the signature clusters, precedes a crash or follows a
   specific job.
3. Search the service's code for the message, error type and code that form the signature. The logging call names the
   module and often the failing operation.

## Diagnose

Load the `diagnose` skill and follow it. If this profile does not provide it, run the same loop yourself:

- Fix the target: service, log file, signature, time window and occurrence count.
- Build a repeatable signal: the query or command that selects this signature, and its count per hour.
- Reproduce it with the memory file's start and reproduce steps, or name the smallest live scenario and what you tried.
- Rank hypotheses, then prove one: find the code path, input or state that reaches it. A plausible story is not proof.
- Report the causal chain with a confidence: PROVEN when a counterfactual is demonstrated, PROBABLE when one link is
  missing, BLOCKED when access or evidence is missing and name what would unblock it.
- Keep the immediate mitigation and the durable repair separate.

## File the issue

Search first, so one signature keeps one issue:

```
gh issue list --repo <issue repository> --state all --search "<fingerprint>" --limit 5
```

Every issue carries the `logs-triage` label: an operator-side setting treats that label as standing authorization for
the backlog to work it, so the fix can follow without a person asking again. Create the label once when it is missing
(`gh label create` updates it with `--force`), add it to an existing issue, and pass it when creating:

```
gh label create logs-triage --color 1D76DB --description "Agent-filed diagnostic the backlog may work" --force
```

When an issue exists, add the label and comment the new occurrence and evidence on it with `gh issue edit <number>
--add-label logs-triage` and `gh issue comment <number> --body-file <file>`, and do not open a second one. Otherwise
create it with the label:

```
gh issue create --repo <issue repository> --title "<service>: <short signature>" --body-file <file> --label logs-triage
```

The body must contain, in this order:

- Summary: the repeated error, the service and the impact.
- Evidence: signature, occurrence count, first and last seen, log file, and the samples.
- Root cause: the causal chain and its confidence.
- How to reproduce: exact commands and the expected failure.
- Proposed fix: the smallest durable change, with the immediate mitigation apart from it.
- How to verify the fix: the exact command or query, the expected result, and the signature that must stop.
- Environment: service scope, database, revision, and the memory file path.
- Marker: `<!-- dsh-superagent-logs:<fingerprint> -->` as the last line.

Never put credentials, tokens, connection URLs with passwords or private chat text in the issue or the memory file.
Redact log lines before quoting them.

## Leave the next run smarter

Append to the memory file, under "Discovered facts", one dated bullet per durable fact you needed and did not find: the
real log path, the database name or port, the reproduction command, a misleading line. Do not restate what it already
says, and never add a secret. Use the file-editing tool on the path the trigger names.

## Report

Call `orchestrator_report` with `state: ready` and a summary that starts with the issue URL. A Logs ticket delivers an
issue, not a pull request: do not open one unless the ticket asks for a fix. If the issue cannot be created, report
`state: blocked` with the exact error.
