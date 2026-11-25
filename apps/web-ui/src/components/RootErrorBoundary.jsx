import React from 'react'
import i18n from '../i18n'
import { resetUiPreferences } from '../lib/uiPreferences'

// The last error boundary, around EuiProvider: when the theme or a provider throws, the page used
// to stay white with nothing to read. It shows the error and two ways out: reload, or reset the
// interface preferences (lib/uiPreferences: never the offline outbox) and reload.
// Plain elements on purpose: EUI itself may be what failed (the one exception to "EUI only").
const box = { maxWidth: 640, margin: '10vh auto', padding: 24, fontFamily: 'system-ui, sans-serif', color: '#1a1c21' }
const button = { marginRight: 12, padding: '8px 16px', fontSize: 14, cursor: 'pointer' }

export default class RootErrorBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error, info) {
    console.error('Unhandled error outside the page boundary', error, info?.componentStack)
  }

  render() {
    const { error } = this.state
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
      </div>
    )
  }
}
