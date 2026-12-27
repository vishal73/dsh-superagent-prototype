import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'
import test from 'node:test'

const clientPath = new URL('../src/client.js', import.meta.url)
const clientSource = await readFile(clientPath, 'utf8')
const plain = value => JSON.parse(JSON.stringify(value))

function memoryStorage() {
  const data = new Map()
  return {
    getItem(key) { return data.has(key) ? data.get(key) : null },
    setItem(key, value) { data.set(key, String(value)) },
    removeItem(key) { data.delete(key) },
    clear() { data.clear() },
    _data: data,
  }
}

function loadPlugin({ storage = memoryStorage(), href = 'http://127.0.0.1:52576/' } = {}) {
  let registration
  const listenerCalls = []
  const window = {
    __ModuleLoader__: { load(value) { registration = value } },
    localStorage: storage,
    location: { href },
  }
  const sandbox = {
    window,
    URL,
    console,
    Date,
    Math,
    setTimeout,
    clearTimeout,
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    addEventListener: (...args) => listenerCalls.push(['add', ...args]),
    removeEventListener: (...args) => listenerCalls.push(['remove', ...args]),
  }
  vm.runInNewContext(clientSource, sandbox, { filename: fileURLToPath(clientPath) })
  assert.equal(registration.id, 'dsh-plugin-system-switcher')
  const react = {
    createElement() {},
    useCallback: value => value,
    useEffect() {},
    useId: () => 'test',
    useLayoutEffect() {},
    useRef: value => ({ current: value }),
    useState: value => [typeof value === 'function' ? value() : value, () => {}],
  }
  const plugin = registration.factory(specifier => {
    if (specifier === 'react') return react
    throw new Error(`unexpected browser import: ${specifier}`)
  })
  return { plugin, api: plugin.__test, window, storage }
}

test('default Windows URL is the supplied Tailscale address', () => {
  const { api } = loadPlugin()
  assert.equal(api.WINDOWS_URL, 'https://vishal.taile57eb7.ts.net:3082/')
  assert.deepEqual(plain(api.DEFAULT_SYSTEMS), [{ id: 'windows', name: 'Windows', url: api.WINDOWS_URL }])
})

test('URL parsing accepts absolute HTTP(S) addresses and normalizes trailing slashes', () => {
  const { api } = loadPlugin()
  assert.deepEqual(plain(api.parseSystemUrl('  https://example.com  ')), {
    ok: true,
    url: 'https://example.com/',
  })
  assert.equal(api.parseSystemUrl('http://127.0.0.1:3082').url, 'http://127.0.0.1:3082/')
  assert.equal(api.parseSystemUrl('HTTPS://Example.COM:3082').ok, true)
})

test('URL parsing rejects empty, relative, non-HTTP(S), and credential-bearing addresses', () => {
  const { api } = loadPlugin()
  assert.equal(api.parseSystemUrl('').code, 'required')
  assert.equal(api.parseSystemUrl('   ').code, 'required')
  assert.equal(api.parseSystemUrl('example.com').code, 'invalid')
  assert.equal(api.parseSystemUrl('javascript:alert(1)').code, 'invalid')
  assert.equal(api.parseSystemUrl('ftp://example.com').code, 'invalid')
  assert.equal(api.parseSystemUrl('https://user:pass@example.com').code, 'credentials')
  assert.equal(api.parseSystemUrl('https://user@example.com').code, 'credentials')
})

test('stored systems are sanitized, normalized, and assigned stable unique safe ids', () => {
  const { api } = loadPlugin()
  const output = api.sanitizeSystems([
    { id: 'local', name: ' My box ', url: 'https://EXAMPLE.com:3082' },
    { id: 'a', name: 'Invalid URL', url: 'notaurl' },
    null,
    { id: 'a', name: 'First A', url: 'http://a.test/' },
    { id: 'a', name: 'x'.repeat(100), url: 'http://b.test/' },
    { name: 'No id', url: 'http://c.test/' },
  ])
  assert.equal(output.length, 4)
  assert.notEqual(output[0].id, 'local')
  assert.equal(output[0].name, 'My box')
  assert.equal(output[0].url, 'https://example.com:3082/')
  assert.equal(output[1].id, 'a')
  assert.notEqual(output[2].id, 'a')
  assert.equal(output[2].name.length, 80)
  assert.equal(output[3].name, 'No id')
  assert.match(output[3].id, /^[A-Za-z0-9_-]+$/)
  for (const system of output) assert.notEqual(system.id, 'local')
})

test('an empty stored list stays empty instead of restoring seed systems', () => {
  const storage = memoryStorage()
  const { api } = loadPlugin({ storage })
  storage.setItem(api.STORAGE_KEY, JSON.stringify({ version: 1, systems: [] }))
  assert.deepEqual(plain(api.loadSystems()), [])
})

test('missing or malformed storage falls back to the seed list', () => {
  const storage = memoryStorage()
  const { api } = loadPlugin({ storage })
  assert.deepEqual(plain(api.loadSystems()), plain(api.DEFAULT_SYSTEMS))
  storage.setItem(api.STORAGE_KEY, 'not json')
  assert.deepEqual(plain(api.loadSystems()), plain(api.DEFAULT_SYSTEMS))
  storage.setItem(api.STORAGE_KEY, JSON.stringify({ version: 2, systems: [] }))
  assert.deepEqual(plain(api.loadSystems()), plain(api.DEFAULT_SYSTEMS))
})

test('persistSystems round-trips a normalized list and survives a second load', () => {
  const storage = memoryStorage()
  const first = loadPlugin({ storage })
  const systems = [
    { id: 'linux', name: 'Linux', url: 'https://linux.example:3082/' },
    { id: 'mac', name: 'Mac', url: 'http://127.0.0.1:52576/' },
  ]
  assert.equal(first.api.persistSystems(systems), true)
  assert.deepEqual(plain(first.api.loadSystems()), systems)
  const second = loadPlugin({ storage })
  assert.deepEqual(plain(second.api.loadSystems()), systems)
})

test('storage write failures are reported as false without throwing', () => {
  const storage = memoryStorage()
  storage.setItem = () => { throw new Error('quota exceeded') }
  const { api } = loadPlugin({ storage })
  assert.equal(api.persistSystems([{ id: 'x', name: 'X', url: 'https://x.test/' }]), false)
})

test('current-system matching uses origin and path, ignoring query, hash, and trailing slashes', () => {
  const { api, window } = loadPlugin({ href: 'http://127.0.0.1:52576/app/?session=abc#fragment' })
  assert.equal(api.isCurrentSystem('http://127.0.0.1:52576/app'), true)
  assert.equal(api.isCurrentSystem('http://127.0.0.1:52576/app/'), true)
  assert.equal(api.isCurrentSystem('http://127.0.0.1:52576/other/'), false)
  assert.equal(api.isCurrentSystem('https://127.0.0.1:52576/app/'), false)
  assert.equal(api.isCurrentSystem('http://127.0.0.1:9999/app/'), false)
  assert.equal(api.isCurrentSystem('not a url'), false)
  window.location.href = 'https://vishal.taile57eb7.ts.net:3082/'
  assert.equal(api.isCurrentSystem(api.WINDOWS_URL), true)
})

test('every literal UI copy key used by the component exists in the English dictionary', () => {
  const { api } = loadPlugin()
  const used = new Set(Array.from(clientSource.matchAll(/\bt\('([^']+)'/g), match => match[1]))
  const defined = new Set(Object.keys(api.EN))
  assert.deepEqual([...used].sort(), [...defined].sort())
  for (const value of Object.values(api.EN)) assert.equal(typeof value, 'string')
})

test('the requested chevron path is present and the client imports no Harness primitive package', () => {
  assert.ok(clientSource.includes('m19.5 8.25l-7.5 7.5l-7.5-7.5'))
  assert.equal(clientSource.includes('dsh-client-ui-primitives'), false)
  assert.equal(clientSource.includes("require('react')"), true)
  assert.ok(clientSource.includes('justify-content: space-between'))
  assert.equal(clientSource.includes("target: '_blank'"), false)
  assert.equal(clientSource.includes('Add system'), false)
  assert.equal(clientSource.includes('Remove system'), false)
})

test('loadPrefs defaults keepLoaded to true and persistPrefs round-trips changes safely', () => {
  const storage = memoryStorage()
  const { api } = loadPlugin({ storage })
  assert.deepEqual(plain(api.loadPrefs()), { keepLoaded: true })

  assert.equal(api.persistPrefs({ keepLoaded: false }), true)
  assert.deepEqual(plain(api.loadPrefs()), { keepLoaded: false })

  storage.setItem(api.PREFS_KEY, '{bad json')
  assert.deepEqual(plain(api.loadPrefs()), { keepLoaded: true })

  storage.setItem(api.PREFS_KEY, JSON.stringify({ version: 2, keepLoaded: false }))
  assert.deepEqual(plain(api.loadPrefs()), { keepLoaded: true })

  storage.setItem = () => { throw new Error('quota') }
  assert.equal(api.persistPrefs({ keepLoaded: false }), false)
})

test('switcher store pre-warms remotes, switches instantaneously when ready, and keeps cache on returnToLocal', () => {
  const storage = memoryStorage()
  const { api } = loadPlugin({ storage })
  const store = api.createSwitcherStore()
  let notifications = 0
  const unsub = store.subscribe(() => { notifications += 1 })

  // Pre-warm mounts Windows in loading state while Local remains active.
  store.warmAll()
  let snap = store.getSnapshot()
  assert.equal(snap.activeId, 'local')
  assert.equal(snap.entries.windows.mounted, true)
  assert.equal(snap.entries.windows.status, 'loading')
  assert.equal(snap.entries.windows.reloadNonce, 0)

  // Once the background webview finishes loading, selecting it switches instantaneously without reload.
  store.setEntryStatus('windows', { status: 'ready', loadedAt: 12345 })
  const result = store.selectSystem(snap.systems[0])
  assert.equal(result, 'remote')
  snap = store.getSnapshot()
  assert.equal(snap.activeId, 'windows')
  assert.equal(snap.entries.windows.mounted, true)
  assert.equal(snap.entries.windows.status, 'ready')
  assert.equal(snap.entries.windows.reloadNonce, 0)

  // Returning to Local keeps Windows mounted & ready when keepLoaded is true.
  store.returnToLocal()
  snap = store.getSnapshot()
  assert.equal(snap.activeId, 'local')
  assert.equal(snap.entries.windows.mounted, true)
  assert.equal(snap.entries.windows.status, 'ready')

  // Selecting again while ready still avoids reload.
  store.selectSystem(snap.systems[0])
  snap = store.getSnapshot()
  assert.equal(snap.activeId, 'windows')
  assert.equal(snap.entries.windows.reloadNonce, 0)

  assert.ok(notifications > 0)
  unsub()
})

test('switcher store skips pre-warming current origin and retries errored systems on select or online', () => {
  const storage = memoryStorage()
  const { api } = loadPlugin({ storage, href: 'https://vishal.taile57eb7.ts.net:3082/' })
  const sameHostStore = api.createSwitcherStore()
  sameHostStore.warmAll()
  assert.equal(sameHostStore.getSnapshot().entries.windows.mounted, false)

  const { api: localApi } = loadPlugin({ storage: memoryStorage(), href: 'http://127.0.0.1:52576/' })
  const store = localApi.createSwitcherStore()
  store.warmAll()
  store.setEntryStatus('windows', { status: 'error', error: 'ERR_CONNECTION_REFUSED' })
  assert.equal(store.getSnapshot().entries.windows.status, 'error')

  // Network recovery retries failed mounted entries in background.
  store.retryFailed()
  let snap = store.getSnapshot()
  assert.equal(snap.entries.windows.status, 'loading')
  assert.equal(snap.entries.windows.reloadNonce, 1)

  // Selecting an errored system triggers an immediate retry as well.
  store.setEntryStatus('windows', { status: 'error', error: 'timeout' })
  store.selectSystem(snap.systems[0])
  snap = store.getSnapshot()
  assert.equal(snap.activeId, 'windows')
  assert.equal(snap.entries.windows.status, 'loading')
  assert.equal(snap.entries.windows.reloadNonce, 2)
})

test('disabling keepLoaded unloads background remotes while preserving active view until returning to Local', () => {
  const storage = memoryStorage()
  storage.setItem('dsh-plugin-system-switcher:v1', JSON.stringify({
    version: 1,
    systems: [
      { id: 'windows', name: 'Windows', url: 'https://win.example:3082/' },
      { id: 'linux', name: 'Linux', url: 'https://linux.example:3082/' },
    ],
  }))
  const { api } = loadPlugin({ storage })
  const store = api.createSwitcherStore()

  store.warmAll()
  store.setEntryStatus('windows', { status: 'ready', loadedAt: 1 })
  store.setEntryStatus('linux', { status: 'ready', loadedAt: 2 })
  store.selectSystem(store.getSnapshot().systems[0])

  // Turning off keepLoaded unloads inactive Linux immediately, keeps active Windows mounted.
  store.setKeepLoaded(false)
  let snap = store.getSnapshot()
  assert.equal(snap.keepLoaded, false)
  assert.equal(snap.activeId, 'windows')
  assert.equal(snap.entries.windows.mounted, true)
  assert.equal(snap.entries.linux.mounted, false)
  assert.equal(snap.entries.linux.status, 'idle')

  // warmAll does nothing when keepLoaded is false.
  store.warmAll()
  assert.equal(store.getSnapshot().entries.linux.mounted, false)

  // Returning to Local now unloads Windows as well.
  store.returnToLocal()
  snap = store.getSnapshot()
  assert.equal(snap.activeId, 'local')
  assert.equal(snap.entries.windows.mounted, false)
  assert.equal(snap.entries.windows.status, 'idle')
})

test('reloadSystem, unloadSystem, syncSystems, and overlay host ref-counting behave predictably', () => {
  const storage = memoryStorage()
  const { api } = loadPlugin({ storage })
  const store = api.createSwitcherStore()

  store.warmAll()
  store.setEntryStatus('windows', { status: 'ready', loadedAt: 100 })
  store.selectSystem(store.getSnapshot().systems[0])

  // Explicit reload keeps mounted and bumps reloadNonce.
  store.reloadSystem('windows')
  let snap = store.getSnapshot()
  assert.equal(snap.entries.windows.mounted, true)
  assert.equal(snap.entries.windows.status, 'loading')
  assert.equal(snap.entries.windows.reloadNonce, 1)

  // Editing URL invalidates cached entry and triggers reload; editing only name preserves state.
  store.setEntryStatus('windows', { status: 'ready', loadedAt: 200 })
  store.syncSystems([{ id: 'windows', name: 'Windows Box', url: api.WINDOWS_URL }])
  snap = store.getSnapshot()
  assert.equal(snap.entries.windows.status, 'ready')
  assert.equal(snap.entries.windows.reloadNonce, 1)

  store.syncSystems([{ id: 'windows', name: 'Windows Box', url: 'https://win-new.example:3082/' }])
  snap = store.getSnapshot()
  assert.equal(snap.entries.windows.url, 'https://win-new.example:3082/')
  assert.equal(snap.entries.windows.status, 'loading')
  assert.equal(snap.entries.windows.reloadNonce, 2)

  // Unloading active remote returns cleanly to Local and resets entry.
  store.unloadSystem('windows')
  snap = store.getSnapshot()
  assert.equal(snap.activeId, 'local')
  assert.equal(snap.entries.windows.mounted, false)
  assert.equal(snap.entries.windows.status, 'idle')

  // Overlay host mounting tracks reference count safely.
  assert.equal(store.getSnapshot().overlayHosts, 0)
  const release = store.mountOverlayHost()
  assert.equal(store.getSnapshot().overlayHosts, 1)
  release()
  assert.equal(store.getSnapshot().overlayHosts, 0)
})

test('plugin apply registers locale, keep-alive overlay, and brand switcher slots without a bottom bar', () => {
  const { plugin, api } = loadPlugin()
  const localeRegistrations = []
  const registeredSlots = []
  const ctx = {
    effect(run) { return run() },
    locale: {
      register(ns, lang, dict) {
        localeRegistrations.push({ ns, lang, count: Object.keys(dict).length })
        return () => {}
      },
    },
    slots: {
      inject(name, callback) { callback() },
      register(options, component) {
        registeredSlots.push({ options, component })
        return () => {}
      },
    },
  }
  plugin.apply(ctx)
  assert.equal(localeRegistrations.length, 1)
  assert.equal(localeRegistrations[0].ns, 'systemSwitcher')
  assert.equal(localeRegistrations[0].lang, 'en')
  assert.deepEqual(
    registeredSlots.map(entry => entry.options.name),
    ['shell.overlay', 'sidebar.brand.name'],
  )
  assert.equal(registeredSlots[0].component, api.SystemSwitcherOverlay)
  assert.equal(registeredSlots[1].component, api.SystemSwitcher)
})
