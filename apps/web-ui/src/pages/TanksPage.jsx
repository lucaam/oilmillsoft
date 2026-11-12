import React, { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Chart, Metric, Settings } from '@elastic/charts'
import {
  EuiBadge,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiDescriptionList,
  EuiEmptyPrompt,
  EuiFieldNumber,
  EuiFieldText,
  EuiFlexGrid,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFlyout,
  EuiFlyoutBody,
  EuiFlyoutFooter,
  EuiFlyoutHeader,
  EuiForm,
  EuiFormRow,
  EuiPageTemplate,
  EuiPanel,
  EuiSelect,
  EuiSkeletonRectangle,
  EuiSkeletonText,
  EuiSpacer,
  EuiTitle,
  euiPaletteForStatus,
} from '@elastic/eui'
import { apiFetch, describeError, fetchAll } from '../lib/api'
import { formatDateTime, formatLiters, formatPercent, toNumber } from '../lib/format'
import undoStore from '../lib/undoStore'
import { useNotificationContext } from '../notifications/NotificationProvider'
import DataTable from '../components/DataTable'
import useDialog from '../hooks/useDialog'
import useChartBaseTheme from '../lib/useChartBaseTheme'

const statusColorMap = {
  available: 'success',
  in_use: 'primary',
  maintenance: 'danger',
  full: 'warning',
}

// euiPaletteForStatus(4) goes from success to danger.
const STATUS_PALETTE = euiPaletteForStatus(4)
const metricColorFor = (fill) => (fill >= 95 ? STATUS_PALETTE[3] : fill >= 75 ? STATUS_PALETTE[2] : fill >= 40 ? STATUS_PALETTE[1] : STATUS_PALETTE[0])

const emptyTankForm = { code: '', name: '', capacity_liters: '', material: '', location: '', status: 'available', notes: '' }
const emptyMovementForm = { storage_tank_id: '', movement_type: 'load', liters: '', notes: '' }

export default function TanksPage() {
  const { t } = useTranslation()
  const { confirm, dialog } = useDialog()
  const { addToast } = useNotificationContext()
  const chartBaseTheme = useChartBaseTheme()
  const [tanks, setTanks] = useState([])
  const [movements, setMovements] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [flyout, setFlyout] = useState(null)
  const [tankForm, setTankForm] = useState(emptyTankForm)
  const [movementForm, setMovementForm] = useState(emptyMovementForm)

  const statusLabels = {
    available: t('tanks.status_available'),
    in_use: t('tanks.status_in_use'),
    maintenance: t('tanks.status_maintenance'),
    full: t('tanks.status_full'),
  }

  const load = async () => {
    try {
      // every tank, but only the latest movements (the section is "recent"; the whole history
      // grew every campaign and was reloaded after each change)
      const [tanksData, movementsPage] = await Promise.all([fetchAll('/storage-tanks/'), apiFetch('/tank-movements/?page_size=200')])
      setTanks(tanksData)
      setMovements(Array.isArray(movementsPage) ? movementsPage : movementsPage?.results || [])
      setLoadError('')
    } catch (error) {
      // a failed load used to look like "no tanks"
      setLoadError(describeError(error, t('tanks.load_failed')))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  // Save state shared by the tank and movement flyouts (blocks double submits, shows API errors).
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')

  const handleCreateTank = async (event) => {
    event.preventDefault()
    if (saving) return
    setSaving(true)
    setSaveError('')
    try {
      const data = await apiFetch('/storage-tanks/', { method: 'POST', body: tankForm })
      if (data?.id) {
        undoStore.setLastAction({
          type: 'tank_create',
          page: 'tanks',
          description: t('tanks.undo_create', { code: data.code || data.id }),
          undo: { endpoint: `/storage-tanks/${data.id}/`, method: 'DELETE' },
        })
      }
      setTankForm(emptyTankForm)
      setFlyout(null)
      await load()
      window.dispatchEvent(new CustomEvent('oilmill:refresh-current-page', { detail: { page: 'tanks', source: 'tank-create' } }))
    } catch (error) {
      setSaveError(describeError(error, t('tanks.save_failed')))
    } finally {
      setSaving(false)
    }
  }

  const handleCreateMovement = async (event) => {
    event.preventDefault()
    if (saving) return
    setSaving(true)
    setSaveError('')
    try {
      const data = await apiFetch('/tank-movements/', { method: 'POST', body: movementForm })
      if (data?.id) {
        undoStore.setLastAction({
          type: 'movement_create',
          page: 'tanks',
          description: t('tanks.undo_movement', { id: data.id }),
          undo: { endpoint: `/tank-movements/${data.id}/`, method: 'DELETE' },
        })
      }
      setMovementForm(emptyMovementForm)
      setFlyout(null)
      await load()
      window.dispatchEvent(new CustomEvent('oilmill:refresh-current-page', { detail: { page: 'tanks', source: 'movement-create' } }))
    } catch (error) {
      setSaveError(describeError(error, t('tanks.movement_save_failed')))
    } finally {
      setSaving(false)
    }
  }

  const movementTypeLabels = {
    load: t('tanks.operation_load'),
    unload: t('tanks.operation_unload'),
    adjustment: t('tanks.operation_adjustment'),
  }

  const movementItems = movements.map((movement) => ({
    ...movement,
    tank_label: `${movement.storage_tank?.code || '-'} - ${movement.storage_tank?.name || '-'}`,
    type_label: movementTypeLabels[movement.movement_type] || movement.movement_type,
  }))

  const deleteMovements = async (list, clearSelection) => {
    if (!(await confirm(list.length === 1 ? t('tanks.delete_movement_confirm') : t('tanks.delete_movements_confirm', { count: list.length }), { title: t('tanks.delete_movements_title'), confirmText: t('tanks.delete'), danger: true }))) return
    // every deletion is checked: a refused one is reported (it used to vanish silently)
    const results = await Promise.allSettled(list.map((movement) => apiFetch(`/tank-movements/${movement.id}/`, { method: 'DELETE' })))
    const failed = results.filter((result) => result.status === 'rejected')
    if (failed.length > 0) {
      addToast({ title: t('tanks.delete_failed', { count: failed.length }), text: describeError(failed[0].reason, t('tanks.delete_movement_failed')), color: 'danger' })
    }
    clearSelection?.()
    await load()
  }

  const movementColumns = [
    { field: 'tank_label', name: t('tanks.tank') },
    { field: 'type_label', name: t('tanks.type') },
    { field: 'liters', name: t('tanks.liters'), align: 'right', dataType: 'number', render: (value) => formatLiters(value, 1) },
    { field: 'moved_at', name: t('tanks.date'), dataType: 'date', render: (value) => formatDateTime(value) },
    { field: 'notes', name: t('tanks.notes'), render: (value) => value || '-' },
  ]
  const movementActions = [{ name: t('tanks.delete'), description: t('tanks.delete_movement'), type: 'icon', icon: 'trash', color: 'danger', 'data-test-subj': 'tanks-delete-movement', onClick: (movement) => deleteMovements([movement]) }]

  const tankMetric = (tank) => {
    const fill = Math.max(0, Math.min(100, toNumber(tank.fill_percentage) ?? 0))
    return {
      title: tank.code,
      subtitle: tank.name,
      value: toNumber(tank.current_liters) ?? 0,
      valueFormatter: (value) => formatLiters(value, 1),
      domainMax: Math.max(toNumber(tank.capacity_liters) ?? 0, 1),
      progressBarDirection: 'vertical',
      color: metricColorFor(fill),
      extra: { value: formatPercent(fill), label: t('tanks.of_capacity', { liters: formatLiters(tank.capacity_liters, 0) }), labelPosition: 'after' },
    }
  }

  return (
    <>
      {dialog}
      <EuiPageTemplate.Header
        pageTitle={t('tanks.title')}
        description={t('tanks.description')}
        rightSideItems={[
          <EuiButton key="tank" fill iconType="plus" data-test-subj="tanks-new" onClick={() => { setSaveError(''); setFlyout('tank') }}>{t('tanks.new_tank')}</EuiButton>,
          <EuiButton key="movement" iconType="plus" data-test-subj="tanks-new-movement" onClick={() => { setSaveError(''); setFlyout('movement') }}>{t('tanks.new_movement')}</EuiButton>,
        ]}
      />
      <EuiPageTemplate.Section>
        {loadError && (
          <>
            <EuiCallOut color="danger" iconType="error" title={loadError} data-test-subj="tanks-error" />
            <EuiSpacer size="m" />
          </>
        )}
        <EuiFlexGrid columns={4} gutterSize="m">
          {loading && [0, 1, 2, 3].map((index) => (
            <EuiFlexItem key={index}>
              <EuiPanel hasBorder paddingSize="none">
                <EuiSkeletonRectangle width="100%" height={220} borderRadius="none" />
                <EuiPanel paddingSize="m" hasShadow={false}><EuiSkeletonText lines={3} size="s" /></EuiPanel>
              </EuiPanel>
            </EuiFlexItem>
          ))}
          {!loading && tanks.map((tank) => (
            <EuiFlexItem key={tank.id}>
              <EuiPanel hasBorder paddingSize="none">
                <Chart size={{ height: 220 }}>
                  <Settings baseTheme={chartBaseTheme} />
                  <Metric id={`tank-${tank.id}`} data={[[tankMetric(tank)]]} />
                </Chart>
                <EuiPanel paddingSize="m" hasShadow={false}>
                  <EuiBadge color={statusColorMap[tank.status] || 'default'}>{statusLabels[tank.status] || tank.status}</EuiBadge>
                  <EuiSpacer size="s" />
                  <EuiDescriptionList
                    type="column"
                    compressed
                    listItems={[
                      { title: t('tanks.material'), description: tank.material || '-' },
                      { title: t('tanks.location'), description: tank.location || '-' },
                      { title: t('tanks.notes'), description: tank.notes || '-' },
                    ]}
                  />
                </EuiPanel>
              </EuiPanel>
            </EuiFlexItem>
          ))}
        </EuiFlexGrid>
        {!loading && !loadError && tanks.length === 0 && (
          <EuiEmptyPrompt iconType="flask" title={<h2>{t('tanks.none')}</h2>} body={<p>{t('tanks.none_hint')}</p>} />
        )}

        <EuiSpacer size="xl" />
        <EuiTitle size="s"><h2>{t('tanks.recent_movements')}</h2></EuiTitle>
        <EuiSpacer size="m" />
        <DataTable
          tableId="tank-movements"
          loading={loading}
          items={movementItems}
          columns={movementColumns}
          actions={movementActions}
          bulkActions={[{ name: t('tanks.delete_selected'), icon: 'trash', color: 'danger', 'data-test-subj': 'tanks-bulk-delete', onClick: deleteMovements }]}
          rowHeader="tank_label"
          caption={t('tanks.recent_movements')}
          searchPlaceholder={t('tanks.search_movements')}
          initialSort={{ field: 'moved_at', direction: 'desc' }}
          noItemsMessage={t('tanks.no_movements')}
        />
      </EuiPageTemplate.Section>

      {flyout === 'tank' && (
        <EuiFlyout onClose={() => setFlyout(null)} size="s" aria-labelledby="tank-form-title" ownFocus>
          <EuiFlyoutHeader hasBorder>
            <EuiTitle size="m"><h2 id="tank-form-title">{t('tanks.new_tank')}</h2></EuiTitle>
          </EuiFlyoutHeader>
          <EuiFlyoutBody>
            <EuiForm component="form" id="tank-form" onSubmit={handleCreateTank} isInvalid={Boolean(saveError)} error={saveError ? [saveError] : undefined}>
              <EuiFormRow label={t('tanks.code')} fullWidth><EuiFieldText fullWidth name="code" data-test-subj="tanks-form-code" value={tankForm.code} onChange={(e) => setTankForm({ ...tankForm, code: e.target.value })} required /></EuiFormRow>
              <EuiFormRow label={t('tanks.name')} fullWidth><EuiFieldText fullWidth name="name" data-test-subj="tanks-form-name" value={tankForm.name} onChange={(e) => setTankForm({ ...tankForm, name: e.target.value })} required /></EuiFormRow>
              <EuiFormRow label={t('tanks.capacity')} fullWidth><EuiFieldNumber fullWidth append="L" data-test-subj="tanks-form-capacity" value={tankForm.capacity_liters} onChange={(e) => setTankForm({ ...tankForm, capacity_liters: e.target.value })} step={0.01} required /></EuiFormRow>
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
            <EuiFlexGroup justifyContent="spaceBetween">
              <EuiFlexItem grow={false}><EuiButtonEmpty data-test-subj="tanks-form-cancel" onClick={() => setFlyout(null)}>{t('common.cancel')}</EuiButtonEmpty></EuiFlexItem>
              <EuiFlexItem grow={false}><EuiButton type="submit" form="tank-form" fill isLoading={saving} isDisabled={saving} data-test-subj="tanks-form-save">{t('tanks.save_tank')}</EuiButton></EuiFlexItem>
            </EuiFlexGroup>
          </EuiFlyoutFooter>
        </EuiFlyout>
      )}

      {flyout === 'movement' && (
        <EuiFlyout onClose={() => setFlyout(null)} size="s" aria-labelledby="movement-form-title" ownFocus>
          <EuiFlyoutHeader hasBorder>
            <EuiTitle size="m"><h2 id="movement-form-title">{t('tanks.new_movement')}</h2></EuiTitle>
          </EuiFlyoutHeader>
          <EuiFlyoutBody>
            <EuiForm component="form" id="movement-form" onSubmit={handleCreateMovement} isInvalid={Boolean(saveError)} error={saveError ? [saveError] : undefined}>
              <EuiFormRow label={t('tanks.select_tank')} fullWidth>
                <EuiSelect
                  fullWidth
                  data-test-subj="tanks-movement-tank"
                  value={movementForm.storage_tank_id}
                  onChange={(e) => setMovementForm({ ...movementForm, storage_tank_id: e.target.value })}
                  hasNoInitialSelection={!movementForm.storage_tank_id}
                  options={tanks.map((tank) => ({ value: tank.id, text: `${tank.code} - ${tank.name}` }))}
                  required
                />
              </EuiFormRow>
              <EuiFormRow label={t('tanks.type')} fullWidth>
                <EuiSelect
                  fullWidth
                  data-test-subj="tanks-movement-type"
                  value={movementForm.movement_type}
                  onChange={(e) => setMovementForm({ ...movementForm, movement_type: e.target.value })}
                  options={Object.entries(movementTypeLabels).map(([value, text]) => ({ value, text }))}
                />
              </EuiFormRow>
              <EuiFormRow label={t('tanks.liters')} fullWidth><EuiFieldNumber fullWidth append="L" data-test-subj="tanks-movement-liters" value={movementForm.liters} onChange={(e) => setMovementForm({ ...movementForm, liters: e.target.value })} step={0.01} required /></EuiFormRow>
              <EuiFormRow label={t('tanks.notes')} fullWidth><EuiFieldText fullWidth data-test-subj="tanks-movement-notes" value={movementForm.notes} onChange={(e) => setMovementForm({ ...movementForm, notes: e.target.value })} /></EuiFormRow>
            </EuiForm>
          </EuiFlyoutBody>
          <EuiFlyoutFooter>
            <EuiFlexGroup justifyContent="spaceBetween">
              <EuiFlexItem grow={false}><EuiButtonEmpty data-test-subj="tanks-movement-cancel" onClick={() => setFlyout(null)}>{t('common.cancel')}</EuiButtonEmpty></EuiFlexItem>
              <EuiFlexItem grow={false}><EuiButton type="submit" form="movement-form" fill isLoading={saving} isDisabled={saving} data-test-subj="tanks-movement-save">{t('tanks.new_movement')}</EuiButton></EuiFlexItem>
            </EuiFlexGroup>
          </EuiFlyoutFooter>
        </EuiFlyout>
      )}
    </>
  )
}
