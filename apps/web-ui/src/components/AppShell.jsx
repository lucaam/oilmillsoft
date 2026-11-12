import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Outlet } from 'react-router-dom'
import {
  EuiAvatar,
  EuiButton,
  EuiCallOut,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFormRow,
  EuiHeader,
  EuiHeaderLogo,
  EuiHeaderSection,
  EuiHeaderSectionItem,
  EuiHeaderSectionItemButton,
  EuiHorizontalRule,
  EuiPageTemplate,
  EuiPopover,
  EuiSelect,
  EuiSwitch,
  EuiText,
  EuiTitle,
  useIsWithinBreakpoints,
} from '@elastic/eui'
import Navigation from './Navigation'
import UndoButton from './UndoButton'
import SyncBanner from '../offline/SyncBanner'
import SyncIndicator from '../offline/SyncIndicator'
import useLayoutMode, { TOUCH_MODES, TOUCH_TARGET, useTouchModePreference } from '../hooks/useLayoutMode'

// The milling tablet (role `tablet`, touch) needs the whole width for the queue board: its
// sidebar starts closed and the toggle in the header opens it (docs/specs/fase-2-ux-offline.md §2.4).
const SIDEBAR_CLOSED_IN_TOUCH_ROLES = ['tablet']

export default function AppShell({
  branding,
  currentPage,
  user,
  error,
  openPanel,
  unreadCount,
  handleLogout,
  colorMode,
  toggleColorMode,
  onLanguageChange,
}) {
  const { t, i18n } = useTranslation()
  // below 992 px the navigation is a menu in the header, from 992 px a sidebar
  const compactViewport = useIsWithinBreakpoints(['xs', 's', 'm'])
  const { layout, touch } = useLayoutMode()
  const [touchMode, setTouchMode] = useTouchModePreference()
  const [navOpen, setNavOpen] = useState(false)
  // null until the user toggles it: the default follows the device (touch) and the role
  const [sidebarChoice, setSidebarChoice] = useState(null)
  const [userMenuOpen, setUserMenuOpen] = useState(false)
  const userName = user?.first_name || user?.username || ''
  const sidebarOpen = sidebarChoice ?? !(touch && SIDEBAR_CLOSED_IN_TOUCH_ROLES.includes(user?.role))
  const target = touch ? TOUCH_TARGET : undefined

  return (
    <>
      <EuiHeader position="fixed">
        <EuiHeaderSection side="left">
          <EuiHeaderSectionItem>
            {compactViewport ? (
              <EuiPopover
                button={(
                  <EuiHeaderSectionItemButton
                    iconType={navOpen ? 'cross' : 'menu'}
                    data-test-subj="shell-nav-toggle"
                    aria-expanded={navOpen}
                    aria-label={navOpen ? t('shell.close_navigation') : t('shell.open_navigation')}
                    onClick={() => setNavOpen((value) => !value)}
                    css={target}
                  />
                )}
                isOpen={navOpen}
                closePopover={() => setNavOpen(false)}
                anchorPosition="downLeft"
              >
                <Navigation currentPage={currentPage} user={user} onNavigate={() => setNavOpen(false)} />
              </EuiPopover>
            ) : (
              <EuiHeaderSectionItemButton
                iconType="menu"
                data-test-subj="shell-sidebar-toggle"
                aria-label={sidebarOpen ? t('shell.hide_navigation') : t('shell.show_navigation')}
                aria-pressed={sidebarOpen}
                onClick={() => setSidebarChoice(!sidebarOpen)}
                css={target}
              />
            )}
          </EuiHeaderSectionItem>
          <EuiHeaderSectionItem>
            {/* on the phone the header keeps its room for undo, notifications and the user */}
            <EuiHeaderLogo iconType={branding.mill_logo_url || 'logoElastic'}>
              {layout === 'phone' ? null : branding.mill_name || t('brand')}
            </EuiHeaderLogo>
          </EuiHeaderSectionItem>
        </EuiHeaderSection>
        <EuiHeaderSection side="right">
          {/* renders its own EuiHeaderSectionItem (nothing until WP3) */}
          <SyncIndicator />
          <EuiHeaderSectionItem>
            <UndoButton currentPage={currentPage} />
          </EuiHeaderSectionItem>
          <EuiHeaderSectionItem>
            <EuiHeaderSectionItemButton
              iconType="bell"
              aria-label={t('notifications')}
              data-test-subj="shell-notifications"
              onClick={openPanel}
              notification={unreadCount > 0 ? unreadCount : undefined}
              css={target}
            />
          </EuiHeaderSectionItem>
          <EuiHeaderSectionItem>
            <EuiPopover
              button={(
                <EuiHeaderSectionItemButton aria-label={t('shell.user_menu')} data-test-subj="shell-user-menu" onClick={() => setUserMenuOpen((value) => !value)} css={target}>
                  <EuiAvatar name={userName || 'U'} size="s" />
                </EuiHeaderSectionItemButton>
              )}
              isOpen={userMenuOpen}
              closePopover={() => setUserMenuOpen(false)}
              anchorPosition="downRight"
              panelPaddingSize="m"
            >
              <EuiFlexGroup gutterSize="m" alignItems="center" responsive={false}>
                <EuiFlexItem grow={false}><EuiAvatar name={userName || 'U'} size="l" /></EuiFlexItem>
                <EuiFlexItem>
                  <EuiTitle size="xxs"><h3>{userName}</h3></EuiTitle>
                  <EuiText size="xs" color="subdued">{user?.role ? t(`role_${user.role}`, { defaultValue: user.role }) : ''}</EuiText>
                </EuiFlexItem>
              </EuiFlexGroup>
              <EuiHorizontalRule margin="m" />
              <EuiFormRow label={t('shell.language')} display={touch ? 'row' : 'rowCompressed'}>
                <EuiSelect
                  compressed={!touch}
                  data-test-subj="shell-language"
                  value={i18n.language}
                  onChange={(event) => onLanguageChange(event.target.value)}
                  options={[{ value: 'it', text: t('language.it') }, { value: 'en', text: t('language.en') }]}
                  css={target}
                />
              </EuiFormRow>
              {/* a preference of this device (localStorage), not of the person */}
              <EuiFormRow label={t('shell.touch_mode')} helpText={t('shell.touch_mode_help')} display={touch ? 'row' : 'rowCompressed'}>
                <EuiSelect
                  compressed={!touch}
                  data-test-subj="shell-touch-mode"
                  value={touchMode}
                  onChange={(event) => setTouchMode(event.target.value)}
                  options={TOUCH_MODES.map((mode) => ({ value: mode, text: t(`shell.touch_mode_${mode}`) }))}
                  css={target}
                />
              </EuiFormRow>
              <EuiFormRow display={touch ? 'row' : 'rowCompressed'}>
                <EuiSwitch compressed={!touch} label={t('shell.dark_mode')} data-test-subj="shell-dark-mode" checked={colorMode === 'dark'} onChange={toggleColorMode} />
              </EuiFormRow>
              <EuiHorizontalRule margin="m" />
              <EuiButton fullWidth iconType="logOut" data-test-subj="shell-logout" onClick={handleLogout} css={target}>{t('logout')}</EuiButton>
            </EuiPopover>
          </EuiHeaderSectionItem>
        </EuiHeaderSection>
      </EuiHeader>
      <EuiPageTemplate grow panelled restrictWidth={false} minHeight="100vh">
        {!compactViewport && sidebarOpen && (
          <EuiPageTemplate.Sidebar sticky paddingSize="m" data-test-subj="app-sidebar">
            <Navigation currentPage={currentPage} user={user} />
          </EuiPageTemplate.Sidebar>
        )}
        <SyncBanner />
        {error && (
          <EuiPageTemplate.Section paddingSize="m">
            <EuiCallOut color="danger" iconType="error" title={error} />
          </EuiPageTemplate.Section>
        )}
        <Outlet />
      </EuiPageTemplate>
    </>
  )
}
