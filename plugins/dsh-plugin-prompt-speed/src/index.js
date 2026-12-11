/**
 * Host half of the prompt-speed pill plugin.
 *
 * This package contributes browser presentation only, so the host plugin has
 * no services or configuration: it exists so the Loader has a host-side row
 * whose `dsh.client` declaration publishes the browser bundle.
 */

/** Host plugin body — no host-side behavior. */
export function apply() {}
