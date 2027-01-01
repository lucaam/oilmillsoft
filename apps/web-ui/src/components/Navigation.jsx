import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Box, Collapse, Group, NavLink, Stack, Text, UnstyledButton } from '@mantine/core'
import { IconChevronDown } from '@tabler/icons-react'
import { ROUTES, SECTIONS, canAccess } from '../routes'

// Up to this many pages the list needs no groups (tablet, forklift, viewer).
const FLAT_UP_TO = 8
const COLLAPSED_KEY = 'oilmill-nav-collapsed'

function readCollapsed() {
  try {
    const stored = JSON.parse(window.localStorage.getItem(COLLAPSED_KEY) || '[]')
    return Array.isArray(stored) ? stored.filter((id) => SECTIONS.includes(id)) : []
  } catch {
    return []
  }
}

function NavItem({ route, active, onNavigate }) {
  const { t } = useTranslation()
  const Icon = route.icon
  return (
    <NavLink
      component={Link}
      to={route.path}
      label={t(`nav.${route.id}`)}
      leftSection={<Icon size={18} stroke={1.6} />}
      active={active}
      aria-current={active ? 'page' : undefined}
      onClick={onNavigate}
      data-test-subj={`shell-nav-item-${route.id}`}
    />
  )
}

// The pages of the user's role, grouped by section. A collapsed section stays collapsed on this
// device, except the one holding the current page.
export default function Navigation({ currentPage, user, onNavigate }) {
  const { t } = useTranslation()
  const [collapsed, setCollapsed] = useState(readCollapsed)
  const routes = ROUTES.filter((route) => canAccess(route, user?.role, user))

  const toggle = (section) => {
    setCollapsed((previous) => {
      const next = previous.includes(section) ? previous.filter((id) => id !== section) : [...previous, section]
      try {
        window.localStorage.setItem(COLLAPSED_KEY, JSON.stringify(next))
      } catch {
        // not remembered, still applied
      }
      return next
    })
  }

  const item = (route) => <NavItem key={route.id} route={route} active={currentPage === route.id} onNavigate={onNavigate} />

  return (
    <Box component="nav" aria-label={t('navigation.title')} data-test-subj="shell-nav">
      {routes.length <= FLAT_UP_TO ? (
        <Stack gap={2}>{routes.map(item)}</Stack>
      ) : (
        <Stack gap="sm">
          {SECTIONS.map((section) => {
            const entries = routes.filter((route) => route.section === section)
            if (entries.length === 0) return null
            const holdsCurrent = entries.some((route) => route.id === currentPage)
            const open = holdsCurrent || !collapsed.includes(section)
            return (
              <Box key={section}>
                <UnstyledButton
                  onClick={() => toggle(section)}
                  disabled={holdsCurrent}
                  aria-expanded={open}
                  w="100%"
                  mih="var(--app-touch-target)"
                  px="sm"
                  py={4}
                  data-test-subj={`shell-nav-section-${section}`}
                >
                  <Group justify="space-between" wrap="nowrap">
                    <Text size="xs" fw={650} c="dimmed" tt="uppercase" lts={0.6}>{t(`nav_sections.${section}`)}</Text>
                    {!holdsCurrent && (
                      <IconChevronDown
                        size={14}
                        color="var(--mantine-color-dimmed)"
                        style={{ transform: open ? 'none' : 'rotate(-90deg)', transition: 'transform 150ms' }}
                      />
                    )}
                  </Group>
                </UnstyledButton>
                <Collapse expanded={open}>
                  <Stack gap={2} mt={2}>{entries.map(item)}</Stack>
                </Collapse>
              </Box>
            )
          })}
        </Stack>
      )}
    </Box>
  )
}
