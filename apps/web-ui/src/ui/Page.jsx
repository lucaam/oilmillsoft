import { useCallback, useEffect, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Anchor, Box, Flex, Group, Stack, Tabs, Text, Title } from '@mantine/core'
import { IconHelpCircle } from '@tabler/icons-react'
import { useTranslation } from 'react-i18next'
import useLayoutMode from '../hooks/useLayoutMode'
import { helpUrlFor } from '../helpLinks'
import classes from './Page.module.css'

// The tab of a page in the address (?tab=), so a reload or a link opens the same one.
// Returns [tab, setTab]; an unknown value falls back to the first of `values`.
export function useTabParam(values, { param = 'tab', fallback = values[0] } = {}) {
  const [searchParams, setSearchParams] = useSearchParams()
  const current = searchParams.get(param)
  const tab = values.includes(current) ? current : fallback
  const setTab = useCallback((next) => {
    setSearchParams((previous) => {
      const params = new URLSearchParams(previous)
      if (next === fallback) params.delete(param)
      else params.set(param, next)
      return params
    }, { replace: true })
  }, [setSearchParams, param, fallback])
  return [tab, setTab]
}

// Every page of the app: the title, at most one line of description (what the page is for, or
// its live state: "13 pesate · aggiornato alle 14:15"), the actions with the primary one last,
// the tabs, the help link to the manual.
//   tabs: [{ value, label, 'data-test-subj'?, badge? }] with `tab` and `onTabChange`
//   help: the route id of the manual page; `tab` refines it
export default function Page({
  title,
  description,
  badge,
  actions,
  tabs,
  tab,
  onTabChange,
  help,
  children,
  'data-test-subj': testSubj,
}) {
  const { t } = useTranslation()
  const helpUrl = help ? helpUrlFor(help, tab) : null
  const phone = useLayoutMode().layout === 'phone'
  const tabList = useRef(null)
  // a tab opened from a link may be past the edge of the line: it comes to its middle
  useEffect(() => {
    const list = tabList.current
    const active = list?.querySelector('[aria-selected="true"]')
    if (phone && active) list.scrollLeft = active.offsetLeft - (list.clientWidth - active.offsetWidth) / 2
  }, [phone, tab])
  return (
    <Stack gap="lg" px={{ base: 'md', md: 'xl' }} py={{ base: 'md', md: 'lg' }} data-test-subj={testSubj}>
      <Box>
        <Group justify="space-between" align="flex-start" gap="md" wrap="wrap">
          <Box miw={0} style={{ flex: '1 1 18rem' }}>
            {/* the badge goes under the title rather than over the actions */}
            <Group gap="sm" align="center" wrap="wrap">
              <Title order={1} size="h2" lh={1.2}>{title}</Title>
              {badge}
            </Group>
            {description && <Text size="sm" c="dimmed" mt={4} data-test-subj="page-description">{description}</Text>}
          </Box>
          {(actions || helpUrl) && (
            // under the title on a phone they start from the left, beside it from the right
            <Flex gap="sm" align="center" justify={{ base: 'flex-start', sm: 'flex-end' }} wrap="wrap">
              {helpUrl && (
                <Anchor href={helpUrl} target="_blank" rel="noopener" size="sm" display="inline-flex" mih="var(--app-touch-target)" data-test-subj="page-help">
                  <Group gap={4} wrap="nowrap"><IconHelpCircle size={16} />{t('ui.help_page')}</Group>
                </Anchor>
              )}
              {actions}
            </Flex>
          )}
        </Group>
        {tabs?.length > 0 && (
          <Tabs value={tab} onChange={(value) => value && onTabChange?.(value)} mt="md" keepMounted={false}>
            <Tabs.List ref={tabList} className={classes.tabs} mod={{ scroll: phone }}>
              {tabs.map((item) => (
                <Tabs.Tab key={item.value} value={item.value} rightSection={item.badge} data-test-subj={item['data-test-subj']}>
                  {item.label}
                </Tabs.Tab>
              ))}
            </Tabs.List>
          </Tabs>
        )}
      </Box>
      {children}
    </Stack>
  )
}
