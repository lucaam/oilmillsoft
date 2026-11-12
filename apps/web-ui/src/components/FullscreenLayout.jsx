import { useState } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiButtonEmpty,
  EuiContextMenuItem,
  EuiContextMenuPanel,
  EuiHeader,
  EuiHeaderLogo,
  EuiHeaderSection,
  EuiHeaderSectionItem,
  EuiPageTemplate,
  EuiPopover,
} from '@elastic/eui'
import { ROUTES, canAccess, routeForPath } from '../routes'
import SyncBanner from '../offline/SyncBanner'
import SyncIndicator from '../offline/SyncIndicator'

// Fullscreen views (tablet, forklift, TV) still need a way to reach the other pages the
// role can use and to log out: without it a forklift driver was trapped on the tablet view.
export default function FullscreenLayout({ branding, landingPath, user, onLogout }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const location = useLocation()
  const route = routeForPath(location.pathname)
  const [menuOpen, setMenuOpen] = useState(false)
  const menuItems = ROUTES
    .filter((item) => canAccess(item, user?.role, user) && item.path !== location.pathname)
    .map((item) => (
      <EuiContextMenuItem
        key={item.id}
        icon={item.icon}
        data-test-subj={`fullscreen-nav-${item.id}`}
        onClick={() => { setMenuOpen(false); navigate(item.path) }}
      >
        {t(`nav.${item.id}`)}
      </EuiContextMenuItem>
    ))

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
            <EuiButtonEmpty size="s" iconType="chevronSingleLeft" data-test-subj="fullscreen-back" onClick={() => (window.history.length > 1 ? navigate(-1) : navigate(landingPath))}>
              {t('common.back')}
            </EuiButtonEmpty>
          </EuiHeaderSectionItem>
          <EuiHeaderSectionItem>
            <EuiButton size="s" iconType="home" data-test-subj="fullscreen-home" onClick={() => navigate(landingPath)}>{t('common.home')}</EuiButton>
          </EuiHeaderSectionItem>
          {menuItems.length > 0 && (
            <EuiHeaderSectionItem>
              <EuiPopover
                button={(
                  <EuiButtonEmpty size="s" iconType="menu" data-test-subj="fullscreen-nav-menu" onClick={() => setMenuOpen((open) => !open)}>
                    {t('common.menu')}
                  </EuiButtonEmpty>
                )}
                isOpen={menuOpen}
                closePopover={() => setMenuOpen(false)}
                panelPaddingSize="none"
                anchorPosition="downRight"
                aria-label={t('common.navigation')}
              >
                <EuiContextMenuPanel size="m" items={menuItems} />
              </EuiPopover>
            </EuiHeaderSectionItem>
          )}
          <EuiHeaderSectionItem>
            <EuiButtonEmpty size="s" iconType="exit" color="danger" data-test-subj="fullscreen-logout" onClick={onLogout}>
              {t('logout')}
            </EuiButtonEmpty>
          </EuiHeaderSectionItem>
        </EuiHeaderSection>
      </EuiHeader>
      <EuiPageTemplate panelled={false} grow restrictWidth={false} minHeight="100vh">
        <SyncBanner />
        <Outlet />
      </EuiPageTemplate>
    </>
  )
}
