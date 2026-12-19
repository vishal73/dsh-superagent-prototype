/**
 * Browser half of the pinned workspaces plugin.
 *
 * The Host already exposes durable workspace ordering through
 * `workspaces.insertBefore`. This module keeps the user's pinned workspace ids
 * and a natural-order baseline in browser storage, overlays the pinned
 * workspaces at the top of that order, and writes the resulting order back
 * through the built-in service. It never replaces the shipped sidebar browser:
 * the pin action is a normal workspace context-menu contribution, and the
 * Pinned workspaces panel is a separate left-sidebar panel entry.
 */
window.__ModuleLoader__.load({
  id: 'dsh-plugin-pinned-workspaces',
  factory(require) {
    'use strict'
    const React = require('react')
    const h = React.createElement

    const NS = 'pinnedWorkspaces'
    const PANEL_ID = 'pinned-workspaces'
    const STORAGE_KEY = 'dsh.workspace-pins.v1'
    const CONTEXT_MENU_ID = 'workspacePins.toggle'

    const en = {
      'panel.label': 'Pinned workspaces',
      'panel.title': 'Pinned workspaces',
      'panel.intro': 'Pinned workspaces stay at the top of the workspace list. Use the three-dot actions menu on a workspace in the sidebar to pin or unpin it. In Workspace Tree view, nested workspaces stay under their parent.',
      'panel.count': '{n} pinned',
      'panel.listAria': 'Pinned workspaces',
      'panel.loading': 'Loading workspaces…',
      'panel.emptyTitle': 'No pinned workspaces yet',
      'panel.emptyBody': 'In the sidebar, open the three-dot actions menu on a workspace and choose Pin workspace. If you are in one-list view, switch to WorkSpace or Workspace Tree grouping first.',
      'panel.open': 'Open workspace',
      'panel.opening': 'Opening…',
      'panel.openAria': 'Open workspace {name}',
      'panel.unpin': 'Unpin',
      'panel.unpinning': 'Unpinning…',
      'panel.unpinAria': 'Unpin workspace {name}',
      'panel.unpinned': 'Unpinned “{name}”.',
      'panel.sessions.one': '{n} session',
      'panel.sessions.other': '{n} sessions',
      'menu.pin': 'Pin workspace',
      'menu.unpin': 'Unpin workspace',
      'failure.update': 'Could not update pinned workspaces. Try again.',
      'failure.open': 'Could not open this workspace. Try again.',
      'failure.load': 'Could not load workspaces. Reload the page, then try again.',
    }

    const zh = {
      'panel.label': '置顶工作区',
      'panel.title': '置顶工作区',
      'panel.intro': '置顶的工作区会保持在工作区列表顶部。在左侧边栏打开工作区的三点操作菜单，即可置顶或取消置顶。在“按工作区树”视图中，嵌套的工作区仍会显示在父工作区下。',
      'panel.count': '已置顶 {n} 个',
      'panel.listAria': '置顶工作区',
      'panel.loading': '正在加载工作区…',
      'panel.emptyTitle': '还没有置顶的工作区',
      'panel.emptyBody': '在左侧边栏打开工作区的三点操作菜单，选择“置顶工作区”。如果当前是单列表视图，请先切换到“按工作区”或“按工作区树”分组。',
      'panel.open': '打开工作区',
      'panel.opening': '正在打开…',
      'panel.openAria': '打开工作区“{name}”',
      'panel.unpin': '取消置顶',
      'panel.unpinning': '正在取消置顶…',
      'panel.unpinAria': '取消置顶工作区“{name}”',
      'panel.unpinned': '已取消置顶“{name}”。',
      'panel.sessions.one': '{n} 个会话',
      'panel.sessions.other': '{n} 个会话',
      'menu.pin': '置顶工作区',
      'menu.unpin': '取消置顶工作区',
      'failure.update': '无法更新置顶工作区，请重试。',
      'failure.open': '无法打开此工作区，请重试。',
      'failure.load': '无法加载工作区，请刷新页面后重试。',
    }

    const STYLE = `
.dsh-workspace-pins-page {
  box-sizing: border-box;
  height: 100%;
  overflow-y: auto;
  padding: 28px clamp(20px, 4vw, 48px) 48px;
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-base);
}
html[data-platform='darwin'] .dsh-workspace-pins-page {
  padding-top: calc(28px + var(--dsh-frame-top-clearance, 0px));
}
.dsh-workspace-pins-inner {
  width: 100%;
  max-width: 880px;
  margin: 0 auto;
}
.dsh-workspace-pins-header {
  margin-bottom: 24px;
}
.dsh-workspace-pins-titleBar {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 8px 12px;
}
.dsh-workspace-pins-title {
  margin: 0;
  font-size: 20px;
  font-weight: 500;
  line-height: 28px;
  color: var(--dsw-alias-label-primary);
}
.dsh-workspace-pins-title:focus {
  outline: none;
}
.dsh-workspace-pins-count {
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-secondary);
  white-space: nowrap;
}
.dsh-workspace-pins-intro {
  max-width: 620px;
  margin: 6px 0 0;
  font-size: 13px;
  line-height: 20px;
  color: var(--dsw-alias-label-secondary);
}
.dsh-workspace-pins-error {
  box-sizing: border-box;
  margin: 0 0 16px;
  padding: 10px 12px;
  border: 1px solid var(--dsw-alias-state-error-primary);
  border-radius: 8px;
  color: var(--dsw-alias-state-error-primary);
  background: var(--dsw-alias-bg-layer-1);
  font-size: 13px;
  line-height: 20px;
}
.dsh-workspace-pins-notice {
  margin: 0 0 16px;
  color: var(--dsw-alias-label-secondary);
  font-size: 13px;
  line-height: 20px;
}
.dsh-workspace-pins-loading {
  margin: 0;
  padding: 28px 0;
  color: var(--dsw-alias-label-secondary);
  font-size: 13px;
  line-height: 20px;
}
.dsh-workspace-pins-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  box-sizing: border-box;
  padding: 44px 24px;
  text-align: center;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 12px;
  background: var(--dsw-alias-bg-layer-1);
}
.dsh-workspace-pins-emptyIcon {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  margin-bottom: 14px;
  border-radius: 50%;
  color: var(--dsw-alias-label-secondary);
  background: var(--dsw-alias-bg-layer-2);
}
.dsh-workspace-pins-emptyTitle {
  margin: 0;
  font-size: 15px;
  font-weight: 500;
  line-height: 22px;
  color: var(--dsw-alias-label-primary);
}
.dsh-workspace-pins-emptyBody {
  max-width: 440px;
  margin: 6px 0 0;
  font-size: 13px;
  line-height: 20px;
  color: var(--dsw-alias-label-secondary);
}
.dsh-workspace-pins-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.dsh-workspace-pins-row {
  display: flex;
  align-items: center;
  gap: 14px;
  box-sizing: border-box;
  min-width: 0;
  padding: 13px 14px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 12px;
  background: var(--dsw-alias-bg-layer-1);
}
.dsh-workspace-pins-rowIcon {
  display: grid;
  place-items: center;
  flex: none;
  width: 36px;
  height: 36px;
  border-radius: 9px;
  color: var(--dsw-alias-brand-primary);
  background: var(--dsw-alias-bg-layer-2);
}
.dsh-workspace-pins-rowText {
  flex: 1 1 auto;
  min-width: 0;
}
.dsh-workspace-pins-rowTitle {
  overflow: hidden;
  margin: 0;
  font-size: 14px;
  font-weight: 500;
  line-height: 20px;
  color: var(--dsw-alias-label-primary);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsh-workspace-pins-rowPath {
  overflow: hidden;
  margin: 2px 0 0;
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-secondary);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dsh-workspace-pins-rowMeta {
  margin: 2px 0 0;
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-secondary);
}
.dsh-workspace-pins-actions {
  display: flex;
  flex: none;
  align-items: center;
  gap: 8px;
  box-sizing: border-box;
}
.dsh-workspace-pins-button {
  box-sizing: border-box;
  height: 32px;
  padding: 0 12px;
  border: 1px solid transparent;
  border-radius: 8px;
  font: inherit;
  font-size: 13px;
  line-height: 18px;
  white-space: nowrap;
  cursor: pointer;
}
.dsh-workspace-pins-button:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary);
  outline-offset: 2px;
}
.dsh-workspace-pins-button[aria-disabled='true'] {
  opacity: 0.55;
  cursor: default;
}
.dsh-workspace-pins-buttonSecondary {
  color: var(--dsw-alias-label-primary);
  border-color: var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-layer-1);
}
.dsh-workspace-pins-buttonSecondary:hover:not([aria-disabled='true']) {
  background: var(--dsw-alias-bg-layer-2);
}
.dsh-workspace-pins-buttonPrimary {
  color: var(--dsw-alias-bg-base);
  background: var(--dsw-alias-brand-primary);
  font-weight: 500;
}
.dsh-workspace-pins-buttonPrimary:hover:not([aria-disabled='true']) {
  opacity: 0.88;
}
@media (max-width: 620px) {
  .dsh-workspace-pins-row {
    align-items: flex-start;
    flex-wrap: wrap;
  }
  .dsh-workspace-pins-rowText {
    flex-basis: calc(100% - 64px);
  }
  .dsh-workspace-pins-actions {
    width: 100%;
    justify-content: flex-end;
    flex-wrap: wrap;
    row-gap: 8px;
  }
}
`

    function freshState() {
      return { version: 1, pinned: [], baseOrder: [] }
    }

    function uniqueStrings(value) {
      if (!Array.isArray(value)) return []
      const seen = new Set()
      const out = []
      for (const item of value) {
        if (typeof item !== 'string' || item.length === 0 || seen.has(item)) continue
        seen.add(item)
        out.push(item)
      }
      return out
    }

    /** Validate stored data, dropping duplicates and repairing a missing pinned baseline entry. */
    function normalizePersisted(raw) {
      if (raw === null || typeof raw !== 'object' || raw.version !== 1) return freshState()
      const pinned = uniqueStrings(raw.pinned)
      const baseOrder = uniqueStrings(raw.baseOrder)
      for (const id of pinned) {
        if (!baseOrder.includes(id)) baseOrder.push(id)
      }
      return { version: 1, pinned, baseOrder }
    }

    function sameOrder(left, right) {
      return left.length === right.length && left.every((value, index) => value === right[index])
    }

    /**
     * Fold a fresh Host order into the plugin state before enforcing the overlay.
     *
     * - new Workspace ids enter the natural-order baseline at the front, matching
     *   the registry's own "new Workspace is prepended" behavior;
     * - a user drag among pinned Workspaces updates their pinned priority;
     * - a user drag among unpinned Workspaces updates only the natural baseline;
     * - deleted Workspaces leave both arrays.
     *
     * Returns the same object when nothing changed.
     */
    function adoptHostState(hostIds, state) {
      const hostSet = new Set(hostIds)
      let pinned = state.pinned.filter(id => hostSet.has(id))
      let base = state.baseOrder.filter(id => hostSet.has(id))
      for (const id of pinned) {
        if (!base.includes(id)) base.push(id)
      }
      const known = new Set([...pinned, ...base])
      const newIds = hostIds.filter(id => !known.has(id))
      if (newIds.length > 0) base = [...newIds, ...base]

      const pinnedSet = new Set(pinned)
      const hostPinned = hostIds.filter(id => pinnedSet.has(id))
      if (!sameOrder(hostPinned, pinned)) pinned = hostPinned

      const baseUnpinned = base.filter(id => !pinnedSet.has(id))
      const hostUnpinned = hostIds.filter(id => !pinnedSet.has(id))
      if (!sameOrder(baseUnpinned, hostUnpinned)) {
        let index = 0
        base = base.map(id => pinnedSet.has(id) ? id : hostUnpinned[index++])
        if (index < hostUnpinned.length) base.push(...hostUnpinned.slice(index))
      }

      if (sameOrder(pinned, state.pinned) && sameOrder(base, state.baseOrder)) return state
      return { version: 1, pinned, baseOrder: base }
    }

    /** Full on-screen order: pinned workspaces first, then the natural-order baseline. */
    function desiredOrder(hostIds, state) {
      const hostSet = new Set(hostIds)
      const pinned = state.pinned.filter(id => hostSet.has(id))
      const pinnedSet = new Set(pinned)
      const ordered = [...pinned]
      const seen = new Set(pinned)
      for (const id of state.baseOrder) {
        if (!hostSet.has(id) || seen.has(id)) continue
        seen.add(id)
        ordered.push(id)
      }
      for (const id of hostIds) {
        if (seen.has(id) || pinnedSet.has(id)) continue
        seen.add(id)
        ordered.push(id)
      }
      return ordered
    }

    /** The first registry move that brings `actual` closer to `desired`, or null when they agree. */
    function nextMove(actual, desired) {
      for (let index = 0; index < desired.length; index++) {
        if (actual[index] !== desired[index]) {
          return { workspaceId: desired[index], beforeWorkspaceId: actual[index] }
        }
      }
      return null
    }

    function createPinStore(initial) {
      let snapshot = initial
      const listeners = new Set()
      return {
        getSnapshot: () => snapshot,
        subscribe(listener) {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        set(next) {
          if (next === snapshot) return
          snapshot = next
          for (const listener of [...listeners]) listener()
        },
      }
    }

    function browserStorage() {
      try {
        return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null
      } catch {
        return null
      }
    }

    function loadPersisted(storage) {
      if (storage === null) return freshState()
      try {
        const raw = storage.getItem(STORAGE_KEY)
        if (raw === null) return freshState()
        return normalizePersisted(JSON.parse(raw))
      } catch {
        return freshState()
      }
    }

    function writePersisted(storage, state) {
      if (storage === null) return false
      try {
        storage.setItem(STORAGE_KEY, JSON.stringify(state))
        return true
      } catch (error) {
        console.warn('pinned-workspaces: could not save pin state:', error)
        return false
      }
    }

    function PinGlyph({ size = 16, filled = false }) {
      const edge = typeof size === 'number' && Number.isFinite(size) ? size : 16
      const children = [
        h('path', {
          key: 'stem',
          d: 'M9 4.25h6M10.25 4.25v5.1L7.75 12v1.75h8.5V12l-2.5-2.65v-5.1M12 13.75v6',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.7,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        }),
      ]
      if (filled) {
        children.unshift(h('path', {
          key: 'fill',
          d: 'M10.1 5v4.65l-1.8 1.9v1h7.4v-1l-1.8-1.9V5Z',
          fill: 'currentColor',
        }))
      }
      return h('svg', {
        width: edge,
        height: edge,
        viewBox: '0 0 24 24',
        fill: 'none',
        'aria-hidden': true,
        focusable: 'false',
      }, children)
    }

    function SidebarPinIcon({ size }) {
      return h(PinGlyph, { size: typeof size === 'number' ? size : 18 })
    }

    function PinMenuIcon({ size }) {
      return h(PinGlyph, { size: typeof size === 'number' ? size : 16 })
    }

    function UnpinMenuIcon({ size }) {
      return h(PinGlyph, { size: typeof size === 'number' ? size : 16, filled: true })
    }

    function workspaceTitle(workspace) {
      const title = workspace.title.trim()
      if (title.length > 0) return title
      const parts = workspace.path.split(/[\\/]/).filter(Boolean)
      return parts[parts.length - 1] ?? workspace.path
    }

    function PinnedWorkspacesPanel({
      usePinnedState,
      useWorkspaces,
      openWorkspace,
      unpinWorkspace,
      t,
    }) {
      const state = usePinnedState(identity)
      const workspaceSnapshot = useWorkspaces(identity)
      const [busy, setBusy] = React.useState(null)
      const [error, setError] = React.useState(null)
      const [notice, setNotice] = React.useState(null)
      const headingRef = React.useRef(null)
      const busyRef = React.useRef(null)

      const pinnedWorkspaces = React.useMemo(() => {
        if (workspaceSnapshot.phase !== 'ready') return []
        const byId = new Map(workspaceSnapshot.items.map(workspace => [workspace.workspaceId, workspace]))
        return state.pinned.map(id => byId.get(id)).filter(Boolean)
      }, [state.pinned, workspaceSnapshot.phase, workspaceSnapshot.items])

      const open = async (workspaceId) => {
        if (busyRef.current !== null) return
        busyRef.current = { id: workspaceId, action: 'open' }
        setError(null)
        setNotice(null)
        setBusy(busyRef.current)
        try {
          await openWorkspace(workspaceId)
        } catch {
          setError(t('failure.open'))
        } finally {
          busyRef.current = null
          setBusy(null)
        }
      }

      const unpin = async (workspaceId) => {
        if (busyRef.current !== null) return
        const target = pinnedWorkspaces.find(workspace => workspace.workspaceId === workspaceId)
        const title = target === undefined ? '' : workspaceTitle(target)
        busyRef.current = { id: workspaceId, action: 'unpin' }
        setError(null)
        setNotice(null)
        setBusy(busyRef.current)
        try {
          await unpinWorkspace(workspaceId)
          setNotice(t('panel.unpinned', { name: title }))
        } catch {
          setError(t('failure.update'))
        } finally {
          busyRef.current = null
          setBusy(null)
        }
      }

      React.useEffect(() => {
        if (notice === null) return
        headingRef.current?.focus?.({ preventScroll: true })
      }, [notice])

      const loadFailed = workspaceSnapshot.state === 'error'
      const loading = workspaceSnapshot.phase !== 'ready' && !loadFailed
      const panelError = error ?? (loadFailed ? t('failure.load') : null)
      const count = pinnedWorkspaces.length

      return h('section', {
        className: 'dsh-workspace-pins-page',
        'aria-labelledby': 'dsh-workspace-pins-title',
        'aria-busy': busy !== null,
      },
        h('div', { className: 'dsh-workspace-pins-inner' },
          h('header', { className: 'dsh-workspace-pins-header' },
            h('div', { className: 'dsh-workspace-pins-titleBar' },
              h('h1', {
                ref: headingRef,
                id: 'dsh-workspace-pins-title',
                className: 'dsh-workspace-pins-title',
                tabIndex: -1,
              }, t('panel.title')),
              !loading && count > 0
                ? h('span', { className: 'dsh-workspace-pins-count' }, t('panel.count', { n: count }))
                : null,
            ),
            h('p', { className: 'dsh-workspace-pins-intro' }, t('panel.intro')),
          ),
          panelError !== null
            ? h('p', { className: 'dsh-workspace-pins-error', role: 'alert' }, panelError)
            : null,
          notice !== null
            ? h('p', { className: 'dsh-workspace-pins-notice', role: 'status' }, notice)
            : null,
          loading
            ? h('p', { className: 'dsh-workspace-pins-loading', role: 'status' }, t('panel.loading'))
            : count > 0
              ? h('ul', { className: 'dsh-workspace-pins-list', 'aria-label': t('panel.listAria') },
                pinnedWorkspaces.map((workspace) => {
                  const title = workspaceTitle(workspace)
                  const sessionCount = workspace.sessionIds.length
                  const sessionLabel = t(sessionCount === 1 ? 'panel.sessions.one' : 'panel.sessions.other', { n: sessionCount })
                  const rowBusy = busy !== null && busy.id === workspace.workspaceId
                  return h('li', {
                    key: workspace.workspaceId,
                    className: 'dsh-workspace-pins-row',
                    'aria-busy': rowBusy,
                  },
                    h('span', { className: 'dsh-workspace-pins-rowIcon', 'aria-hidden': true },
                      h(PinGlyph, { size: 16, filled: true }),
                    ),
                    h('div', { className: 'dsh-workspace-pins-rowText' },
                      h('p', { className: 'dsh-workspace-pins-rowTitle', title }, title),
                      h('p', { className: 'dsh-workspace-pins-rowPath', title: workspace.path }, workspace.path),
                      h('p', { className: 'dsh-workspace-pins-rowMeta' }, sessionLabel),
                    ),
                    h('div', { className: 'dsh-workspace-pins-actions' },
                      h('button', {
                        type: 'button',
                        className: 'dsh-workspace-pins-button dsh-workspace-pins-buttonSecondary',
                        'aria-label': t('panel.unpinAria', { name: title }),
                        'aria-disabled': busy !== null,
                        onClick: () => { void unpin(workspace.workspaceId) },
                      }, rowBusy && busy.action === 'unpin' ? t('panel.unpinning') : t('panel.unpin')),
                      h('button', {
                        type: 'button',
                        className: 'dsh-workspace-pins-button dsh-workspace-pins-buttonPrimary',
                        'aria-label': t('panel.openAria', { name: title }),
                        'aria-disabled': busy !== null,
                        onClick: () => { void open(workspace.workspaceId) },
                      }, rowBusy && busy.action === 'open' ? t('panel.opening') : t('panel.open')),
                    ),
                  )
                }),
              )
              : loadFailed
                ? null
                : h('div', { className: 'dsh-workspace-pins-empty' },
                  h('span', { className: 'dsh-workspace-pins-emptyIcon', 'aria-hidden': true },
                    h(PinGlyph, { size: 20 }),
                  ),
                  h('h2', { className: 'dsh-workspace-pins-emptyTitle' }, t('panel.emptyTitle')),
                  h('p', { className: 'dsh-workspace-pins-emptyBody' }, t('panel.emptyBody')),
                ),
        ),
      )
    }

    const identity = value => value

    function installStyles() {
      if (typeof document === 'undefined') return () => {}
      const style = document.createElement('style')
      style.dataset.dshPlugin = 'pinned-workspaces'
      style.textContent = STYLE
      document.head.appendChild(style)
      return () => { style.remove() }
    }

    /**
     * Own pin state, Host-order enforcement, persistence, and both user actions.
     * Every mutation and reconciliation call runs on one promise chain, so
     * optimistic pin changes and external drags cannot interleave.
     */
    function startController(ctx) {
      const { workspaces } = ctx
      const storage = browserStorage()
      const initialState = loadPersisted(storage)
      const store = createPinStore(initialState)
      let state = initialState
      let disposed = false
      let queue = Promise.resolve()

      const publish = (next) => {
        if (next === state) return
        state = next
        store.set(state)
      }

      const setState = (next) => {
        if (next === state) return true
        const saved = writePersisted(storage, next)
        publish(next)
        return saved
      }

      const enqueue = (task) => {
        const run = queue.then(task)
        queue = run.then(() => undefined, () => undefined)
        return run
      }

      const applyDesiredLocked = async () => {
        while (!disposed) {
          const snapshot = workspaces.list.getSnapshot()
          if (snapshot.phase !== 'ready') return
          const actual = snapshot.items.map(workspace => workspace.workspaceId)
          if (actual.length === 0) return
          const desired = desiredOrder(actual, state)
          const move = nextMove(actual, desired)
          if (move === null) return
          await workspaces.insertBefore(move.workspaceId, move.beforeWorkspaceId)
        }
      }

      const reconcileLocked = async () => {
        if (disposed) return
        const snapshot = workspaces.list.getSnapshot()
        if (snapshot.phase !== 'ready') return
        const hostIds = snapshot.items.map(workspace => workspace.workspaceId)
        const adopted = adoptHostState(hostIds, state)
        if (adopted !== state) setState(adopted)
        await applyDesiredLocked()
      }

      const reportBackgroundError = (error) => {
        if (!disposed) console.warn('pinned-workspaces: keeping pinned workspaces on top failed:', error)
      }

      const scheduleReconcile = () => {
        void enqueue(reconcileLocked).catch(reportBackgroundError)
      }

      const pinWorkspace = (workspaceId) => enqueue(async () => {
        if (disposed) throw new Error('Pinned workspaces plugin is unloading')
        const snapshot = workspaces.list.getSnapshot()
        if (snapshot.phase !== 'ready') throw new Error('Workspace list is not ready')
        const hostIds = snapshot.items.map(workspace => workspace.workspaceId)
        if (!hostIds.includes(workspaceId)) throw new Error('Workspace is no longer in the list')
        const beforeAdopt = state
        const adopted = adoptHostState(hostIds, state)
        if (adopted !== state && !setState(adopted)) {
          publish(beforeAdopt)
          throw new Error('Could not save pinned workspace state')
        }
        const previous = adopted
        if (!adopted.pinned.includes(workspaceId)) {
          const next = {
            version: 1,
            pinned: [workspaceId, ...adopted.pinned.filter(id => id !== workspaceId)],
            baseOrder: adopted.baseOrder.includes(workspaceId) ? adopted.baseOrder : [...adopted.baseOrder, workspaceId],
          }
          if (!setState(next)) {
            publish(previous)
            throw new Error('Could not save pinned workspace state')
          }
        }
        try {
          await applyDesiredLocked()
        } catch (error) {
          // A rejected registry move must not leave a workspace marked pinned
          // when the Host order never changed. Restore the pre-action state and
          // try to put any partially moved rows back before reporting failure.
          if (!disposed) {
            setState(previous)
            try { await applyDesiredLocked() } catch { /* report the original failure */ }
          }
          throw error
        }
      })

      const unpinWorkspace = (workspaceId) => enqueue(async () => {
        if (disposed) throw new Error('Pinned workspaces plugin is unloading')
        const snapshot = workspaces.list.getSnapshot()
        if (snapshot.phase !== 'ready') throw new Error('Workspace list is not ready')
        const hostIds = snapshot.items.map(workspace => workspace.workspaceId)
        const beforeAdopt = state
        const adopted = adoptHostState(hostIds, state)
        if (adopted !== state && !setState(adopted)) {
          publish(beforeAdopt)
          throw new Error('Could not save pinned workspace state')
        }
        const previous = adopted
        if (adopted.pinned.includes(workspaceId)) {
          if (!setState({
            version: 1,
            pinned: adopted.pinned.filter(id => id !== workspaceId),
            baseOrder: adopted.baseOrder,
          })) {
            publish(previous)
            throw new Error('Could not save pinned workspace state')
          }
        }
        try {
          await applyDesiredLocked()
        } catch (error) {
          if (!disposed) {
            setState(previous)
            try { await applyDesiredLocked() } catch { /* report the original failure */ }
          }
          throw error
        }
      })

      const unsubscribe = workspaces.list.subscribe(scheduleReconcile)
      const onStorage = (event) => {
        if (event.key !== null && event.key !== STORAGE_KEY) return
        const next = loadPersisted(storage)
        void enqueue(async () => {
          if (disposed) return
          state = next
          store.set(state)
          await reconcileLocked()
        }).catch(reportBackgroundError)
      }
      if (typeof window !== 'undefined') window.addEventListener('storage', onStorage)
      scheduleReconcile()

      return {
        store,
        pinWorkspace,
        unpinWorkspace,
        dispose() {
          disposed = true
          unsubscribe()
          if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage)
        },
      }
    }

    function registerWorkspaceMenu(ctx, controller) {
      const t = ctx.locale.bind(NS)
      ctx.effect(() => ctx.contextMenus.register({
        id: CONTEXT_MENU_ID,
        target: 'workspace',
        order: 20,
        observe: (target) => [
          controller.store,
          ctx.locale,
          ctx.workspaces.list,
          ctx.remoteAccess.source('workspace', target.workspaceId, 'workspace/insertBefore'),
        ],
        resolve: (target) => {
          const snapshot = ctx.workspaces.list.getSnapshot()
          if (snapshot.phase !== 'ready'
            || !snapshot.items.some(workspace => workspace.workspaceId === target.workspaceId)) return []
          if (!ctx.remoteAccess.source('workspace', target.workspaceId, 'workspace/insertBefore').getSnapshot()) return []
          const pinned = controller.store.getSnapshot().pinned.includes(target.workspaceId)
          return [{
            id: pinned ? 'unpin' : 'pin',
            label: t(pinned ? 'menu.unpin' : 'menu.pin'),
            icon: { key: pinned ? 'pinnedWorkspaces.unpin' : 'pinnedWorkspaces.pin' },
            run: () => pinned
              ? controller.unpinWorkspace(target.workspaceId)
              : controller.pinWorkspace(target.workspaceId),
            failureLabel: t('failure.update'),
          }]
        },
      }), 'pinned-workspaces: workspace actions menu')
    }

    const inject = ['slots', 'locale', 'contextMenus', 'workspaces', 'uiWorkspace', 'remoteAccess']

    function apply(ctx) {
      const t = ctx.locale.bind(NS)
      ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'pinned-workspaces: dictionaries')
      ctx.effect(() => installStyles(), 'pinned-workspaces: styles')

      let controller
      ctx.effect(() => {
        controller = startController(ctx)
        return () => { controller.dispose() }
      }, 'pinned-workspaces: controller')

      ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
        name: 'sidebar.panellist',
        id: PANEL_ID,
        order: 1,
        label: () => t('panel.label'),
        locale: NS,
      }, SidebarPinIcon))

      ctx.slots.inject('main', () => ctx.slots.register({
        name: 'main',
        key: PANEL_ID,
        locale: NS,
        inject: () => ({
          hooks: { pinnedState: controller.store },
          openWorkspace: workspaceId => ctx.uiWorkspace.openWorkspace(workspaceId),
          unpinWorkspace: workspaceId => controller.unpinWorkspace(workspaceId),
        }),
      }, PinnedWorkspacesPanel))

      ctx.slots.inject('contextMenu.icon', function* () {
        yield ctx.slots.register({ name: 'contextMenu.icon', key: 'pinnedWorkspaces.pin' }, PinMenuIcon)
        yield ctx.slots.register({ name: 'contextMenu.icon', key: 'pinnedWorkspaces.unpin' }, UnpinMenuIcon)
      })

      registerWorkspaceMenu(ctx, controller)
    }

    return {
      inject,
      apply,
      __test: {
        NS,
        PANEL_ID,
        STORAGE_KEY,
        CONTEXT_MENU_ID,
        en,
        zh,
        freshState,
        normalizePersisted,
        adoptHostState,
        desiredOrder,
        nextMove,
        loadPersisted,
        PinGlyph,
        SidebarPinIcon,
        PinMenuIcon,
        UnpinMenuIcon,
        PinnedWorkspacesPanel,
        startController,
        registerWorkspaceMenu,
      },
    }
  },
})
