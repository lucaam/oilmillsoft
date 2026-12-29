import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Box, Button, Group, Skeleton, Stack, Text } from '@mantine/core'
import { IconFolderOpen, IconPlus, IconRefresh } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { apiFetch, onDataChanged } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { DataTable, ErrorAlert, StatusBadge } from '../../ui'
import NcFlyout from './NcFlyout'
import { NCS_PATH, NC_STATUSES, errorText, ncLabel } from './haccpApi'

// The non-conformities numbered per year, open, closed or all, each with what it involves; one is
// opened or created (haccp.write) in NcFlyout. Props: { user }
export default function NonConformitiesTab({ user }) {
  const { t } = useTranslation()
  const canWrite = can(user, 'haccp.write')
  const [state, setState] = useState('open')
  const [page, setPage] = useState(null)
  const [error, setError] = useState('')
  const [flyout, setFlyout] = useState(null) // { id|null }
  const mounted = useRef(true)

  const load = useCallback(async () => {
    try {
      const data = await apiFetch(`${NCS_PATH}?status=${state}&page_size=100`)
      if (!mounted.current) return
      setPage(data)
      setError('')
    } catch (err) {
      if (mounted.current) setError(errorText(err, 'haccp.ncs.load_failed'))
    }
  }, [state])

  useEffect(() => {
    mounted.current = true
    load()
    const stop = onDataChanged(['haccp.'], load)
    return () => {
      mounted.current = false
      stop()
    }
  }, [load])

  const columns = [
    { name: t('haccp.ncs.columns.number'), render: (nc) => <Text size="sm" fw={700} span data-test-subj="haccp-nc-label">{ncLabel(nc)}</Text> },
    { field: 'opened_at', name: t('haccp.ncs.columns.opened_at'), render: (value) => formatDateTime(value) },
    { field: 'description', name: t('haccp.ncs.columns.description'), truncateText: true },
    {
      name: t('haccp.ncs.columns.involves'),
      render: (nc) => [...nc.tanks.map((tank) => tank.code), ...nc.lots.map((lot) => lot.lot_code),
        ...nc.tickets.map((ticket) => t('haccp.ncs.ticket', { number: ticket.queue_number, campaign: ticket.campaign }))].join(', ') || '—',
    },
    {
      field: 'status',
      name: t('haccp.ncs.columns.status'),
      render: (status, nc) => (
        <Group gap={4} wrap="wrap">
          <StatusBadge tone={status === 'open' ? 'warning' : 'success'} data-test-subj="haccp-nc-row-status">{t(`haccp.ncs.status_${status}`)}</StatusBadge>
          {nc.verified_at && <StatusBadge>{t('haccp.ncs.verified')}</StatusBadge>}
        </Group>
      ),
    },
  ]
  const actions = [{
    name: t('haccp.registers.open'),
    render: (nc) => (
      <Button size="xs" variant="subtle" leftSection={<IconFolderOpen size={14} />} onClick={() => setFlyout({ id: nc.id })} data-test-subj="haccp-nc-open">
        {t('haccp.registers.open')}
      </Button>
    ),
  }]

  return (
    <Stack gap="md">
      <Group justify="space-between" align="center" wrap="wrap">
        <Button.Group role="group" aria-label={t('haccp.ncs.filter')} data-test-subj="haccp-nc-filter">
          {NC_STATUSES.map((id) => (
            <Button key={id} variant={state === id ? 'light' : 'default'} aria-pressed={state === id} onClick={() => setState(id)} data-test-subj={`haccp-nc-filter-${id}`}>
              {t(`haccp.ncs.filter_${id}`)}
            </Button>
          ))}
        </Button.Group>
        {canWrite && (
          <OnlineOnly>
            <Button variant="filled" leftSection={<IconPlus size={16} />} onClick={() => setFlyout({ id: null })} data-test-subj="haccp-nc-new">{t('haccp.ncs.new')}</Button>
          </OnlineOnly>
        )}
      </Group>
      {error && !page && (
        <ErrorAlert error={error} data-test-subj="haccp-ncs-error">
          <Button mt="xs" size="xs" variant="outline" color="red" leftSection={<IconRefresh size={14} />} onClick={load} data-test-subj="haccp-ncs-retry">
            {t('haccp.retry')}
          </Button>
        </ErrorAlert>
      )}
      {!error && !page && <Stack gap="xs">{[0, 1, 2, 3].map((row) => <Skeleton key={row} height={14} radius="sm" />)}</Stack>}
      {page && (
        <Box data-test-subj="haccp-nc-table">
          <DataTable items={page.results} columns={columns} actions={actions} searchable={false} stickyHeader={false} caption={t('haccp.page.tab_non_conformities')}
            noItemsMessage={t('haccp.ncs.empty')} rowProps={(nc) => ({ 'data-test-subj': `haccp-nc-row-${nc.id}` })} />
        </Box>
      )}
      {flyout && (
        <NcFlyout
          key={flyout.id ?? 'new'}
          user={user}
          ncId={flyout.id}
          onClose={() => setFlyout(null)}
          onSaved={(nc) => {
            if (!flyout.id) setFlyout({ id: nc.id })
            load()
          }}
        />
      )}
    </Stack>
  )
}
