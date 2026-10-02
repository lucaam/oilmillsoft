import React, { useEffect } from 'react'
import {
  EuiButton,
  EuiHeader,
  EuiHeaderLogo,
  EuiHeaderSection,
  EuiHeaderSectionItem,
  EuiHeaderSectionItemButton,
  EuiHorizontalRule,
  EuiPageTemplate,
  EuiPopover,
  EuiSelect,
  EuiSpacer,
  EuiSwitch,
  EuiText,
  useEuiTheme,
} from '@elastic/eui'
import Navigation from './Navigation'
import UndoButton from './UndoButton'

export default function AppShell({
  branding,
  currentPage,
  setCurrentPage,
  user,
  children,
  menuOpen,
  setMenuOpen,
  openPanel,
  unreadCount,
  handleLogout,
  colorMode,
  toggleColorMode,
  language,
  onLanguageChange,
  compactViewport,
  sidebarOpen,
  setSidebarOpen,
}) {
  const { euiTheme } = useEuiTheme()
  useEffect(() => {
    const root = document.documentElement.style
    root.setProperty('--oilmill-surface', euiTheme.colors.emptyShade)
    root.setProperty('--oilmill-border', euiTheme.colors.borderBasePlain)
  }, [euiTheme])

  return (
    <>
      <EuiHeader position="fixed">
        <EuiHeaderSection side="left">
          <EuiHeaderSectionItem>
            {compactViewport ? (
              <EuiPopover
                button={(
                  <EuiHeaderSectionItemButton
                    iconType={menuOpen ? 'cross' : 'menu'}
                    aria-label={menuOpen ? 'Close navigation' : 'Open navigation'}
                    onClick={() => setMenuOpen((value) => !value)}
                  />
                )}
                isOpen={menuOpen}
                closePopover={() => setMenuOpen(false)}
                anchorPosition="downLeft"
                panelPaddingSize="m"
              >
                <Navigation
                  currentPage={currentPage}
                  setCurrentPage={(page) => { setMenuOpen(false); setCurrentPage(page) }}
                  user={user}
                />
                <EuiHorizontalRule margin="m" />
                <EuiSelect
                  compressed
                  value={language}
                  onChange={(event) => onLanguageChange(event.target.value)}
                  options={[{ value: 'it', text: 'Italiano' }, { value: 'en', text: 'English' }]}
                  aria-label="Language"
                />
                <EuiSpacer size="m" />
                <EuiSwitch compressed label="Dark mode" checked={colorMode === 'dark'} onChange={toggleColorMode} />
                <EuiSpacer size="m" />
                <EuiButton fullWidth iconType="logOut" onClick={handleLogout}>Log out</EuiButton>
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
            <EuiHeaderLogo iconType="logoElastic" href="#/dashboard">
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
        </EuiHeaderSection>
      </EuiHeader>
      <EuiPageTemplate
        grow
        panelled
        paddingSize="l"
        restrictWidth={false}
        minHeight="100vh"
        offset={64}
        contentBorder
      >
      {!compactViewport && sidebarOpen && <EuiPageTemplate.Sidebar sticky paddingSize="m">
        <Navigation
          currentPage={currentPage}
          setCurrentPage={(page) => { setMenuOpen(false); setCurrentPage(page) }}
          user={user}
          isOpenOnMobile={menuOpen}
          toggleOpenOnMobile={() => setMenuOpen((value) => !value)}
        />
        <EuiHorizontalRule margin="m" />
        <EuiText size="s">
          <strong>{user?.first_name || user?.username}</strong>
          <p>{user?.role}</p>
        </EuiText>
        <EuiSpacer size="m" />
        <EuiSelect
          compressed
          value={language}
          onChange={(event) => onLanguageChange(event.target.value)}
          options={[
            { value: 'it', text: 'Italiano' },
            { value: 'en', text: 'English' },
          ]}
          aria-label="Language"
        />
        <EuiSpacer size="m" />
        <EuiSwitch
          compressed
          label="Dark mode"
          checked={colorMode === 'dark'}
          onChange={toggleColorMode}
        />
        <EuiSpacer size="m" />
        <UndoButton user={user} currentPage={currentPage} />
        <EuiSpacer size="s" />
        <EuiButton fullWidth iconType="logOut" onClick={handleLogout}>
          Log out
        </EuiButton>
      </EuiPageTemplate.Sidebar>}
      <EuiPageTemplate.Section grow restrictWidth={false}>
        {children}
      </EuiPageTemplate.Section>
      </EuiPageTemplate>
    </>
  )
}
