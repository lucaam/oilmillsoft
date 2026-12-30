import React from 'react'
import i18n from '../i18n'
import { resetUiPreferences } from '../lib/uiPreferences'
import { canRepair, repairApp } from '../pwa/repair'

// The last error boundary, around the providers: when the theme or a provider throws, the page
// shows the error and two ways out instead of staying white: reload, or reset the interface
// preferences (lib/uiPreferences: never the offline outbox) and reload.
// When the browser keeps an app shell and the server answers, a third one downloads the app
// again (pwa/repair: the Workbox precache and the worker, never the outbox).
// Plain elements on purpose: Mantine itself may be what failed.
const box = { maxWidth: 640, margin: '10vh auto', padding: 24, fontFamily: 'system-ui, sans-serif', color: '#1a1c21' }
const button = { marginRight: 12, padding: '8px 16px', fontSize: 14, cursor: 'pointer' }
const hint = { fontSize: 13, color: '#535966' }

export default class RootErrorBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { error: null, repairable: false, repairing: false }
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error, info) {
    console.error('Unhandled error outside the page boundary', error, info?.componentStack)
    canRepair().then((repairable) => {
      if (!this.unmounted) this.setState({ repairable })
    })
  }

  componentWillUnmount() {
    this.unmounted = true
  }

  render() {
    const { error, repairable, repairing } = this.state
    if (!error) return this.props.children
    const t = (key) => i18n.t(key)
    return (
      <div role="alert" style={box} data-test-subj="root-error-boundary">
        <h1 style={{ fontSize: 22 }}>{t('error_boundary.root_title')}</h1>
        <p>{t('error_boundary.root_body')}</p>
        <pre style={{ whiteSpace: 'pre-wrap', background: '#f1f4fa', padding: 12, fontSize: 12 }} data-test-subj="root-error-message">
          {String(error?.message || error)}
        </pre>
        <button type="button" style={button} data-test-subj="root-error-reload" onClick={() => window.location.reload()}>
          {t('error_boundary.reload')}
        </button>
        <button
          type="button"
          style={button}
          data-test-subj="root-error-reset"
          onClick={() => {
            resetUiPreferences()
            window.location.reload()
          }}
        >
          {t('error_boundary.root_reset')}
        </button>
        {repairable && (
          <>
            <button
              type="button"
              style={button}
              data-test-subj="root-error-repair"
              disabled={repairing}
              onClick={() => {
                this.setState({ repairing: true })
                repairApp()
              }}
            >
              {t('pwa.repair.action')}
            </button>
            <p style={hint}>{t('pwa.repair.hint')}</p>
          </>
        )}
      </div>
    )
  }
}
