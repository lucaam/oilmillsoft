import React from 'react'
import { Button, Center, Stack, Text, Title } from '@mantine/core'
import { IconRefresh } from '@tabler/icons-react'
import Leaf from '../ui/Leaf'
import i18n from '../i18n'
import { isChunkLoadFailure } from '../pwa/repair'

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
    // a page that does not load even after the automatic reload: the app shell is what failed,
    // and the root boundary can download it again (pwa/repair)
    if (isChunkLoadFailure(error)) throw error

    return (
      <Center mih="100vh" p="md">
        <Stack align="center" gap="sm" maw={480} ta="center" data-test-subj="error-boundary">
          <Leaf size={44} color="red" shade={4} />
          <Title order={2} size="h3">{i18n.t('error_boundary.title')}</Title>
          <Text size="sm">{i18n.t('error_boundary.body')}</Text>
          {secondsLeft !== null && <Text size="sm" c="dimmed">{i18n.t('error_boundary.auto_reload', { count: secondsLeft })}</Text>}
          <Button variant="filled" leftSection={<IconRefresh size={16} />} data-test-subj="error-boundary-reload" onClick={() => window.location.reload()}>
            {i18n.t('error_boundary.reload')}
          </Button>
        </Stack>
      </Center>
    )
  }
}
