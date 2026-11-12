import React, { useState } from 'react'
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
  const compactViewport = useIsWithinBreakpoints(['xs', 's', 'm'])
  const [navOpen, setNavOpen] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [userMenuOpen, setUserMenuOpen] = useState(false)
  const userName = user?.first_name || user?.username || ''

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
                onClick={() => setSidebarOpen((value) => !value)}
              />
            )}
          </EuiHeaderSectionItem>
          <EuiHeaderSectionItem>
            <EuiHeaderLogo iconType={branding.mill_logo_url || 'logoElastic'}>
              {branding.mill_name || t('brand')}
            </EuiHeaderLogo>
          </EuiHeaderSectionItem>
        </EuiHeaderSection>
        <EuiHeaderSection side="right">
          {/* renders its own EuiHeaderSectionItem (nothing until WP3) */}
          <SyncIndicator />
          <EuiHeaderSectionItem>
            <EuiHeaderSectionItemButton
              iconType="bell"
              aria-label={t('notifications')}
              data-test-subj="shell-notifications"
              onClick={openPanel}
              notification={unreadCount > 0 ? unreadCount : undefined}
            />
          </EuiHeaderSectionItem>
          <EuiHeaderSectionItem>
            <EuiPopover
              button={(
                <EuiHeaderSectionItemButton aria-label={t('shell.user_menu')} data-test-subj="shell-user-menu" onClick={() => setUserMenuOpen((value) => !value)}>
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
              <EuiFormRow label={t('shell.language')} display="rowCompressed">
                <EuiSelect
                  compressed
                  data-test-subj="shell-language"
                  value={i18n.language}
                  onChange={(event) => onLanguageChange(event.target.value)}
                  options={[{ value: 'it', text: t('language.it') }, { value: 'en', text: t('language.en') }]}
                />
              </EuiFormRow>
              <EuiFormRow display="rowCompressed">
                <EuiSwitch compressed label={t('shell.dark_mode')} data-test-subj="shell-dark-mode" checked={colorMode === 'dark'} onChange={toggleColorMode} />
              </EuiFormRow>
              <EuiHorizontalRule margin="m" />
              {compactViewport && <><UndoButton user={user} currentPage={currentPage} /><EuiHorizontalRule margin="m" /></>}
              <EuiButton fullWidth iconType="logOut" data-test-subj="shell-logout" onClick={handleLogout}>{t('logout')}</EuiButton>
            </EuiPopover>
          </EuiHeaderSectionItem>
        </EuiHeaderSection>
      </EuiHeader>
      <EuiPageTemplate grow panelled restrictWidth={false} minHeight="100vh">
        {!compactViewport && sidebarOpen && (
          <EuiPageTemplate.Sidebar sticky paddingSize="m" data-test-subj="app-sidebar">
            <Navigation currentPage={currentPage} user={user} />
            <EuiHorizontalRule margin="m" />
            <UndoButton user={user} currentPage={currentPage} />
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
