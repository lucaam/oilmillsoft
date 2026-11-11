import React, { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Chart, Metric, Settings } from '@elastic/charts'
import {
  EuiBadge,
  EuiButton,
  EuiButtonEmpty,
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
import { getApiConfig, getJsonHeaders } from '../config'
import undoStore from '../lib/undoStore'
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
  const chartBaseTheme = useChartBaseTheme()
  const [tanks, setTanks] = useState([])
  const [movements, setMovements] = useState([])
  const [loading, setLoading] = useState(true)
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
      const config = getApiConfig()
      const [tanksRes, movementsRes] = await Promise.all([
        fetch(`${config.api.base}/storage-tanks/`, { credentials: 'include' }),
        fetch(`${config.api.base}/tank-movements/`, { credentials: 'include' }),
      ])
      const tanksData = tanksRes.ok ? await tanksRes.json() : []
      const movementsData = movementsRes.ok ? await movementsRes.json() : []
      setTanks(Array.isArray(tanksData) ? tanksData : tanksData.results || [])
      setMovements(Array.isArray(movementsData) ? movementsData : movementsData.results || [])
    } catch (error) {
      console.error('Failed to load tanks data:', error)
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

  const describeError = async (response) => {
    const data = await response.json().catch(() => ({}))
    if (data?.detail) return data.detail
    const messages = Object.entries(data || {}).map(([field, value]) => `${field}: ${Array.isArray(value) ? value.join(' ') : value}`)
    return messages.join(' · ') || `Errore ${response.status}`
  }

  const handleCreateTank = async (event) => {
    event.preventDefault()
    if (saving) return
    setSaving(true)
    setSaveError('')
    try {
      const config = getApiConfig()
      const response = await fetch(`${config.api.base}/storage-tanks/`, {
        method: 'POST',
        credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
        body: JSON.stringify(tankForm),
      })
      if (response.ok) {
        const data = await response.json().catch(() => null)
        if (data?.id) {
          undoStore.setLastAction({
            type: 'tank_create',
            page: 'tanks',
            description: `Elimina botte ${data.id}`,
            undo: { endpoint: `/storage-tanks/${data.id}/`, method: 'DELETE' },
          })
        }
        setTankForm(emptyTankForm)
        setFlyout(null)
        await load()
        window.dispatchEvent(new CustomEvent('oilmill:refresh-current-page', { detail: { page: 'tanks', source: 'tank-create' } }))
      } else {
        setSaveError(await describeError(response))
      }
    } catch (error) {
      setSaveError(error.message)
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
      const config = getApiConfig()
      const response = await fetch(`${config.api.base}/tank-movements/`, {
        method: 'POST',
        credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
        body: JSON.stringify(movementForm),
      })
      if (response.ok) {
        const data = await response.json().catch(() => null)
        if (data?.id) {
          undoStore.setLastAction({
            type: 'movement_create',
            page: 'tanks',
            description: `Elimina movimento ${data.id}`,
            undo: { endpoint: `/tank-movements/${data.id}/`, method: 'DELETE' },
          })
        }
        setMovementForm(emptyMovementForm)
        setFlyout(null)
        await load()
        window.dispatchEvent(new CustomEvent('oilmill:refresh-current-page', { detail: { page: 'tanks', source: 'movement-create' } }))
      } else {
        setSaveError(await describeError(response))
      }
    } catch (error) {
      setSaveError(error.message)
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
    if (!(await confirm(list.length === 1 ? 'Eliminare questo movimento?' : `Eliminare ${list.length} movimenti?`, { title: 'Elimina movimenti', confirmText: 'Elimina', danger: true }))) return
    try {
      const config = getApiConfig()
      await Promise.all(list.map((movement) => fetch(`${config.api.base}/tank-movements/${movement.id}/`, {
        method: 'DELETE', credentials: 'include', headers: getJsonHeaders({ includeCsrf: true }),
      })))
      clearSelection?.()
      await load()
    } catch (error) {
      console.error('Failed to delete movements:', error)
    }
  }

  const movementColumns = [
    { field: 'tank_label', name: 'Botte' },
    { field: 'type_label', name: 'Tipo' },
    { field: 'liters', name: 'Litri', align: 'right', dataType: 'number', render: (value) => `${Number(value).toFixed(1)} L` },
    { field: 'moved_at', name: 'Data', dataType: 'date', render: (value) => new Date(value).toLocaleString('it-IT') },
    { field: 'notes', name: 'Note', render: (value) => value || '-' },
  ]
  const movementActions = [{ name: 'Elimina', description: 'Elimina movimento', type: 'icon', icon: 'trash', color: 'danger', onClick: (movement) => deleteMovements([movement]) }]

  const tankMetric = (tank) => {
    const fill = Math.max(0, Math.min(100, Number(tank.fill_percentage || 0)))
    return {
      title: tank.code,
      subtitle: tank.name,
      value: Number(tank.current_liters || 0),
      valueFormatter: (value) => `${value.toFixed(1)} L`,
      domainMax: Math.max(Number(tank.capacity_liters) || 0, 1),
      progressBarDirection: 'vertical',
      color: metricColorFor(fill),
      extra: { value: `${fill.toFixed(1)}%`, label: `di ${Number(tank.capacity_liters).toFixed(0)} L`, labelPosition: 'after' },
    }
  }

  return (
    <>
      {dialog}
      <EuiPageTemplate.Header
        pageTitle="Botti e Serbatoi"
        description="Gestione della capacità, stato e movimenti di carico/scarico dell'olio."
        rightSideItems={[
          <EuiButton key="tank" fill iconType="plus" onClick={() => { setSaveError(''); setFlyout('tank') }}>Nuova botte</EuiButton>,
          <EuiButton key="movement" iconType="plus" onClick={() => { setSaveError(''); setFlyout('movement') }}>Registra movimento</EuiButton>,
        ]}
      />
      <EuiPageTemplate.Section>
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
                      { title: 'Materiale', description: tank.material || '-' },
                      { title: 'Posizione', description: tank.location || '-' },
                      { title: 'Note', description: tank.notes || '-' },
                    ]}
                  />
                </EuiPanel>
              </EuiPanel>
            </EuiFlexItem>
          ))}
        </EuiFlexGrid>
        {!loading && tanks.length === 0 && (
          <EuiEmptyPrompt iconType="flask" title={<h2>Nessuna botte</h2>} body={<p>Crea la prima botte per iniziare a tracciare l&apos;olio.</p>} />
        )}

        <EuiSpacer size="xl" />
        <EuiTitle size="s"><h2>Movimenti recenti</h2></EuiTitle>
        <EuiSpacer size="m" />
        <DataTable
          loading={loading}
          items={movementItems}
          columns={movementColumns}
          actions={movementActions}
          bulkActions={[{ name: 'Elimina selezionati', icon: 'trash', color: 'danger', onClick: deleteMovements }]}
          rowHeader="tank_label"
          caption="Movimenti recenti"
          searchPlaceholder="Cerca movimenti"
          initialSort={{ field: 'moved_at', direction: 'desc' }}
          noItemsMessage="Nessun movimento registrato."
        />
      </EuiPageTemplate.Section>

      {flyout === 'tank' && (
        <EuiFlyout onClose={() => setFlyout(null)} size="s" aria-labelledby="tank-form-title" ownFocus>
          <EuiFlyoutHeader hasBorder>
            <EuiTitle size="m"><h2 id="tank-form-title">Nuova botte</h2></EuiTitle>
          </EuiFlyoutHeader>
          <EuiFlyoutBody>
            <EuiForm component="form" id="tank-form" onSubmit={handleCreateTank} isInvalid={Boolean(saveError)} error={saveError ? [saveError] : undefined}>
              <EuiFormRow label="Codice botte" fullWidth><EuiFieldText fullWidth name="code" value={tankForm.code} onChange={(e) => setTankForm({ ...tankForm, code: e.target.value })} required /></EuiFormRow>
              <EuiFormRow label="Nome" fullWidth><EuiFieldText fullWidth name="name" value={tankForm.name} onChange={(e) => setTankForm({ ...tankForm, name: e.target.value })} required /></EuiFormRow>
              <EuiFormRow label="Capacità" fullWidth><EuiFieldNumber fullWidth append="L" value={tankForm.capacity_liters} onChange={(e) => setTankForm({ ...tankForm, capacity_liters: e.target.value })} step={0.01} required /></EuiFormRow>
              <EuiFormRow label="Materiale" fullWidth><EuiFieldText fullWidth value={tankForm.material} onChange={(e) => setTankForm({ ...tankForm, material: e.target.value })} /></EuiFormRow>
              <EuiFormRow label="Posizione" fullWidth><EuiFieldText fullWidth value={tankForm.location} onChange={(e) => setTankForm({ ...tankForm, location: e.target.value })} /></EuiFormRow>
              <EuiFormRow label="Stato" fullWidth>
                <EuiSelect
                  fullWidth
                  value={tankForm.status}
                  onChange={(e) => setTankForm({ ...tankForm, status: e.target.value })}
                  options={Object.entries(statusLabels).map(([value, text]) => ({ value, text }))}
                />
              </EuiFormRow>
              <EuiFormRow label="Note" fullWidth><EuiFieldText fullWidth value={tankForm.notes} onChange={(e) => setTankForm({ ...tankForm, notes: e.target.value })} /></EuiFormRow>
            </EuiForm>
          </EuiFlyoutBody>
          <EuiFlyoutFooter>
            <EuiFlexGroup justifyContent="spaceBetween">
              <EuiFlexItem grow={false}><EuiButtonEmpty onClick={() => setFlyout(null)}>Annulla</EuiButtonEmpty></EuiFlexItem>
              <EuiFlexItem grow={false}><EuiButton type="submit" form="tank-form" fill isLoading={saving} isDisabled={saving}>Salva botte</EuiButton></EuiFlexItem>
            </EuiFlexGroup>
          </EuiFlyoutFooter>
        </EuiFlyout>
      )}

      {flyout === 'movement' && (
        <EuiFlyout onClose={() => setFlyout(null)} size="s" aria-labelledby="movement-form-title" ownFocus>
          <EuiFlyoutHeader hasBorder>
            <EuiTitle size="m"><h2 id="movement-form-title">Registra movimento</h2></EuiTitle>
          </EuiFlyoutHeader>
          <EuiFlyoutBody>
            <EuiForm component="form" id="movement-form" onSubmit={handleCreateMovement} isInvalid={Boolean(saveError)} error={saveError ? [saveError] : undefined}>
              <EuiFormRow label={t('tanks.select_tank')} fullWidth>
                <EuiSelect
                  fullWidth
                  value={movementForm.storage_tank_id}
                  onChange={(e) => setMovementForm({ ...movementForm, storage_tank_id: e.target.value })}
                  hasNoInitialSelection={!movementForm.storage_tank_id}
                  options={tanks.map((tank) => ({ value: tank.id, text: `${tank.code} - ${tank.name}` }))}
                  required
                />
              </EuiFormRow>
              <EuiFormRow label="Tipo" fullWidth>
                <EuiSelect
                  fullWidth
                  value={movementForm.movement_type}
                  onChange={(e) => setMovementForm({ ...movementForm, movement_type: e.target.value })}
                  options={Object.entries(movementTypeLabels).map(([value, text]) => ({ value, text }))}
                />
              </EuiFormRow>
              <EuiFormRow label="Litri" fullWidth><EuiFieldNumber fullWidth append="L" value={movementForm.liters} onChange={(e) => setMovementForm({ ...movementForm, liters: e.target.value })} step={0.01} required /></EuiFormRow>
              <EuiFormRow label="Note" fullWidth><EuiFieldText fullWidth value={movementForm.notes} onChange={(e) => setMovementForm({ ...movementForm, notes: e.target.value })} /></EuiFormRow>
            </EuiForm>
          </EuiFlyoutBody>
          <EuiFlyoutFooter>
            <EuiFlexGroup justifyContent="spaceBetween">
              <EuiFlexItem grow={false}><EuiButtonEmpty onClick={() => setFlyout(null)}>Annulla</EuiButtonEmpty></EuiFlexItem>
              <EuiFlexItem grow={false}><EuiButton type="submit" form="movement-form" fill isLoading={saving} isDisabled={saving}>Registra movimento</EuiButton></EuiFlexItem>
            </EuiFlexGroup>
          </EuiFlyoutFooter>
        </EuiFlyout>
      )}
    </>
  )
}
