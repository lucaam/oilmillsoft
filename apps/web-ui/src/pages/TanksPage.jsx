import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiEmptyPrompt,
  EuiFieldNumber,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFlyout,
  EuiFlyoutBody,
  EuiFlyoutFooter,
  EuiFlyoutHeader,
  EuiForm,
  EuiFormRow,
  EuiPageTemplate,
  EuiProgress,
  EuiSelect,
  EuiSpacer,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import { can } from '../capabilities'
import DataTable from '../components/DataTable'
import useLayoutMode, { TOUCH_TARGET } from '../hooks/useLayoutMode'
import { apiFetch, describeError, fetchAll, onDataChanged } from '../lib/api'
import { formatDateTime, formatPercent, toNumber } from '../lib/format'
import undoStore from '../lib/undoStore'
import { useNotificationContext } from '../notifications/NotificationProvider'
import OnlineOnly, { useOnlineOnly } from '../offline/OnlineOnly'
import StockOperationFlyout from '../features/stock/StockOperationFlyout'
import TankDetailFlyout, { fillColor, fillOf } from '../features/stock/TankDetailFlyout'
import TankQualificationBadge from '../features/stock/TankQualificationBadge'
// ADM-4: the capacity in kg of the SIAN container registry (ANAGSILO)
import { TankCapacityKgCell, parseCapacityKg } from '../features/sian/TankCapacityKg'
import { KIND_GROUPS, kgText, kindGroup, litersText, ownerLabel, signedText, tankLabel, warningText } from '../features/stock/stockFormat'

const statusColorMap = {
  available: 'success',
  in_use: 'primary',
  maintenance: 'danger',
  full: 'warning',
}
const STATUSES = Object.keys(statusColorMap)
const emptyTankForm = { code: '', sian_code: '', name: '', capacity_liters: '', capacity_kg: '', material: '', location: '', status: 'available', notes: '' }
const RECENT_PAGE_SIZE = 200
const OPERATIONS = Object.freeze([
  { kind: 'withdrawal', subject: 'tanks-new-withdrawal', capability: 'stock.move', icon: 'exportAction' },
  { kind: 'transfer', subject: 'tanks-new-transfer', capability: 'stock.move', icon: 'merge' },
  { kind: 'loss', subject: 'tanks-new-loss', capability: 'stock.adjust', icon: 'minusInCircle' },
  { kind: 'opening', subject: 'tanks-new-opening', capability: 'stock.adjust', icon: 'plusInCircle' },
])

// The level of a tank as numbers: `current_liters`, `fill_percent` and `capacity_liters` come
// as decimal strings ("41.25"), older answers as numbers: toNumber reads both.
export function tankLevel(tank) {
  return {
    fill: fillOf(tank),
    liters: toNumber(tank?.current_liters) ?? 0,
    capacity: Math.max(toNumber(tank?.capacity_liters) ?? 0, 1),
  }
}

// Tanks and their stock (docs/specs/amministrazione-sian-pacchetti.md §4.5, the list model of
// WP2): the tanks (`tanks-table`, rows `tanks-row-<code>`) with their fill, free litres, kilos,
// owners and warnings; a tank's flyout (`tanks-detail-<code>`) with the stock of each owner,
// its movements and their reversal; the stock operations (withdrawal, transfer, loss, opening
// balance), each in its flyout; the latest movements of every tank (`tanks-recent-movements`,
// rows `tanks-recent-row-<id>`, chips by kind). Movements are immutable: no edit, no delete; a
// wrong one is reversed with a reason. Creating a tank registers its undo (a DELETE the server
// accepts while the tank has no movement) only after the server saved it; stock operations
// have no undo (§4.5). The page reloads on the `stock.` and `queue.` events and after a resync.
export default function TanksPage({ user }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const { touch } = useLayoutMode()
  const offline = useOnlineOnly()
  const [tanks, setTanks] = useState([])
  const [movements, setMovements] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [movementsError, setMovementsError] = useState('')
  const [flyout, setFlyout] = useState(null) // 'tank' | one of OPERATIONS' kinds
  const [detailId, setDetailId] = useState(null)
  const [refreshKey, setRefreshKey] = useState(0)
  const [tankForm, setTankForm] = useState(emptyTankForm)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')

  const statusLabels = useMemo(() => Object.fromEntries(STATUSES.map((status) => [status, t(`tanks.status_${status}`)])), [t])

  const load = useCallback(async () => {
    // every tank, but only the latest movements (the whole history grows every campaign: a
    // tank's flyout pages through its own)
    const [tanksResult, movementsResult] = await Promise.allSettled([
      fetchAll('/storage-tanks/'),
      apiFetch(`/tank-movements/?page_size=${RECENT_PAGE_SIZE}`),
    ])
    // a failed load is an error, never "no tanks": what was on screen stays
    if (tanksResult.status === 'fulfilled') {
      setTanks(tanksResult.value)
      setLoadError('')
    } else {
      setLoadError(describeError(tanksResult.reason, t('tanks.load_failed')))
    }
    if (movementsResult.status === 'fulfilled') {
      const page = movementsResult.value
      setMovements(Array.isArray(page) ? page : page?.results || [])
      setMovementsError('')
    } else {
      setMovementsError(describeError(movementsResult.reason, t('tanks.movements_load_failed')))
    }
    setLoading(false)
  }, [t])

  const reload = useCallback(() => {
    load()
    setRefreshKey((key) => key + 1)
  }, [load])

  useEffect(() => {
    load()
    // a movement, a delivery or a completion elsewhere: the levels and owners change
    return onDataChanged(['stock.', 'queue.'], () => reload())
  }, [load, reload])

  const handleCreateTank = async (event) => {
    event.preventDefault()
    if (saving) return
    // the capacity in kg is optional (ADM-4): sent only when given, as a decimal with 2 decimals
    const capacityKg = parseCapacityKg(tankForm.capacity_kg)
    if (capacityKg === undefined) {
      setSaveError(t('sian.tanks.capacity_invalid'))
      return
    }
    const { capacity_kg: _capacityText, ...fields } = tankForm
    setSaving(true)
    setSaveError('')
    try {
      const data = await apiFetch('/storage-tanks/', { method: 'POST', body: capacityKg ? { ...fields, capacity_kg: capacityKg } : fields })
      if (data?.id) {
        undoStore.setLastAction({
          type: 'tank_create',
          page: 'tanks',
          description: t('tanks.undo_create', { code: data.code || data.id }),
          undo: { endpoint: `/storage-tanks/${data.id}/`, method: 'DELETE' },
        })
      }
      addToast({ title: t('tanks.tank_created', { code: data?.code ?? '' }), color: 'success' })
      setTankForm(emptyTankForm)
      setFlyout(null)
      await load()
    } catch (error) {
      setSaveError(describeError(error, t('tanks.save_failed')))
    } finally {
      setSaving(false)
    }
  }

  // stable rows: a reload with the same data keeps the page, the sort and the filters
  const tankItems = useMemo(() => tanks.map((tank) => ({
    ...tank,
    label: tankLabel(tank),
    fill: fillOf(tank),
    kg_number: toNumber(tank.current_kg) ?? 0,
    capacity_kg_number: toNumber(tank.capacity_kg),
    free_number: toNumber(tank.free_liters) ?? 0,
    owners_text: (tank.owners || []).map((owner) => ownerLabel(owner, t)).join(', '),
    multi_owner: (tank.warnings || []).find((warning) => warning.code === 'tank_multiple_owners') ?? null,
    status_key: tank.retired_at ? 'retired' : tank.status,
  })), [tanks, t])
  const detailTank = detailId ? tanks.find((tank) => tank.id === detailId) ?? null : null

  const movementItems = useMemo(() => movements.map((movement) => ({
    ...movement,
    tank_code: movement.storage_tank?.code || '',
    tank_label: tankLabel(movement.storage_tank) || '—',
    kind_label: t(`stock.kinds.${movement.kind}`, { defaultValue: movement.kind || movement.movement_type || '' }),
    kind_group: kindGroup(movement.kind),
    owner_label: ownerLabel(movement.owner, t),
    signed_number: toNumber(movement.signed_kg) ?? 0,
  })), [movements, t])
  const tankOptions = useMemo(() => tanks.map((tank) => ({ value: tank.code, name: `${tankLabel(tank)} · ${tank.name}` })), [tanks])

  const tankColumns = [
    {
      field: 'label',
      name: t('tanks.tank'),
      hideable: false,
      mobileOptions: { header: false, enlarge: true },
      render: (label, tank) => (
        <EuiFlexGroup direction="column" gutterSize="none" responsive={false}>
          <EuiFlexItem><strong>{label}</strong></EuiFlexItem>
          {tank.name && tank.name !== label && <EuiFlexItem><EuiText size="xs" color="subdued">{tank.name}</EuiText></EuiFlexItem>}
        </EuiFlexGroup>
      ),
    },
    {
      field: 'fill',
      name: t('tanks.fill'),
      dataType: 'number',
      width: '12rem',
      render: (fill, tank) => (
        <div css={{ width: '100%', minWidth: 120 }}>
          <EuiProgress value={fill} max={100} size="m" color={fillColor(fill)} valueText={formatPercent(fill)} label={litersText(tank.current_liters)} aria-label={t('tanks.fill_aria', { tank: tank.label })} />
        </div>
      ),
    },
    { field: 'kg_number', name: t('tanks.kg'), dataType: 'number', align: 'right', render: (_value, tank) => kgText(tank.current_kg) },
    { field: 'free_number', name: t('tanks.free'), dataType: 'number', align: 'right', render: (_value, tank) => `${litersText(tank.free_liters)} / ${litersText(tank.capacity_liters)}` },
    {
      id: 'capacity_kg', field: 'capacity_kg_number', name: t('sian.tanks.capacity_kg'), dataType: 'number', align: 'right',
      render: (_value, tank) => <TankCapacityKgCell tank={tank} user={user} onSaved={() => load()} />,
    },
    { id: 'owners', field: 'owners_text', name: t('tanks.owners'), render: (value) => value || '—' },
    {
      field: 'status_key',
      name: t('tanks.status'),
      render: (_value, tank) => (
        <EuiFlexGroup gutterSize="xs" wrap responsive={false}>
          {tank.retired_at ? (
            <EuiFlexItem grow={false}><EuiBadge color="default" data-test-subj="tanks-badge-retired">{t('tanks.retired')}</EuiBadge></EuiFlexItem>
          ) : (
            <EuiFlexItem grow={false}><EuiBadge color={statusColorMap[tank.status] || 'default'}>{statusLabels[tank.status] || tank.status}</EuiBadge></EuiFlexItem>
          )}
          {tank.multi_owner && (
            <EuiFlexItem grow={false}>
              <EuiBadge color="warning" iconType="users" title={warningText(t, tank.multi_owner)} data-test-subj="tanks-badge-multi-owner">
                {t('tanks.multi_owner', { count: tank.multi_owner.count ?? (tank.owners || []).length })}
              </EuiBadge>
            </EuiFlexItem>
          )}
          {(tank.warnings || []).some((warning) => warning.code === 'stock_negative_legacy') && (
            <EuiFlexItem grow={false}><EuiBadge color="danger" data-test-subj="tanks-badge-negative">{t('tanks.negative_legacy')}</EuiBadge></EuiFlexItem>
          )}
          {/* the provenance of the oil in it, and the mix that changed it (domain review B5) */}
          <EuiFlexItem grow={false}><TankQualificationBadge tank={tank} /></EuiFlexItem>
        </EuiFlexGroup>
      ),
    },
  ]

  const movementColumns = [
    { field: 'tank_label', name: t('tanks.tank'), hideable: false, mobileOptions: { header: false, enlarge: true } },
    {
      field: 'kind_label',
      name: t('tanks.type'),
      render: (value, movement) => (
        <EuiFlexGroup gutterSize="xs" alignItems="center" wrap responsive={false}>
          <EuiFlexItem grow={false}>{value}</EuiFlexItem>
          {movement.reversed_by_id && <EuiFlexItem grow={false}><EuiBadge color="warning" data-test-subj="tanks-recent-reversed">{t('stock.reversed')}</EuiBadge></EuiFlexItem>}
        </EuiFlexGroup>
      ),
    },
    { field: 'owner_label', name: t('tanks.owner') },
    { field: 'signed_number', name: t('tanks.kg'), dataType: 'number', align: 'right', render: (_value, movement) => signedText(movement.signed_kg) },
    { id: 'liters', field: 'signed_liters', name: t('tanks.liters'), align: 'right', sortable: false, render: (value) => signedText(value, 'L') },
    { field: 'moved_at', name: t('tanks.date'), dataType: 'date', render: (value) => formatDateTime(value) },
    { id: 'reason', field: 'reason', name: t('tanks.reason'), sortable: false, render: (value, movement) => [movement.document_ref, value || movement.notes].filter(Boolean).join(' · ') || '—' },
  ]

  const target = touch ? TOUCH_TARGET : undefined
  const buttonSize = touch ? 'm' : 's'
  const operations = OPERATIONS.filter((operation) => can(user, operation.capability))

  return (
    <>
      <EuiPageTemplate.Header
        pageTitle={t('tanks.title')}
        description={t('tanks.description')}
        rightSideItems={[
          <EuiButton key="tank" fill iconType="plus" size={buttonSize} css={target} isDisabled={offline.disabled} data-test-subj="tanks-new" onClick={() => { setSaveError(''); setFlyout('tank') }}>
            {t('tanks.new_tank')}
          </EuiButton>,
          ...operations.map((operation) => (
            <EuiButton
              key={operation.kind}
              iconType={operation.icon}
              size={buttonSize}
              css={target}
              isDisabled={offline.disabled || tanks.length === 0}
              data-test-subj={operation.subject}
              onClick={() => setFlyout(operation.kind)}
            >
              {t(`tanks.new_${operation.kind}`)}
            </EuiButton>
          )),
        ]}
      />
      <EuiPageTemplate.Section>
        {offline.disabled && (
          <>
            <EuiText size="s" color="subdued" data-test-subj="tanks-offline-reason"><p>{offline.reason}</p></EuiText>
            <EuiSpacer size="s" />
          </>
        )}
        {loadError && (
          <>
            <EuiCallOut color="danger" iconType="error" title={loadError} data-test-subj="tanks-error">
              <EuiButton size="s" color="danger" iconType="refresh" css={target} onClick={reload} data-test-subj="tanks-retry">{t('tanks.retry')}</EuiButton>
            </EuiCallOut>
            <EuiSpacer size="m" />
          </>
        )}
        <div data-test-subj="tanks-table">
          <DataTable
            tableId="tanks"
            loading={loading}
            error={loadError && tanks.length === 0 ? loadError : undefined}
            onRetry={reload}
            items={tankItems}
            columns={tankColumns}
            primaryAction={(tank) => ({ name: t('tanks.open_detail'), icon: 'inspect', onClick: () => setDetailId(tank.id), 'data-test-subj': 'tanks-detail-open' })}
            rowHeader="label"
            caption={t('tanks.tanks_caption')}
            searchProps={{ placeholder: t('tanks.search_tanks') }}
            initialSort={{ field: 'label', direction: 'asc' }}
            noItemsMessage={<EuiEmptyPrompt iconType="flask" title={<h2>{t('tanks.none')}</h2>} body={<p>{t('tanks.none_hint')}</p>} data-test-subj="tanks-empty" />}
            rowProps={(tank) => ({ 'data-test-subj': `tanks-row-${tank.code}` })}
          />
        </div>

        <EuiSpacer size="xl" />
        <EuiTitle size="s"><h2>{t('tanks.recent_movements')}</h2></EuiTitle>
        <EuiSpacer size="m" />
        <div data-test-subj="tanks-recent-movements">
          <DataTable
            tableId="tank-movements-recent"
            urlState
            loading={loading}
            error={movementsError || undefined}
            onRetry={reload}
            items={movementItems}
            columns={movementColumns}
            quickFilters={Object.keys(KIND_GROUPS).map((group) => ({ id: group, label: t(`tanks.chip_${group}`), clause: `kind_group:${group}` }))}
            filters={[{ type: 'field_value_selection', field: 'tank_code', name: t('tanks.tank'), multiSelect: false, options: tankOptions }]}
            rowHeader="tank_label"
            caption={t('tanks.recent_movements')}
            searchProps={{ placeholder: t('tanks.search_movements') }}
            initialSort={{ field: 'moved_at', direction: 'desc' }}
            noItemsMessage={t('tanks.no_movements')}
            rowProps={(movement) => ({ 'data-test-subj': `tanks-recent-row-${movement.id}` })}
          />
        </div>
      </EuiPageTemplate.Section>

      {detailTank && (
        <TankDetailFlyout tank={detailTank} user={user} refreshKey={refreshKey} onClose={() => setDetailId(null)} onChanged={reload} />
      )}

      {flyout && flyout !== 'tank' && (
        <StockOperationFlyout kind={flyout} tanks={tanks} onClose={() => setFlyout(null)} onSaved={reload} />
      )}

      {flyout === 'tank' && (
        <EuiFlyout onClose={() => setFlyout(null)} size="s" aria-labelledby="tank-form-title" ownFocus data-test-subj="tanks-form-flyout">
          <EuiFlyoutHeader hasBorder>
            <EuiTitle size="m"><h2 id="tank-form-title">{t('tanks.new_tank')}</h2></EuiTitle>
          </EuiFlyoutHeader>
          <EuiFlyoutBody>
            <EuiForm component="form" id="tank-form" onSubmit={handleCreateTank} isInvalid={Boolean(saveError)} error={saveError ? [saveError] : undefined}>
              <EuiFormRow label={t('tanks.code')} fullWidth><EuiFieldText fullWidth name="code" data-test-subj="tanks-form-code" value={tankForm.code} onChange={(e) => setTankForm({ ...tankForm, code: e.target.value })} required /></EuiFormRow>
              <EuiFormRow label={t('tanks.sian_code')} fullWidth helpText={t('tanks.sian_code_help')}>
                <EuiFieldText fullWidth name="sian_code" maxLength={20} data-test-subj="tanks-form-sian-code" value={tankForm.sian_code} onChange={(e) => setTankForm({ ...tankForm, sian_code: e.target.value })} />
              </EuiFormRow>
              <EuiFormRow label={t('tanks.name')} fullWidth><EuiFieldText fullWidth name="name" data-test-subj="tanks-form-name" value={tankForm.name} onChange={(e) => setTankForm({ ...tankForm, name: e.target.value })} required /></EuiFormRow>
              <EuiFormRow label={t('tanks.capacity')} fullWidth>
                <EuiFieldNumber fullWidth append="L" inputMode="decimal" min={0.01} step={0.01} data-test-subj="tanks-form-capacity" value={tankForm.capacity_liters} onChange={(e) => setTankForm({ ...tankForm, capacity_liters: e.target.value })} required />
              </EuiFormRow>
              <EuiFormRow label={t('sian.tanks.capacity_kg')} fullWidth helpText={t('sian.tanks.capacity_help')}>
                <EuiFieldText fullWidth append="kg" inputMode="decimal" data-test-subj="tanks-form-capacity-kg" value={tankForm.capacity_kg} onChange={(e) => setTankForm({ ...tankForm, capacity_kg: e.target.value })} />
              </EuiFormRow>
              <EuiFormRow label={t('tanks.material')} fullWidth><EuiFieldText fullWidth data-test-subj="tanks-form-material" value={tankForm.material} onChange={(e) => setTankForm({ ...tankForm, material: e.target.value })} /></EuiFormRow>
              <EuiFormRow label={t('tanks.location')} fullWidth><EuiFieldText fullWidth data-test-subj="tanks-form-location" value={tankForm.location} onChange={(e) => setTankForm({ ...tankForm, location: e.target.value })} /></EuiFormRow>
              <EuiFormRow label={t('tanks.status')} fullWidth>
                <EuiSelect
                  fullWidth
                  data-test-subj="tanks-form-status"
                  value={tankForm.status}
                  onChange={(e) => setTankForm({ ...tankForm, status: e.target.value })}
                  options={Object.entries(statusLabels).map(([value, text]) => ({ value, text }))}
                />
              </EuiFormRow>
              <EuiFormRow label={t('tanks.notes')} fullWidth><EuiFieldText fullWidth data-test-subj="tanks-form-notes" value={tankForm.notes} onChange={(e) => setTankForm({ ...tankForm, notes: e.target.value })} /></EuiFormRow>
            </EuiForm>
          </EuiFlyoutBody>
          <EuiFlyoutFooter>
            <EuiFlexGroup justifyContent="spaceBetween" responsive={false}>
              <EuiFlexItem grow={false}><EuiButtonEmpty css={target} data-test-subj="tanks-form-cancel" onClick={() => setFlyout(null)}>{t('tanks.cancel')}</EuiButtonEmpty></EuiFlexItem>
              <EuiFlexItem grow={false}>
                <OnlineOnly>
                  <EuiButton type="submit" form="tank-form" fill css={target} isLoading={saving} isDisabled={saving} data-test-subj="tanks-form-save">{t('tanks.save_tank')}</EuiButton>
                </OnlineOnly>
              </EuiFlexItem>
            </EuiFlexGroup>
          </EuiFlyoutFooter>
        </EuiFlyout>
      )}
    </>
  )
}
