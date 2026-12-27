window.__ModuleLoader__.load({
  id: 'dsh-plugin-system-switcher',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } = React

    const NS = 'systemSwitcher'
    const STORAGE_KEY = 'dsh-plugin-system-switcher:v1'
    const PREFS_KEY = 'dsh-plugin-system-switcher:prefs:v1'
    const WINDOWS_URL = 'https://vishal.taile57eb7.ts.net:3082/'
    const DEFAULT_SYSTEMS = Object.freeze([
      Object.freeze({ id: 'windows', name: 'Windows', url: WINDOWS_URL }),
    ])
    const MAX_NAME_LENGTH = 80
    const MAX_URL_LENGTH = 2048
    const REMOTE_WORKSPACE_KEY = 'dsh-plugin-system-switcher'
    const PREWARM_DELAY_MS = 1200
    const STYLE_ATTR = 'dsh-plugin-system-switcher'

    const EN = {
      'trigger.label': 'Switch DSH system',
      'menu.label': 'DSH systems',
      'local.name': 'Local',
      'local.subtitle': 'This device',
      'current.label': 'Current',
      'actions.edit': 'Edit {name}',
      'actions.reload': 'Reload {name}',
      'actions.unload': 'Unload {name}',
      'actions.retry': 'Retry',
      'actions.keepLoaded': 'Keep loaded in background',
      'actions.keepLoadedHint': 'Pre-warm and keep remote systems alive for instant switching',
      'status.idle': 'Idle',
      'status.loading': 'Loading…',
      'status.ready': 'Cached',
      'status.error': 'Offline',
      'status.switchTo': 'Switch to {name} ({status})',
      'form.editTitle': 'Edit {name}',
      'form.name': 'Name',
      'form.namePlaceholder': 'Windows workstation',
      'form.nameRequired': 'Enter a system name.',
      'form.nameTooLong': 'Keep the name to 80 characters or fewer.',
      'form.url': 'URL',
      'form.urlPlaceholder': 'https://host:port/',
      'form.urlHint': 'Use a full http:// or https:// address.',
      'form.urlRequired': 'Enter a URL.',
      'form.urlInvalid': 'Enter a valid URL starting with http:// or https://.',
      'form.urlCredentials': 'Use a URL without a username or password.',
      'form.save': 'Save changes',
      'form.cancel': 'Cancel',
      'status.saved': '{name} saved.',
      'storage.failed': "Couldn't save changes in this browser. They last until this page reloads.",
      'remote.back': 'Back to Local',
      'remote.loading': 'Connecting to {name}…',
      'remote.error': "Couldn't open {name}. Check that the system is reachable.",
      'remote.label': '{name} DSH system',
    }

    const C = {
      root: 'dshss-root',
      controls: 'dshss-controls',
      statusBtn: 'dshss-status-btn',
      statusIcon: 'dshss-status-icon',
      trigger: 'dshss-trigger',
      wordmark: 'dshss-wordmark',
      menu: 'dshss-menu',
      heading: 'dshss-heading',
      rows: 'dshss-rows',
      row: 'dshss-row',
      rowMain: 'dshss-row-main',
      check: 'dshss-check',
      dot: 'dshss-dot',
      dotReady: 'dshss-dot-ready',
      dotLoading: 'dshss-dot-loading',
      dotError: 'dshss-dot-error',
      dotIdle: 'dshss-dot-idle',
      rowText: 'dshss-row-text',
      rowNameLine: 'dshss-row-name-line',
      rowName: 'dshss-row-name',
      rowUrl: 'dshss-row-url',
      currentBadge: 'dshss-current-badge',
      stateBadge: 'dshss-state-badge',
      stateBadgeReady: 'dshss-state-badge-ready',
      stateBadgeLoading: 'dshss-state-badge-loading',
      stateBadgeError: 'dshss-state-badge-error',
      rowActions: 'dshss-row-actions',
      rowAction: 'dshss-row-action',
      footer: 'dshss-footer',
      prefRow: 'dshss-pref-row',
      prefLabel: 'dshss-pref-label',
      prefTitle: 'dshss-pref-title',
      prefHint: 'dshss-pref-hint',
      prefToggle: 'dshss-pref-toggle',
      notice: 'dshss-notice',
      noticeError: 'dshss-notice-error',
      noticeSuccess: 'dshss-notice-success',
      editor: 'dshss-editor',
      editorTitle: 'dshss-editor-title',
      editorForm: 'dshss-editor-form',
      field: 'dshss-field',
      fieldLabel: 'dshss-field-label',
      input: 'dshss-input',
      fieldHint: 'dshss-field-hint',
      fieldError: 'dshss-field-error',
      formActions: 'dshss-form-actions',
      formButtons: 'dshss-form-buttons',
      primary: 'dshss-primary',
      secondary: 'dshss-secondary',
      remoteLayer: 'dshss-remote-layer',
      remoteBar: 'dshss-remote-bar',
      remoteBarLeft: 'dshss-remote-bar-left',
      remoteBarRight: 'dshss-remote-bar-right',
      remoteBack: 'dshss-remote-back',
      remoteTitle: 'dshss-remote-title',
      remoteIconBtn: 'dshss-remote-icon-btn',
      remoteViewport: 'dshss-remote-viewport',
      remotePane: 'dshss-remote-pane',
      remoteHost: 'dshss-remote-host',
      remoteStatus: 'dshss-remote-status',
      remoteErrorDetail: 'dshss-remote-error-detail',
      remoteRetryBtn: 'dshss-remote-retry-btn',
    }

    const CSS_TEXT = `
.dshss-root {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex: 1 1 auto;
  gap: 8px;
  width: 100%;
  min-width: 0;
  max-width: 100%;
  height: 24px;
  color: inherit;
  font-family: inherit;
  vertical-align: middle;
}
[data-dshss-brand-identity] {
  flex: 1 1 auto;
  min-width: 0;
}
[data-dshss-brand-identity] > :has(> [data-slot='sidebar.brand.name']) {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  align-items: center;
}
.dshss-wordmark {
  display: inline-flex;
  align-items: center;
  flex: 0 1 156px;
  width: 156px;
  max-width: 100%;
  min-width: 0;
  height: 24px;
  overflow: hidden;
}
.dshss-wordmark > svg {
  display: block;
  flex: none;
  width: 100%;
  height: 24px;
}
.dshss-controls {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 2px;
}
.dshss-status-btn,
.dshss-status-icon {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 24px;
  padding: 0;
  margin: 0;
  border: none;
  border-radius: var(--dsw-radius-sm, 6px);
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  -webkit-app-region: no-drag;
}
.dshss-status-btn {
  cursor: pointer;
}
.dshss-trigger {
  position: relative;
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  padding: 0;
  margin: 0;
  border: none;
  border-radius: var(--dsw-radius-sm, 6px);
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
  -webkit-app-region: no-drag;
}
.dshss-trigger > svg {
  display: block;
  width: 18px;
  height: 18px;
  transition: transform 140ms ease-out;
}
.dshss-trigger[aria-expanded='true'] {
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-layer-2);
}
.dshss-trigger[aria-expanded='true'] > svg {
  transform: rotate(180deg);
}
@media (hover: hover) {
  .dshss-trigger:hover,
  .dshss-status-btn:hover {
    color: var(--dsw-alias-label-primary);
    background: var(--dsw-alias-bg-layer-2);
  }
}
.dshss-trigger:active,
.dshss-status-btn:active {
  background: var(--dsw-alias-bg-layer-1);
}
.dshss-trigger:focus-visible,
.dshss-status-btn:focus-visible,
.dshss-row-main:focus-visible,
.dshss-row-action:focus-visible,
.dshss-primary:focus-visible,
.dshss-secondary:focus-visible,
.dshss-remote-back:focus-visible,
.dshss-remote-icon-btn:focus-visible,
.dshss-remote-retry-btn:focus-visible,
.dshss-pref-toggle:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary);
  outline-offset: -2px;
}
[data-dshss-host-trigger]:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary);
  outline-offset: 2px;
}
.dshss-trigger:disabled,
.dshss-status-btn:disabled,
.dshss-row-main:disabled,
.dshss-row-action:disabled,
.dshss-primary:disabled,
.dshss-secondary:disabled,
.dshss-remote-icon-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.dshss-dot {
  flex: none;
  display: inline-block;
  width: 7px;
  height: 7px;
  border-radius: 999px;
  background: var(--dsw-alias-label-secondary);
}
.dshss-dot-ready {
  background: var(--dsw-alias-state-success-primary);
}
.dshss-dot-loading {
  background: var(--dsw-alias-brand-primary);
  animation: dshss-pulse 1.2s ease-in-out infinite;
}
.dshss-dot-error {
  background: var(--dsw-alias-state-error-primary);
}
.dshss-dot-idle {
  background: color-mix(in srgb, var(--dsw-alias-label-secondary) 55%, transparent);
}
@keyframes dshss-pulse {
  0%, 100% { opacity: 1; transform: scale(1); }
  50% { opacity: 0.4; transform: scale(0.85); }
}
.dshss-menu {
  position: fixed;
  z-index: 1300;
  box-sizing: border-box;
  width: 360px;
  max-width: 100vw;
  max-height: calc(100dvh - 24px);
  overflow-y: auto;
  padding: 6px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: var(--dsw-radius-lg, 14px);
  background: var(--dsw-alias-bg-overlay);
  box-shadow: var(--dsw-elevation-prominent, 0 12px 32px color-mix(in srgb, var(--dsw-alias-label-primary) 18%, transparent));
  color: var(--dsw-alias-label-primary);
  font-family: inherit;
  font-size: 13px;
  line-height: 18px;
  animation: dshss-menu-in 140ms ease-out;
}
@keyframes dshss-menu-in {
  from { opacity: 0; transform: translateY(-4px); }
  to { opacity: 1; transform: translateY(0); }
}
.dshss-heading {
  padding: 6px 8px 7px;
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  font-weight: 600;
  line-height: 16px;
}
.dshss-rows {
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.dshss-row {
  display: flex;
  align-items: center;
  min-width: 0;
  border-radius: var(--dsw-radius-md, 8px);
}
.dshss-row-main {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 44px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border: none;
  border-radius: var(--dsw-radius-md, 8px);
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.dshss-check {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  color: var(--dsw-alias-brand-primary);
}
.dshss-check > svg {
  display: block;
  width: 16px;
  height: 16px;
}
.dshss-row-text {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.dshss-row-name-line {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.dshss-row-name {
  min-width: 0;
  overflow: hidden;
  color: var(--dsw-alias-label-primary);
  font-size: 13px;
  font-weight: 500;
  line-height: 18px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dshss-current-badge {
  flex: none;
  padding: 0 6px;
  border: 1px solid currentColor;
  border-radius: 999px;
  color: var(--dsw-alias-brand-primary);
  font-size: 10.5px;
  font-weight: 500;
  line-height: 16px;
  white-space: nowrap;
}
.dshss-state-badge {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 0 6px;
  border-radius: 999px;
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-secondary);
  font-size: 10.5px;
  font-weight: 500;
  line-height: 16px;
  white-space: nowrap;
}
.dshss-state-badge-ready {
  color: var(--dsw-alias-state-success-primary);
  background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 12%, transparent);
}
.dshss-state-badge-loading {
  color: var(--dsw-alias-brand-primary);
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, transparent);
}
.dshss-state-badge-error {
  color: var(--dsw-alias-state-error-primary);
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 12%, transparent);
}
.dshss-row-url {
  overflow-wrap: anywhere;
  color: var(--dsw-alias-label-secondary);
  font-size: 11px;
  line-height: 15px;
}
.dshss-row-actions {
  flex: none;
  display: flex;
  align-items: center;
  gap: 1px;
  padding-right: 2px;
}
.dshss-row-action {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: none;
  border-radius: var(--dsw-radius-sm, 6px);
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
  text-decoration: none;
}
.dshss-row-action > svg {
  display: block;
  width: 15px;
  height: 15px;
}
@media (hover: hover) {
  .dshss-row-main:hover,
  .dshss-row-action:hover,
  .dshss-secondary:hover,
  .dshss-remote-back:hover,
  .dshss-remote-icon-btn:hover {
    background: var(--dsw-alias-bg-layer-2);
  }
  .dshss-row:hover .dshss-row-action,
  .dshss-row-action:hover,
  .dshss-remote-back:hover,
  .dshss-remote-icon-btn:hover {
    color: var(--dsw-alias-label-primary);
  }
  .dshss-primary:hover,
  .dshss-remote-retry-btn:hover {
    filter: brightness(1.08);
  }
}
.dshss-row-main:active,
.dshss-row-action:active,
.dshss-secondary:active,
.dshss-remote-back:active,
.dshss-remote-icon-btn:active {
  background: var(--dsw-alias-bg-layer-1);
}
.dshss-footer {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-top: 4px;
  padding-top: 6px;
  border-top: 1px solid var(--dsw-alias-border-l1);
}
.dshss-pref-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 4px 8px;
}
.dshss-pref-label {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}
.dshss-pref-title {
  color: var(--dsw-alias-label-primary);
  font-size: 12px;
  font-weight: 500;
  line-height: 16px;
}
.dshss-pref-hint {
  color: var(--dsw-alias-label-secondary);
  font-size: 11px;
  line-height: 14px;
}
.dshss-pref-toggle {
  position: relative;
  flex: none;
  width: 32px;
  height: 18px;
  padding: 0;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 999px;
  background: var(--dsw-alias-bg-layer-2);
  cursor: pointer;
  transition: background 140ms ease, border-color 140ms ease;
}
.dshss-pref-toggle::after {
  content: '';
  position: absolute;
  top: 2px;
  left: 2px;
  width: 12px;
  height: 12px;
  border-radius: 999px;
  background: var(--dsw-alias-label-secondary);
  transition: transform 140ms ease, background 140ms ease;
}
.dshss-pref-toggle[aria-checked='true'] {
  background: var(--dsw-alias-brand-primary);
  border-color: var(--dsw-alias-brand-primary);
}
.dshss-pref-toggle[aria-checked='true']::after {
  transform: translateX(14px);
  background: var(--dsw-alias-label-primary-inverted);
}
.dshss-notice {
  margin: 2px 0;
  padding: 5px 8px;
  border-radius: var(--dsw-radius-sm, 6px);
  font-size: 12px;
  line-height: 16px;
}
.dshss-notice-success {
  color: var(--dsw-alias-state-success-primary);
}
.dshss-notice-error {
  color: var(--dsw-alias-state-error-primary);
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, transparent);
}
.dshss-editor {
  padding: 2px 2px 0;
}
.dshss-editor-title {
  margin: 0;
  padding: 4px 6px 8px;
  color: var(--dsw-alias-label-primary);
  font-size: 13px;
  font-weight: 600;
  line-height: 18px;
}
.dshss-editor-form {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.dshss-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 0 4px;
}
.dshss-field-label {
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  font-weight: 500;
  line-height: 16px;
}
.dshss-input {
  box-sizing: border-box;
  width: 100%;
  min-height: 34px;
  padding: 6px 8px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-sm, 6px);
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 13px;
  line-height: 20px;
}
.dshss-input::placeholder {
  color: var(--dsw-alias-label-secondary);
  opacity: 0.8;
}
.dshss-input:focus {
  border-color: var(--dsw-alias-brand-primary);
  outline: 2px solid var(--dsw-alias-brand-primary);
  outline-offset: 1px;
}
.dshss-input[aria-invalid='true'] {
  border-color: var(--dsw-alias-state-error-primary);
}
.dshss-field-hint,
.dshss-field-error {
  font-size: 11.5px;
  line-height: 15px;
}
.dshss-field-hint {
  color: var(--dsw-alias-label-secondary);
}
.dshss-field-error {
  color: var(--dsw-alias-state-error-primary);
}
.dshss-form-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 2px 4px 0;
}
.dshss-form-buttons {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-left: auto;
}
.dshss-primary,
.dshss-secondary,
.dshss-remote-retry-btn {
  min-height: 32px;
  padding: 0 10px;
  border-radius: var(--dsw-radius-sm, 6px);
  font: inherit;
  font-size: 12px;
  font-weight: 500;
  line-height: 18px;
  cursor: pointer;
}
.dshss-primary,
.dshss-remote-retry-btn {
  border: 1px solid var(--dsw-alias-brand-primary);
  background: var(--dsw-alias-brand-primary);
  color: var(--dsw-alias-label-primary-inverted);
}
.dshss-secondary {
  border: 1px solid var(--dsw-alias-border-l2);
  background: transparent;
  color: var(--dsw-alias-label-primary);
}

/* Kept-alive full-viewport remote layer (stays mounted for instant switching) */
.dshss-remote-layer {
  position: fixed;
  inset: 0;
  z-index: 1200;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  width: 100vw;
  height: 100vh;
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  font-family: inherit;
}
.dshss-remote-layer[data-visible='false'] {
  z-index: -1;
  visibility: hidden;
  opacity: 0;
  pointer-events: none;
}
.dshss-remote-bar {
  flex: none;
  box-sizing: border-box;
  height: 38px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 0 12px;
  border-bottom: 0.5px solid var(--dsw-alias-border-l1);
  background: var(--dsw-specific-sidebar-fill);
  -webkit-app-region: drag;
}
.dshss-remote-bar[data-dshss-remote-platform='darwin'] {
  padding-left: 82px;
}
html[data-fullscreen] .dshss-remote-bar[data-dshss-remote-platform='darwin'] {
  padding-left: 12px;
}
.dshss-remote-bar-left,
.dshss-remote-bar-right {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  -webkit-app-region: no-drag;
}
.dshss-remote-back {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 26px;
  padding: 0 8px;
  border: 0.5px solid var(--dsw-alias-border-l1);
  border-radius: var(--dsw-radius-sm, 6px);
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 12px;
  font-weight: 500;
  line-height: 16px;
  cursor: pointer;
}
.dshss-remote-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  overflow: hidden;
  color: var(--dsw-alias-label-primary);
  font-size: 12.5px;
  font-weight: 600;
  line-height: 16px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dshss-remote-icon-btn {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  padding: 0;
  border: none;
  border-radius: var(--dsw-radius-sm, 6px);
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
}
.dshss-remote-icon-btn > svg {
  display: block;
  width: 14px;
  height: 14px;
}
.dshss-remote-viewport {
  position: relative;
  flex: 1 1 auto;
  min-height: 0;
  background: var(--dsw-alias-bg-base);
}
.dshss-remote-pane {
  position: absolute;
  inset: 0;
}
.dshss-remote-pane[data-active='false'] {
  visibility: hidden;
  pointer-events: none;
  z-index: -1;
}
.dshss-remote-host {
  position: absolute;
  inset: 0;
}
.dshss-remote-host > webview {
  display: flex;
  width: 100%;
  height: 100%;
  border: 0;
}
.dshss-remote-status {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 24px;
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-secondary);
  font-size: 13px;
  line-height: 18px;
  text-align: center;
}
.dshss-remote-error-detail {
  max-width: 560px;
  overflow-wrap: anywhere;
  font-size: 11.5px;
  line-height: 16px;
  opacity: 0.8;
}
@media (prefers-reduced-motion: reduce) {
  .dshss-menu {
    animation: none;
  }
  .dshss-trigger > svg,
  .dshss-pref-toggle,
  .dshss-pref-toggle::after {
    transition: none;
  }
  .dshss-dot-loading {
    animation: none;
  }
}
`

    const WORDMARK_SVG = "<svg\n  viewBox=\"26 0 156 24\"\n  width=\"156\"\n  height=\"24\"\n  focusable=\"false\"\n      fill=\"none\"\n      aria-hidden=\"true\"\n    >\n      <path d=\"M68.416 18.2447H67.0501V16.1272H68.416C69.2619 16.1272 70.1166 15.9163 70.6671 15.3304C71.2181 14.7444 71.426 13.8455 71.426 12.9471C71.426 12.0487 71.2268 11.1498 70.6671 10.5643C70.1083 9.97831 69.2619 9.76744 68.416 9.76744C67.5701 9.76744 66.7154 9.97831 66.1639 10.5643C65.6129 11.1503 65.4049 12.0487 65.4049 12.9471V21.6435H63.009V7.6582H65.4049V8.54883H65.8442C65.8918 8.49393 65.9394 8.44728 65.9875 8.40064C66.5871 7.85353 67.5049 7.6582 68.4072 7.6582C69.8212 7.6582 71.2341 8.00998 72.1607 8.98662C73.0868 9.96325 73.4143 11.4632 73.4143 12.9558C73.4143 14.4485 73.0785 15.9406 72.1607 16.925C71.2424 17.9094 69.8212 18.2457 68.416 18.2457V18.2447Z\" fill=\"currentColor\"/>\n      <path d=\"M31.9551 8.03497H33.3204V10.1525H31.9551C31.1087 10.1525 30.2545 10.3633 29.7035 10.9493C29.1525 11.5353 28.945 12.4342 28.945 13.3326C28.945 14.231 29.1447 15.1294 29.7035 15.7154C30.2623 16.3014 31.1087 16.5122 31.9551 16.5122C32.8015 16.5122 33.6562 16.3014 34.2072 15.7154C34.7582 15.1294 34.9657 14.231 34.9657 13.3326V4.62842H37.3611V18.6219H34.9657V17.7313H34.5264C34.4783 17.7857 34.4307 17.8329 34.3826 17.8795C33.7835 18.4261 32.8652 18.6219 31.9629 18.6219C30.5494 18.6219 29.136 18.2707 28.2099 17.294C27.2838 16.3174 26.9563 14.817 26.9563 13.3248C26.9563 11.8327 27.2916 10.34 28.2099 9.35561C29.136 8.37898 30.5494 8.03497 31.9551 8.03497Z\" fill=\"currentColor\"/>\n      <path d=\"M49.3786 13.1431V13.9948H42.9984V12.2996H47.2305C47.1348 11.6825 46.9113 11.1043 46.5119 10.682C45.9371 10.0727 45.0503 9.85409 44.1723 9.85409C43.2943 9.85409 42.4076 10.0727 41.8328 10.682C41.258 11.2913 41.05 12.2213 41.05 13.1435C41.05 14.0658 41.2575 15.003 41.8328 15.6046C42.4076 16.2061 43.2939 16.433 44.1723 16.433C45.0508 16.433 45.9371 16.2143 46.5119 15.6046C46.5916 15.5186 46.6635 15.4248 46.7354 15.331H49.0992C48.8918 16.0657 48.5643 16.7299 48.0691 17.2454C47.111 18.2531 45.6339 18.6205 44.1723 18.6205C42.7108 18.6205 41.2337 18.2609 40.2755 17.2454C39.3174 16.2299 38.9661 14.6828 38.9661 13.1435C38.9661 11.6043 39.3096 10.0494 40.2755 9.04168C41.242 8.03396 42.7108 7.66663 44.1723 7.66663C45.6339 7.66663 47.111 8.02618 48.0691 9.04168C49.0351 10.0572 49.3786 11.6043 49.3786 13.1435V13.1431Z\" fill=\"currentColor\"/>\n      <path d=\"M61.4045 13.1431V13.9948H55.0243V12.2996H59.2564C59.1602 11.6825 58.9372 11.1043 58.5378 10.682C57.963 10.0727 57.0762 9.85409 56.1982 9.85409C55.3202 9.85409 54.4335 10.0727 53.8587 10.682C53.2839 11.2913 53.0759 12.2213 53.0759 13.1435C53.0759 14.0658 53.2834 15.003 53.8587 15.6046C54.4335 16.2061 55.3202 16.433 56.1982 16.433C57.0762 16.433 57.963 16.2143 58.5378 15.6046C58.6179 15.5186 58.6894 15.4248 58.7608 15.331H61.1251C60.9171 16.0657 60.5897 16.7299 60.0945 17.2454C59.1364 18.2531 57.6593 18.6205 56.1982 18.6205C54.7372 18.6205 53.2596 18.2609 52.3014 17.2454C51.3432 16.2299 50.9919 14.6828 50.9919 13.1435C50.9919 11.6043 51.3355 10.0494 52.3014 9.04168C53.2678 8.03396 54.7367 7.66663 56.1982 7.66663C57.6598 7.66663 59.1364 8.02618 60.0945 9.04168C61.061 10.0572 61.4045 11.6043 61.4045 13.1435V13.1431Z\" fill=\"currentColor\"/>\n      <path d=\"M80.242 18.6214C81.7035 18.6214 83.1801 18.4105 84.1383 17.809C85.0965 17.2075 85.4482 16.2931 85.4482 15.3869C85.4482 14.4807 85.1042 13.5585 84.1383 12.9647C83.1801 12.371 81.703 12.1518 80.242 12.1518C79.6186 12.1518 79.0438 12.0658 78.6366 11.8394C78.2294 11.6047 78.0778 11.2534 78.0778 10.9017C78.0778 10.5499 78.2216 10.1908 78.6366 9.9639C79.0438 9.72921 79.6749 9.65147 80.2973 9.65147C80.9198 9.65147 81.5509 9.73747 81.9591 9.9639C82.3663 10.1986 82.5179 10.5499 82.5179 10.9017H84.9531C84.9531 9.99499 84.6421 9.07327 83.7719 8.47951C82.9017 7.88576 81.5679 7.66663 80.2424 7.66663C78.9169 7.66663 77.5837 7.8775 76.713 8.47951C75.8427 9.08104 75.5308 9.99499 75.5308 10.9017C75.5308 11.8083 75.8423 12.73 76.713 13.3238C77.5832 13.9176 78.9165 14.1367 80.2424 14.1367C80.929 14.1367 81.688 14.2227 82.1428 14.4491C82.5985 14.676 82.7579 15.0351 82.7579 15.3869C82.7579 15.7387 82.5985 16.0977 82.1428 16.3246C81.688 16.5511 80.9931 16.6371 80.3066 16.6371C79.62 16.6371 78.9169 16.5511 78.4694 16.3246C78.0224 16.0982 77.8543 15.7387 77.8543 15.3869H75.0435C75.0435 16.2935 75.3865 17.2153 76.3534 17.809C77.3194 18.4028 78.7809 18.6214 80.2424 18.6214H80.242Z\" fill=\"currentColor\"/>\n      <path d=\"M97.4733 13.1431V13.9948H91.0932V12.2996H95.3252C95.23 11.6825 95.006 11.1043 94.6071 10.682C94.0313 10.0727 93.1456 9.85409 92.2666 9.85409C91.3876 9.85409 90.5018 10.0727 89.927 10.682C89.3522 11.2913 89.1452 12.2213 89.1452 13.1435C89.1452 14.0658 89.3522 15.003 89.927 15.6046C90.5018 16.2061 91.3886 16.433 92.2666 16.433C93.1446 16.433 94.0313 16.2143 94.6071 15.6046C94.6863 15.5186 94.7587 15.4248 94.8301 15.331H97.1935C96.9855 16.0657 96.6585 16.7299 96.1639 17.2454C95.2057 18.2531 93.7281 18.6205 92.2666 18.6205C90.805 18.6205 89.3284 18.2609 88.3703 17.2454C87.4121 16.2299 87.0613 14.6828 87.0613 13.1435C87.0613 11.6043 87.4043 10.0494 88.3703 9.04168C89.3367 8.03396 90.806 7.66663 92.2666 7.66663C93.7272 7.66663 95.2057 8.02618 96.1639 9.04168C97.1298 10.0572 97.4729 11.6043 97.4729 13.1435L97.4733 13.1431Z\" fill=\"currentColor\"/>\n      <path d=\"M109.499 13.1431V13.9948H103.119V12.2996H107.351C107.256 11.6825 107.032 11.1043 106.632 10.682C106.057 10.0727 105.172 9.85409 104.293 9.85409C103.414 9.85409 102.528 10.0727 101.953 10.682C101.378 11.2913 101.17 12.2213 101.17 13.1435C101.17 14.0658 101.378 15.003 101.953 15.6046C102.528 16.2061 103.415 16.433 104.293 16.433C105.171 16.433 106.057 16.2143 106.632 15.6046C106.712 15.5186 106.784 15.4248 106.856 15.331H109.22C109.012 16.0657 108.685 16.7299 108.19 17.2454C107.231 18.2531 105.754 18.6205 104.293 18.6205C102.831 18.6205 101.355 18.2609 100.396 17.2454C99.4382 16.2299 99.0864 14.6828 99.0864 13.1435C99.0864 11.6043 99.4295 10.0494 100.396 9.04168C101.362 8.03396 102.832 7.66663 104.293 7.66663C105.754 7.66663 107.231 8.02618 108.19 9.04168C109.156 10.0572 109.499 11.6043 109.499 13.1435V13.1431Z\" fill=\"currentColor\"/>\n      <path d=\"M113.5 4.62817H111.104V18.6217H113.5V4.62817Z\" fill=\"currentColor\"/>\n      <path d=\"M117.589 12.8154L121.517 18.6208H118.554L114.625 12.8154L118.554 8.15088H121.517L117.589 12.8154Z\" fill=\"currentColor\"/>\n      \n      <rect x=\"129.348\" y=\"5.5\" width=\"52\" height=\"14\" rx=\"2\" fill=\"currentColor\"/>\n      \n        <path d=\"M132.848 8.93205H134.08V16.137H132.848V8.93205ZM136.5 8.93205H137.732V16.137H136.5V8.93205ZM133.365 13.024V11.99H137.193V13.024H133.365Z\" fill=\"var(--dsw-alias-label-primary-inverted)\"/>\n        <path d=\"M140.397 14.432L140.672 13.453H143.202L143.532 14.432H140.397ZM140.287 16.137H139.055L141.277 8.93205H142.201L142.146 9.74605L140.947 13.915H140.969L140.287 16.137ZM145.039 16.137H143.741L143.07 13.948L143.081 13.937L141.871 9.74605L141.926 8.93205H142.817L145.039 16.137Z\" fill=\"var(--dsw-alias-label-primary-inverted)\"/>\n        <path d=\"M146.846 8.93205H149.068C149.852 8.93205 150.443 9.11538 150.839 9.48205C151.235 9.84138 151.433 10.3327 151.433 10.956C151.433 11.22 151.396 11.4657 151.323 11.693C151.249 11.9204 151.125 12.1257 150.949 12.309C150.773 12.4924 150.531 12.65 150.223 12.782C149.922 12.9067 149.541 13.0057 149.079 13.079V13.321H146.846V12.639L148.023 12.485C148.631 12.4044 149.09 12.298 149.398 12.166C149.706 12.034 149.915 11.8764 150.025 11.693C150.135 11.5024 150.19 11.2934 150.19 11.066C150.19 10.6994 150.083 10.417 149.871 10.219C149.658 10.021 149.324 9.92205 148.87 9.92205H146.846V8.93205ZM146.395 8.93205H147.627V16.137H146.395V8.93205ZM151.917 16.093V16.137H150.366L149.024 14.322C148.87 14.1094 148.73 13.9407 148.606 13.816C148.481 13.684 148.345 13.5887 148.199 13.53C148.052 13.464 147.872 13.42 147.66 13.398C147.447 13.3687 147.176 13.3504 146.846 13.343V13.145H149.079C149.233 13.211 149.368 13.2844 149.486 13.365C149.61 13.4457 149.735 13.5447 149.86 13.662C149.992 13.7794 150.138 13.937 150.3 14.135L151.917 16.093Z\" fill=\"var(--dsw-alias-label-primary-inverted)\"/>\n        <path d=\"M153.58 9.57005L153.591 8.93205H154.46L157.584 15.51V16.137H156.704L153.58 9.57005ZM158.024 16.137H156.968L156.88 8.93205H158.024V16.137ZM154.24 16.137H153.096V8.93205H154.152L154.24 16.137Z\" fill=\"var(--dsw-alias-label-primary-inverted)\"/>\n        <path d=\"M159.963 8.93205H161.206V16.137H159.963V8.93205ZM160.095 9.96605V8.93205H164.858V9.96605H160.095ZM160.095 16.137V15.103H164.902V16.137H160.095ZM160.095 13.013V11.99H164.374V13.013H160.095Z\" fill=\"var(--dsw-alias-label-primary-inverted)\"/>\n        <path d=\"M169.052 15.257C169.543 15.257 169.895 15.1654 170.108 14.982C170.328 14.7987 170.438 14.5457 170.438 14.223C170.438 14.047 170.405 13.8967 170.339 13.772C170.273 13.6474 170.152 13.5337 169.976 13.431C169.807 13.321 169.558 13.2147 169.228 13.112L168.491 12.881C167.846 12.6757 167.38 12.4044 167.094 12.067C166.808 11.7297 166.665 11.3007 166.665 10.78C166.665 10.428 166.76 10.1017 166.951 9.80105C167.142 9.50038 167.428 9.25838 167.809 9.07505C168.19 8.89172 168.663 8.80005 169.228 8.80005C169.631 8.80005 169.998 8.82938 170.328 8.88805C170.665 8.93938 171.039 9.01638 171.45 9.11905L171.274 10.175C170.834 10.0504 170.442 9.96238 170.097 9.91105C169.76 9.85238 169.463 9.82305 169.206 9.82305C168.737 9.82305 168.403 9.90738 168.205 10.076C168.007 10.2374 167.908 10.439 167.908 10.681C167.908 10.857 167.941 11.0147 168.007 11.154C168.073 11.286 168.19 11.407 168.359 11.517C168.535 11.627 168.784 11.7334 169.107 11.836L169.866 12.078C170.526 12.276 170.995 12.5327 171.274 12.848C171.553 13.156 171.692 13.585 171.692 14.135C171.692 14.5604 171.589 14.9344 171.384 15.257C171.179 15.5797 170.878 15.8327 170.482 16.016C170.093 16.1994 169.609 16.291 169.03 16.291C168.627 16.291 168.212 16.247 167.787 16.159C167.362 16.071 166.9 15.9427 166.401 15.774L166.665 14.718C167.156 14.894 167.6 15.0297 167.996 15.125C168.399 15.213 168.751 15.257 169.052 15.257Z\" fill=\"var(--dsw-alias-label-primary-inverted)\"/>\n        <path d=\"M175.809 15.257C176.3 15.257 176.652 15.1654 176.865 14.982C177.085 14.7987 177.195 14.5457 177.195 14.223C177.195 14.047 177.162 13.8967 177.096 13.772C177.03 13.6474 176.909 13.5337 176.733 13.431C176.564 13.321 176.315 13.2147 175.985 13.112L175.248 12.881C174.603 12.6757 174.137 12.4044 173.851 12.067C173.565 11.7297 173.422 11.3007 173.422 10.78C173.422 10.428 173.517 10.1017 173.708 9.80105C173.899 9.50038 174.185 9.25838 174.566 9.07505C174.947 8.89172 175.42 8.80005 175.985 8.80005C176.388 8.80005 176.755 8.82938 177.085 8.88805C177.422 8.93938 177.796 9.01638 178.207 9.11905L178.031 10.175C177.591 10.0504 177.199 9.96238 176.854 9.91105C176.517 9.85238 176.22 9.82305 175.963 9.82305C175.494 9.82305 175.16 9.90738 174.962 10.076C174.764 10.2374 174.665 10.439 174.665 10.681C174.665 10.857 174.698 11.0147 174.764 11.154C174.83 11.286 174.947 11.407 175.116 11.517C175.292 11.627 175.541 11.7334 175.864 11.836L176.623 12.078C177.283 12.276 177.752 12.5327 178.031 12.848C178.31 13.156 178.449 13.585 178.449 14.135C178.449 14.5604 178.346 14.9344 178.141 15.257C177.936 15.5797 177.635 15.8327 177.239 16.016C176.85 16.1994 176.366 16.291 175.787 16.291C175.384 16.291 174.969 16.247 174.544 16.159C174.119 16.071 173.657 15.9427 173.158 15.774L173.422 14.718C173.913 14.894 174.357 15.0297 174.753 15.125C175.156 15.213 175.508 15.257 175.809 15.257Z\" fill=\"var(--dsw-alias-label-primary-inverted)\"/>\n      \n    </svg>"

    let styleConsumers = 0
    let styleElement = null

    function usePluginStyles() {
      useLayoutEffect(() => {
        if (typeof document === 'undefined' || !document.head) return undefined
        styleConsumers += 1
        if (styleElement === null) {
          const existing = document.head.querySelector(`style[data-plugin="${STYLE_ATTR}"]`)
          if (existing !== null) {
            styleElement = existing
          } else {
            styleElement = document.createElement('style')
            styleElement.setAttribute('data-plugin', STYLE_ATTR)
            styleElement.textContent = CSS_TEXT
            document.head.appendChild(styleElement)
          }
        }
        return () => {
          styleConsumers = Math.max(0, styleConsumers - 1)
          if (styleConsumers === 0 && styleElement !== null) {
            styleElement.remove()
            styleElement = null
          }
        }
      }, [])
    }

    function makeId() {
      const c = globalThis.crypto
      if (c !== undefined && typeof c.randomUUID === 'function') return 'system-' + c.randomUUID()
      return 'system-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10)
    }

    function safeStoredId(value, taken) {
      const raw = typeof value === 'string' ? value.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64) : ''
      let id = raw !== '' && raw !== 'local' ? raw : makeId()
      while (taken.has(id)) id = makeId()
      return id
    }

    function parseSystemUrl(raw) {
      const text = typeof raw === 'string' ? raw.trim() : ''
      if (text === '') return { ok: false, code: 'required', url: '' }
      let parsed
      try {
        parsed = new URL(text)
      } catch {
        return { ok: false, code: 'invalid', url: text }
      }
      if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || parsed.hostname === '') {
        return { ok: false, code: 'invalid', url: text }
      }
      if (parsed.username !== '' || parsed.password !== '') {
        return { ok: false, code: 'credentials', url: text }
      }
      return { ok: true, url: parsed.href }
    }

    function isCurrentSystem(url) {
      try {
        const target = new URL(url)
        const here = new URL(window.location.href)
        const path = value => value.replace(/\/+$/, '') || '/'
        return target.protocol === here.protocol
          && target.host === here.host
          && path(target.pathname) === path(here.pathname)
      } catch {
        return false
      }
    }

    function cloneDefaults() {
      return DEFAULT_SYSTEMS.map(system => ({ ...system }))
    }

    function sanitizeSystems(list) {
      if (!Array.isArray(list)) return cloneDefaults()
      const out = []
      const ids = new Set()
      for (const candidate of list) {
        if (candidate === null || typeof candidate !== 'object') continue
        const name = typeof candidate.name === 'string' ? candidate.name.trim().slice(0, MAX_NAME_LENGTH) : ''
        if (name === '') continue
        const parsed = parseSystemUrl(candidate.url)
        if (!parsed.ok) continue
        const id = safeStoredId(candidate.id, ids)
        ids.add(id)
        out.push({ id, name, url: parsed.url })
      }
      return out
    }

    function loadSystems() {
      let raw = null
      try {
        raw = window.localStorage.getItem(STORAGE_KEY)
      } catch {
        return cloneDefaults()
      }
      if (raw === null) return cloneDefaults()
      try {
        const value = JSON.parse(raw)
        if (value === null || typeof value !== 'object' || value.version !== 1 || !Array.isArray(value.systems)) {
          return cloneDefaults()
        }
        return sanitizeSystems(value.systems)
      } catch {
        return cloneDefaults()
      }
    }

    function persistSystems(systems) {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, systems }))
        return true
      } catch {
        return false
      }
    }

    function loadPrefs() {
      try {
        const raw = window.localStorage.getItem(PREFS_KEY)
        if (raw === null) return { keepLoaded: true }
        const parsed = JSON.parse(raw)
        if (parsed !== null && typeof parsed === 'object' && parsed.version === 1 && typeof parsed.keepLoaded === 'boolean') {
          return { keepLoaded: parsed.keepLoaded }
        }
        return { keepLoaded: true }
      } catch {
        return { keepLoaded: true }
      }
    }

    function persistPrefs(prefs) {
      try {
        window.localStorage.setItem(PREFS_KEY, JSON.stringify({ version: 1, keepLoaded: Boolean(prefs.keepLoaded) }))
        return true
      } catch {
        return false
      }
    }

    function hasDesktopBridge() {
      const bridge = window.dshDesktop?.browser
      return bridge !== undefined && typeof bridge.acquire === 'function' && typeof bridge.release === 'function'
    }

    function defaultEntry(url) {
      return {
        mounted: false,
        status: 'idle',
        error: '',
        loadedAt: null,
        reloadNonce: 0,
        url,
      }
    }

    function createSwitcherStore() {
      const initialSystems = loadSystems()
      const initialPrefs = loadPrefs()
      let state = {
        systems: initialSystems,
        activeId: 'local',
        keepLoaded: initialPrefs.keepLoaded,
        overlayHosts: 0,
        entries: Object.fromEntries(initialSystems.map(s => [s.id, defaultEntry(s.url)])),
      }
      const listeners = new Set()

      const emit = () => {
        for (const listener of [...listeners]) listener()
      }

      const update = next => {
        state = next
        emit()
      }

      const entryOf = (id, url) => state.entries[id] ?? defaultEntry(url)

      return {
        getSnapshot: () => state,
        subscribe(listener) {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        mountOverlayHost() {
          update({ ...state, overlayHosts: state.overlayHosts + 1 })
          return () => {
            update({ ...state, overlayHosts: Math.max(0, state.overlayHosts - 1) })
          }
        },
        syncSystems(nextSystems) {
          const nextEntries = {}
          for (const system of nextSystems) {
            const prev = state.entries[system.id]
            if (prev !== undefined && prev.url === system.url) {
              nextEntries[system.id] = prev
            } else {
              const wasMounted = prev?.mounted === true
              nextEntries[system.id] = {
                mounted: wasMounted || (state.keepLoaded && state.activeId === system.id),
                status: wasMounted ? 'loading' : 'idle',
                error: '',
                loadedAt: null,
                reloadNonce: (prev?.reloadNonce ?? 0) + 1,
                url: system.url,
              }
            }
          }
          const activeStillExists = state.activeId === 'local'
            || nextSystems.some(system => system.id === state.activeId)
          update({
            ...state,
            systems: nextSystems,
            activeId: activeStillExists ? state.activeId : 'local',
            entries: nextEntries,
          })
        },
        warmAll() {
          if (!state.keepLoaded) return
          let changed = false
          const nextEntries = { ...state.entries }
          for (const system of state.systems) {
            if (isCurrentSystem(system.url)) continue
            const current = entryOf(system.id, system.url)
            if (!current.mounted) {
              nextEntries[system.id] = {
                ...current,
                mounted: true,
                status: 'loading',
                error: '',
                url: system.url,
              }
              changed = true
            }
          }
          if (changed) update({ ...state, entries: nextEntries })
        },
        retryFailed() {
          if (!state.keepLoaded) return
          let changed = false
          const nextEntries = { ...state.entries }
          for (const system of state.systems) {
            const current = entryOf(system.id, system.url)
            if (current.mounted && current.status === 'error') {
              nextEntries[system.id] = {
                ...current,
                status: 'loading',
                error: '',
                reloadNonce: current.reloadNonce + 1,
                url: system.url,
              }
              changed = true
            }
          }
          if (changed) update({ ...state, entries: nextEntries })
        },
        selectSystem(system) {
          if (system.local === true || isCurrentSystem(system.url)) {
            this.returnToLocal()
            return 'local'
          }
          const current = entryOf(system.id, system.url)
          const needsReload = !current.mounted || current.status === 'error'
          const nextEntry = {
            ...current,
            mounted: true,
            status: needsReload ? 'loading' : current.status,
            error: needsReload ? '' : current.error,
            reloadNonce: current.status === 'error' ? current.reloadNonce + 1 : current.reloadNonce,
            url: system.url,
          }
          update({
            ...state,
            activeId: system.id,
            entries: { ...state.entries, [system.id]: nextEntry },
          })
          return 'remote'
        },
        returnToLocal() {
          if (state.keepLoaded) {
            if (state.activeId === 'local') return
            update({ ...state, activeId: 'local' })
            return
          }
          const nextEntries = { ...state.entries }
          for (const system of state.systems) {
            const current = entryOf(system.id, system.url)
            if (current.mounted) {
              nextEntries[system.id] = {
                ...defaultEntry(system.url),
                reloadNonce: current.reloadNonce + 1,
              }
            }
          }
          update({ ...state, activeId: 'local', entries: nextEntries })
        },
        setEntryStatus(id, patch) {
          const system = state.systems.find(item => item.id === id)
          if (system === undefined) return
          const current = entryOf(id, system.url)
          const next = { ...current, ...patch, url: system.url }
          if (
            next.mounted === current.mounted
            && next.status === current.status
            && next.error === current.error
            && next.loadedAt === current.loadedAt
            && next.reloadNonce === current.reloadNonce
          ) return
          update({ ...state, entries: { ...state.entries, [id]: next } })
        },
        reloadSystem(id) {
          const system = state.systems.find(item => item.id === id)
          if (system === undefined) return
          const current = entryOf(id, system.url)
          update({
            ...state,
            entries: {
              ...state.entries,
              [id]: {
                ...current,
                mounted: true,
                status: 'loading',
                error: '',
                reloadNonce: current.reloadNonce + 1,
                url: system.url,
              },
            },
          })
        },
        unloadSystem(id) {
          const system = state.systems.find(item => item.id === id)
          if (system === undefined) return
          const current = entryOf(id, system.url)
          update({
            ...state,
            activeId: state.activeId === id ? 'local' : state.activeId,
            entries: {
              ...state.entries,
              [id]: {
                ...defaultEntry(system.url),
                reloadNonce: current.reloadNonce + 1,
              },
            },
          })
        },
        setKeepLoaded(keepLoaded) {
          const nextFlag = Boolean(keepLoaded)
          persistPrefs({ keepLoaded: nextFlag })
          const nextEntries = { ...state.entries }
          if (!nextFlag) {
            for (const system of state.systems) {
              if (state.activeId === system.id) continue
              const current = entryOf(system.id, system.url)
              if (current.mounted) {
                nextEntries[system.id] = {
                  ...defaultEntry(system.url),
                  reloadNonce: current.reloadNonce + 1,
                }
              }
            }
          }
          update({ ...state, keepLoaded: nextFlag, entries: nextEntries })
        },
      }
    }

    const sharedStore = createSwitcherStore()

    function useSwitcherState(store) {
      const [snapshot, setSnapshot] = useState(() => store.getSnapshot())
      useEffect(() => {
        setSnapshot(store.getSnapshot())
        return store.subscribe(() => { setSnapshot(store.getSnapshot()) })
      }, [store])
      return snapshot
    }

    function useRemoteLifecycle(enabled, desktop, state) {
      useEffect(() => {
        if (!enabled || !desktop || !state.keepLoaded) return undefined
        const timer = window.setTimeout(() => {
          sharedStore.warmAll()
        }, PREWARM_DELAY_MS)
        return () => { window.clearTimeout(timer) }
      }, [enabled, desktop, state.keepLoaded, state.systems])

      useEffect(() => {
        if (!enabled || !desktop) return undefined
        const onOnline = () => { sharedStore.retryFailed() }
        window.addEventListener('online', onOnline)
        return () => { window.removeEventListener('online', onOnline) }
      }, [enabled, desktop])

      useEffect(() => {
        if (!enabled) return undefined
        const onStorage = event => {
          if (event.key === null || event.key === STORAGE_KEY) {
            sharedStore.syncSystems(loadSystems())
          }
          if (event.key === null || event.key === PREFS_KEY) {
            sharedStore.setKeepLoaded(loadPrefs().keepLoaded)
          }
        }
        window.addEventListener('storage', onStorage)
        return () => { window.removeEventListener('storage', onStorage) }
      }, [enabled])
    }

    function statusDotClass(status) {
      if (status === 'ready') return C.dot + ' ' + C.dotReady
      if (status === 'loading') return C.dot + ' ' + C.dotLoading
      if (status === 'error') return C.dot + ' ' + C.dotError
      return C.dot + ' ' + C.dotIdle
    }

    function statusBadgeClass(status) {
      if (status === 'ready') return C.stateBadge + ' ' + C.stateBadgeReady
      if (status === 'loading') return C.stateBadge + ' ' + C.stateBadgeLoading
      if (status === 'error') return C.stateBadge + ' ' + C.stateBadgeError
      return C.stateBadge
    }

    function statusLabel(status, t) {
      if (status === 'ready') return t('status.ready')
      if (status === 'loading') return t('status.loading')
      if (status === 'error') return t('status.error')
      return t('status.idle')
    }

    function useAnchoredPosition(open, anchorRef, rootRef, panelRef) {
      const [position, setPosition] = useState(null)
      useLayoutEffect(() => {
        if (!open) {
          setPosition(null)
          return undefined
        }
        let frame = 0
        const update = () => {
          const anchor = anchorRef.current
          const panel = panelRef.current
          if (anchor === null || panel === null) return
          const a = anchor.getBoundingClientRect()
          const p = panel.getBoundingClientRect()
          const vw = window.innerWidth
          const vh = window.innerHeight
          const margin = 12
          const gap = 6
          const row = rootRef.current?.closest('[data-window-drag]') ?? null
          const sidebar = row?.parentElement ?? null
          let left
          let width
          if (sidebar !== null) {
            const s = sidebar.getBoundingClientRect()
            width = Math.min(s.width, vw)
            left = Math.max(0, Math.min(s.left, vw - width))
          } else {
            width = Math.min(360, vw)
            left = Math.max(margin, Math.min(a.left, vw - width - margin))
          }
          let top = a.bottom + gap
          if (top + p.height > vh - margin) {
            const above = a.top - gap - p.height
            top = above >= margin ? above : Math.max(margin, vh - p.height - margin)
          }
          top = Math.max(margin, Math.min(top, Math.max(margin, vh - p.height - margin)))
          const next = { top: Math.round(top), left: Math.round(left), width: Math.round(width) }
          setPosition(previous => previous !== null
            && previous.top === next.top && previous.left === next.left && previous.width === next.width
            ? previous
            : next)
        }
        const schedule = () => {
          cancelAnimationFrame(frame)
          frame = requestAnimationFrame(update)
        }
        update()
        window.addEventListener('resize', schedule)
        window.addEventListener('scroll', schedule, true)
        const visual = window.visualViewport
        visual?.addEventListener('resize', schedule)
        visual?.addEventListener('scroll', schedule)
        const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(schedule) : null
        if (observer !== null) {
          observer.observe(anchorRef.current)
          observer.observe(panelRef.current)
          const row = rootRef.current?.closest('[data-window-drag]') ?? null
          if (row?.parentElement) observer.observe(row.parentElement)
        }
        return () => {
          cancelAnimationFrame(frame)
          window.removeEventListener('resize', schedule)
          window.removeEventListener('scroll', schedule, true)
          visual?.removeEventListener('resize', schedule)
          visual?.removeEventListener('scroll', schedule)
          observer?.disconnect()
        }
      }, [open, anchorRef, rootRef, panelRef])
      return position
    }

    function ChevronDownIcon() {
      return h('svg', {
        xmlns: 'http://www.w3.org/2000/svg',
        width: 24,
        height: 24,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        'aria-hidden': 'true',
        focusable: 'false',
      }, h('path', {
        fill: 'none',
        stroke: 'currentColor',
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        strokeWidth: 1.5,
        d: 'm19.5 8.25l-7.5 7.5l-7.5-7.5',
      }))
    }

    function CheckIcon() {
      return h('svg', {
        xmlns: 'http://www.w3.org/2000/svg',
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
        focusable: 'false',
      }, h('path', { d: 'm4.5 12.75 6 6 9-13.5' }))
    }

    function EditIcon() {
      return h('svg', {
        xmlns: 'http://www.w3.org/2000/svg',
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.6,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
        focusable: 'false',
      },
      h('path', { d: 'M4 20h4l10.5-10.5a2.121 2.121 0 0 0-3-3L5 17v3Z' }),
      h('path', { d: 'm13.5 6.5 4 4' }))
    }

    function ReloadIcon() {
      return h('svg', {
        xmlns: 'http://www.w3.org/2000/svg',
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.7,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
        focusable: 'false',
      },
      h('path', { d: 'M20 11a8 8 0 1 0 2 5.3' }),
      h('path', { d: 'M20 4v7h-7' }))
    }

    function UnloadIcon() {
      return h('svg', {
        xmlns: 'http://www.w3.org/2000/svg',
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.7,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
        focusable: 'false',
      },
      h('path', { d: 'M12 3v9' }),
      h('path', { d: 'M18.36 6.64a9 9 0 1 1-12.73 0' }))
    }

    function BackIcon() {
      return h('svg', {
        xmlns: 'http://www.w3.org/2000/svg',
        width: 14,
        height: 14,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
        focusable: 'false',
      }, h('path', { d: 'M15 18l-6-6 6-6' }))
    }

    function SystemRow({ system, current, local, entry, desktop, t, onSelect, onEdit, onReload, onUnload }) {
      const systemId = local ? 'local' : system.id
      const subtitle = local ? t('local.subtitle') : system.url
      const status = local ? 'ready' : (entry?.status ?? 'idle')
      const mounted = !local && entry?.mounted === true
      return h('div', {
        className: C.row,
        role: 'group',
        'aria-label': system.name,
        'data-dshss-row': systemId,
      },
        h('button', {
          type: 'button',
          role: 'menuitem',
          className: C.rowMain,
          'data-dshss-menuitem': '',
          'data-dshss-system': systemId,
          'aria-current': current ? 'page' : undefined,
          onClick: () => onSelect(system),
        },
        h('span', { className: C.check, 'aria-hidden': 'true' }, current ? h(CheckIcon) : null),
        h('span', { className: C.rowText },
          h('span', { className: C.rowNameLine },
            h('span', { className: C.rowName }, local ? t('local.name') : system.name),
            current && h('span', { className: C.currentBadge }, t('current.label')),
            !local && desktop && status !== 'idle' && h('span', { className: statusBadgeClass(status) },
              h('span', { className: statusDotClass(status), 'aria-hidden': 'true' }),
              statusLabel(status, t))),
          h('span', { className: C.rowUrl, title: subtitle }, subtitle))),
        local
          ? null
          : h('span', { className: C.rowActions },
            desktop && mounted && h('button', {
              type: 'button',
              role: 'menuitem',
              className: C.rowAction,
              'data-dshss-menuitem': '',
              'aria-label': t('actions.reload', { name: system.name }),
              title: t('actions.reload', { name: system.name }),
              onClick: () => onReload(system.id),
            }, h(ReloadIcon)),
            desktop && mounted && h('button', {
              type: 'button',
              role: 'menuitem',
              className: C.rowAction,
              'data-dshss-menuitem': '',
              'aria-label': t('actions.unload', { name: system.name }),
              title: t('actions.unload', { name: system.name }),
              onClick: () => onUnload(system.id),
            }, h(UnloadIcon)),
            h('button', {
              type: 'button',
              role: 'menuitem',
              className: C.rowAction,
              'data-dshss-menuitem': '',
              'data-dshss-edit': system.id,
              'aria-label': t('actions.edit', { name: system.name }),
              title: t('actions.edit', { name: system.name }),
              onClick: () => onEdit(system),
            }, h(EditIcon)))
      )
    }

    function RemoteWebviewPane({ system, entry, active, store, t }) {
      const hostRef = useRef(null)
      const webviewRef = useRef(null)
      const hasLoadedRef = useRef(false)
      const prevNonceRef = useRef(entry.reloadNonce)
      const [acquireNonce, setAcquireNonce] = useState(0)

      // Acquire lease and mount `<webview>` once while `entry.mounted` is true; release only on unmount or URL change.
      useEffect(() => {
        const host = hostRef.current
        const bridge = window.dshDesktop?.browser
        if (host === null || bridge === undefined || typeof bridge.acquire !== 'function' || typeof bridge.release !== 'function') {
          store.setEntryStatus(system.id, { status: 'error', error: '' })
          return undefined
        }
        let cancelled = false
        let lease = null
        let element = null
        let settled = false
        let onDomReady = null
        let onDidFinish = null
        let onFail = null
        hasLoadedRef.current = false

        const fail = error => {
          if (cancelled) return
          settled = true
          hasLoadedRef.current = false
          const detail = error && error.message ? String(error.message) : (typeof error === 'string' ? error : '')
          store.setEntryStatus(system.id, { status: 'error', error: detail })
        }

        const markReady = () => {
          if (cancelled) return
          settled = true
          hasLoadedRef.current = true
          store.setEntryStatus(system.id, { status: 'ready', error: '', loadedAt: Date.now() })
        }

        const start = async () => {
          store.setEntryStatus(system.id, { status: 'loading', error: '' })
          try {
            const reservation = await bridge.acquire(REMOTE_WORKSPACE_KEY)
            if (cancelled) {
              await bridge.release(reservation.lease).catch(() => {})
              return
            }
            lease = reservation.lease
            element = document.createElement('webview')
            element.setAttribute('name', reservation.lease)
            element.setAttribute('partition', reservation.partition)
            element.setAttribute('allowpopups', '')
            element.setAttribute('src', 'about:blank#' + reservation.lease)
            element.setAttribute('aria-label', t('remote.label', { name: system.name }))
            webviewRef.current = element

            onDomReady = () => {
              if (cancelled || element === null) return
              element.removeEventListener('dom-ready', onDomReady)
              onDomReady = null
              const loaded = element.loadURL(system.url)
              if (loaded && typeof loaded.then === 'function') {
                loaded.then(() => {
                  markReady()
                }).catch(error => {
                  if (cancelled) return
                  if (error && error.code === 'ERR_ABORTED') return
                  fail(error)
                })
              }
            }
            onDidFinish = () => {
              if (cancelled || element === null) return
              const currentUrl = typeof element.getURL === 'function' ? element.getURL() : system.url
              if (currentUrl && !currentUrl.startsWith('about:blank') && !currentUrl.startsWith('chrome-error://')) {
                markReady()
              }
            }
            onFail = event => {
              if (cancelled || event.isMainFrame === false || event.errorCode === -3) return
              if (settled && event.validatedURL === 'about:blank') return
              fail(event.errorDescription || '')
            }
            element.addEventListener('dom-ready', onDomReady)
            element.addEventListener('did-finish-load', onDidFinish)
            element.addEventListener('did-fail-load', onFail)
            host.replaceChildren(element)
          } catch (error) {
            fail(error)
          }
        }

        void start()

        return () => {
          cancelled = true
          webviewRef.current = null
          hasLoadedRef.current = false
          if (element !== null) {
            if (onDomReady !== null) element.removeEventListener('dom-ready', onDomReady)
            if (onDidFinish !== null) element.removeEventListener('did-finish-load', onDidFinish)
            if (onFail !== null) element.removeEventListener('did-fail-load', onFail)
            element.remove()
          }
          if (host !== null) host.replaceChildren()
          if (lease !== null) void bridge.release(lease).catch(() => {})
        }
      }, [system.id, system.url, system.name, acquireNonce, store, t])

      // Handle explicit reload/retry requests in place while preserving the warm guest session.
      useEffect(() => {
        if (entry.reloadNonce === prevNonceRef.current) return
        prevNonceRef.current = entry.reloadNonce
        const element = webviewRef.current
        if (element === null) {
          setAcquireNonce(n => n + 1)
          return
        }
        try {
          const currentUrl = typeof element.getURL === 'function' ? element.getURL() : ''
          const canReloadInPlace = hasLoadedRef.current
            && typeof element.reload === 'function'
            && currentUrl !== ''
            && !currentUrl.startsWith('about:blank')
            && !currentUrl.startsWith('chrome-error://')
          if (canReloadInPlace) {
            element.reload()
          } else if (typeof element.loadURL === 'function') {
            const loaded = element.loadURL(system.url)
            if (loaded && typeof loaded.then === 'function') {
              loaded.then(() => {
                hasLoadedRef.current = true
                store.setEntryStatus(system.id, { status: 'ready', error: '', loadedAt: Date.now() })
              }).catch(error => {
                if (error && error.code === 'ERR_ABORTED') return
                hasLoadedRef.current = false
                const detail = error && error.message ? String(error.message) : ''
                store.setEntryStatus(system.id, { status: 'error', error: detail })
              })
            }
          }
        } catch (error) {
          hasLoadedRef.current = false
          const detail = error && error.message ? String(error.message) : ''
          store.setEntryStatus(system.id, { status: 'error', error: detail })
        }
      }, [entry.reloadNonce, store, system.id, system.url])

      // Focus the warm webview immediately when switched to the foreground.
      useEffect(() => {
        if (!active || entry.status !== 'ready') return
        const element = webviewRef.current
        if (element !== null && typeof element.focus === 'function') {
          try { element.focus() } catch {}
        }
      }, [active, entry.status])

      return h('div', {
        className: C.remotePane,
        'data-active': active ? 'true' : 'false',
        'data-dshss-remote-pane': system.id,
      },
        h('div', {
          ref: hostRef,
          className: C.remoteHost,
          role: 'group',
          'aria-label': t('remote.label', { name: system.name }),
        }),
        entry.status === 'loading' && h('div', {
          className: C.remoteStatus,
          role: 'status',
          'aria-busy': 'true',
        },
          h('span', { className: statusDotClass('loading'), 'aria-hidden': 'true' }),
          h('span', null, t('remote.loading', { name: system.name }))),
        entry.status === 'error' && h('div', { className: C.remoteStatus, role: 'alert' },
          h('span', null, t('remote.error', { name: system.name })),
          entry.error !== '' && h('span', { className: C.remoteErrorDetail }, entry.error),
          h('button', {
            type: 'button',
            className: C.remoteRetryBtn,
            onClick: () => store.reloadSystem(system.id),
          }, t('actions.retry'))))
    }

    function RemoteSystemLayer({ state, store, onBackToLocal, t }) {
      const layerRef = useRef(null)
      const visible = state.activeId !== 'local'
      const activeSystem = visible
        ? state.systems.find(system => system.id === state.activeId) ?? null
        : null
      const activeEntry = activeSystem !== null ? state.entries[activeSystem.id] : null
      const mountedSystems = state.systems.filter(system => state.entries[system.id]?.mounted === true)
      const platform = document.documentElement.dataset.platform ?? 'web'

      // Keep background webviews inert so focus and keyboard stay cleanly in Local while cached.
      useEffect(() => {
        const layer = layerRef.current
        if (layer === null) return
        layer.inert = !visible
        if (!visible && document.activeElement instanceof HTMLElement && layer.contains(document.activeElement)) {
          document.activeElement.blur()
        }
      }, [visible])

      if (mountedSystems.length === 0 && !visible) return null

      const activeStatus = activeEntry?.status ?? 'idle'

      return h('div', {
        ref: layerRef,
        className: C.remoteLayer,
        role: 'region',
        'aria-label': activeSystem !== null ? t('remote.label', { name: activeSystem.name }) : t('menu.label'),
        'aria-hidden': !visible ? 'true' : undefined,
        'data-visible': visible ? 'true' : 'false',
        'data-dshss-remote-layer': '',
      },
        h('div', {
          className: C.remoteBar,
          'data-dshss-remote-platform': platform,
          onKeyDown: event => {
            if (event.key === 'Escape') {
              event.preventDefault()
              onBackToLocal()
            }
          },
        },
          h('div', { className: C.remoteBarLeft },
            h('button', {
              type: 'button',
              className: C.remoteBack,
              'data-dshss-remote-back': '',
              onClick: onBackToLocal,
            }, h(BackIcon), h('span', null, t('remote.back'))),
            activeSystem !== null && h('span', {
              className: C.remoteTitle,
              title: activeSystem.url + ' (' + statusLabel(activeStatus, t) + ')',
              'data-dshss-remote-status': activeStatus,
            },
              h('span', { className: statusDotClass(activeStatus), 'aria-hidden': 'true' }),
              h('span', null, activeSystem.name))),
          activeSystem !== null && h('div', { className: C.remoteBarRight },
            h('button', {
              type: 'button',
              className: C.remoteIconBtn,
              'aria-label': t('actions.reload', { name: activeSystem.name }),
              title: t('actions.reload', { name: activeSystem.name }),
              disabled: activeStatus === 'loading',
              onClick: () => store.reloadSystem(activeSystem.id),
            }, h(ReloadIcon)),
            h('button', {
              type: 'button',
              className: C.remoteIconBtn,
              'aria-label': t('actions.unload', { name: activeSystem.name }),
              title: t('actions.unload', { name: activeSystem.name }),
              onClick: () => store.unloadSystem(activeSystem.id),
            }, h(UnloadIcon)))),
        h('div', { className: C.remoteViewport },
          mountedSystems.map(system => h(RemoteWebviewPane, {
            key: system.id + ':' + system.url,
            system,
            entry: state.entries[system.id],
            active: visible && state.activeId === system.id,
            store,
            t,
          }))))
    }

    function SystemSwitcherOverlay({ t, useDocumentPortal }) {
      usePluginStyles()
      const DocumentPortal = useDocumentPortal()
      const state = useSwitcherState(sharedStore)
      const desktop = hasDesktopBridge()

      useEffect(() => sharedStore.mountOverlayHost(), [])
      useRemoteLifecycle(true, desktop, state)

      const onBackToLocal = useCallback(() => {
        sharedStore.returnToLocal()
      }, [])

      if (!desktop) return null
      return h(DocumentPortal, null, h(RemoteSystemLayer, {
        state,
        store: sharedStore,
        onBackToLocal,
        t,
      }))
    }

    function SystemSwitcher(props) {
      usePluginStyles()
      const { t, useDocumentPortal } = props
      const DocumentPortal = useDocumentPortal()
      const state = useSwitcherState(sharedStore)
      const desktop = hasDesktopBridge()
      const rootRef = useRef(null)
      const chevronRef = useRef(null)
      const hostTriggerRef = useRef(null)
      const panelRef = useRef(null)
      const nameInputRef = useRef(null)
      const urlInputRef = useRef(null)
      const pendingFocus = useRef(null)
      const openFocus = useRef('first')
      const openedRef = useRef(false)
      const lastEditId = useRef(null)
      const focusedEditorKey = useRef(null)
      const baseId = useId()
      const menuId = baseId + '-menu'
      const nameErrorId = baseId + '-name-error'
      const urlErrorId = baseId + '-url-error'
      const urlHintId = baseId + '-url-hint'
      const [open, setOpen] = useState(false)
      const [editor, setEditor] = useState(null)
      const [notice, setNotice] = useState(null)
      const [hostTrigger, setHostTrigger] = useState(null)
      const openRef = useRef(false)
      openRef.current = open
      const editorKey = editor === null ? null : editor.mode + ':' + (editor.id ?? '')
      const editing = editor !== null
      const position = useAnchoredPosition(open, chevronRef, rootRef, panelRef)
      const fallbackHost = state.overlayHosts === 0

      // When running outside AppFrame's `shell.overlay` (e.g. standalone test harness), host lifecycle here.
      useRemoteLifecycle(fallbackHost, desktop, state)

      const menuItems = useCallback(() => Array.from(
        panelRef.current?.querySelectorAll('[data-dshss-menuitem]') ?? [],
      ).filter(element => !element.hasAttribute('disabled') && element.getAttribute('aria-disabled') !== 'true'), [])

      const focusEdit = useCallback(id => {
        const target = Array.from(panelRef.current?.querySelectorAll('[data-dshss-edit]') ?? [])
          .find(element => element.getAttribute('data-dshss-edit') === id)
        target?.focus()
      }, [])

      const closeMenu = useCallback(restoreFocus => {
        setOpen(false)
        setEditor(null)
        setNotice(null)
        if (restoreFocus) (hostTriggerRef.current ?? chevronRef.current)?.focus()
      }, [])

      const cancelEditor = useCallback(() => {
        const id = lastEditId.current
        setEditor(null)
        setNotice(null)
        pendingFocus.current = () => {
          if (id !== null) focusEdit(id)
          else panelRef.current?.querySelector('[data-dshss-menuitem]')?.focus()
        }
      }, [focusEdit])

      const openMenu = useCallback(focus => {
        openFocus.current = focus
        lastEditId.current = null
        setEditor(null)
        setNotice(null)
        setOpen(true)
      }, [])

      useEffect(() => {
        if (!open) {
          openedRef.current = false
          return
        }
        if (position === null) return
        if (openedRef.current) return
        openedRef.current = true
        const items = menuItems()
        const target = openFocus.current === 'last' ? items[items.length - 1] : items[0]
        target?.focus()
      }, [open, editorKey, position, menuItems])

      useEffect(() => {
        if (!open) return undefined
        const pending = pendingFocus.current
        if (pending !== null) {
          pendingFocus.current = null
          pending()
        }
        if (editor === null) {
          focusedEditorKey.current = null
          return undefined
        }
        if (focusedEditorKey.current === editorKey) return undefined
        focusedEditorKey.current = editorKey
        const field = panelRef.current?.querySelector('[data-dshss-autofocus-field]')
        if (field instanceof HTMLElement) {
          field.focus()
          if (typeof field.select === 'function') field.select()
        }
        return undefined
        // editorKey changes only when entering or switching an editor; typing stays inside the field.
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [open, editorKey, state.systems, menuItems])

      useEffect(() => {
        if (!open) return undefined
        const onPointerDown = event => {
          const target = event.target
          if (!(target instanceof Node)) return
          if (rootRef.current?.contains(target) === true || panelRef.current?.contains(target) === true) return
          closeMenu(false)
        }
        const onKeyDown = event => {
          if (event.key !== 'Escape' || event.defaultPrevented) return
          event.preventDefault()
          event.stopPropagation()
          if (editing) cancelEditor()
          else closeMenu(true)
        }
        document.addEventListener('pointerdown', onPointerDown, true)
        document.addEventListener('keydown', onKeyDown, true)
        return () => {
          document.removeEventListener('pointerdown', onPointerDown, true)
          document.removeEventListener('keydown', onKeyDown, true)
        }
      }, [open, editing, closeMenu, cancelEditor])

      useEffect(() => {
        const hiddenAncestor = rootRef.current?.closest('[aria-hidden="true"]')
        if (hiddenAncestor === null || hiddenAncestor === undefined) return undefined
        hiddenAncestor.removeAttribute('aria-hidden')
        hiddenAncestor.setAttribute('data-dshss-brand-identity', '')
        return () => {
          hiddenAncestor.setAttribute('aria-hidden', 'true')
          hiddenAncestor.removeAttribute('data-dshss-brand-identity')
        }
      }, [])

      useEffect(() => {
        const button = rootRef.current?.closest('button') ?? null
        setHostTrigger(button)
        if (button === null) return undefined
        hostTriggerRef.current = button
        const label = t('trigger.label')
        const previousLabel = button.getAttribute('aria-label')
        const previousShortcuts = button.getAttribute('aria-keyshortcuts')
        const previousPopup = button.getAttribute('aria-haspopup')
        const previousTitle = button.getAttribute('title')
        const keepLabel = () => {
          if (button.getAttribute('aria-label') !== label) button.setAttribute('aria-label', label)
          if (button.hasAttribute('aria-keyshortcuts')) button.removeAttribute('aria-keyshortcuts')
        }
        keepLabel()
        button.setAttribute('aria-haspopup', 'menu')
        button.setAttribute('title', label)
        button.setAttribute('data-dshss-host-trigger', '')
        const onClick = event => {
          event.preventDefault()
          event.stopPropagation()
          if (openRef.current) closeMenu(true)
          else openMenu('first')
        }
        const onKeyDown = event => {
          if (event.altKey || event.ctrlKey || event.metaKey || event.defaultPrevented) return
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
          event.preventDefault()
          if (!openRef.current) {
            openMenu(event.key === 'ArrowUp' ? 'last' : 'first')
            return
          }
          const items = menuItems()
          const target = event.key === 'ArrowUp' ? items[items.length - 1] : items[0]
          target?.focus()
        }
        button.addEventListener('click', onClick, true)
        button.addEventListener('keydown', onKeyDown)
        const observer = new MutationObserver(keepLabel)
        observer.observe(button, { attributes: true, attributeFilter: ['aria-label', 'aria-keyshortcuts'] })
        return () => {
          observer.disconnect()
          button.removeEventListener('click', onClick, true)
          button.removeEventListener('keydown', onKeyDown)
          button.removeAttribute('data-dshss-host-trigger')
          if (previousLabel === null) button.removeAttribute('aria-label')
          else button.setAttribute('aria-label', previousLabel)
          if (previousShortcuts === null) button.removeAttribute('aria-keyshortcuts')
          else button.setAttribute('aria-keyshortcuts', previousShortcuts)
          if (previousPopup === null) button.removeAttribute('aria-haspopup')
          else button.setAttribute('aria-haspopup', previousPopup)
          if (previousTitle === null) button.removeAttribute('title')
          else button.setAttribute('title', previousTitle)
          if (hostTriggerRef.current === button) hostTriggerRef.current = null
        }
      }, [t, closeMenu, openMenu, menuItems])

      useEffect(() => {
        if (hostTrigger === null) return undefined
        hostTrigger.setAttribute('aria-expanded', open ? 'true' : 'false')
        if (open) hostTrigger.setAttribute('aria-controls', menuId)
        else hostTrigger.removeAttribute('aria-controls')
        return () => {
          hostTrigger.removeAttribute('aria-expanded')
          hostTrigger.removeAttribute('aria-controls')
        }
      }, [hostTrigger, open, menuId])

      const startEdit = system => {
        lastEditId.current = system.id
        setNotice(null)
        setEditor({ mode: 'edit', id: system.id, name: system.name, url: system.url, nameError: '', urlError: '' })
      }

      const submitEditor = event => {
        event.preventDefault()
        if (editor === null) return
        const name = editor.name.trim()
        const nameError = name === ''
          ? t('form.nameRequired')
          : name.length > MAX_NAME_LENGTH ? t('form.nameTooLong') : ''
        const parsed = parseSystemUrl(editor.url)
        let urlError = ''
        if (!parsed.ok) {
          urlError = parsed.code === 'required'
            ? t('form.urlRequired')
            : parsed.code === 'credentials' ? t('form.urlCredentials') : t('form.urlInvalid')
        }
        if (nameError !== '' || urlError !== '') {
          setEditor({ ...editor, nameError, urlError })
          if (nameError !== '') nameInputRef.current?.focus()
          else urlInputRef.current?.focus()
          return
        }
        const next = state.systems.map(system => system.id === editor.id
          ? { ...system, name, url: parsed.url }
          : system)
        const saved = persistSystems(next)
        pendingFocus.current = () => focusEdit(editor.id)
        sharedStore.syncSystems(next)
        setEditor(null)
        setNotice(saved
          ? { tone: 'success', text: t('status.saved', { name }) }
          : { tone: 'error', text: t('storage.failed') })
      }

      const selectSystem = system => {
        if (system.local === true || isCurrentSystem(system.url)) {
          sharedStore.returnToLocal()
          closeMenu(true)
          return
        }
        setEditor(null)
        setNotice(null)
        setOpen(false)
        if (desktop) {
          sharedStore.selectSystem(system)
          return
        }
        window.location.assign(system.url)
      }

      const closeRemote = useCallback(() => {
        sharedStore.returnToLocal()
        window.setTimeout(() => {
          (hostTriggerRef.current ?? chevronRef.current)?.focus()
        }, 0)
      }, [])

      const onTriggerKeyDown = event => {
        if (event.altKey || event.ctrlKey || event.metaKey) return
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
        event.preventDefault()
        if (!open) {
          openMenu(event.key === 'ArrowUp' ? 'last' : 'first')
          return
        }
        const items = menuItems()
        const target = event.key === 'ArrowUp' ? items[items.length - 1] : items[0]
        target?.focus()
      }

      const onMenuKeyDown = event => {
        if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return
        const target = event.target
        const editable = target instanceof HTMLElement
          && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Home' || event.key === 'End') {
          if (editable) return
          const items = menuItems()
          if (items.length === 0) return
          const index = items.indexOf(document.activeElement)
          let next
          if (event.key === 'Home') next = 0
          else if (event.key === 'End') next = items.length - 1
          else if (event.key === 'ArrowDown') next = index < 0 ? 0 : (index + 1) % items.length
          else next = index < 0 ? items.length - 1 : (index - 1 + items.length) % items.length
          event.preventDefault()
          items[next]?.focus()
          return
        }
        if (event.key === 'Tab') {
          if (editing) {
            const controls = Array.from(panelRef.current?.querySelectorAll('input, button, a[href], [tabindex]') ?? [])
              .filter(element => element.tabIndex >= 0 && !element.hasAttribute('disabled'))
            const index = controls.indexOf(document.activeElement)
            const atEdge = event.shiftKey ? index <= 0 : index === controls.length - 1
            if (atEdge) {
              event.preventDefault()
              closeMenu(true)
            }
            return
          }
          if (!editable) {
            event.preventDefault()
            closeMenu(true)
          }
        }
      }

      const localSystem = {
        id: 'local',
        name: t('local.name'),
        local: true,
      }
      const rows = [localSystem, ...state.systems]
      const primaryRemote = state.systems[0] ?? null
      const primaryStatus = primaryRemote !== null ? (state.entries[primaryRemote.id]?.status ?? 'idle') : 'idle'
      const primaryTitle = primaryRemote !== null
        ? t('status.switchTo', { name: primaryRemote.name, status: statusLabel(primaryStatus, t) })
        : ''
      const editorLabel = editor === null
        ? null
        : t('form.editTitle', { name: state.systems.find(system => system.id === editor.id)?.name ?? '' })

      let menuContent
      if (editor !== null) {
        const editingName = state.systems.find(system => system.id === editor.id)?.name ?? ''
        const nameDescribedBy = editor.nameError !== '' ? nameErrorId : undefined
        const urlDescribedBy = editor.urlError !== '' ? urlErrorId : urlHintId
        menuContent = h('div', { className: C.editor, 'data-dshss-editor': editor.mode },
          h('h2', { className: C.editorTitle }, t('form.editTitle', { name: editingName })),
          h('form', { className: C.editorForm, noValidate: true, onSubmit: submitEditor },
            h('label', { className: C.field },
              h('span', { className: C.fieldLabel }, t('form.name')),
              h('input', {
                ref: nameInputRef,
                className: C.input,
                type: 'text',
                name: 'name',
                value: editor.name,
                maxLength: MAX_NAME_LENGTH,
                autoComplete: 'off',
                placeholder: t('form.namePlaceholder'),
                'data-dshss-autofocus-field': '',
                'aria-label': t('form.name'),
                'aria-invalid': editor.nameError !== '' ? 'true' : undefined,
                'aria-describedby': nameDescribedBy,
                onChange: event => setEditor({ ...editor, name: event.target.value, nameError: '' }),
              }),
              editor.nameError !== '' && h('span', { id: nameErrorId, className: C.fieldError }, editor.nameError)),
            h('label', { className: C.field },
              h('span', { className: C.fieldLabel }, t('form.url')),
              h('input', {
                ref: urlInputRef,
                className: C.input,
                type: 'url',
                name: 'url',
                value: editor.url,
                maxLength: MAX_URL_LENGTH,
                inputMode: 'url',
                autoCapitalize: 'none',
                autoCorrect: 'off',
                spellCheck: false,
                placeholder: t('form.urlPlaceholder'),
                'aria-label': t('form.url'),
                'aria-invalid': editor.urlError !== '' ? 'true' : undefined,
                'aria-describedby': urlDescribedBy,
                onChange: event => setEditor({ ...editor, url: event.target.value, urlError: '' }),
              }),
              editor.urlError !== ''
                ? h('span', { id: urlErrorId, className: C.fieldError }, editor.urlError)
                : h('span', { id: urlHintId, className: C.fieldHint }, t('form.urlHint'))),
            h('div', { className: C.formActions },
              h('span', { className: C.formButtons },
                h('button', {
                  type: 'button',
                  className: C.secondary,
                  onClick: cancelEditor,
                }, t('form.cancel')),
                h('button', { type: 'submit', className: C.primary }, t('form.save'))))))
      } else {
        menuContent = h(React.Fragment, null,
          h('div', { className: C.heading }, t('menu.label')),
          h('div', { className: C.rows }, rows.map(system => h(SystemRow, {
            key: system.local ? 'local' : system.id,
            system,
            current: system.local ? state.activeId === 'local' : state.activeId === system.id,
            local: system.local === true,
            entry: system.local ? undefined : state.entries[system.id],
            desktop,
            t,
            onSelect: selectSystem,
            onEdit: startEdit,
            onReload: id => sharedStore.reloadSystem(id),
            onUnload: id => sharedStore.unloadSystem(id),
          }))),
          (desktop || notice !== null) && h('div', { className: C.footer },
            desktop && h('div', { className: C.prefRow },
              h('div', { className: C.prefLabel },
                h('span', { className: C.prefTitle }, t('actions.keepLoaded')),
                h('span', { className: C.prefHint }, t('actions.keepLoadedHint'))),
              h('button', {
                type: 'button',
                role: 'switch',
                className: C.prefToggle,
                'aria-checked': state.keepLoaded ? 'true' : 'false',
                'aria-label': t('actions.keepLoaded'),
                onClick: () => sharedStore.setKeepLoaded(!state.keepLoaded),
              })),
            notice !== null && h('div', {
              className: C.notice + ' ' + (notice.tone === 'error' ? C.noticeError : C.noticeSuccess),
              role: notice.tone === 'error' ? 'alert' : 'status',
            }, notice.text)))
      }

      const menu = h('div', {
        ref: panelRef,
        id: menuId,
        role: editor === null ? 'menu' : 'dialog',
        'aria-label': editor === null ? t('menu.label') : editorLabel,
        className: C.menu,
        'data-dshss-menu': '',
        style: position === null
          ? { top: 0, left: 0, visibility: 'hidden' }
          : { top: position.top, left: position.left, width: position.width },
        onKeyDown: onMenuKeyDown,
        onClick: event => { event.stopPropagation() },
      }, menuContent)

      const nativeTrigger = hostTrigger === null && document.documentElement.dataset.platform === 'darwin'
      const activateTrigger = event => {
        event.stopPropagation()
        if (open) closeMenu(true)
        else openMenu('first')
      }
      const triggerProps = {
        ref: chevronRef,
        className: C.trigger,
        'aria-label': t('trigger.label'),
        title: t('trigger.label'),
        'aria-haspopup': 'menu',
        'aria-expanded': open,
        'aria-controls': open ? menuId : undefined,
        onClick: activateTrigger,
        onKeyDown: event => {
          if (!nativeTrigger && (event.key === 'Enter' || event.key === ' ')) {
            event.preventDefault()
            event.stopPropagation()
            activateTrigger(event)
            return
          }
          onTriggerKeyDown(event)
        },
      }

      const statusIndicator = desktop && primaryRemote !== null
        ? (hostTrigger !== null
          ? h('span', {
            className: C.statusIcon,
            title: primaryTitle,
            'data-dshss-status-icon': primaryStatus,
          }, h('span', { className: statusDotClass(primaryStatus), 'aria-hidden': 'true' }))
          : h('button', {
            type: 'button',
            className: C.statusBtn,
            title: primaryTitle,
            'aria-label': primaryTitle,
            'data-dshss-status-icon': primaryStatus,
            onClick: event => {
              event.stopPropagation()
              selectSystem(primaryRemote)
            },
          }, h('span', { className: statusDotClass(primaryStatus), 'aria-hidden': 'true' })))
        : null

      return h(React.Fragment, null,
        h('span', { ref: rootRef, className: C.root },
          h('span', {
            className: C.wordmark,
            'aria-hidden': 'true',
            dangerouslySetInnerHTML: { __html: WORDMARK_SVG },
          }),
          h('span', { className: C.controls },
            statusIndicator,
            hostTrigger !== null
              ? h('span', { ref: chevronRef, className: C.trigger, 'aria-hidden': 'true' }, h(ChevronDownIcon))
              : nativeTrigger
                ? h('button', { ...triggerProps, type: 'button' }, h(ChevronDownIcon))
                : h('span', { ...triggerProps, role: 'button', tabIndex: 0 }, h(ChevronDownIcon))),
          open && h(DocumentPortal, null, menu),
          desktop && fallbackHost && h(DocumentPortal, null, h(RemoteSystemLayer, {
            state,
            store: sharedStore,
            onBackToLocal: closeRemote,
            t,
          }))))
    }

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, 'en', EN), 'system-switcher: English locale')
      ctx.slots.inject('shell.overlay', () => ctx.slots.register({
        name: 'shell.overlay',
        id: 'system-switcher-layer',
        locale: NS,
      }, SystemSwitcherOverlay))
      // Registered last so minimal single-slot test harnesses capture the brand switcher.
      ctx.slots.inject('sidebar.brand.name', () => ctx.slots.register({
        name: 'sidebar.brand.name',
        priority: -1,
        locale: NS,
      }, SystemSwitcher))
    }

    return {
      inject: ['slots', 'locale'],
      apply,
      __test: {
        STORAGE_KEY,
        PREFS_KEY,
        WINDOWS_URL,
        DEFAULT_SYSTEMS,
        EN,
        parseSystemUrl,
        isCurrentSystem,
        sanitizeSystems,
        loadSystems,
        persistSystems,
        loadPrefs,
        persistPrefs,
        createSwitcherStore,
        SystemSwitcher,
        SystemSwitcherOverlay,
      },
    }
  },
})
