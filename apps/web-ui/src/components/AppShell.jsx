import React, { useState } from 'react'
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
  language,
  onLanguageChange,
}) {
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
                    aria-label={navOpen ? 'Close navigation' : 'Open navigation'}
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
                aria-label={sidebarOpen ? 'Hide navigation' : 'Show navigation'}
                aria-pressed={sidebarOpen}
                onClick={() => setSidebarOpen((value) => !value)}
              />
            )}
          </EuiHeaderSectionItem>
          <EuiHeaderSectionItem>
            <EuiHeaderLogo iconType={branding.mill_logo_url || 'logoElastic'}>
              {branding.mill_name || 'OilMill'}
            </EuiHeaderLogo>
          </EuiHeaderSectionItem>
        </EuiHeaderSection>
        <EuiHeaderSection side="right">
          <EuiHeaderSectionItem>
            <EuiHeaderSectionItemButton
              iconType="bell"
              aria-label="Notifications"
              onClick={openPanel}
              notification={unreadCount > 0 ? unreadCount : undefined}
            />
          </EuiHeaderSectionItem>
          <EuiHeaderSectionItem>
            <EuiPopover
              button={(
                <EuiHeaderSectionItemButton aria-label="User menu" onClick={() => setUserMenuOpen((value) => !value)}>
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
                  <EuiText size="xs" color="subdued">{user?.role}</EuiText>
                </EuiFlexItem>
              </EuiFlexGroup>
              <EuiHorizontalRule margin="m" />
              <EuiFormRow label="Language" display="rowCompressed">
                <EuiSelect
                  compressed
                  value={language}
                  onChange={(event) => onLanguageChange(event.target.value)}
                  options={[{ value: 'it', text: 'Italiano' }, { value: 'en', text: 'English' }]}
                />
              </EuiFormRow>
              <EuiFormRow display="rowCompressed">
                <EuiSwitch compressed label="Dark mode" checked={colorMode === 'dark'} onChange={toggleColorMode} />
              </EuiFormRow>
              <EuiHorizontalRule margin="m" />
              {compactViewport && <><UndoButton user={user} currentPage={currentPage} /><EuiHorizontalRule margin="m" /></>}
              <EuiButton fullWidth iconType="logOut" onClick={handleLogout}>Log out</EuiButton>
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
