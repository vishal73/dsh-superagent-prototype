/**
 * Host half of the pinned workspaces bundle.
 *
 * All work happens in the browser half: it uses the shipped Workspace
 * Controller to persist order and the context-menu/slot services to contribute
 * UI. This Host row exists so the Loader can publish the `dsh.client` module.
 */
export function apply() {}
