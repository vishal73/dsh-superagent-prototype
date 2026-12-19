# Pinned workspaces

A DSH Web GUI plugin that pins workspaces to the top of the left sidebar's
workspace list.

## Use

- In the left sidebar, open the three-dot actions menu on a workspace and choose
  **Pin workspace**. The workspace moves to the top of the workspace list, and
  the menu option changes to **Unpin workspace**.
- A **Pinned workspaces** entry appears in the left sidebar. It opens a panel
  listing the pinned workspaces in display order, with **Open workspace** and
  **Unpin** actions.
- Pinning again puts a workspace first among the pinned workspaces. Pinned
  workspaces can be dragged among themselves to change that priority.
- Unpinning returns a workspace to its previous position in the natural
  workspace order. Newly added workspaces appear after the pinned block.
- If something reorders or moves a pinned workspace down—or a newly added
  workspace takes the first registry position—the plugin restores the pinned
  block to the top through the Workspace Controller's durable ordering API.
- A failed workspace reorder or a browser storage write that rejects rolls the
  pin/unpin action back and reports an error, rather than showing a pin that was
  not saved. Panel actions announce their busy state, keep keyboard focus on the
  triggering control when an action fails, and move focus to the panel heading
  with a completion notice after a successful unpin.

## Persistence and scope

The pinned membership and natural-order baseline are stored under
`localStorage["dsh.workspace-pins.v1"]` for the current browser origin. The
resulting workspace order itself is committed through DSH's Workspace Controller
and is therefore durable on the Host. Clearing site data removes the pin marks;
it does not undo the current Host order. If browser storage is unavailable or
rejects a write, pin and unpin fail with an inline error in the panel and an
error notice from the workspace actions menu.

The pin option works wherever workspace rows are shown: **WorkSpace** grouping
and **Workspace Tree** grouping. A pinned child workspace in **Workspace Tree**
view stays inside its parent's branch, because the shipped tree owns nesting;
the pinned list in the Pinned workspaces panel still keeps every pinned
workspace together. **In one list** (flat session list) has no workspace rows to
pin, though previously pinned workspaces remain in the panel.

Pin state is browser-local rather than shared across devices or browser
profiles. The plugin does not read or modify Session history, prompts, or model
requests.

## Install and verify

Install this directory as a local DSH bundle in the profile (for example with
Plugins → Add plugin, or `plugin_manager` `install_bundle` targeting this
directory). The bundle patch inserts the Host row `workspace-pins`, which
publishes the browser module. The browser half requires DSH `0.2.3-alpha.4` or a
compatible release in the `^0.2.3-alpha.4` range.

Run the dependency-free unit tests with:

```sh
node tests/workspace-pins.test.mjs
```

## Files

| File | Role |
|---|---|
| `src/index.js` | Host half; empty body that lets the Loader publish `dsh.client`. |
| `src/client.js` | Browser module: pin ordering controller, workspace actions menu contribution, sidebar entry, and panel. |
| `cordis.patch.yml` | Bundle patch inserting the `workspace-pins` row. |
| `locale/en.json`, `locale/zh.json` | Plugin Manager metadata. |
| `icon.svg` | Original plugin icon. |
| `tests/workspace-pins.test.mjs` | Ordering, persistence, menu, and registration tests. |
