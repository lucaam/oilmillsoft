import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Box, Button, Group, Stack } from '@mantine/core'
import { IconPrinter, IconTruckDelivery, IconX } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { apiFetch, fetchAll, onDataChanged } from '../../lib/api'
import { formatDateTime, toNumber } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { DataTable, ReasonModal, StatusBadge, notify } from '../../ui'
import { attemptKeys } from '../stock/stockFormat'
import { bottlingErrorText, kgText, litersText } from './bottlingModel'
import DdtFlyout from './DdtFlyout'
import { printDdt } from './ddtPrint'

const NOTE_TONES = Object.freeze({ issued: 'success', voided: 'danger' })

// The delivery notes, a new one (can(user, 'ddt.issue')), the print of each (a new print every
// time: `print_count`) and the void (can(user, 'ddt.void'), with a reason and its
// Idempotency-Key: its lots get their balance back and the requests they had closed reopen).
export default function DdtTab({ user }) {
  const { t } = useTranslation()
  const [notes, setNotes] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [issuing, setIssuing] = useState(false)
  const [voiding, setVoiding] = useState(null)
  const [printing, setPrinting] = useState(null)
  const controller = useRef(null)
  const keys = useRef(attemptKeys())

  const load = useCallback(async () => {
    controller.current?.abort()
    const request = new AbortController()
    controller.current = request
    setLoading(true)
    try {
      setNotes(await fetchAll('/delivery-notes/', { signal: request.signal }))
      setError(null)
    } catch (failure) {
      if (failure?.name === 'AbortError' || request.signal.aborted) return
      setError(bottlingErrorText(t, failure, 'bottling.ddt.list_failed'))
    } finally {
      if (!request.signal.aborted) setLoading(false)
    }
  }, [t])

  useEffect(() => {
    load()
    const stop = onDataChanged(['bottling.'], () => load())
    return () => {
      stop()
      controller.current?.abort()
    }
  }, [load])

  const print = async (note) => {
    setPrinting(note.id)
    try {
      await printDdt(note)
      load()
    } catch (failure) {
      notify.error(bottlingErrorText(t, failure, 'bottling.ddt.print_failed'))
    } finally {
      setPrinting(null)
    }
  }

  const voidNote = async (reason) => {
    const path = `/delivery-notes/${voiding.id}/void/`
    try {
      const answer = await apiFetch(path, { method: 'POST', body: { reason }, idempotencyKey: keys.current.keyFor({ path, reason }) })
      keys.current.settle()
      notify.success(t('bottling.ddt.voided_ok', { label: voiding.label, count: (answer?.reopened_order_ids || []).length }))
      setVoiding(null)
      load()
    } catch (failure) {
      keys.current.settle(failure)
      throw bottlingErrorText(t, failure, 'bottling.ddt.void_failed')
    }
  }

  const items = useMemo(() => notes.map((note) => ({
    ...note,
    sort_key: note.year * 1_000_000 + note.number,
    customer_text: [note.customer?.customer_number, note.recipient_name].filter(Boolean).join(' · '),
    lots_text: [...new Set(note.lines.filter((line) => line.kind === 'packaged').map((line) => line.lot_code))].join(', '),
  })), [notes])

  const columns = [
    { field: 'sort_key', name: t('bottling.ddt.number'), render: (_value, note) => note.label },
    { field: 'issued_on', name: t('bottling.ddt.date'), render: (value) => formatDateTime(`${value}T12:00:00`, { dateStyle: 'short' }) },
    { field: 'customer_text', name: t('bottling.ddt.customer') },
    { field: 'lots_text', name: t('bottling.ddt.lots') },
    {
      field: 'total_liters', name: t('bottling.ddt.quantity'), sortable: false, align: 'right',
      render: (value, note) => [toNumber(value) > 0 ? litersText(value) : null, toNumber(note.total_kg) > 0 ? kgText(note.total_kg) : null].filter(Boolean).join(' · '),
    },
    { field: 'status', name: t('bottling.ddt.status'), render: (status) => <StatusBadge tone={NOTE_TONES[status]}>{t(`bottling.ddt_status.${status}`)}</StatusBadge> },
    { field: 'print_count', name: t('bottling.ddt.prints'), align: 'right' },
  ]

  // both in the row: the E2E print and void a DDT from it
  const actions = [
    {
      name: t('bottling.ddt.print'),
      isPrimary: true,
      render: (note) => (
        <OnlineOnly showReason={false}>
          <Button variant="subtle" size="xs" leftSection={<IconPrinter size={14} />} onClick={() => print(note)} loading={printing === note.id} data-test-subj="ddt-print">
            {t('bottling.ddt.print')}
          </Button>
        </OnlineOnly>
      ),
    },
    {
      name: t('bottling.ddt.void'),
      isPrimary: true,
      available: (note) => note.status === 'issued' && can(user, 'ddt.void'),
      render: (note) => (
        <OnlineOnly showReason={false}>
          <Button variant="subtle" size="xs" color="red" leftSection={<IconX size={14} />} onClick={() => setVoiding(note)} data-test-subj="ddt-void">
            {t('bottling.ddt.void')}
          </Button>
        </OnlineOnly>
      ),
    },
  ]

  return (
    <Stack gap="md">
      {can(user, 'ddt.issue') && (
        <Group justify="flex-end">
          <OnlineOnly>
            <Button leftSection={<IconTruckDelivery size={16} />} onClick={() => setIssuing(true)} data-test-subj="ddt-new">{t('bottling.ddt.new')}</Button>
          </OnlineOnly>
        </Group>
      )}
      <Box data-test-subj="ddt-table">
        <DataTable
          tableId="bottling-ddt"
          loading={loading && notes.length === 0}
          error={error && notes.length === 0 ? error : undefined}
          onRetry={load}
          items={items}
          columns={columns}
          actions={actions}
          quickFilters={['issued', 'voided'].map((status) => ({ id: status, label: t(`bottling.ddt_status.${status}`), clause: `status:${status}` }))}
          rowHeader="customer_text"
          caption={t('bottling.ddt.caption')}
          searchProps={{ placeholder: t('bottling.ddt.search') }}
          initialSort={{ field: 'sort_key', direction: 'desc' }}
          noItemsMessage={t('bottling.ddt.empty')}
          rowProps={(note) => ({ 'data-test-subj': `ddt-row-${note.year}-${note.number}` })}
        />
      </Box>
      {issuing && <DdtFlyout onClose={() => setIssuing(false)} onIssued={() => load()} />}
      {voiding && (
        <ReasonModal
          testSubj="ddt-void"
          title={t('bottling.ddt.void_title', { label: voiding.label })}
          description={t('bottling.ddt.void_text')}
          confirmLabel={t('bottling.ddt.void')}
          onClose={() => setVoiding(null)}
          onConfirm={voidNote}
        />
      )}
    </Stack>
  )
}
