import { useState } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiButtonEmpty,
  EuiHeader,
  EuiHeaderLogo,
  EuiHeaderSection,
  EuiHeaderSectionItem,
  EuiIcon,
  EuiKeyPadMenu,
  EuiKeyPadMenuItem,
  EuiPageTemplate,
  EuiPopover,
  useIsWithinBreakpoints,
} from '@elastic/eui'
import { ROUTES, canAccess, routeForPath } from '../routes'
import useLayoutMode, { TOUCH_TARGET } from '../hooks/useLayoutMode'
import UndoButton from './UndoButton'
import SyncBanner from '../offline/SyncBanner'
import SyncIndicator from '../offline/SyncIndicator'

// Fullscreen views (tablet, forklift, TV) still need a way to reach the other pages the
// role can use and to log out: without it a forklift driver was trapped on the tablet view.
// The menu is a key pad (96 px tiles, for gloves and dirty fingers); in touch mode the header
// buttons are 48 px; below 992 px back, home and logout move into the key pad, so the header
// keeps the undo and the menu (docs/specs/fase-2-ux-offline.md §2.4).
export default function FullscreenLayout({ branding, landingPath, user, onLogout }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const location = useLocation()
  const route = routeForPath(location.pathname)
  const compact = useIsWithinBreakpoints(['xs', 's', 'm'])
  const { touch } = useLayoutMode()
  const [menuOpen, setMenuOpen] = useState(false)
  const buttonSize = touch ? 'm' : 's'
  const target = touch ? TOUCH_TARGET : undefined
  const pages = ROUTES.filter((item) => canAccess(item, user?.role, user) && item.path !== location.pathname)

  const goBack = () => (window.history.length > 1 ? navigate(-1) : navigate(landingPath))
  const goHome = () => navigate(landingPath)
  const fromMenu = (action) => () => {
    setMenuOpen(false)
    action()
  }

  const tiles = [
    ...pages.map((item) => (
      <EuiKeyPadMenuItem
        key={item.id}
        label={t(`nav.${item.id}`)}
        href={item.path}
        data-test-subj={`fullscreen-nav-${item.id}`}
        onClick={(event) => {
          event.preventDefault()
          fromMenu(() => navigate(item.path))()
        }}
      >
        <EuiIcon type={item.icon} size="l" />
      </EuiKeyPadMenuItem>
    )),
    ...(compact ? [
      <EuiKeyPadMenuItem key="back" label={t('common.back')} data-test-subj="fullscreen-back" onClick={fromMenu(goBack)}>
        <EuiIcon type="chevronSingleLeft" size="l" />
      </EuiKeyPadMenuItem>,
      <EuiKeyPadMenuItem key="home" label={t('common.home')} data-test-subj="fullscreen-home" onClick={fromMenu(goHome)}>
        <EuiIcon type="home" size="l" />
      </EuiKeyPadMenuItem>,
      <EuiKeyPadMenuItem key="logout" label={t('logout')} data-test-subj="fullscreen-logout" onClick={fromMenu(onLogout)}>
        <EuiIcon type="exit" size="l" color="danger" />
      </EuiKeyPadMenuItem>,
    ] : []),
  ]

  return (
    <>
      <EuiHeader position="fixed">
        <EuiHeaderSection side="left">
          <EuiHeaderSectionItem>
            <EuiHeaderLogo iconType={branding.mill_logo_url || 'logoElastic'}>
              {route ? t(`nav.${route.id}`) : branding.mill_name}
            </EuiHeaderLogo>
          </EuiHeaderSectionItem>
        </EuiHeaderSection>
        <EuiHeaderSection side="right">
          {/* renders its own EuiHeaderSectionItem (nothing until WP3) */}
          <SyncIndicator />
          <EuiHeaderSectionItem>
            <UndoButton currentPage={route?.id} />
          </EuiHeaderSectionItem>
          {!compact && (
            <>
              <EuiHeaderSectionItem>
                <EuiButtonEmpty size={buttonSize} iconType="chevronSingleLeft" data-test-subj="fullscreen-back" onClick={goBack} css={target}>
                  {t('common.back')}
                </EuiButtonEmpty>
              </EuiHeaderSectionItem>
              <EuiHeaderSectionItem>
                <EuiButton size={buttonSize} iconType="home" data-test-subj="fullscreen-home" onClick={goHome} css={target}>{t('common.home')}</EuiButton>
              </EuiHeaderSectionItem>
            </>
          )}
          {tiles.length > 0 && (
            <EuiHeaderSectionItem>
              <EuiPopover
                button={(
                  <EuiButtonEmpty size={buttonSize} iconType="menu" data-test-subj="fullscreen-nav-menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((open) => !open)} css={target}>
                    {t('common.menu')}
                  </EuiButtonEmpty>
                )}
                isOpen={menuOpen}
                closePopover={() => setMenuOpen(false)}
                panelPaddingSize="s"
                anchorPosition="downRight"
                aria-label={t('common.navigation')}
              >
                <EuiKeyPadMenu aria-label={t('common.navigation')} data-test-subj="fullscreen-nav-keypad">{tiles}</EuiKeyPadMenu>
              </EuiPopover>
            </EuiHeaderSectionItem>
          )}
          {!compact && (
            <EuiHeaderSectionItem>
              <EuiButtonEmpty size={buttonSize} iconType="exit" color="danger" data-test-subj="fullscreen-logout" onClick={onLogout} css={target}>
                {t('logout')}
              </EuiButtonEmpty>
            </EuiHeaderSectionItem>
          )}
        </EuiHeaderSection>
      </EuiHeader>
      <EuiPageTemplate panelled={false} grow restrictWidth={false} minHeight="100vh">
        <SyncBanner />
        <Outlet />
      </EuiPageTemplate>
    </>
  )
}
