import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EuiBadge, EuiButton, EuiButtonEmpty, EuiEmptyPrompt, EuiFlexGroup, EuiFlexItem, EuiSpacer } from '@elastic/eui'
import DataTable from '../../components/DataTable'
import { can } from '../../capabilities'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { apiFetch, fetchAll, onDataChanged } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly from '../../offline/OnlineOnly'
import { attemptKeys } from '../stock/stockFormat'
import { bottlingErrorText, kgText, litersText } from './bottlingModel'
import DdtFlyout from './DdtFlyout'
import { printDdt } from './ddtPrint'
import ReasonModal from './ReasonModal'

const NOTE_COLORS = Object.freeze({ issued: 'success', voided: 'danger' })

// "DDT" (`bottling-tab-ddt`, docs/specs/amministrazione-sian-pacchetti.md §8.5): the delivery
// notes (`ddt-table`, rows `ddt-row-<year>-<number>`), "Nuovo DDT" (`ddt-new`, can(user,
// 'ddt.issue')), the print of each (`ddt-print`, a new print every time: `print_count`) and the
// void (`ddt-void`, can(user, 'ddt.void'), with a reason and its Idempotency-Key: its lots get
// their balance back and the requests they had closed reopen).
export default function DdtTab({ user }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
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
      addToast({ title: bottlingErrorText(t, failure, 'bottling.ddt.print_failed'), color: 'danger' })
    } finally {
      setPrinting(null)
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
      field: 'total_liters', name: t('bottling.ddt.quantity'), sortable: false,
      render: (value, note) => [Number(value) > 0 ? litersText(value) : null, Number(note.total_kg) > 0 ? kgText(note.total_kg) : null].filter(Boolean).join(' · '),
    },
    { field: 'status', name: t('bottling.ddt.status'), render: (status) => <EuiBadge color={NOTE_COLORS[status] ?? 'default'}>{t(`bottling.ddt_status.${status}`)}</EuiBadge> },
    { field: 'print_count', name: t('bottling.ddt.prints'), align: 'right' },
    {
      field: 'id', name: t('bottling.ddt.actions'), sortable: false,
      render: (_id, note) => (
        <EuiFlexGroup gutterSize="xs" responsive={false} wrap>
          <EuiFlexItem grow={false}>
            <OnlineOnly showReason={false}>
              <EuiButtonEmpty size="s" iconType="document" onClick={() => print(note)} isLoading={printing === note.id} css={target} data-test-subj="ddt-print">
                {t('bottling.ddt.print')}
              </EuiButtonEmpty>
            </OnlineOnly>
          </EuiFlexItem>
          {note.status === 'issued' && can(user, 'ddt.void') && (
            <EuiFlexItem grow={false}>
              <OnlineOnly showReason={false}>
                <EuiButtonEmpty size="s" color="danger" iconType="cross" onClick={() => setVoiding(note)} css={target} data-test-subj="ddt-void">
                  {t('bottling.ddt.void')}
                </EuiButtonEmpty>
              </OnlineOnly>
            </EuiFlexItem>
          )}
        </EuiFlexGroup>
      ),
    },
  ]

  return (
    <>
      <EuiFlexGroup justifyContent="flexEnd" responsive={false}>
        {can(user, 'ddt.issue') && (
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton fill iconType="plus" onClick={() => setIssuing(true)} css={target} data-test-subj="ddt-new">{t('bottling.ddt.new')}</EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        )}
      </EuiFlexGroup>
      <EuiSpacer size="m" />
      <div data-test-subj="ddt-table">
        <DataTable
          tableId="bottling-ddt"
          loading={loading && notes.length === 0}
          error={error && notes.length === 0 ? error : undefined}
          onRetry={load}
          items={items}
          columns={columns}
          quickFilters={['issued', 'voided'].map((status) => ({ id: status, label: t(`bottling.ddt_status.${status}`), clause: `status:${status}` }))}
          rowHeader="customer_text"
          caption={t('bottling.ddt.caption')}
          searchProps={{ placeholder: t('bottling.ddt.search') }}
          initialSort={{ field: 'sort_key', direction: 'desc' }}
          noItemsMessage={<EuiEmptyPrompt iconType="document" title={<h2>{t('bottling.ddt.empty')}</h2>} />}
          rowProps={(note) => ({ 'data-test-subj': `ddt-row-${note.year}-${note.number}` })}
        />
      </div>
      {issuing && <DdtFlyout onClose={() => setIssuing(false)} onIssued={() => load()} />}
      {voiding && (
        <ReasonModal subject="ddt-void" title={t('bottling.ddt.void_title', { label: voiding.label })} message={t('bottling.ddt.void_text')}
          confirmText={t('bottling.ddt.void')} onClose={() => setVoiding(null)}
          onConfirm={async (reason) => {
            const path = `/delivery-notes/${voiding.id}/void/`
            try {
              const answer = await apiFetch(path, { method: 'POST', body: { reason }, idempotencyKey: keys.current.keyFor({ path, reason }) })
              keys.current.settle()
              addToast({ title: t('bottling.ddt.voided_ok', { label: voiding.label, count: (answer?.reopened_order_ids || []).length }), color: 'success' })
              setVoiding(null)
              load()
            } catch (failure) {
              keys.current.settle(failure)
              throw bottlingErrorText(t, failure, 'bottling.ddt.void_failed')
            }
          }} />
      )}
    </>
  )
}
