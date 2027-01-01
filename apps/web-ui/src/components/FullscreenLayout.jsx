import { Suspense, useState } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Box, Button, Center, Group, Loader, Popover, SimpleGrid, Text, UnstyledButton } from '@mantine/core'
import { IconChevronLeft, IconDownload, IconHome, IconLogout, IconMenu2 } from '@tabler/icons-react'
import { ROUTES, canAccess, routeForPath } from '../routes'
import { isCompact, useBreakpoint } from '../hooks/useLayoutMode'
import UndoButton from './UndoButton'
import BrandMark from './BrandMark'
import { HEADER_HEIGHT } from './headerHeight'
import SyncBanner from '../offline/SyncBanner'
import SyncIndicator from '../offline/SyncIndicator'
import { InstallHelpModal, useInstallAction } from '../features/pwa/InstallMenuItem'
import PushPrompt from '../features/pwa/PushPrompt'
import UpdateBanner from '../features/pwa/UpdateBanner'

// 96 px tiles: the forklift driver taps them with gloves.
// tone: the state the icon is drawn in (the logout's danger), readable in either scheme
function Tile({ icon: Icon, label, tone, onClick, href, 'data-test-subj': testSubj }) {
  return (
    <UnstyledButton
      component={href ? 'a' : 'button'}
      href={href}
      onClick={(event) => {
        event.preventDefault()
        onClick()
      }}
      data-test-subj={testSubj}
      w={96}
      h={96}
      p="xs"
      style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: 'var(--mantine-radius-md)', border: '1px solid var(--mantine-color-default-border)', textAlign: 'center' }}
    >
      <Icon size={28} color={tone ? `var(--app-text-${tone})` : undefined} />
      <Text size="xs" lh={1.2} lineClamp={2}>{label}</Text>
    </UnstyledButton>
  )
}

// Tablet, forklift and TV views: full width, with a way to the role's other pages and to log
// out (a driver must never be trapped on one view). Below 992 px back, home and logout move into
// the menu so the header keeps the undo.
export default function FullscreenLayout({ branding, landingPath, user, onLogout }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const location = useLocation()
  const route = routeForPath(location.pathname)
  const compact = isCompact(useBreakpoint())
  const [menuOpen, setMenuOpen] = useState(false)
  // the yard's devices live in these views: installing must be reachable here too
  const install = useInstallAction()
  const pages = ROUTES.filter((item) => canAccess(item, user?.role, user) && item.path !== location.pathname)

  const goBack = () => (window.history.length > 1 ? navigate(-1) : navigate(landingPath))
  const goHome = () => navigate(landingPath)
  const fromMenu = (action) => () => {
    setMenuOpen(false)
    action()
  }

  const tiles = [
    ...pages.map((item) => (
      <Tile key={item.id} icon={item.icon} label={t(`nav.${item.id}`)} href={item.path} data-test-subj={`fullscreen-nav-${item.id}`} onClick={fromMenu(() => navigate(item.path))} />
    )),
    ...(install ? [
      <Tile key="install" icon={IconDownload} label={t('pwa.install.action')} data-test-subj="fullscreen-install" onClick={fromMenu(install)} />,
    ] : []),
    ...(compact ? [
      <Tile key="back" icon={IconChevronLeft} label={t('common.back')} data-test-subj="fullscreen-back" onClick={fromMenu(goBack)} />,
      <Tile key="home" icon={IconHome} label={t('common.home')} data-test-subj="fullscreen-home" onClick={fromMenu(goHome)} />,
      <Tile key="logout" icon={IconLogout} tone="danger" label={t('logout')} data-test-subj="fullscreen-logout" onClick={fromMenu(onLogout)} />,
    ] : []),
  ]

  return (
    <Box mih="100vh" style={{ background: 'var(--app-page)' }}>
      <Box
        component="header"
        h={HEADER_HEIGHT}
        px="sm"
        pos="fixed"
        top={0}
        left={0}
        right={0}
        style={{ zIndex: 100, background: 'var(--app-chrome)', borderBottom: '1px solid var(--app-chrome-border)' }}
        data-test-subj="shell-header"
      >
        <Group h="100%" justify="space-between" wrap="nowrap" gap="xs">
          <BrandMark branding={branding} label={route ? t(`nav.${route.id}`) : branding.mill_name} />
          <Group gap="xs" wrap="nowrap">
            <SyncIndicator />
            <UndoButton currentPage={route?.id} />
            {!compact && (
              <>
                <Button variant="subtle" leftSection={<IconChevronLeft size={18} />} data-test-subj="fullscreen-back" onClick={goBack}>{t('common.back')}</Button>
                <Button variant="light" leftSection={<IconHome size={18} />} data-test-subj="fullscreen-home" onClick={goHome}>{t('common.home')}</Button>
              </>
            )}
            {tiles.length > 0 && (
              <Popover opened={menuOpen} onChange={setMenuOpen} position="bottom-end" shadow="md">
                <Popover.Target>
                  <Button variant="subtle" leftSection={<IconMenu2 size={18} />} data-test-subj="fullscreen-nav-menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((open) => !open)}>
                    {t('common.menu')}
                  </Button>
                </Popover.Target>
                <Popover.Dropdown p="xs">
                  <SimpleGrid cols={3} spacing="xs" component="nav" aria-label={t('common.navigation')} data-test-subj="fullscreen-nav-keypad">{tiles}</SimpleGrid>
                </Popover.Dropdown>
              </Popover>
            )}
            {!compact && (
              <Button variant="subtle" color="red" leftSection={<IconLogout size={18} />} data-test-subj="fullscreen-logout" onClick={onLogout}>{t('logout')}</Button>
            )}
          </Group>
        </Group>
      </Box>
      <Box component="main" pt={HEADER_HEIGHT} style={{ '--app-header-height': `${HEADER_HEIGHT}px` }}>
        <SyncBanner />
        <InstallHelpModal />
        <UpdateBanner />
        <PushPrompt user={user} />
        <Suspense fallback={<Center py="xl"><Loader /></Center>}>
          <Outlet />
        </Suspense>
      </Box>
    </Box>
  )
}
