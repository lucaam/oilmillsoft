import { Suspense, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Outlet } from 'react-router-dom'
import {
  ActionIcon, Anchor, AppShell as Shell, Avatar, Box, Button, Center, Divider, Flex, Group, Indicator, Loader, NativeSelect, Popover,
  ScrollArea, Stack, Switch, Text,
} from '@mantine/core'
import { IconBell, IconHelpCircle, IconLayoutSidebarLeftCollapse, IconLayoutSidebarLeftExpand, IconLogout, IconMenu2, IconX } from '@tabler/icons-react'
import Navigation from './Navigation'
import UndoButton from './UndoButton'
import BrandMark from './BrandMark'
import { HEADER_HEIGHT } from './headerHeight'
import SyncBanner from '../offline/SyncBanner'
import SyncIndicator from '../offline/SyncIndicator'
import InstallMenuItem, { InstallHelpModal } from '../features/pwa/InstallMenuItem'
import PushPrompt from '../features/pwa/PushPrompt'
import UpdateBanner from '../features/pwa/UpdateBanner'
import NovitaBanner from '../features/novita/NovitaBanner'
import useNovita from '../features/novita/useNovita'
import useLayoutMode, { TOUCH_MODES, isCompact, useBreakpoint, useTouchModePreference } from '../hooks/useLayoutMode'
import ErrorAlert from '../ui/ErrorAlert'
import { appVersion } from '../lib/appVersion'
import { manualUrl } from '../helpLinks'
import classes from './AppShell.module.css'

// The milling tablet needs the whole width for the queue board: its sidebar starts closed.
const SIDEBAR_CLOSED_IN_TOUCH_ROLES = ['tablet']
// The public TV board, which the shell holds for the staff who keep the full-screen views in it:
// never the news banner over it.
const PAGES_WITHOUT_NEWS = ['public_queue']

const chrome = { background: 'var(--app-chrome)', borderColor: 'var(--app-chrome-border)' }
const MAIN_ID = 'app-main'

// The keyboard's first stop, shown when it has the focus: past the header and the navigation
// straight to the page (WCAG 2.4.1). The address keeps no #: the focus moves, not the route.
function SkipLink() {
  const { t } = useTranslation()
  const skip = (event) => {
    event.preventDefault()
    document.getElementById(MAIN_ID)?.focus()
  }
  return (
    <Button component="a" href={`#${MAIN_ID}`} className={classes.skip} onClick={skip} data-test-subj="shell-skip-to-content">
      {t('shell.skip_to_content')}
    </Button>
  )
}

// The server's release when it told it (`app` of /auth/state/), else this bundle's.
function AppVersion({ app }) {
  const { t } = useTranslation()
  const { version, commit } = app?.version ? app : appVersion
  return (
    <Text size="xs" c="dimmed" ta="center" data-test-subj="shell-app-version">
      {commit ? t('common.app_version', { version, commit }) : t('common.app_version_no_commit', { version })}
    </Text>
  )
}

// onOpenNews: the dialog of the latest news, null when there are none; buttonRef: the menu's button
function UserMenu({ user, app, colorMode, toggleColorMode, onLanguageChange, onLogout, onOpenNews, buttonRef }) {
  const { t, i18n } = useTranslation()
  const [open, setOpen] = useState(false)
  const [touchMode, setTouchMode] = useTouchModePreference()
  const userName = user?.first_name || user?.username || ''
  return (
    <>
    <Popover opened={open} onChange={setOpen} position="bottom-end" width={280} shadow="md">
      <Popover.Target>
        <ActionIcon ref={buttonRef} variant="subtle" radius="xl" aria-label={t('shell.user_menu')} data-test-subj="shell-user-menu" onClick={() => setOpen((value) => !value)}>
          <Avatar name={userName || 'U'} color="brand" size={30} />
        </ActionIcon>
      </Popover.Target>
      <Popover.Dropdown>
        <Stack gap="sm">
          <Group gap="sm" wrap="nowrap">
            <Avatar name={userName || 'U'} color="brand" />
            <Box miw={0}>
              <Text fw={600} truncate>{userName}</Text>
              <Text size="xs" c="dimmed">{user?.role ? t(`role_${user.role}`, { defaultValue: user.role }) : ''}</Text>
            </Box>
          </Group>
          <Divider />
          <NativeSelect
            label={t('shell.language')}
            data-test-subj="shell-language"
            value={i18n.language}
            onChange={(event) => onLanguageChange(event.currentTarget.value)}
            data={[{ value: 'it', label: t('language.it') }, { value: 'en', label: t('language.en') }]}
          />
          <NativeSelect
            label={t('shell.touch_mode')}
            description={t('shell.touch_mode_help')}
            data-test-subj="shell-touch-mode"
            value={touchMode}
            onChange={(event) => setTouchMode(event.currentTarget.value)}
            data={TOUCH_MODES.map((mode) => ({ value: mode, label: t(`shell.touch_mode_${mode}`) }))}
          />
          <Switch label={t('shell.dark_mode')} data-test-subj="shell-dark-mode" checked={colorMode === 'dark'} onChange={toggleColorMode} />
          <Divider />
          <InstallMenuItem onSelect={() => setOpen(false)} />
          <Anchor href={manualUrl()} target="_blank" rel="noopener" size="sm" display="inline-flex" mih="var(--app-touch-target)" data-test-subj="shell-help">
            <Group gap={6} wrap="nowrap"><IconHelpCircle size={16} />{t('ui.help')}</Group>
          </Anchor>
          <Button variant="default" fullWidth leftSection={<IconLogout size={16} />} data-test-subj="shell-logout" onClick={onLogout}>{t('logout')}</Button>
          <Group justify="center" gap="xs">
            <AppVersion app={app} />
            {onOpenNews && (
              <Anchor
                component="button"
                type="button"
                size="xs"
                display="inline-flex"
                mih="var(--app-touch-target)"
                data-test-subj="shell-novita"
                onClick={() => {
                  setOpen(false)
                  onOpenNews()
                }}
              >
                <Flex component="span" align="center">{t('novita.menu')}</Flex>
              </Anchor>
            )}
          </Group>
        </Stack>
      </Popover.Dropdown>
    </Popover>
    <InstallHelpModal />
    </>
  )
}

export default function AppShell({
  branding,
  currentPage,
  user,
  app = null,
  error,
  openPanel,
  unreadCount,
  handleLogout,
  colorMode,
  toggleColorMode,
  onLanguageChange,
}) {
  const { t } = useTranslation()
  const { layout, touch } = useLayoutMode()
  const compact = isCompact(useBreakpoint())
  const [navOpen, setNavOpen] = useState(false)
  // null until the user chooses: the default follows the device and the role
  const [sidebarChoice, setSidebarChoice] = useState(null)
  const sidebarOpen = sidebarChoice ?? !(touch && SIDEBAR_CLOSED_IN_TOUCH_ROLES.includes(user?.role))
  const showNav = compact ? navOpen : sidebarOpen
  const novita = useNovita(app)
  const userMenuButton = useRef(null)

  return (
    <Shell
      header={{ height: HEADER_HEIGHT }}
      navbar={{ width: 252, breakpoint: 992, collapsed: { mobile: !navOpen, desktop: !sidebarOpen } }}
      padding={0}
    >
      <SkipLink />
      <Shell.Header style={chrome} data-test-subj="shell-header">
        <Group h="100%" px="sm" justify="space-between" wrap="nowrap" gap="xs">
          <Group gap="xs" wrap="nowrap" miw={0}>
            {compact ? (
              <ActionIcon
                variant="subtle"
                color="gray"
                data-test-subj="shell-nav-toggle"
                aria-expanded={navOpen}
                aria-label={navOpen ? t('shell.close_navigation') : t('shell.open_navigation')}
                onClick={() => setNavOpen((value) => !value)}
              >
                {navOpen ? <IconX size={20} /> : <IconMenu2 size={20} />}
              </ActionIcon>
            ) : (
              <ActionIcon
                variant="subtle"
                color="gray"
                data-test-subj="shell-sidebar-toggle"
                aria-label={sidebarOpen ? t('shell.hide_navigation') : t('shell.show_navigation')}
                aria-pressed={sidebarOpen}
                onClick={() => setSidebarChoice(!sidebarOpen)}
              >
                {sidebarOpen ? <IconLayoutSidebarLeftCollapse size={20} /> : <IconLayoutSidebarLeftExpand size={20} />}
              </ActionIcon>
            )}
            <BrandMark branding={branding} label={layout === 'phone' ? null : branding.mill_name || t('brand')} />
          </Group>
          <Group gap={4} wrap="nowrap">
            <SyncIndicator />
            <UndoButton currentPage={currentPage} />
            <Indicator disabled={!unreadCount} label={unreadCount} size={16} color="red" offset={6}>
              <ActionIcon variant="subtle" color="gray" aria-label={t('notifications')} data-test-subj="shell-notifications" onClick={openPanel}>
                <IconBell size={20} />
              </ActionIcon>
            </Indicator>
            <UserMenu
              user={user}
              app={app}
              colorMode={colorMode}
              toggleColorMode={toggleColorMode}
              onLanguageChange={onLanguageChange}
              onLogout={handleLogout}
              onOpenNews={novita.latest.length > 0 ? novita.openLatest : null}
              buttonRef={userMenuButton}
            />
          </Group>
        </Group>
      </Shell.Header>
      {showNav && (
        <Shell.Navbar p="xs" style={chrome} data-test-subj="app-sidebar">
          <Shell.Section grow component={ScrollArea} type="scroll">
            <Navigation currentPage={currentPage} user={user} onNavigate={() => setNavOpen(false)} />
          </Shell.Section>
        </Shell.Navbar>
      )}
      <Shell.Main id={MAIN_ID} tabIndex={-1} className={classes.main} style={{ background: 'var(--app-page)', '--app-header-height': `${HEADER_HEIGHT}px` }}>
        <SyncBanner />
        <UpdateBanner />
        <NovitaBanner novita={novita} showBanner={!PAGES_WITHOUT_NEWS.includes(currentPage)} returnFocusTo={userMenuButton} />
        <PushPrompt user={user} />
        {error && <Box px={{ base: 'md', md: 'xl' }} pt="md"><ErrorAlert error={error} /></Box>}
        <Suspense fallback={<Center py="xl"><Loader /></Center>}>
          <Outlet />
        </Suspense>
      </Shell.Main>
    </Shell>
  )
}
