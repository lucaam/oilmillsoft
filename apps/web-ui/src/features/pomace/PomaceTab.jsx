import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiBasicTable,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiFlexGroup,
  EuiFlexItem,
  EuiPanel,
  EuiSkeletonText,
  EuiSpacer,
  EuiStat,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import { can } from '../../capabilities'
import { apiFetch, onDataChanged } from '../../lib/api'
import { formatDateTime, formatKg } from '../../lib/format'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly from '../../offline/OnlineOnly'
import { printDdt } from '../bottling/ddtPrint'
import ReasonModal from '../credits/ReasonModal'
import { useSubmissionKeys } from '../credits/creditsApi'
import PomaceExitFlyout from './PomaceExitFlyout'
import { DdtModal, InventoryModal, OpeningModal, ReturnModal } from './PomaceForms'
import { PAGE_SIZE, POMACE, REASON_MIN, errorText, movementPath } from './pomaceApi'

// The "Sansa" tab of the by-products page (docs/specs/parere-ondata-g.md §2.2, §2.4-§2.6; the
// orchestrator's decision: next to the pit, on /byproducts?tab=pomace): the pomace register.
// - the head (`pomace-summary`): the percentage declared to the SIAN (without it the callout
//   `pomace-percent-missing`: no production and every exit refused, `pomace_percent_missing`),
//   the book stock of the mill (`pomace-book-kg`), the production of the campaign, the last
//   inventory and the customers' pomace;
// - the actions, with can(user, 'byproducts.pomace'): a new exit (`pomace-exit-new`, the flyout
//   with destination, kg, counterparty, FIR of a waste), the pomace a customer takes
//   (`pomace-return-new`), an inventory (`pomace-inventory-new`, G6/G7); the opening balance
//   (`pomace-opening-new`) with can(user, 'stock.adjust');
// - the movements (`pomace-movements`, rows `pomace-movement-row-<id>`) with their code, the SIAN
//   draft (`pomace-sian-<id>`: never sent from here, the administrator confirms it in the SIAN
//   register), the DDT (`pomace-ddt-<id>` issues it, `pomace-ddt-print-<id>` prints it) and the
//   reversal (`pomace-reverse-<id>`, stock.adjust, with a reason);
// - the inventories (`pomace-inventories`) with their void (`pomace-inventory-void-<id>`).
// Contract: { user }; its own data through lib/api.js, reloads on onDataChanged(['pomace.']).
// The writes are online only; no undo (movements are reversed, never deleted).
export default function PomaceTab({ user }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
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
        apiFetch(`${POMACE.movements}?page=${page + 1}&page_size=${PAGE_SIZE}`),
        apiFetch(`${POMACE.inventories}?page_size=10`),
      ])
      setSummary(head)
      setMovements(list.results)
      setCount(list.count)
      setInventories(counts.results)
    } catch (err) {
      setError(errorText(err, 'pomace.load_failed'))
    }
  }, [page])

  useEffect(() => { load() }, [load])
  useEffect(() => onDataChanged(['pomace.'], load), [load])

  const done = (message, warnings = []) => {
    setDialog(null)
    addToast({ title: message, color: warnings.length ? 'warning' : 'success',
      text: warnings.map((warning) => t(`pomace.warnings.${warning.code}`, { ...warning, defaultValue: warning.code })).join(' ') })
    load()
  }

  const reverse = async ({ reason }) => {
    const movement = dialog.movement
    try {
      await submissions.send(`reverse:${movement.id}`, (idempotencyKey) => apiFetch(`${movementPath(movement.id)}reverse/`, {
        method: 'POST', body: { reason }, idempotencyKey,
      }))
    } catch (err) {
      throw new Error(errorText(err, 'pomace.reverse_failed'))
    }
    done(t('pomace.reversed'))
  }

  const voidInventory = async ({ reason }) => {
    const inventory = dialog.inventory
    try {
      await submissions.send(`void:${inventory.id}`, (idempotencyKey) => apiFetch(`${POMACE.inventories}${inventory.id}/void/`, {
        method: 'POST', body: { reason }, idempotencyKey,
      }))
    } catch (err) {
      throw new Error(errorText(err, 'pomace.inventory.void_failed'))
    }
    done(t('pomace.inventory.voided'))
  }

  const print = async (movement) => {
    try {
      await printDdt(movement.delivery_note)
    } catch (err) {
      addToast({ title: errorText(err, 'pomace.ddt.print_failed'), color: 'danger' })
    }
  }

  if (error && !summary) {
    return (
      <EuiCallOut color="danger" iconType="error" title={error} data-test-subj="pomace-load-error">
        <EuiButton size="s" onClick={load} data-test-subj="pomace-retry">{t('pomace.retry')}</EuiButton>
      </EuiCallOut>
    )
  }
  if (!summary || !movements) return <EuiSkeletonText lines={6} data-test-subj="pomace-loading" />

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
      render: (movement) => (movement.sian ? (
        <EuiBadge color={movement.sian.needs_code ? 'warning' : 'hollow'} data-test-subj={`pomace-sian-${movement.id}`}>
          {movement.sian.code || t('pomace.sian.needs_code')} · {t(`pomace.sian.status.${movement.sian.status}`, { defaultValue: movement.sian.status })}
        </EuiBadge>
      ) : (movement.kind === 'theoretical_production' ? <EuiText size="xs" color="subdued">{t('pomace.sian.none')}</EuiText> : '—')),
    },
    {
      name: t('pomace.columns.document'),
      render: (movement) => {
        if (movement.delivery_note) {
          return (
            <EuiFlexGroup gutterSize="xs" responsive={false} alignItems="center">
              <EuiFlexItem grow={false}>
                <EuiText size="xs" data-test-subj={`pomace-ddt-label-${movement.id}`}>
                  {t('pomace.ddt.label', { label: movement.delivery_note.label })}{movement.delivery_note.status === 'voided' ? ` (${t('pomace.ddt.voided')})` : ''}
                </EuiText>
              </EuiFlexItem>
              {movement.delivery_note.status === 'issued' && (
                <EuiFlexItem grow={false}>
                  <EuiButtonEmpty size="xs" iconType="document" onClick={() => print(movement)} data-test-subj={`pomace-ddt-print-${movement.id}`}>
                    {t('pomace.ddt.print')}
                  </EuiButtonEmpty>
                </EuiFlexItem>
              )}
            </EuiFlexGroup>
          )
        }
        if (movement.fir_number) return <EuiText size="xs">{t('pomace.fir_label', { number: movement.fir_number, eer: movement.eer_code })}</EuiText>
        return '—'
      },
    },
    {
      name: t('pomace.columns.actions'),
      render: (movement) => (
        <EuiFlexGroup gutterSize="xs" responsive={false} wrap>
          {canWrite && movement.ddt_allowed && (
            <EuiFlexItem grow={false}>
              <OnlineOnly showReason={false}>
                <EuiButtonEmpty size="xs" onClick={() => setDialog({ name: 'ddt', movement })} data-test-subj={`pomace-ddt-${movement.id}`}>
                  {t('pomace.ddt.issue')}
                </EuiButtonEmpty>
              </OnlineOnly>
            </EuiFlexItem>
          )}
          {canAdjust && movement.reversible && (
            <EuiFlexItem grow={false}>
              <OnlineOnly showReason={false}>
                <EuiButtonEmpty size="xs" color="danger" onClick={() => setDialog({ name: 'reverse', movement })} data-test-subj={`pomace-reverse-${movement.id}`}>
                  {t('pomace.reverse')}
                </EuiButtonEmpty>
              </OnlineOnly>
            </EuiFlexItem>
          )}
          {movement.reversed_by_id && <EuiFlexItem grow={false}><EuiText size="xs" color="subdued">{t('pomace.reversed_label')}</EuiText></EuiFlexItem>}
          {/* a wet pomace spread on a plot: reversed only after voiding its spreading */}
          {movement.spreading_event_id && (
            <EuiFlexItem grow={false}>
              <EuiText size="xs" color="subdued" data-test-subj={`pomace-in-event-${movement.id}`}>{t('pomace.in_spreading_event', { id: movement.spreading_event_id })}</EuiText>
            </EuiFlexItem>
          )}
        </EuiFlexGroup>
      ),
    },
  ]

  const inventoryColumns = [
    { field: 'counted_on', name: t('pomace.columns.date') },
    { field: 'theoretical_kg', name: t('pomace.inventory.theoretical'), align: 'right', render: (value) => formatKg(value) },
    { field: 'physical_kg', name: t('pomace.inventory.physical'), align: 'right', render: (value) => formatKg(value) },
    { field: 'difference_kg', name: t('pomace.inventory.difference'), align: 'right', render: (value, item) => (
      <span data-test-subj={`pomace-inventory-difference-${item.id}`}>{formatKg(value)}{item.code ? ` · ${item.code}` : ''}</span>
    ) },
    { name: t('pomace.columns.actions'), render: (item) => (item.voided_at ? <EuiText size="xs" color="subdued">{t('pomace.inventory.voided_label')}</EuiText> : (
      canAdjust ? (
        <OnlineOnly showReason={false}>
          <EuiButtonEmpty size="xs" color="danger" onClick={() => setDialog({ name: 'void', inventory: item })} data-test-subj={`pomace-inventory-void-${item.id}`}>
            {t('pomace.inventory.void')}
          </EuiButtonEmpty>
        </OnlineOnly>
      ) : null
    )) },
  ]

  return (
    <div data-test-subj="pomace-tab">
      {!summary.percent_configured && (
        <>
          <EuiCallOut color="warning" iconType="warning" title={t('pomace.percent_missing')} data-test-subj="pomace-percent-missing">
            <p>{t('pomace.percent_missing_help')}</p>
          </EuiCallOut>
          <EuiSpacer size="m" />
        </>
      )}
      <EuiPanel hasBorder paddingSize="m" data-test-subj="pomace-summary">
        <EuiFlexGroup wrap responsive gutterSize="l">
          <EuiFlexItem>
            <EuiStat title={<span data-test-subj="pomace-book-kg">{formatKg(summary.mill_book_kg)}</span>} description={t('pomace.book')} titleSize="m" />
          </EuiFlexItem>
          <EuiFlexItem>
            <EuiStat title={formatKg(summary.campaign_production_kg)} description={t('pomace.production')} titleSize="s" />
          </EuiFlexItem>
          <EuiFlexItem>
            <EuiStat title={summary.sian_pomace_percent ? `${summary.sian_pomace_percent} %` : '—'} description={t('pomace.percent')} titleSize="s"
              data-test-subj="pomace-percent" />
          </EuiFlexItem>
          <EuiFlexItem>
            <EuiStat title={summary.last_inventory ? summary.last_inventory.counted_on : '—'} description={t('pomace.last_inventory')} titleSize="s" />
          </EuiFlexItem>
        </EuiFlexGroup>
        <EuiText size="xs" color="subdued">
          <p>{t('pomace.owner_default', { owner: t(`pomace.owners.${summary.pomace_ownership_default}`) })} {t('pomace.sian_note')}</p>
        </EuiText>
        {summary.customers.length > 0 && (
          <EuiText size="xs" data-test-subj="pomace-customers">
            <p>{t('pomace.customers_stock', { list: summary.customers.map((row) => `${row.customer_number}: ${formatKg(row.book_kg)}`).join(', ') })}</p>
          </EuiText>
        )}
        <EuiSpacer size="s" />
        <EuiFlexGroup gutterSize="s" responsive={false} wrap>
          {canWrite && (
            <>
              <EuiFlexItem grow={false}>
                <OnlineOnly showReason={false}>
                  <EuiButton size="s" fill iconType="exit" onClick={() => setDialog({ name: 'exit' })} isDisabled={!summary.percent_configured}
                    data-test-subj="pomace-exit-new">{t('pomace.exit.new')}</EuiButton>
                </OnlineOnly>
              </EuiFlexItem>
              <EuiFlexItem grow={false}>
                <OnlineOnly showReason={false}>
                  <EuiButton size="s" onClick={() => setDialog({ name: 'return' })} isDisabled={!summary.percent_configured}
                    data-test-subj="pomace-return-new">{t('pomace.return.new')}</EuiButton>
                </OnlineOnly>
              </EuiFlexItem>
              <EuiFlexItem grow={false}>
                <OnlineOnly showReason={false}>
                  <EuiButton size="s" onClick={() => setDialog({ name: 'inventory' })} isDisabled={!summary.percent_configured}
                    data-test-subj="pomace-inventory-new">{t('pomace.inventory.new')}</EuiButton>
                </OnlineOnly>
              </EuiFlexItem>
            </>
          )}
          {canAdjust && (
            <EuiFlexItem grow={false}>
              <OnlineOnly showReason={false}>
                <EuiButtonEmpty size="s" onClick={() => setDialog({ name: 'opening' })} data-test-subj="pomace-opening-new">{t('pomace.opening.new')}</EuiButtonEmpty>
              </OnlineOnly>
            </EuiFlexItem>
          )}
        </EuiFlexGroup>
      </EuiPanel>
      <EuiSpacer size="l" />
      <EuiTitle size="xs"><h3>{t('pomace.movements')}</h3></EuiTitle>
      <EuiSpacer size="s" />
      <EuiBasicTable
        items={movements}
        columns={columns}
        rowProps={(movement) => ({ 'data-test-subj': `pomace-movement-row-${movement.id}` })}
        noItemsMessage={t('pomace.no_movements')}
        pagination={{ pageIndex: page, pageSize: PAGE_SIZE, totalItemCount: count, showPerPageOptions: false }}
        onChange={({ page: next }) => setPage(next.index)}
        data-test-subj="pomace-movements"
      />
      <EuiSpacer size="l" />
      <EuiTitle size="xs"><h3>{t('pomace.inventories')}</h3></EuiTitle>
      <EuiSpacer size="s" />
      <EuiBasicTable items={inventories} columns={inventoryColumns} noItemsMessage={t('pomace.inventory.none')}
        rowProps={(item) => ({ 'data-test-subj': `pomace-inventory-row-${item.id}` })} data-test-subj="pomace-inventories" />
      {dialog?.name === 'exit' && (
        <PomaceExitFlyout summary={summary} onClose={() => setDialog(null)} onSaved={(movement) => done(t('pomace.exit.saved'), movement.warnings)} />
      )}
      {dialog?.name === 'return' && <ReturnModal onClose={() => setDialog(null)} onSaved={(movement) => done(t('pomace.return.saved'), movement.warnings)} />}
      {dialog?.name === 'inventory' && <InventoryModal onClose={() => setDialog(null)} onSaved={() => done(t('pomace.inventory.saved'))} />}
      {dialog?.name === 'opening' && <OpeningModal onClose={() => setDialog(null)} onSaved={() => done(t('pomace.opening.saved'))} />}
      {dialog?.name === 'ddt' && (
        <DdtModal movement={dialog.movement} onClose={() => setDialog(null)} onSaved={(result) => done(t('pomace.ddt.saved', { label: result.note.label }))} />
      )}
      {dialog?.name === 'reverse' && (
        <ReasonModal title={t('pomace.reverse_title')} description={t('pomace.reverse_help')} label={t('pomace.reason')} minLength={REASON_MIN}
          confirmText={t('pomace.reverse')} danger testSubj="pomace-reverse" onConfirm={reverse} onCancel={() => setDialog(null)} />
      )}
      {dialog?.name === 'void' && (
        <ReasonModal title={t('pomace.inventory.void_title')} description={t('pomace.inventory.void_help')} label={t('pomace.reason')}
          minLength={REASON_MIN} confirmText={t('pomace.inventory.void')} danger testSubj="pomace-inventory-void" onConfirm={voidInventory}
          onCancel={() => setDialog(null)} />
      )}
    </div>
  )
}
