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
