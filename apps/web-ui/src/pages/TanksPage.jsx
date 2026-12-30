import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Box, Button, Group, NativeSelect, Progress, Stack, Text, TextInput, Title, Tooltip } from '@mantine/core'
import { IconArrowsExchange, IconCirclePlus, IconDropletMinus, IconEye, IconPackageExport, IconPlus, IconRefresh, IconUsers } from '@tabler/icons-react'
import { can } from '../capabilities'
import { apiFetch, describeError, fetchAll, onDataChanged } from '../lib/api'
import { formatDateTime, formatPercent, toNumber } from '../lib/format'
import undoStore, { withUndo } from '../lib/undoStore'
import { useOnlineOnly } from '../offline/OnlineOnly'
import { DataTable, DecimalInput, EmptyState, ErrorAlert, FormDrawer, Page, StatusBadge, notify } from '../ui'
import StockOperationFlyout from '../features/stock/StockOperationFlyout'
import TankDetailFlyout, { fillColor, fillOf } from '../features/stock/TankDetailFlyout'
import TankQualificationBadge from '../features/stock/TankQualificationBadge'
// the capacity in kg of the SIAN container registry (ANAGSILO)
import { TankCapacityKgCell, parseCapacityKg } from '../features/sian/TankCapacityKg'
import { KIND_GROUPS, kgText, kindGroup, litersText, ownerLabel, signedText, tankLabel, warningText } from '../features/stock/stockFormat'

const STATUS_TONES = {
  available: 'success',
  in_use: 'info',
  maintenance: 'danger',
  full: 'warning',
}
const STATUSES = Object.keys(STATUS_TONES)
const emptyTankForm = { code: '', sian_code: '', name: '', capacity_liters: '', capacity_kg: '', material: '', location: '', status: 'available', notes: '' }
const RECENT_PAGE_SIZE = 200
const OPERATIONS = Object.freeze([
  { kind: 'withdrawal', subject: 'tanks-new-withdrawal', capability: 'stock.move', Icon: IconPackageExport },
  { kind: 'transfer', subject: 'tanks-new-transfer', capability: 'stock.move', Icon: IconArrowsExchange },
  { kind: 'loss', subject: 'tanks-new-loss', capability: 'stock.adjust', Icon: IconDropletMinus },
  { kind: 'opening', subject: 'tanks-new-opening', capability: 'stock.adjust', Icon: IconCirclePlus },
])

// A tank's owners: at most three named, the others counted; all of them in the tooltip and in
// the tank's detail (a tank with dozens of owners would fill the row)
const OWNERS_SHOWN = 3
function OwnersCell({ owners, text }) {
  const { t } = useTranslation()
  const names = (owners || []).map((owner) => ownerLabel(owner, t))
  if (names.length === 0) return '—'
  if (names.length <= OWNERS_SHOWN) return text
  const shown = t('tanks.owners_more', { names: names.slice(0, OWNERS_SHOWN).join(', '), count: names.length - OWNERS_SHOWN })
  return (
    <Tooltip label={text} multiline maw={360}>
      <Text component="span" size="sm" tabIndex={0} data-test-subj="tanks-owners-more">{shown}</Text>
    </Tooltip>
  )
}

// Tanks and their stock: the tanks with their fill, free litres, kilos, owners and warnings; a
// tank's drawer with the stock of each owner, its movements and their reversal; the stock
// operations, each in its drawer; the latest movements of every tank, with chips by kind.
// Movements are immutable: a wrong one is reversed with a reason. Creating a tank registers its
// undo (a DELETE the server accepts while the tank has no movement) only after the server saved
// it; stock operations have no undo. The page reloads on the `stock.` and `queue.` events.
export default function TanksPage({ user }) {
  const { t } = useTranslation()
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
  const [submitted, setSubmitted] = useState(false)
  const [fieldErrors, setFieldErrors] = useState({})

  const statusLabels = useMemo(() => Object.fromEntries(STATUSES.map((status) => [status, t(`tanks.status_${status}`)])), [t])

  const load = useCallback(async () => {
    // every tank, but only the latest movements (the whole history grows every campaign: a
    // tank's drawer pages through its own)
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

  const setField = (field) => (value) => {
    setTankForm((previous) => ({ ...previous, [field]: value }))
    setFieldErrors((previous) => ({ ...previous, [field]: null }))
  }
  const textField = (field) => (event) => setField(field)(event.currentTarget.value)
  const missing = (field) => !String(tankForm[field] ?? '').trim()
  // a required field left empty, else the server's refusal of that field
  const fieldError = (field, required = false) => (submitted && required && missing(field) ? t('tanks.required') : fieldErrors[field] ?? null)

  const openNewTank = () => {
    setSaveError('')
    setSubmitted(false)
    setFieldErrors({})
    setFlyout('tank')
  }

  const handleCreateTank = async () => {
    if (saving) return
    setSubmitted(true)
    if (['code', 'name', 'capacity_liters'].some(missing)) return
    // the capacity in kg is optional: sent only when given, as a decimal with 2 decimals
    const capacityKg = parseCapacityKg(tankForm.capacity_kg)
    if (capacityKg === undefined) {
      setSaveError(t('sian.tanks.capacity_invalid'))
      return
    }
    const { capacity_kg: _capacityText, ...fields } = tankForm
    setSaving(true)
    setSaveError('')
    setFieldErrors({})
    try {
      const data = await withUndo(async () => {
        const created = await apiFetch('/storage-tanks/', { method: 'POST', body: capacityKg ? { ...fields, capacity_kg: capacityKg } : fields })
        if (created?.id) {
          undoStore.setLastAction({
            type: 'tank_create',
            page: 'tanks',
            description: t('tanks.undo_create', { code: created.code || created.id }),
            undo: { endpoint: `/storage-tanks/${created.id}/`, method: 'DELETE' },
          })
        }
        return created
      })
      notify.success(t('tanks.tank_created', { code: data?.code ?? '' }))
      setTankForm(emptyTankForm)
      setFlyout(null)
      await load()
    } catch (error) {
      // a DRF refusal names its fields ({capacity_liters: [message]}): each message under its field
      const data = error?.data && typeof error.data === 'object' ? error.data : {}
      const onFields = Object.fromEntries(Object.keys(emptyTankForm).filter((field) => data[field])
        .map((field) => [field, [data[field]].flat().join(' ')]))
      if (Object.keys(onFields).length) setFieldErrors(onFields)
      else setSaveError(describeError(error, t('tanks.save_failed')))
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
        <div>
          <Text component="div" fw={600} size="sm">{label}</Text>
          {tank.name && tank.name !== label && <Text component="div" size="xs" c="dimmed">{tank.name}</Text>}
        </div>
      ),
    },
    {
      field: 'fill',
      name: t('tanks.fill'),
      dataType: 'number',
      width: '12rem',
      render: (fill, tank) => (
        <Stack gap={2} miw={120}>
          <Group justify="space-between" gap="xs" wrap="nowrap">
            <Text size="xs">{litersText(tank.current_liters)}</Text>
            <Text size="xs" fw={600}>{formatPercent(fill)}</Text>
          </Group>
          <Progress.Root size="sm">
            <Progress.Section value={fill} color={fillColor(fill)} aria-label={t('tanks.fill_aria', { tank: tank.label })} />
          </Progress.Root>
        </Stack>
      ),
    },
    { field: 'kg_number', name: t('tanks.kg'), dataType: 'number', align: 'right', render: (_value, tank) => kgText(tank.current_kg) },
    { field: 'free_number', name: t('tanks.free'), dataType: 'number', align: 'right', render: (_value, tank) => `${litersText(tank.free_liters)} / ${litersText(tank.capacity_liters)}` },
    {
      id: 'capacity_kg', field: 'capacity_kg_number', name: t('sian.tanks.capacity_kg'), dataType: 'number', align: 'right',
      render: (_value, tank) => <TankCapacityKgCell tank={tank} user={user} onSaved={() => load()} />,
    },
    { id: 'owners', field: 'owners_text', name: t('tanks.owners'), render: (value, tank) => <OwnersCell owners={tank.owners} text={value} /> },
    {
      field: 'status_key',
      name: t('tanks.status'),
      render: (_value, tank) => (
        <Group gap={4} wrap="wrap">
          {tank.retired_at ? (
            <StatusBadge data-test-subj="tanks-badge-retired">{t('tanks.retired')}</StatusBadge>
          ) : (
            <StatusBadge tone={STATUS_TONES[tank.status]}>{statusLabels[tank.status] || tank.status}</StatusBadge>
          )}
          {tank.multi_owner && (
            <Tooltip label={warningText(t, tank.multi_owner)}>
              <Box component="span" display="inline-flex">
                <StatusBadge tone="warning" leftSection={<IconUsers size={12} />} data-test-subj="tanks-badge-multi-owner">
                  {t('tanks.multi_owner', { count: tank.multi_owner.count ?? (tank.owners || []).length })}
                </StatusBadge>
              </Box>
            </Tooltip>
          )}
          {(tank.warnings || []).some((warning) => warning.code === 'stock_negative_legacy') && (
            <StatusBadge tone="danger" data-test-subj="tanks-badge-negative">{t('tanks.negative_legacy')}</StatusBadge>
          )}
          <TankQualificationBadge tank={tank} compact />
        </Group>
      ),
    },
  ]

  const movementColumns = [
    { field: 'tank_label', name: t('tanks.tank'), hideable: false, mobileOptions: { header: false, enlarge: true } },
    {
      field: 'kind_label',
      name: t('tanks.type'),
      render: (value, movement) => (
        <Group gap={4} wrap="wrap">
          <span>{value}</span>
          {movement.reversed_by_id && <StatusBadge tone="warning" data-test-subj="tanks-recent-reversed">{t('stock.reversed')}</StatusBadge>}
        </Group>
      ),
    },
    { field: 'owner_label', name: t('tanks.owner') },
    { field: 'signed_number', name: t('tanks.kg'), dataType: 'number', align: 'right', render: (_value, movement) => signedText(movement.signed_kg) },
    { id: 'liters', field: 'signed_liters', name: t('tanks.liters'), align: 'right', sortable: false, render: (value) => signedText(value, 'L') },
    { field: 'moved_at', name: t('tanks.date'), dataType: 'date', render: (value) => formatDateTime(value) },
    { id: 'reason', field: 'reason', name: t('tanks.reason'), sortable: false, render: (value, movement) => [movement.document_ref, value || movement.notes].filter(Boolean).join(' · ') || '—' },
  ]

  const operations = OPERATIONS.filter((operation) => can(user, operation.capability))
  const actions = (
    <>
      {operations.map(({ kind, subject, Icon }) => (
        <Button
          key={kind}
          variant="default"
          leftSection={<Icon size={16} />}
          disabled={offline.disabled || tanks.length === 0}
          onClick={() => setFlyout(kind)}
          data-test-subj={subject}
        >
          {t(`tanks.new_${kind}`)}
        </Button>
      ))}
      <Button variant="filled" leftSection={<IconPlus size={16} />} disabled={offline.disabled} onClick={openNewTank} data-test-subj="tanks-new">
        {t('tanks.new_tank')}
      </Button>
    </>
  )

  const tankFooter = (
    <Group justify="flex-end" gap="sm">
      <Button variant="default" onClick={() => setFlyout(null)} disabled={saving} data-test-subj="tanks-form-cancel">{t('tanks.cancel')}</Button>
      <Button variant="filled" onClick={handleCreateTank} loading={saving} disabled={offline.disabled} data-test-subj="tanks-form-save">{t('tanks.save_tank')}</Button>
    </Group>
  )

  return (
    <Page title={t('tanks.title')} description={t('tanks.description')} actions={actions} help="tanks">
      {offline.disabled && <Text size="sm" c="dimmed" data-test-subj="tanks-offline-reason">{offline.reason}</Text>}
      {loadError && (
        <ErrorAlert error={loadError} data-test-subj="tanks-error">
          <Button mt="xs" size="xs" variant="outline" color="red" leftSection={<IconRefresh size={14} />} onClick={reload} data-test-subj="tanks-retry">
            {t('tanks.retry')}
          </Button>
        </ErrorAlert>
      )}
      <Box data-test-subj="tanks-table">
        <DataTable
          tableId="tanks"
          loading={loading}
          error={loadError && tanks.length === 0 ? loadError : undefined}
          onRetry={reload}
          items={tankItems}
          columns={tankColumns}
          primaryAction={(tank) => ({ name: t('tanks.open_detail'), icon: IconEye, onClick: () => setDetailId(tank.id), 'data-test-subj': 'tanks-detail-open' })}
          rowHeader="label"
          caption={t('tanks.tanks_caption')}
          searchProps={{ placeholder: t('tanks.search_tanks') }}
          initialSort={{ field: 'label', direction: 'asc' }}
          noItemsMessage={<EmptyState compact title={t('tanks.none')} description={t('tanks.none_hint')} data-test-subj="tanks-empty" />}
          rowProps={(tank) => ({ 'data-test-subj': `tanks-row-${tank.code}` })}
        />
      </Box>

      <Title order={2} size="h4">{t('tanks.recent_movements')}</Title>
      <Box data-test-subj="tanks-recent-movements">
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
      </Box>

      {detailTank && (
        <TankDetailFlyout tank={detailTank} user={user} refreshKey={refreshKey} onClose={() => setDetailId(null)} onChanged={reload} />
      )}

      {flyout && flyout !== 'tank' && (
        <StockOperationFlyout kind={flyout} tanks={tanks} onClose={() => setFlyout(null)} onSaved={reload} />
      )}

      {flyout === 'tank' && (
        <FormDrawer
          title={t('tanks.new_tank')}
          size="sm"
          onClose={() => setFlyout(null)}
          onSubmit={handleCreateTank}
          busy={saving}
          error={saveError}
          footer={tankFooter}
          data-test-subj="tanks-form-flyout"
        >
          <TextInput label={t('tanks.code')} required name="code" value={tankForm.code} onChange={textField('code')} error={fieldError('code', true)}
            data-test-subj="tanks-form-code" />
          <TextInput label={t('tanks.sian_code')} description={t('tanks.sian_code_help')} name="sian_code" maxLength={20} value={tankForm.sian_code}
            onChange={textField('sian_code')} error={fieldError('sian_code')} data-test-subj="tanks-form-sian-code" />
          <TextInput label={t('tanks.name')} required name="name" value={tankForm.name} onChange={textField('name')} error={fieldError('name', true)}
            data-test-subj="tanks-form-name" />
          <DecimalInput label={t('tanks.capacity')} required unit="L" value={tankForm.capacity_liters} onChange={setField('capacity_liters')}
            error={fieldError('capacity_liters', true)} data-test-subj="tanks-form-capacity" />
          <DecimalInput label={t('sian.tanks.capacity_kg')} description={t('sian.tanks.capacity_help')} unit="kg" value={tankForm.capacity_kg}
            onChange={setField('capacity_kg')} error={fieldError('capacity_kg')} data-test-subj="tanks-form-capacity-kg" />
          <TextInput label={t('tanks.material')} value={tankForm.material} onChange={textField('material')} error={fieldError('material')} data-test-subj="tanks-form-material" />
          <TextInput label={t('tanks.location')} value={tankForm.location} onChange={textField('location')} error={fieldError('location')} data-test-subj="tanks-form-location" />
          <NativeSelect
            label={t('tanks.status')}
            value={tankForm.status}
            onChange={textField('status')}
            data={Object.entries(statusLabels).map(([value, label]) => ({ value, label }))}
            error={fieldError('status')}
            data-test-subj="tanks-form-status"
          />
          <TextInput label={t('tanks.notes')} value={tankForm.notes} onChange={textField('notes')} error={fieldError('notes')} data-test-subj="tanks-form-notes" />
        </FormDrawer>
      )}
    </Page>
  )
}
