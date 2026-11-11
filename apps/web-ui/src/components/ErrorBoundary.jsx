import React from 'react'
import { EuiButton, EuiEmptyPrompt, EuiPageTemplate, EuiText } from '@elastic/eui'
import i18n from '../i18n'

// Unattended screens (public TV queue, kiosk pages) reload themselves after a
// render crash so they recover without someone touching the device.
const KIOSK_PATH_PREFIXES = ['/public']
const KIOSK_AUTO_RELOAD_SECONDS = 30

function isKioskPath(pathname) {
  return KIOSK_PATH_PREFIXES.some((prefix) => pathname.startsWith(prefix))
}

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { error: null, secondsLeft: null }
    this.timer = null
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error, info) {
    console.error('Unhandled render error', error, info?.componentStack)
    if (isKioskPath(window.location.pathname)) {
      this.setState({ secondsLeft: KIOSK_AUTO_RELOAD_SECONDS })
      this.timer = window.setInterval(() => {
        this.setState(({ secondsLeft }) => {
          if (secondsLeft <= 1) {
            window.clearInterval(this.timer)
            window.location.reload()
            return { secondsLeft: 0 }
          }
          return { secondsLeft: secondsLeft - 1 }
        })
      }, 1000)
    }
  }

  componentWillUnmount() {
    if (this.timer) window.clearInterval(this.timer)
  }

  render() {
    const { error, secondsLeft } = this.state
    if (!error) return this.props.children

    return (
      <EuiPageTemplate minHeight="100vh" panelled={false}>
        <EuiPageTemplate.Section alignment="center">
          <EuiEmptyPrompt
            data-test-subj="error-boundary"
            iconType="warning"
            color="danger"
            title={<h2>{i18n.t('error_boundary.title')}</h2>}
            body={(
              <>
                <p>{i18n.t('error_boundary.body')}</p>
                {secondsLeft !== null ? (
                  <EuiText size="s" color="subdued">
                    <p>{i18n.t('error_boundary.auto_reload', { seconds: secondsLeft })}</p>
                  </EuiText>
                ) : null}
              </>
            )}
            actions={(
              <EuiButton fill iconType="refresh" data-test-subj="error-boundary-reload" onClick={() => window.location.reload()}>
                {i18n.t('error_boundary.reload')}
              </EuiButton>
            )}
          />
        </EuiPageTemplate.Section>
      </EuiPageTemplate>
    )
  }
}
