import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { EuiIcon, EuiListGroup, EuiSideNav } from '@elastic/eui'
import { ROUTES, canAccess } from '../routes'
import useLayoutMode, { TOUCH_TARGET } from '../hooks/useLayoutMode'

// The role's pages (routes.jsx canAccess), in the sidebar and in the header menu of compact
// screens. In touch mode every entry is a 48 px link (EuiSideNav's are about 24 px).
export default function Navigation({ currentPage, user, onNavigate }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { touch } = useLayoutMode()
  const title = t('navigation.title')
  const routes = ROUTES.filter((route) => canAccess(route, user?.role, user))
  const go = (route) => (event) => {
    event.preventDefault()
    navigate(route.path)
    onNavigate?.()
  }

  if (touch) {
    return (
      <nav aria-label={title} data-test-subj="shell-nav-touch">
        <EuiListGroup
          maxWidth={false}
          listItems={routes.map((route) => ({
            label: t(`nav.${route.id}`),
            iconType: route.icon,
            href: route.path,
            isActive: currentPage === route.id,
            'aria-current': currentPage === route.id ? 'page' : undefined,
            onClick: go(route),
            css: TOUCH_TARGET,
            'data-test-subj': `shell-nav-item-${route.id}`,
          }))}
        />
      </nav>
    )
  }

  return (
    <EuiSideNav
      aria-label={title}
      heading={title}
      headingProps={{ screenReaderOnly: true }}
      items={routes.map((route) => ({
        id: route.id,
        name: t(`nav.${route.id}`),
        icon: <EuiIcon type={route.icon} />,
        isSelected: currentPage === route.id,
        href: route.path,
        onClick: go(route),
      }))}
      mobileBreakpoints={[]}
      truncate
    />
  )
}
