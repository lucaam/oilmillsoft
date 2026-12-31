import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ActionIcon, Box, Button, Group, Pagination, Paper, SimpleGrid, Skeleton, Stack, Text, Title, Tooltip } from '@mantine/core'
import { IconDownload, IconPrinter, IconRefresh, IconTruckDelivery } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { apiFetch, fetchPage, onDataChanged } from '../../lib/api'
import { formatDate, formatDateTime, formatKg, formatNumber } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { DataTable, ErrorAlert, Notice, ReasonModal, StatusBadge, notify } from '../../ui'
import { printDdt } from '../bottling/ddtPrint'
import { useSubmissionKeys } from '../credits/creditsApi'
import PomaceExitFlyout from './PomaceExitFlyout'
import PomaceMissing from './PomaceMissing'
import PomacePartite from './PomacePartite'
import { DdtModal, InventoryModal, OpeningModal, ReturnModal } from './PomaceForms'
import { PAGE_SIZE, POMACE, REASON_MIN, downloadFile, errorText, movementPath, warningsText } from './pomaceApi'

// The pomace register: the percentage declared to the SIAN (without it no production is recorded
// and every exit is refused), the book stock, the exits, the customers' returns and the
// inventories (byproducts.pomace), the opening balance and the reversals (stock.adjust). The
// SIAN drafts are never sent from here: the administrator confirms them in the SIAN register.
// Movements are reversed, never deleted: no undo. The `pomace.` events reload.
export default function PomaceTab({ user }) {
  const { t } = useTranslation()
  const submissions = useSubmissionKeys()
  const [summary, setSummary] = useState(null)
  const [movements, setMovements] = useState(null)
  const [count, setCount] = useState(0)
  const [page, setPage] = useState(0)
  const [inventories, setInventories] = useState([])
  const [error, setError] = useState('')
  const [dialog, setDialog] = useState(null) // { name, movement?, inventory? }
  const canWrite = can(user, 'byproducts.pomace')
  const canAdjust = can(user, 'stock.adjust')

  const load = useCallback(async () => {
    setError('')
    try {
      const [head, list, counts] = await Promise.all([
        apiFetch(POMACE.summary),
        fetchPage(POMACE.movements, { page: page + 1, pageSize: PAGE_SIZE }),
        apiFetch(`${POMACE.inventories}?page_size=10`),
      ])
      setSummary(head)
      setMovements(list.results)
      setCount(list.count)
      if (list.page !== page + 1) setPage(list.page - 1) // the page asked is gone: the first came
      setInventories(counts.results)
    } catch (err) {
      setError(errorText(err, 'pomace.load_failed'))
    }
  }, [page])

  useEffect(() => { load() }, [load])
  useEffect(() => onDataChanged(['pomace.'], load), [load])

  const done = (message, warnings = []) => {
    setDialog(null)
    if (warnings.length) notify.warning(message, warningsText(warnings))
    else notify.success(message)
    load()
  }

  const reverse = async (reason) => {
    const movement = dialog.movement
    try {
      await submissions.send(`reverse:${movement.id}`, (idempotencyKey) => apiFetch(`${movementPath(movement.id)}reverse/`, {
        method: 'POST', body: { reason }, idempotencyKey,
      }))
    } catch (err) {
      throw errorText(err, 'pomace.reverse_failed')
    }
    done(t('pomace.reversed'))
  }

  const voidInventory = async (reason) => {
    const inventory = dialog.inventory
    try {
      await submissions.send(`void:${inventory.id}`, (idempotencyKey) => apiFetch(`${POMACE.inventories}${inventory.id}/void/`, {
        method: 'POST', body: { reason }, idempotencyKey,
      }))
    } catch (err) {
      throw errorText(err, 'pomace.inventory.void_failed')
    }
    done(t('pomace.inventory.voided'))
  }

  const download = async (path, fallbackName) => {
    try {
      await downloadFile(path, fallbackName)
    } catch (err) {
      notify.error(errorText(err, 'pomace.download_failed'))
    }
  }

  const print = async (movement) => {
    try {
      await printDdt(movement.delivery_note)
    } catch (err) {
      notify.error(errorText(err, 'pomace.ddt.print_failed'))
    }
  }

  if (error && !summary) {
    return (
      <ErrorAlert error={error} data-test-subj="pomace-load-error">
        <Button mt="xs" size="xs" variant="outline" color="red" leftSection={<IconRefresh size={14} />} onClick={load} data-test-subj="pomace-retry">
          {t('pomace.retry')}
        </Button>
      </ErrorAlert>
    )
  }
  if (!summary || !movements) {
    return <Stack gap="xs" data-test-subj="pomace-loading">{[0, 1, 2, 3, 4, 5].map((row) => <Skeleton key={row} height={14} radius="sm" />)}</Stack>
  }

  const columns = [
    { field: 'occurred_at', name: t('pomace.columns.date'), render: (value) => formatDateTime(value) },
    {
      field: 'kind', name: t('pomace.columns.kind'),
      render: (kind, movement) => (
        <span data-test-subj={`pomace-kind-${movement.id}`}>
          {t(`pomace.kinds.${kind}`)}{movement.destination ? ` · ${t(`pomace.destinations.${movement.destination}`)}` : ''}
        </span>
      ),
    },
    { field: 'signed_kg', name: t('pomace.columns.kg'), align: 'right', render: (value, movement) => <span data-test-subj={`pomace-kg-${movement.id}`}>{formatKg(value)}</span> },
    { name: t('pomace.columns.subject'), render: (movement) => (movement.counterparty?.full_name || movement.owner?.full_name
      || (movement.ticket ? t('pomace.partita', { number: movement.ticket.queue_number }) : '—')) },
    {
      name: t('pomace.columns.sian'),
      render: (movement) => {
        if (movement.sian) {
          return (
            <StatusBadge tone={movement.sian.needs_code ? 'warning' : 'neutral'} data-test-subj={`pomace-sian-${movement.id}`}>
              {movement.sian.code || t('pomace.sian.needs_code')} · {t(`pomace.sian.status.${movement.sian.status}`, { defaultValue: movement.sian.status })}
            </StatusBadge>
          )
        }
        return movement.kind === 'theoretical_production' ? <Text size="xs" c="dimmed">{t('pomace.sian.none')}</Text> : '—'
      },
    },
    {
      name: t('pomace.columns.document'),
      render: (movement) => {
        if (movement.delivery_note) {
          return (
            <Group gap={4} wrap="nowrap">
              <Text size="xs" data-test-subj={`pomace-ddt-label-${movement.id}`}>
                {t('pomace.ddt.label', { label: movement.delivery_note.label })}{movement.delivery_note.status === 'voided' ? ` (${t('pomace.ddt.voided')})` : ''}
              </Text>
              {movement.delivery_note.status === 'issued' && (
                <Button size="compact-xs" variant="subtle" leftSection={<IconPrinter size={14} />} onClick={() => print(movement)}
                  data-test-subj={`pomace-ddt-print-${movement.id}`}>
                  {t('pomace.ddt.print')}
                </Button>
              )}
            </Group>
          )
        }
        if (movement.fir_number) {
          return (
            <Group gap={4} wrap="nowrap">
              <Text size="xs">{t('pomace.fir_label', { number: movement.fir_number, eer: movement.eer_code })}</Text>
              {movement.has_fir && (
                <Tooltip label={t('pomace.download_fir')}>
                  <ActionIcon size="sm" variant="subtle" aria-label={t('pomace.download_fir')} onClick={() => download(`${movementPath(movement.id)}fir/`, `fir-${movement.id}`)}
                    data-test-subj={`pomace-fir-download-${movement.id}`}>
                    <IconDownload size={16} />
                  </ActionIcon>
                </Tooltip>
              )}
            </Group>
          )
        }
        return '—'
      },
    },
  ]
  const actions = [
    {
      name: t('pomace.ddt.issue'),
      available: (movement) => canWrite && movement.ddt_allowed,
      render: (movement) => (
        <OnlineOnly showReason={false}>
          <Button size="xs" variant="subtle" leftSection={<IconTruckDelivery size={14} />} onClick={() => setDialog({ name: 'ddt', movement })}
            data-test-subj={`pomace-ddt-${movement.id}`}>
            {t('pomace.ddt.issue')}
          </Button>
        </OnlineOnly>
      ),
    },
    {
      name: t('pomace.reverse'),
      available: (movement) => canAdjust && movement.reversible,
      render: (movement) => (
        <OnlineOnly showReason={false}>
          <Button size="xs" variant="subtle" color="red" onClick={() => setDialog({ name: 'reverse', movement })} data-test-subj={`pomace-reverse-${movement.id}`}>
            {t('pomace.reverse')}
          </Button>
        </OnlineOnly>
      ),
    },
    {
      name: t('pomace.reversed_label'),
      available: (movement) => Boolean(movement.reversed_by_id),
      render: () => <Text size="xs" c="dimmed">{t('pomace.reversed_label')}</Text>,
    },
    {
      // a wet pomace spread on a plot: reversed only after voiding its spreading
      name: t('pomace.in_spreading_event', { id: '' }),
      available: (movement) => Boolean(movement.spreading_event_id),
      render: (movement) => (
        <Text size="xs" c="dimmed" data-test-subj={`pomace-in-event-${movement.id}`}>{t('pomace.in_spreading_event', { id: movement.spreading_event_id })}</Text>
      ),
    },
  ]

  const inventoryColumns = [
    { field: 'counted_on', name: t('pomace.columns.date'), render: (day) => formatDate(day) },
    { field: 'theoretical_kg', name: t('pomace.inventory.theoretical'), align: 'right', render: (value) => formatKg(value) },
    { field: 'physical_kg', name: t('pomace.inventory.physical'), align: 'right', render: (value) => formatKg(value) },
    { field: 'difference_kg', name: t('pomace.inventory.difference'), align: 'right', render: (value, item) => (
      <span data-test-subj={`pomace-inventory-difference-${item.id}`}>{formatKg(value)}{item.code ? ` · ${item.code}` : ''}</span>
    ) },
  ]
  const inventoryActions = [
    {
      name: t('pomace.inventory.download_report'),
      available: (item) => Boolean(item.has_report),
      render: (item) => (
        <Tooltip label={t('pomace.inventory.download_report')}>
          <ActionIcon variant="subtle" aria-label={t('pomace.inventory.download_report')}
            onClick={() => download(`${POMACE.inventories}${item.id}/report/`, `verbale-inventario-${item.id}`)} data-test-subj={`pomace-inventory-report-download-${item.id}`}>
            <IconDownload size={18} />
          </ActionIcon>
        </Tooltip>
      ),
    },
    {
      name: t('pomace.inventory.void'),
      available: (item) => !item.voided_at && canAdjust,
      render: (item) => (
        <OnlineOnly showReason={false}>
          <Button size="xs" variant="subtle" color="red" onClick={() => setDialog({ name: 'void', inventory: item })} data-test-subj={`pomace-inventory-void-${item.id}`}>
            {t('pomace.inventory.void')}
          </Button>
        </OnlineOnly>
      ),
    },
    {
      name: t('pomace.inventory.voided_label'),
      available: (item) => Boolean(item.voided_at),
      render: () => <Text size="xs" c="dimmed">{t('pomace.inventory.voided_label')}</Text>,
    },
  ]
  const pages = Math.ceil(count / PAGE_SIZE)

  return (
    <Stack gap="lg" data-test-subj="pomace-tab">
      {!summary.percent_configured && (
        <Notice title={t('pomace.percent_missing')} data-test-subj="pomace-percent-missing">{t('pomace.percent_missing_help')}</Notice>
      )}
      <Paper withBorder p="md" data-test-subj="pomace-summary">
        <SimpleGrid cols={{ base: 2, md: 4 }} spacing="md">
          <Box>
            <Text size="xs" c="dimmed">{t('pomace.book')}</Text>
            <Text fz="xl" fw={700} data-test-subj="pomace-book-kg">{formatKg(summary.mill_book_kg)}</Text>
          </Box>
          <Box>
            <Text size="xs" c="dimmed">{t('pomace.production')}</Text>
            <Text fz="lg" fw={600}>{formatKg(summary.campaign_production_kg)}</Text>
          </Box>
          <Box data-test-subj="pomace-percent">
            <Text size="xs" c="dimmed">{t('pomace.percent')}</Text>
            <Text fz="lg" fw={600}>{summary.sian_pomace_percent ? `${formatNumber(summary.sian_pomace_percent, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\u00a0%` : '—'}</Text>
          </Box>
          <Box>
            <Text size="xs" c="dimmed">{t('pomace.last_inventory')}</Text>
            <Text fz="lg" fw={600}>{summary.last_inventory ? formatDate(summary.last_inventory.counted_on) : '—'}</Text>
          </Box>
        </SimpleGrid>
        <Text size="xs" c="dimmed" mt="sm">
          {t('pomace.owner_default', { owner: t(`pomace.owners.${summary.pomace_ownership_default}`) })} {t('pomace.sian_note')}
        </Text>
        {summary.customers.length > 0 && (
          <Text size="xs" mt={4} data-test-subj="pomace-customers">
            {t('pomace.customers_stock', { list: summary.customers.map((row) => `${row.customer_number}: ${formatKg(row.book_kg)}`).join(', ') })}
          </Text>
        )}
        <Group gap="sm" mt="md" wrap="wrap">
          {canWrite && (
            <>
              <OnlineOnly showReason={false}>
                <Button variant="filled" onClick={() => setDialog({ name: 'exit' })} disabled={!summary.percent_configured} data-test-subj="pomace-exit-new">{t('pomace.exit.new')}</Button>
              </OnlineOnly>
              <OnlineOnly showReason={false}>
                <Button variant="default" onClick={() => setDialog({ name: 'return' })} disabled={!summary.percent_configured} data-test-subj="pomace-return-new">
                  {t('pomace.return.new')}
                </Button>
              </OnlineOnly>
              <OnlineOnly showReason={false}>
                <Button variant="default" onClick={() => setDialog({ name: 'inventory' })} disabled={!summary.percent_configured} data-test-subj="pomace-inventory-new">
                  {t('pomace.inventory.new')}
                </Button>
              </OnlineOnly>
            </>
          )}
          {canAdjust && (
            <OnlineOnly showReason={false}>
              <Button variant="subtle" onClick={() => setDialog({ name: 'opening' })} data-test-subj="pomace-opening-new">{t('pomace.opening.new')}</Button>
            </OnlineOnly>
          )}
        </Group>
      </Paper>
      <PomaceMissing user={user} percentConfigured={summary.percent_configured} onChanged={load} />
      <Stack gap="sm">
        <Title order={3} size="h4">{t('pomace.movements')}</Title>
        <Box data-test-subj="pomace-movements">
          <DataTable
            items={movements}
            columns={columns}
            actions={actions}
            searchable={false}
            stickyHeader={false}
            caption={t('pomace.movements')}
            noItemsMessage={t('pomace.no_movements')}
            rowProps={(movement) => ({ 'data-test-subj': `pomace-movement-row-${movement.id}` })}
          />
        </Box>
        {pages > 1 && (
          <Group justify="flex-end">
            <Pagination total={pages} value={page + 1} onChange={(next) => setPage(next - 1)} data-test-subj="pomace-movements-pages" />
          </Group>
        )}
      </Stack>
      <Stack gap="sm">
        <Title order={3} size="h4">{t('pomace.inventories')}</Title>
        <Box data-test-subj="pomace-inventories">
          <DataTable
            items={inventories}
            columns={inventoryColumns}
            actions={inventoryActions}
            searchable={false}
            stickyHeader={false}
            caption={t('pomace.inventories')}
            noItemsMessage={t('pomace.inventory.none')}
            rowProps={(item) => ({ 'data-test-subj': `pomace-inventory-row-${item.id}` })}
          />
        </Box>
      </Stack>
      <PomacePartite user={user} defaultOwner={summary.pomace_ownership_default} onChanged={load} />
      {dialog?.name === 'exit' && (
        <PomaceExitFlyout onClose={() => setDialog(null)} onSaved={(movement) => done(t('pomace.exit.saved'), movement.warnings)} />
      )}
      {dialog?.name === 'return' && <ReturnModal onClose={() => setDialog(null)} onSaved={(movement) => done(t('pomace.return.saved'), movement.warnings)} />}
      {dialog?.name === 'inventory' && <InventoryModal onClose={() => setDialog(null)} onSaved={() => done(t('pomace.inventory.saved'))} />}
      {dialog?.name === 'opening' && <OpeningModal onClose={() => setDialog(null)} onSaved={() => done(t('pomace.opening.saved'))} />}
      {dialog?.name === 'ddt' && (
        <DdtModal movement={dialog.movement} onClose={() => setDialog(null)} onSaved={(result) => done(t('pomace.ddt.saved', { label: result.note.label }))} />
      )}
      {dialog?.name === 'reverse' && (
        <ReasonModal title={t('pomace.reverse_title')} description={t('pomace.reverse_help')} label={t('pomace.reason')} minLength={REASON_MIN}
          confirmLabel={t('pomace.reverse')} testSubj="pomace-reverse" onConfirm={reverse} onClose={() => setDialog(null)} />
      )}
      {dialog?.name === 'void' && (
        <ReasonModal title={t('pomace.inventory.void_title')} description={t('pomace.inventory.void_help')} label={t('pomace.reason')}
          minLength={REASON_MIN} confirmLabel={t('pomace.inventory.void')} testSubj="pomace-inventory-void" onConfirm={voidInventory}
          onClose={() => setDialog(null)} />
      )}
    </Stack>
  )
}
