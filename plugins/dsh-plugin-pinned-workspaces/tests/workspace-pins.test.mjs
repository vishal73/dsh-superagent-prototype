import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')

const ReactStub = {
  createElement(type, props, ...children) {
    return { type, props: props ?? {}, children }
  },
  useState(initial) {
    return [typeof initial === 'function' ? initial() : initial, () => {}]
  },
  useMemo(factory) {
    return factory()
  },
  useRef(initial) {
    return { current: initial }
  },
  useEffect() {},
}

let definition
globalThis.window = {
  __ModuleLoader__: {
    load(next) { definition = next },
  },
}
await import(pathToFileURL(join(root, 'src', 'client.js')).href)
assert.ok(definition, 'client.js must register with the browser Module Loader')
assert.equal(definition.id, 'dsh-plugin-pinned-workspaces')

const plugin = definition.factory(name => {
  if (name === 'react') return ReactStub
  throw new Error(`unexpected runtime require: ${name}`)
})
const {
  NS, STORAGE_KEY, CONTEXT_MENU_ID, en, zh,
  normalizePersisted, adoptHostState, desiredOrder, nextMove,
  PinGlyph, PinnedWorkspacesPanel, startController, registerWorkspaceMenu,
} = plugin.__test

function createStorage(entries = {}) {
  const values = new Map()
  for (const [key, value] of Object.entries(entries)) {
    values.set(key, typeof value === 'string' ? value : JSON.stringify(value))
  }
  return {
    getItem(key) { return values.has(key) ? values.get(key) : null },
    setItem(key, value) { values.set(key, String(value)) },
    removeItem(key) { values.delete(key) },
    read(key) { return values.get(key) },
    write(key, value) { values.set(key, typeof value === 'string' ? value : JSON.stringify(value)) },
  }
}

function installBrowser(storage = createStorage()) {
  const listeners = new Map()
  const win = {
    localStorage: storage,
    addEventListener(type, listener) {
      const set = listeners.get(type) ?? new Set()
      set.add(listener)
      listeners.set(type, set)
    },
    removeEventListener(type, listener) {
      listeners.get(type)?.delete(listener)
    },
    dispatchStorage(key, newValue) {
      for (const listener of [...(listeners.get('storage') ?? [])]) listener({ key, newValue })
    },
  }
  globalThis.window = win
  return win
}

function makeItem(id, sessionIds = [`${id}-session`]) {
  return {
    workspaceId: id,
    title: `Workspace ${id}`,
    path: `C:\\work\\${id}`,
    sessionIds,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  }
}

function makeWorkspaces(initialIds) {
  let items = initialIds.map(id => makeItem(id))
  let phase = 'ready'
  const listeners = new Set()
  const moves = []
  const snapshot = () => ({
    items,
    archivedSessionIds: [],
    pinnedSessionIds: [],
    state: 'idle',
    phase,
    error: null,
  })
  const notify = () => {
    for (const listener of [...listeners]) listener()
  }
  const service = {
    list: {
      getSnapshot: snapshot,
      subscribe(listener) {
        listeners.add(listener)
        return () => { listeners.delete(listener) }
      },
    },
    ids: () => items.map(item => item.workspaceId),
    moves,
    async insertBefore(id, beforeId) {
      const actual = service.ids()
      if (!actual.includes(id)) throw new Error(`unknown workspace ${id}`)
      if (beforeId !== undefined && !actual.includes(beforeId)) throw new Error(`unknown anchor ${beforeId}`)
      if (id === beforeId) return
      moves.push([id, beforeId])
      const without = actual.filter(item => item !== id)
      const at = beforeId === undefined ? without.length : without.indexOf(beforeId)
      const next = [...without.slice(0, at), id, ...without.slice(at)]
      const previous = new Map(items.map(item => [item.workspaceId, item]))
      items = next.map(nextId => previous.get(nextId) ?? makeItem(nextId))
      notify()
      await Promise.resolve()
    },
    addWorkspace(id) {
      items = [makeItem(id), ...items]
      notify()
    },
    removeWorkspace(id) {
      items = items.filter(item => item.workspaceId !== id)
      notify()
    },
  }
  return service
}

function translate(key, params = {}) {
  const template = en[key]
  assert.ok(template !== undefined, `missing English locale key ${key}`)
  return template.replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? ''))
}

function makeLocale() {
  const dictionaries = {}
  return {
    dictionaries,
    register(ns, dict) { dictionaries[ns] = dict; return () => {} },
    bind(ns) {
      assert.equal(ns, NS)
      return translate
    },
  }
}

async function waitFor(condition, label, timeoutMs = 1500) {
  const started = Date.now()
  while (!condition()) {
    if (Date.now() - started > timeoutMs) throw new Error(`timed out waiting for ${label}`)
    await new Promise(resolve => setTimeout(resolve, 2))
  }
}

function textContent(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textContent).join(' ')
  return textContent(node.children ?? [])
}

function findNodes(node, predicate, found = []) {
  if (node === null || node === undefined || typeof node !== 'object') return found
  if (Array.isArray(node)) {
    for (const child of node) findNodes(child, predicate, found)
    return found
  }
  if (predicate(node)) found.push(node)
  findNodes(node.children ?? [], predicate, found)
  return found
}

test('order helpers keep pinned workspaces first and restore the natural baseline', () => {
  assert.deepEqual(normalizePersisted(null), { version: 1, pinned: [], baseOrder: [] })
  assert.deepEqual(
    normalizePersisted({ version: 1, pinned: ['C', 'C'], baseOrder: ['A', 'B', 'B'] }),
    { version: 1, pinned: ['C'], baseOrder: ['A', 'B', 'C'] },
  )
  assert.deepEqual(normalizePersisted({ version: 2, pinned: ['A'] }).pinned, [])

  const fresh = { version: 1, pinned: [], baseOrder: [] }
  let state = adoptHostState(['A', 'B', 'C', 'D'], fresh)
  assert.deepEqual(state.baseOrder, ['A', 'B', 'C', 'D'])
  assert.deepEqual(desiredOrder(['A', 'B', 'C', 'D'], state), ['A', 'B', 'C', 'D'])

  state = { version: 1, pinned: ['C'], baseOrder: ['A', 'B', 'C', 'D'] }
  assert.deepEqual(desiredOrder(['A', 'B', 'C', 'D'], state), ['C', 'A', 'B', 'D'])
  assert.deepEqual(nextMove(['A', 'B', 'C', 'D'], ['C', 'A', 'B', 'D']), {
    workspaceId: 'C', beforeWorkspaceId: 'A',
  })

  // Dragging an unpinned workspace above another changes only the natural baseline.
  let external = adoptHostState(['C', 'B', 'A', 'D'], state)
  assert.deepEqual(external.pinned, ['C'])
  assert.deepEqual(external.baseOrder, ['B', 'A', 'C', 'D'])
  assert.deepEqual(desiredOrder(['C', 'B', 'A', 'D'], external), ['C', 'B', 'A', 'D'])

  // A new workspace is prepended by the registry, and belongs after the pinned block.
  let withNew = adoptHostState(['N', 'C', 'B', 'A', 'D'], external)
  assert.deepEqual(withNew.baseOrder, ['N', 'B', 'A', 'C', 'D'])
  assert.deepEqual(desiredOrder(['N', 'C', 'B', 'A', 'D'], withNew), ['C', 'N', 'B', 'A', 'D'])

  // Dragging among pinned workspaces updates their priority.
  const twoPins = { version: 1, pinned: ['D', 'C'], baseOrder: ['A', 'B', 'C', 'D'] }
  const reprioritized = adoptHostState(['C', 'D', 'A', 'B'], twoPins)
  assert.deepEqual(reprioritized.pinned, ['C', 'D'])
  assert.deepEqual(reprioritized.baseOrder, ['A', 'B', 'C', 'D'])

  // Deleted workspaces leave both arrays; an identity-stable input stays the same object.
  const afterDelete = adoptHostState(['A', 'C'], state)
  assert.deepEqual(afterDelete.pinned, ['C'])
  assert.deepEqual(afterDelete.baseOrder, ['A', 'C'])
  assert.equal(adoptHostState(['A', 'B', 'C', 'D'], state), state)
})

test('pin, reorder enforcement, adoption, unpin, and new workspaces use the Host order service', async (t) => {
  const storage = createStorage()
  const win = installBrowser(storage)
  const workspaces = makeWorkspaces(['A', 'B', 'C', 'D'])
  const controller = startController({ workspaces })
  t.after(() => controller.dispose())

  await waitFor(
    () => JSON.stringify(controller.store.getSnapshot().baseOrder) === JSON.stringify(['A', 'B', 'C', 'D']),
    'initial baseline',
  )
  assert.deepEqual(workspaces.ids(), ['A', 'B', 'C', 'D'])

  await controller.pinWorkspace('C')
  assert.deepEqual(workspaces.ids(), ['C', 'A', 'B', 'D'])
  assert.deepEqual(controller.store.getSnapshot().pinned, ['C'])
  assert.deepEqual(JSON.parse(storage.read(STORAGE_KEY)), {
    version: 1, pinned: ['C'], baseOrder: ['A', 'B', 'C', 'D'],
  })

  await controller.pinWorkspace('D')
  assert.deepEqual(workspaces.ids(), ['D', 'C', 'A', 'B'])
  assert.deepEqual(controller.store.getSnapshot().pinned, ['D', 'C'])

  // This is an external registry move, as the shipped drag handler would issue.
  await workspaces.insertBefore('B', 'A')
  assert.deepEqual(workspaces.ids(), ['D', 'C', 'B', 'A'])
  await waitFor(
    () => JSON.stringify(controller.store.getSnapshot().baseOrder) === JSON.stringify(['B', 'A', 'C', 'D']),
    'adopted unpinned drag',
  )
  assert.deepEqual(workspaces.ids(), ['D', 'C', 'B', 'A'])

  // Reordering pinned workspaces against each other is honored.
  await workspaces.insertBefore('C', 'D')
  await waitFor(
    () => JSON.stringify(controller.store.getSnapshot().pinned) === JSON.stringify(['C', 'D']),
    'adopted pinned priority',
  )
  assert.deepEqual(workspaces.ids(), ['C', 'D', 'B', 'A'])

  // Dragging an unpinned workspace in front of the pinned block is undone.
  await workspaces.insertBefore('B', 'C')
  await waitFor(
    () => JSON.stringify(workspaces.ids()) === JSON.stringify(['C', 'D', 'B', 'A']),
    'restored pinned block',
  )
  assert.deepEqual(controller.store.getSnapshot().baseOrder, ['B', 'A', 'C', 'D'])

  // A newly registered workspace arrives prepended and is shown just below the pins.
  workspaces.addWorkspace('N')
  assert.deepEqual(workspaces.ids(), ['N', 'C', 'D', 'B', 'A'])
  await waitFor(
    () => JSON.stringify(workspaces.ids()) === JSON.stringify(['C', 'D', 'N', 'B', 'A']),
    'new workspace below pins',
  )
  assert.deepEqual(controller.store.getSnapshot().baseOrder, ['N', 'B', 'A', 'C', 'D'])

  await controller.unpinWorkspace('C')
  assert.deepEqual(controller.store.getSnapshot().pinned, ['D'])
  assert.deepEqual(workspaces.ids(), ['D', 'N', 'B', 'A', 'C'])

  await controller.unpinWorkspace('D')
  assert.deepEqual(controller.store.getSnapshot().pinned, [])
  assert.deepEqual(workspaces.ids(), ['N', 'B', 'A', 'C', 'D'])

  // A second tab's persisted state reaches this tab through the storage event.
  const externalState = { version: 1, pinned: ['C'], baseOrder: ['N', 'B', 'A', 'C', 'D'] }
  storage.write(STORAGE_KEY, externalState)
  win.dispatchStorage(STORAGE_KEY, storage.read(STORAGE_KEY))
  await waitFor(
    () => JSON.stringify(controller.store.getSnapshot().pinned) === JSON.stringify(['C'])
      && workspaces.ids()[0] === 'C',
    'storage-event pin state',
  )
})

test('persisted pins are enforced after a reload without a first user action', async (t) => {
  const storage = createStorage({
    [STORAGE_KEY]: { version: 1, pinned: ['B'], baseOrder: ['A', 'B', 'C'] },
  })
  installBrowser(storage)
  const workspaces = makeWorkspaces(['A', 'B', 'C'])
  const controller = startController({ workspaces })
  t.after(() => controller.dispose())

  await waitFor(
    () => JSON.stringify(workspaces.ids()) === JSON.stringify(['B', 'A', 'C']),
    'restored pinned order',
  )
  assert.deepEqual(controller.store.getSnapshot().pinned, ['B'])
  assert.deepEqual(workspaces.moves, [['B', 'A']])
})

test('a rejected Host reorder rolls the pin state back instead of showing a false pin', async (t) => {
  const storage = createStorage()
  installBrowser(storage)
  const workspaces = makeWorkspaces(['A', 'B', 'C'])
  const controller = startController({ workspaces })
  t.after(() => controller.dispose())
  await waitFor(
    () => JSON.stringify(controller.store.getSnapshot().baseOrder) === JSON.stringify(['A', 'B', 'C']),
    'initial baseline',
  )

  const insertBefore = workspaces.insertBefore.bind(workspaces)
  let failNext = true
  workspaces.insertBefore = async (...args) => {
    if (failNext) {
      failNext = false
      throw new Error('registry unavailable')
    }
    return insertBefore(...args)
  }

  await assert.rejects(controller.pinWorkspace('C'), /registry unavailable/)
  assert.deepEqual(controller.store.getSnapshot(), { version: 1, pinned: [], baseOrder: ['A', 'B', 'C'] })
  assert.deepEqual(workspaces.ids(), ['A', 'B', 'C'])
  assert.deepEqual(JSON.parse(storage.read(STORAGE_KEY)), { version: 1, pinned: [], baseOrder: ['A', 'B', 'C'] })

  await controller.pinWorkspace('C')
  assert.deepEqual(controller.store.getSnapshot().pinned, ['C'])
  assert.deepEqual(workspaces.ids(), ['C', 'A', 'B'])
})

test('a browser storage failure rejects pinning and rolls back instead of claiming success', async (t) => {
  const storage = createStorage()
  const realSetItem = storage.setItem.bind(storage)
  let rejectWrites = false
  storage.setItem = (key, value) => {
    if (rejectWrites) throw new Error('storage quota exceeded')
    realSetItem(key, value)
  }
  installBrowser(storage)
  const workspaces = makeWorkspaces(['A', 'B', 'C'])
  const controller = startController({ workspaces })
  t.after(() => controller.dispose())
  await waitFor(
    () => JSON.stringify(controller.store.getSnapshot().baseOrder) === JSON.stringify(['A', 'B', 'C']),
    'initial baseline',
  )

  const warnings = []
  const warn = console.warn
  console.warn = (...args) => { warnings.push(args) }
  t.after(() => { console.warn = warn })
  rejectWrites = true

  await assert.rejects(controller.pinWorkspace('C'), /Could not save pinned workspace state/)
  assert.deepEqual(controller.store.getSnapshot().pinned, [])
  assert.deepEqual(workspaces.ids(), ['A', 'B', 'C'])
  assert.equal(storage.read(STORAGE_KEY), '{"version":1,"pinned":[],"baseOrder":["A","B","C"]}')
  assert.ok(warnings.length >= 1)

  rejectWrites = false
  await controller.pinWorkspace('C')
  assert.deepEqual(controller.store.getSnapshot().pinned, ['C'])
  assert.deepEqual(workspaces.ids(), ['C', 'A', 'B'])
  assert.deepEqual(JSON.parse(storage.read(STORAGE_KEY)).pinned, ['C'])
})

test('the workspace actions menu toggles pin and unpin and respects visibility', async (t) => {
  const storage = createStorage()
  installBrowser(storage)
  const workspaces = makeWorkspaces(['A', 'B', 'C'])
  const controller = startController({ workspaces })
  t.after(() => controller.dispose())
  await controller.pinWorkspace('C')
  await controller.unpinWorkspace('C')
  await waitFor(() => JSON.stringify(workspaces.ids()) === JSON.stringify(['A', 'B', 'C']), 'clean baseline')

  let contribution
  let allowed = true
  const disposeMenu = []
  const ctx = {
    locale: makeLocale(),
    workspaces,
    remoteAccess: {
      source(kind, id, action) {
        assert.equal(kind, 'workspace')
        assert.equal(action, 'workspace/insertBefore')
        return { getSnapshot: () => allowed, subscribe: () => () => {} }
      },
    },
    contextMenus: {
      register(next) {
        contribution = next
        return () => {}
      },
    },
    effect(fn) {
      const dispose = fn()
      disposeMenu.push(dispose)
      return dispose
    },
  }
  registerWorkspaceMenu(ctx, controller)
  t.after(() => { for (const dispose of disposeMenu) if (typeof dispose === 'function') dispose() })

  assert.equal(contribution.id, CONTEXT_MENU_ID)
  assert.equal(contribution.target, 'workspace')
  const target = { workspaceId: 'C', path: 'C:\\work\\C', displayTitle: 'Workspace C' }
  assert.equal(contribution.observe(target).length, 4)

  let actions = contribution.resolve(target)
  assert.equal(actions.length, 1)
  assert.equal(actions[0].id, 'pin')
  assert.equal(actions[0].label, 'Pin workspace')
  assert.deepEqual(actions[0].icon, { key: 'pinnedWorkspaces.pin' })
  assert.equal(actions[0].failureLabel, en['failure.update'])
  await actions[0].run()
  assert.deepEqual(workspaces.ids(), ['C', 'A', 'B'])

  actions = contribution.resolve(target)
  assert.equal(actions[0].id, 'unpin')
  assert.equal(actions[0].label, 'Unpin workspace')
  assert.deepEqual(actions[0].icon, { key: 'pinnedWorkspaces.unpin' })
  await actions[0].run()
  assert.deepEqual(workspaces.ids(), ['A', 'B', 'C'])

  assert.deepEqual(contribution.resolve({ ...target, workspaceId: 'GONE' }), [])
  allowed = false
  assert.deepEqual(contribution.resolve(target), [])
})

test('apply registers the sidebar entry, main panel, menu contribution, icons, and locales', async (t) => {
  const storage = createStorage()
  installBrowser(storage)
  const workspaces = makeWorkspaces(['A', 'B', 'C'])
  const locale = makeLocale()
  const cleanups = []
  const registered = []
  const injectedSlots = []
  let menu
  const opened = []
  const ctx = {
    locale,
    workspaces,
    uiWorkspace: {
      async openWorkspace(id) { opened.push(id) },
    },
    remoteAccess: {
      source: () => ({ getSnapshot: () => true, subscribe: () => () => {} }),
    },
    contextMenus: {
      register(next) { menu = next; return () => {} },
    },
    effect(fn) {
      const dispose = fn()
      if (typeof dispose === 'function') cleanups.push(dispose)
      return dispose
    },
    slots: {
      inject(name, callback) {
        injectedSlots.push(name)
        const result = callback()
        if (result !== null && typeof result === 'object' && Symbol.iterator in result) {
          for (const entry of result) registered.push({ slot: name, ...entry })
        } else {
          registered.push({ slot: name, ...result })
        }
        return () => {}
      },
      register(options, component) {
        return { options, component }
      },
    },
  }
  plugin.apply(ctx)
  t.after(() => { for (const dispose of [...cleanups].reverse()) dispose() })

  assert.deepEqual(plugin.inject, ['slots', 'locale', 'contextMenus', 'workspaces', 'uiWorkspace', 'remoteAccess'])
  assert.deepEqual(injectedSlots, ['sidebar.panellist', 'main', 'contextMenu.icon'])
  assert.deepEqual(locale.dictionaries[NS].en, en)
  assert.deepEqual(locale.dictionaries[NS].zh, zh)

  const sidebar = registered.find(entry => entry.slot === 'sidebar.panellist')
  assert.equal(sidebar.options.id, 'pinned-workspaces')
  assert.equal(sidebar.options.order, 1)
  assert.equal(sidebar.options.locale, NS)
  assert.equal(sidebar.options.label(), 'Pinned workspaces')

  const main = registered.find(entry => entry.slot === 'main')
  assert.equal(main.options.key, 'pinned-workspaces')
  assert.equal(main.options.locale, NS)
  assert.equal(main.component, PinnedWorkspacesPanel)
  const injected = main.options.inject()
  assert.equal(typeof injected.hooks.pinnedState.getSnapshot, 'function')
  await injected.openWorkspace('C')
  assert.deepEqual(opened, ['C'])
  assert.equal(typeof injected.unpinWorkspace, 'function')

  const icons = registered.filter(entry => entry.slot === 'contextMenu.icon')
  assert.deepEqual(icons.map(entry => entry.options.key), ['pinnedWorkspaces.pin', 'pinnedWorkspaces.unpin'])
  assert.equal(typeof icons[0].component, 'function')
  assert.notEqual(icons[0].component, icons[1].component)

  assert.equal(menu.id, CONTEXT_MENU_ID)
  assert.equal(menu.target, 'workspace')
  const action = menu.resolve({ workspaceId: 'C', path: '', displayTitle: '' })
  assert.equal(action.length, 1)
  assert.equal(action[0].id, 'pin')
})

test('the panel renders empty, loading, and pinned states with localized, accessible actions', () => {
  const t = (key, params) => translate(key, params)
  const state = { version: 1, pinned: ['C'], baseOrder: ['A', 'B', 'C'] }
  const items = [makeItem('C', ['one', 'two'])]
  const baseProps = {
    usePinnedState: selector => selector(state),
    useWorkspaces: selector => selector({ phase: 'ready', items }),
    openWorkspace: async () => {},
    unpinWorkspace: async () => {},
    t,
  }

  const pinnedTree = PinnedWorkspacesPanel(baseProps)
  const pinnedText = textContent(pinnedTree)
  assert.match(pinnedText, /Pinned workspaces/)
  assert.match(pinnedText, /1 pinned/)
  assert.match(pinnedText, /Workspace C/)
  assert.match(pinnedText, /C:\\work\\C/)
  assert.match(pinnedText, /2 sessions/)
  assert.match(pinnedText, /Workspace Tree view/)
  assert.equal(findNodes(pinnedTree, node => node.type === 'section')[0].props['aria-busy'], false)
  const buttons = findNodes(pinnedTree, node => node.type === 'button')
  assert.deepEqual(buttons.map(button => button.props['aria-label']), [
    'Unpin workspace Workspace C',
    'Open workspace Workspace C',
  ])
  assert.deepEqual(buttons.map(button => textContent(button)), ['Unpin', 'Open workspace'])
  assert.ok(buttons.every(button => button.props.type === 'button'
    && button.props['aria-disabled'] === false
    && button.props.disabled === undefined))

  const emptyTree = PinnedWorkspacesPanel({
    ...baseProps,
    usePinnedState: selector => selector({ version: 1, pinned: [], baseOrder: [] }),
    useWorkspaces: selector => selector({ phase: 'ready', items }),
  })
  assert.match(textContent(emptyTree), /No pinned workspaces yet/)
  assert.match(textContent(emptyTree), /Pin workspace/)
  assert.equal(findNodes(emptyTree, node => node.type === 'button').length, 0)

  const loadingTree = PinnedWorkspacesPanel({
    ...baseProps,
    useWorkspaces: selector => selector({ phase: 'pending', items: [] }),
  })
  assert.match(textContent(loadingTree), /Loading workspaces/)

  const loadErrorTree = PinnedWorkspacesPanel({
    ...baseProps,
    usePinnedState: selector => selector({ version: 1, pinned: [], baseOrder: [] }),
    useWorkspaces: selector => selector({ phase: 'pending', state: 'error', items: [] }),
  })
  assert.match(textContent(loadErrorTree), /Could not load workspaces/)
  assert.doesNotMatch(textContent(loadErrorTree), /Loading workspaces/)
  assert.doesNotMatch(textContent(loadErrorTree), /No pinned workspaces yet/)
  assert.equal(findNodes(loadErrorTree, node => node.type === 'ul').length, 0)

  const staleErrorTree = PinnedWorkspacesPanel({
    ...baseProps,
    useWorkspaces: selector => selector({ phase: 'ready', state: 'error', items }),
  })
  assert.match(textContent(staleErrorTree), /Could not load workspaces/)
  assert.match(textContent(staleErrorTree), /Workspace C/)

  const staleErrorWithoutRowsTree = PinnedWorkspacesPanel({
    ...baseProps,
    usePinnedState: selector => selector({ version: 1, pinned: [], baseOrder: [] }),
    useWorkspaces: selector => selector({ phase: 'ready', state: 'error', items }),
  })
  assert.match(textContent(staleErrorWithoutRowsTree), /Could not load workspaces/)
  assert.doesNotMatch(textContent(staleErrorWithoutRowsTree), /No pinned workspaces yet/)

  const outline = PinGlyph({ size: 20, filled: false })
  const filled = PinGlyph({ size: 24, filled: true })
  assert.equal(outline.type, 'svg')
  assert.equal(outline.props.width, 20)
  assert.equal(outline.children[0].length, 1)
  assert.equal(filled.props.width, 24)
  assert.equal(filled.children[0].length, 2)
})

test('manifest, patch, locale JSON, and icon resource are valid and complete', async () => {
  assert.deepEqual(Object.keys(en).sort(), Object.keys(zh).sort())
  const manifest = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
  assert.equal(manifest.name, definition.id)
  assert.equal(manifest.name, 'dsh-plugin-pinned-workspaces')
  assert.equal(manifest.engines.dsh, '>=0.2.3-alpha.4 <1.0.0')
  assert.equal(manifest.private, true)
  assert.equal(manifest.dsh.bundle.patch, './cordis.patch.yml')
  assert.equal(manifest.dsh.client.platform, 'web')
  assert.ok(manifest.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-workspace'))
  assert.ok(manifest.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-context-menu'))
  assert.ok(manifest.files.includes('src/client.js'))
  assert.ok(manifest.files.includes('src/index.js'))
  assert.ok(manifest.files.includes('locale/*.json'))
  assert.ok(manifest.files.includes('icon.svg'))

  for (const file of ['src/index.js', 'src/client.js', 'cordis.patch.yml', 'README.md', 'icon.svg', 'locale/en.json', 'locale/zh.json']) {
    assert.ok(manifest.files.includes(file) || file === 'locale/en.json' && manifest.files.includes('locale/*.json')
      || file === 'locale/zh.json' && manifest.files.includes('locale/*.json'),
    `${file} must be listed in files`)
  }

  const patch = await readFile(join(root, 'cordis.patch.yml'), 'utf8')
  assert.match(patch, /id: workspace-pins/)
  assert.match(patch, /name: dsh-plugin-pinned-workspaces/)

  const enMeta = JSON.parse(await readFile(join(root, 'locale', 'en.json'), 'utf8'))
  const zhMeta = JSON.parse(await readFile(join(root, 'locale', 'zh.json'), 'utf8'))
  assert.equal(enMeta.meta.title, 'Pinned workspaces')
  assert.equal(zhMeta.meta.title, '置顶工作区')
  assert.match(enMeta.meta.description, /three-dot actions menu/)
  assert.match(zhMeta.meta.description, /三点操作菜单/)
  assert.ok(enMeta.meta.description.length > 40)
  assert.ok(zhMeta.meta.description.length > 20)
  assert.equal(enMeta.meta.detail, undefined)

  const icon = await readFile(join(root, 'icon.svg'), 'utf8')
  assert.match(icon, /^<svg width="36" height="36" viewBox="0 0 36 36"/)
  assert.doesNotMatch(icon, /<script|<image|<foreignObject|<style|onload=/)
  for (const id of ['pinned-workspaces-bar', 'pinned-workspaces-marker']) {
    assert.match(icon, new RegExp(`url\\(#${id}\\)`))
    assert.match(icon, new RegExp(`id="${id}"`))
  }
})
