# 009 Windows Qwen3.8-Flash-Next (Strata)

Record of the local model deployment on the Windows host, captured from the live
host on 2026-12-20. It names the Strata release and commits, the model files,
the effective launch arguments and environment, and the files that supervise
the endpoint. The same files are copied into `docs/windows-strata/` so the
stack can be rebuilt from this repository if the host or its files are lost.

## What runs

| Item | Value |
| --- | --- |
| Model | Qwen3.8-Flash-Next, IQ3_S, `qwen3.8-flash-next-iq3_s` |
| Windows listen address | `http://127.0.0.1:8080/v1` |
| Address used from this Mac | `http://127.0.0.1:18080/v1` (SSH tunnel to Windows 8080) |
| Host | `VISHAL` (`vishal@100.105.105.124`) |
| Windows | Windows 11 Enterprise, 10.0.22621, x86-64 |
| CPU | 12th Gen Intel Core i7-12700F, 12 cores / 20 logical processors |
| GPU | NVIDIA GeForce RTX 3070, 8192 MiB, driver 610.88 (sm_86) |
| Memory | 79.8 GiB |
| DSH registration | Windows `superagent` profile: provider `local-strata`, base URL `http://127.0.0.1:8080/v1`, model id `qwen3.8-flash-next-iq3_s`. Mac `desktop` profile: same provider name at `http://127.0.0.1:18080/v1`, model id `qwen3.8-flash-next`. Both use `api: openai-completions` and `apiKeyEnv: LOCAL_STRATA_API_KEY`; the server ignores the key, but DSH needs a placeholder value in the credentials file. Neither local-strata entry sets `contextWindow` or `maxTokens` today. |

The Windows registration is the block in
`C:\Users\visha\.dsh\profiles\superagent\cordis.patch.yml`; the Mac registration is
in `~/.dsh/profiles/desktop/cordis.patch.yml`. The server's `/v1/models` reports
`n_ctx: 131072` and `input_modalities: [text]`.

The model is text only: the launch choices set `vision: off` and `mtp: off`, so
the vision engine and an MTP draft are not loaded. The measurement notes and
the settings that must not be changed are in the
`local-windows-deploy` skill's `references/strata-model-serving.md`; the short
version is: keep IQ3_S, do not switch to UD-Q4_K_XL, do not add
`STRATA_KVA=1`, and do not add `--parallel 2`.

## Versions and commits to pin

| Component | Pinned value |
| --- | --- |
| Strata GitHub release | [v0.2.9](https://github.com/Niko1221/Strata/releases/tag/v0.2.9), 2026-10-31 |
| Terminal CLI | `strata 0.2.9`, build 0.1.55; bundled Python 3.12.15 |
| Strata Control (`VERSION`) | `0.1.55` |
| Strata Control source (`COMMIT`) | `c62d5e3a15b40ea51c96aae9e8d36928965f53ab` |
| Strata engine | `0.1.55`, variant `cuda13`, source `f-029-rel` |
| Strata engine build / source commit | `99866a47a2b8+cuda13.0` / `99866a47a2b8a21b131aad162a584ee9da92f8f0` |
| Engine CUDA requirement | CUDA 13.0, architectures `sm_75`, `sm_86`, `sm_89`, `sm_120`; minimum driver 580.65 |
| Model repository | [ISTA-DASLab/Qwen3.8-Flash-Next-GSQ-RCO-GGUF](https://huggingface.co/ISTA-DASLab/Qwen3.8-Flash-Next-GSQ-RCO-GGUF/tree/ed59f92082b1e93c0e96d60a8b11aab089b52f09) at `ed59f92082b1e93c0e96d60a8b11aab089b52f09` |

`strata --version` on the host printed:

```text
strata 0.2.9 (build 0.1.55; python 3.12.15 at C:\Users\visha\AppData\Local\Strata\terminal\current\python\python.exe)
```

The `COMMIT` and `VERSION` files are in
`C:\Users\visha\AppData\Local\Strata\terminal\current\`; the engine's
identities are in `engine-component.json` and `BUILD.json` under
`C:\Users\visha\AppData\Local\Strata\components\engine\0.1.55-windows-x86_64-cuda-cuda13\`.
Copies of both engine files are in `docs/windows-strata/`.

The release assets that produce this build:

| Release asset | Bytes | SHA-256 |
| --- | ---: | --- |
| `strata-control-0.1.55-windows-x86_64.zip` | 73121142 | `bdca3a42071704eab33455a4c85d4867c0ecfd6face95a08f13e8967e5594e99` |
| `strata-engine-0.1.55-windows-x86_64-cuda-cuda13.tar.gz` | 621585315 | `34f399a0a22e4af8b434439de04dcce3734ccba7e884ef6003439ba148d667df` |

The terminal archive's `BUNDLE.json` also names its packaging archive,
`strata-terminal-0.1.55-windows-x86_64.zip` (73092458 bytes,
`ce88d326327cab167d72eaccd02b103b64f99e877543def8c4969049aa918567`); that is
the name recorded by the build, not the SHA-256 of the GitHub release asset
above. The engine's `engine-component.json` also lists the SHA-256 of every
engine file (for example `strata.exe`:
`73b59047ef8d3a3f6f8bdcd594f39e1a18f5c14f39c0262a52a5dfeb6f20061b`, 276826112 bytes).

## Model files and pack

Both model shards are the files under `IQ3_S/` in the pinned revision of
`ISTA-DASLab/Qwen3.8-Flash-Next-GSQ-RCO-GGUF`; the host keeps them at
`C:\Users\visha\models\IQ3_S\` with these names, byte sizes and SHA-256
values (the same values Strata 0.1.55 itself pins in its `setup.py`):

| File | Bytes | SHA-256 |
| --- | ---: | --- |
| `Qwen3.8-Flash-Next-GSQ-RCO-IQ3_S-00001-of-00002.gguf` | 54817524224 | `4c1eb2ceb4915e1192f4f386021897bde56a97f40a0bb78bb86465e0f7d2aca3` |
| `Qwen3.8-Flash-Next-GSQ-RCO-IQ3_S-00002-of-00002.gguf` | 28800138432 | `316b46f3a2dbd68c900f43136ab9449f9dcc3725dfd8c794847c204bc161e113` |

Pinned download URLs (the `IQ3_S/` path segment is part of the Hugging Face path):

```text
https://huggingface.co/ISTA-DASLab/Qwen3.8-Flash-Next-GSQ-RCO-GGUF/resolve/ed59f92082b1e93c0e96d60a8b11aab089b52f09/IQ3_S/Qwen3.8-Flash-Next-GSQ-RCO-IQ3_S-00001-of-00002.gguf
https://huggingface.co/ISTA-DASLab/Qwen3.8-Flash-Next-GSQ-RCO-GGUF/resolve/ed59f92082b1e93c0e96d60a8b11aab089b52f09/IQ3_S/Qwen3.8-Flash-Next-GSQ-RCO-IQ3_S-00002-of-00002.gguf
```

The other required model-side directory is the native pack,
`C:\Users\visha\packs\iq3_s\`:

| File | Bytes | SHA-256 |
| --- | ---: | --- |
| `dense.bin` | 1538035200 | `d2af3d8331e5c7a1985d1d589747230f9d56719a6d33c7cddc9ee6b81cde6b13` |
| `index.txt` | 93685 | `b2a014878c3b61d6a6f915e194055a5e68ede34f9465dd1cb13249d902f008ac` |
| `native_experts.txt` | 3304 | `d9ac2dfa3ee63c55c9c6a6db26f72da0cec0ee41733f007e5cbbbba71617aa5d` |
| `conversions.json` | 322 | `aef6eb1635ca3250a68c0bb3330a892248baf529aea2b23ddabd9e2e93bbbd0b` |

The pack also has `tokenizer/` (`chat_template.jinja`, `merges.txt`,
`tokenizer.json`, `token_type.json`, `vocab.json`). `index.txt` starts with
`# strata pack index v3 -- generated by tools/iq_pack.py (native experts) from
Qwen3.8-Flash-Next-GSQ-RCO-IQ3_S-00001-of-00002.gguf`; `conversions.json` has
`compat_bf16: false` and an empty `tensors` list. Re-create it with the bundled
Python:

```powershell
& "$env:LOCALAPPDATA\Strata\terminal\current\python\python.exe" `
  "$env:LOCALAPPDATA\Strata\terminal\current\tools\iq_pack.py" `
  --gguf C:\Users\visha\models\IQ3_S\Qwen3.8-Flash-Next-GSQ-RCO-IQ3_S-00001-of-00002.gguf `
  --out C:\Users\visha\packs\iq3_s
```

The engine also reads the shipped expert profile
`C:\Users\visha\AppData\Local\Strata\terminal\0.1.55\data\expert-profile.bin`
(the terminal distribution supplies it; the engine log reports it as
`24576 ranked pairs, built for 24576 slots`). The PLE table is read directly
from shard 2, the rest of the experts from the pack.

## The launch configuration

The authoritative launch state is
`C:\Users\visha\AppData\Local\Strata\launch\iq3_s-128k.json` (snapshot:
`docs/windows-strata/launch.config.json`). The direction-changing options come
from the launch command and are stored in
`C:\Users\visha\AppData\Local\Strata\launch\iq3_s-128k.choices.json`
(`docs/windows-strata/launch.choices.json`).

| Setting | Value |
| --- | --- |
| `model_name` | `qwen3.8-flash-next-iq3_s` |
| host / port | `127.0.0.1` / `8080` |
| `--max-context` | `131072` |
| `--kv` | `int8` |
| `--spec` | `4` |
| `--kv-resident` | `20480` |
| `--vram-reserve-mib` | see below |
| `--expert-cache` / `--prefill` | `auto` / `auto` |
| `--parallel` (server, not engine arg) | `1` |
| vision / MTP | `off` / `off` |
| tune | `skip` |

The launch command in `serve-strata.ps1` is:

```text
strata launch --family qwen --model iq3_s --context 128k --kv int8 --vision off --mtp off --parallel 1 --tune skip --no-tui --yes --port 8080 --set STRATA_HC_Q8=1 --set STRATA_KV_ROT=1 --set STRATA_ROUTE_TAIL_SKIP=7 --set STRATA_ATTN_DAILY=1 --set STRATA_EXPDEC=1 --set STRATA_QSA_SPLIT_ATTN=1 --set STRATA_PROMPT_ATTN_IMMA=1 --set STRATA_HC_UPMIX=1 --set STRATA_EXCHANGE_ROTATE=1 --set STRATA_AUX_CPUS=auto --set STRATA_PREFILL_CPU_SHARE=auto --set STRATA_PREFILL_CPU_SHARE_MAX=16384 --set vram-reserve-mib=512 --set kv-resident=20480
```

`launch.config.json`'s `env` object is the same set of twelve variables:

```text
STRATA_HC_Q8=1
STRATA_KV_ROT=1
STRATA_ROUTE_TAIL_SKIP=7
STRATA_ATTN_DAILY=1
STRATA_EXPDEC=1
STRATA_QSA_SPLIT_ATTN=1
STRATA_PROMPT_ATTN_IMMA=1
STRATA_HC_UPMIX=1
STRATA_EXCHANGE_ROTATE=1
STRATA_AUX_CPUS=auto
STRATA_PREFILL_CPU_SHARE=auto
STRATA_PREFILL_CPU_SHARE_MAX=16384
```

On this sm_86 card the 0.1.55 engine adds eight default switches of its own when
the process starts: `STRATA_ADAPT_LAG=2`, `STRATA_ADAPT_NOWAIT=1`,
`STRATA_B6_MMVQ_ROWS=1`, `STRATA_CPU_IQ_ALL_EXACT1=1`, `STRATA_GR_UP75=1`,
`STRATA_GU_SWIGLU=1`, `STRATA_QSA_ROWS=1`, `STRATA_SIDE_MIXER=2` (the log line
`8 exact speed switches on by default`; `STRATA_SM86_PERF=0` would turn them
off). The runtime also adds `STRATA_NO_ACQUIRE=1` and
`STRATA_RUNTIME_PROFILE=launch-iq3_s-128k`, and the process starts with
`CUDA_DEVICE_ORDER=PCI_BUS_ID`, `CUDA_MODULE_LOADING=EAGER`,
`CUDA_VISIBLE_DEVICES=0`, `PYTHONNOUSERSITE=1`, `PYTHONUTF8=1`. The full
filtered environment is in `docs/windows-strata/engine-env.txt`.

The engine process in the 0-reserve run (`live-processes.txt`) runs:

```text
C:\Users\visha\AppData\Local\Strata\components\engine\0.1.55-windows-x86_64-cuda-cuda13\strata.exe --serve --pack C:\Users\visha\packs\iq3_s --native C:\Users\visha\models\IQ3_S\Qwen3.8-Flash-Next-GSQ-RCO-IQ3_S-00001-of-00002.gguf --ple-gguf C:\Users\visha\models\IQ3_S\Qwen3.8-Flash-Next-GSQ-RCO-IQ3_S-00002-of-00002.gguf --expert-profile C:\Users\visha\AppData\Local\Strata\terminal\0.1.55\data\expert-profile.bin --expert-cache auto --prefill auto --spec 4 --max-context 131072 --kv int8 --vram-reserve-mib 0 --kv-resident 20480
```

`--parallel 1` sits on the `serve.server` process (not the engine):

```text
python.exe -m serve.server --engine strata --config C:\Users\visha\AppData\Local\Strata\launch\iq3_s-128k.json --host 127.0.0.1 --port 8080 --parallel 1 --ready-file ... --shutdown-timeout 30.0 --owner-fd 0
```

The other process rows (launch, `strata_control.runtime`) and the exact
command lines captured at 15:34 IST are in
`docs/windows-strata/live-processes.txt`.

### The vram reserve value

The measured baseline (2026-11-01) and the `serve-strata.ps1` snapshot use
`--vram-reserve-mib 512`. On 2026-12-20 at 15:34 IST the live Windows config
was changed to `--vram-reserve-mib 0`, because the host is headless and has no
monitor. That run's config is `docs/windows-strata/launch.config.json`; its
environment and process snapshot are from that run. The copy of
`serve-strata.ps1` on Windows was put back to 512 at 15:35 (and is the copy
snapshotted here), while the running config stayed at 0 until the next reload.
The two values are the only difference between the 512 and 0 launch configs;
the 512 form is kept as `launch.config.vram512.json`. The 0 run was still
being evaluated for stability when this record was written (its own engine log
warned of low free VRAM). Use 512 for the known-good measured configuration
until an evaluated value is recorded here.

## Supervision

### Windows: boot task and script

`Strata-Qwen-Serve` is the owner of the engine on the Windows host. It is an
S4U task (runs without an interactive logon) with an AtStartup trigger delayed
30 seconds, `MultipleInstancesPolicy IgnoreNew`, no execution time limit and
restart-on-failure up to 3 times every minute. Its action is:

```text
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "C:\Users\visha\strata\serve-strata.ps1" -Action boot-start
```

The task XML is `docs/windows-strata/Strata-Qwen-Serve.task.xml`; the script is
`docs/windows-strata/serve-strata.ps1` (at
`C:\Users\visha\strata\serve-strata.ps1`, 11884 bytes, SHA-256
`343209f7b4b4dd8badaad425a0fbadf265ccaed730425dec5e512682eb737bbd`).
`boot-start` reads `C:\Users\visha\strata\desired`, does nothing unless it
is `up`, starts the engine if it is not already answering, then supervises
with the 5-restart policy. The Mac controller mirrors the same state file
through `set-desired -Desired up|down|image`.

`serve-strata.ps1` is imported by the `local-windows-deploy` skill. The skill
also owns `strata_up.sh`, `strata_down.sh` and `strata_watch.sh`; copies are in
`docs/windows-strata/`. The script starts `strata launch` (which writes the
launch JSON from the command above), so the boot task and this script are what
recreate `launch.config.json`.

### Mac: LaunchAgents and tunnel

Three LaunchAgents in `~/Library/LaunchAgents/` (snapshots in
`docs/windows-strata/`):

| Agent | Runs |
| --- | --- |
| `com.vishal.strata-serve` | `/usr/bin/ssh ... vishal@100.105.105.124 powershell ... serve-strata.ps1 start` (keep-alive supervisor; it nudges the boot task) |
| `com.vishal.strata-tunnel` | `ssh -N -L 18080:127.0.0.1:8080 vishal@100.105.105.124` |
| `com.vishal.strata-watchdog` | every 300 s runs `strata_watch.sh`; if `~/.dsh/strata/desired` is `up` and `/v1/models` fails, runs `strata_up.sh` |

`~/.dsh/strata/desired` on the Mac and `C:\Users\visha\strata\desired` on
Windows are the declared state (`up`, `down` or `image`). `strata_up.sh`
copies the script to Windows, sets both desired markers, creates the dynamic
services and boot task, then waits for `/v1/models`. `strata_down.sh` clears
the Mac agents first, then stops the engine through `serve-strata.ps1 stop`.
Logs are in `~/.dsh/strata/` (`serve.out`, `tunnel.err`, `watch.log`). See the
`local-windows-deploy` skill for the stop rules; do not kill `strata.exe`
directly, because launchd and the boot task will respawn it.

## Rebuild from this repository

1. **Strata 0.2.9 and engine 0.1.55.** Download the two release assets listed
   under Versions and check their SHA-256. Unpack the control zip into
   `%LOCALAPPDATA%\Strata\terminal\0.1.55` and make the `current` junction point
   at it (the host has a junction, not a copy). Install the engine package with
   the CLI (it checks the package signature):

   ```powershell
   & "$env:LOCALAPPDATA\Strata\terminal\current\bin\strata.cmd" components install-file .\strata-engine-0.1.55-windows-x86_64-cuda-cuda13.tar.gz
   ```

   `strata components engine` must then name
   `0.1.55-windows-x86_64-cuda-cuda13\strata.exe`. Do not use `strata update`
   for a pin: by 2026-12-20 the latest feed is newer than 0.2.9.
2. **Model shards.** Download both files from the two pinned URLs above into
   `C:\Users\visha\models\IQ3_S\` and check the SHA-256 values given in the
   table. Do not download the repo's other quantisations (`Q4_K_XL` is slower
   on this card).
3. **Pack.** Build `C:\Users\visha\packs\iq3_s\` with the bundled Python
   command above and compare the four file hashes with the pack table. The
   terminal distribution supplies the expert profile; `iq_pack.py` writes the
   tokenizer.
4. **Supervisor.** Copy `serve-strata.ps1` to
   `C:\Users\visha\strata\serve-strata.ps1` and `desired` (`up`) beside it.
   On Windows run:

   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File C:\Users\visha\strata\serve-strata.ps1 install-boot-task
   powershell -NoProfile -ExecutionPolicy Bypass -File C:\Users\visha\strata\serve-strata.ps1 set-desired -Desired up
   powershell -NoProfile -ExecutionPolicy Bypass -File C:\Users\visha\strata\serve-strata.ps1 start
   ```

   Or restore the Mac side by putting the snapshot scripts under
   `~/.dsh/skills/local-windows-deploy/scripts/` (with `serve-strata.ps1` at
   `../assets/strata/serve-strata.ps1`), installing the three plists in
   `~/Library/LaunchAgents/`, and running `sh .../scripts/strata_up.sh`.
5. **Verify.** From the Mac:

   ```sh
   curl -sS http://127.0.0.1:18080/v1/models
   ```

   It must answer 200 with this entry (the reply captured on 2026-12-20):

   ```json
   {"object":"list","data":[{"id":"qwen3.8-flash-next-iq3_s","object":"model","status":{"value":"loaded"},"meta":{"n_ctx":131072},"architecture":{"input_modalities":["text"],"output_modalities":["text"]}}]}
   ```

   A listening tunnel or a loaded LaunchAgent is not readiness; `/v1/models`
   with the model entry is. The DSH `local-strata` provider (base URL
   `http://127.0.0.1:18080/v1`) points at the tunnel; `LOCAL_STRATA_API_KEY` can be
   any placeholder. Re-check the pin with `strata --version`, the engine's
   `BUILD.json`, and the hashes in `docs/windows-strata/SHA256SUMS`.

## Files in this snapshot

| File | What it is |
| --- | --- |
| `launch.config.json` | `%LOCALAPPDATA%\Strata\launch\iq3_s-128k.json`, the active 0-reserve config |
| `launch.choices.json` | the launch choices beside it |
| `launch.config.install.json` | the install-time `%LOCALAPPDATA%\Strata\install\strata-iq3_s.json` (before the kv-resident change; shows `args_written` = 32768) |
| `engine-component.json`, `engine-BUILD.json` | engine package manifest and build id |
| `terminal-BUNDLE.json` | terminal package manifest (version/commit/python) |
| `pack-conversions.json` | the pack's conversion record |
| `engine-env.txt` | filtered environment of the live engine process |
| `live-processes.txt` | live launch/runtime/server/engine command lines |
| `serve-strata.ps1` | Windows supervisor/launcher script |
| `Strata-Qwen-Serve.task.xml` | exported Windows scheduled task |
| `strata_up.sh`, `strata_down.sh`, `strata_watch.sh` | Mac controller scripts |
| `com.vishal.strata-*.plist` | Mac LaunchAgents |
| `launch.config.vram512.json` | the baseline 512-reserve form (the one `serve-strata.ps1` restores; reconstructed by replacing the single value) |
| `SHA256SUMS` | hashes of these snapshot files |

`args_written` in the launch config is Strata's record of what the launch form
first wrote (it ends with `--kv-resident 32768`); the effective `args` has
`--kv-resident 20480` and is what the running engine received. Trust `args`.
