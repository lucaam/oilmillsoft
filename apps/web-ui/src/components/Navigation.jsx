import React from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { EuiIcon, EuiSideNav } from '@elastic/eui'
import { ROUTES, canAccess } from '../routes'

export default function Navigation({ currentPage, user, onNavigate }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const items = ROUTES
    .filter((route) => canAccess(route, user?.role, user))
    .map((route) => ({
      id: route.id,
      name: t(`nav.${route.id}`),
      icon: <EuiIcon type={route.icon} />,
      isSelected: currentPage === route.id,
      href: route.path,
      onClick: (event) => {
        event.preventDefault()
        navigate(route.path)
        onNavigate?.()
      },
    }))

  return (
    <EuiSideNav
      aria-label={t('navigation.title', { defaultValue: 'Navigazione principale' })}
      heading={t('navigation.title', { defaultValue: 'Navigazione principale' })}
      headingProps={{ screenReaderOnly: true }}
      items={items}
      mobileBreakpoints={[]}
      truncate
    />
  )
}
