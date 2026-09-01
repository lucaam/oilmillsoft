import React, { useEffect, useState } from 'react'
import { getApiConfig, getJsonHeaders } from '../config'
import undoStore from '../lib/undoStore'
import PageSectionHeader from '../components/PageSectionHeader'
import TableShell from '../components/TableShell'
import TableEmptyState from '../components/TableEmptyState'
import {
  EuiPanel,
  EuiFlexGroup,
  EuiFlexItem,
  EuiButton,
  EuiForm,
  EuiFormRow,
  EuiFieldText,
  EuiFieldNumber,
  EuiSelect,
  EuiBadge,
  EuiTitle,
  EuiText,
  EuiSpacer,
  useEuiTheme,
} from '@elastic/eui'

import { useTranslation } from 'react-i18next';

const statusColorMap = {
  available: 'success',
  in_use: 'primary',
  maintenance: 'danger',
  full: 'warning',
}

export default function TanksPage() {
  const { t } = useTranslation()
  const { euiTheme } = useEuiTheme()
  const [tanks, setTanks] = useState([])
  const [movements, setMovements] = useState([])
  const [loading, setLoading] = useState(true)
  const [showTankForm, setShowTankForm] = useState(false)
  const [showMovementForm, setShowMovementForm] = useState(false)
  const [tankForm, setTankForm] = useState({ code: '', name: '', capacity_liters: '', material: '', location: '', status: 'available', notes: '' })
  const [movementForm, setMovementForm] = useState({ storage_tank_id: '', movement_type: 'load', liters: '', notes: '' })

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

  const handleCreateTank = async (event) => {
    event.preventDefault()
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
        setTankForm({ code: '', name: '', capacity_liters: '', material: '', location: '', status: 'available', notes: '' })
        setShowTankForm(false)
        await load()
        window.dispatchEvent(new CustomEvent('oilmill:refresh-current-page', { detail: { page: 'tanks', source: 'tank-create' } }))
      }
    } catch (error) {
      console.error('Failed to create tank:', error)
    }
  }

  const handleCreateMovement = async (event) => {
    event.preventDefault()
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
        setMovementForm({ storage_tank_id: '', movement_type: 'load', liters: '', notes: '' })
        setShowMovementForm(false)
        await load()
        window.dispatchEvent(new CustomEvent('oilmill:refresh-current-page', { detail: { page: 'tanks', source: 'movement-create' } }))
      }
    } catch (error) {
      console.error('Failed to create movement:', error)
    }
  }

  const getDisplayFill = (tank) => Number(tank.fill_percentage || 0)

  const renderTankSvg = (fillPercent) => {
    const safe = Math.max(0, Math.min(100, fillPercent))
    const fillHeight = 110 * (safe / 100)
    const y = 128 - fillHeight
    return (
      <svg width='120' height='150' viewBox='0 0 120 150' aria-label='tank-fill-visual'>
        <defs>
          <linearGradient id='tankBody' x1='0%' y1='0%' x2='100%' y2='100%'>
            <stop offset='0%' stopColor='#d9bd8a' />
            <stop offset='100%' stopColor='#a95a18' />
          </linearGradient>
          <linearGradient id='oilFill' x1='0%' y1='0%' x2='0%' y2='100%'>
            <stop offset='0%' stopColor='#e0b873' />
            <stop offset='100%' stopColor='#9e9c5c' />
          </linearGradient>
        </defs>
        <rect x='24' y='12' width='72' height='122' rx='14' fill='url(#tankBody)' opacity='0.25' />
        <rect x='29' y='17' width='62' height='112' rx='10' fill='#fffaf0' stroke='#362518' strokeWidth='2.2' />
        <rect x='31' y={y} width='58' height={fillHeight} rx='8' fill='url(#oilFill)' />
        <ellipse cx='60' cy='18' rx='18' ry='5' fill='#362518' opacity='0.4' />
      </svg>
    )
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      <PageSectionHeader
        title='Botti e Serbatoi'
        subtitle="Gestione della capacità, stato e movimenti di carico/scarico dell'olio."
      />

      <EuiFlexGroup gutterSize="s" wrap responsive={false}>
        <EuiFlexItem grow={false}>
          <EuiButton color="success" fill onClick={() => setShowMovementForm(!showMovementForm)}>Registra movimento</EuiButton>
        </EuiFlexItem>
        <EuiFlexItem grow={false}>
          <EuiButton color="primary" fill onClick={() => setShowTankForm(!showTankForm)}>Nuova botte</EuiButton>
        </EuiFlexItem>
      </EuiFlexGroup>

      {showTankForm && (
        <EuiPanel paddingSize="m" hasBorder>
          <EuiForm component="form" onSubmit={handleCreateTank}>
            <EuiFlexGroup wrap gutterSize="m">
              <EuiFlexItem css={{ minWidth: 220 }}>
                <EuiFormRow label="Codice botte"><EuiFieldText value={tankForm.code} onChange={(e) => setTankForm({ ...tankForm, code: e.target.value })} required /></EuiFormRow>
              </EuiFlexItem>
              <EuiFlexItem css={{ minWidth: 220 }}>
                <EuiFormRow label="Nome"><EuiFieldText value={tankForm.name} onChange={(e) => setTankForm({ ...tankForm, name: e.target.value })} required /></EuiFormRow>
              </EuiFlexItem>
              <EuiFlexItem css={{ minWidth: 220 }}>
                <EuiFormRow label="Capacità litri"><EuiFieldNumber value={tankForm.capacity_liters} onChange={(e) => setTankForm({ ...tankForm, capacity_liters: e.target.value })} step={0.01} required /></EuiFormRow>
              </EuiFlexItem>
              <EuiFlexItem css={{ minWidth: 220 }}>
                <EuiFormRow label="Materiale"><EuiFieldText value={tankForm.material} onChange={(e) => setTankForm({ ...tankForm, material: e.target.value })} /></EuiFormRow>
              </EuiFlexItem>
              <EuiFlexItem css={{ minWidth: 220 }}>
                <EuiFormRow label="Posizione"><EuiFieldText value={tankForm.location} onChange={(e) => setTankForm({ ...tankForm, location: e.target.value })} /></EuiFormRow>
              </EuiFlexItem>
              <EuiFlexItem css={{ minWidth: 220 }}>
                <EuiFormRow label="Stato">
                  <EuiSelect
                    value={tankForm.status}
                    onChange={(e) => setTankForm({ ...tankForm, status: e.target.value })}
                    options={[
                      { value: 'available', text: t('tanks.status_available') },
                      { value: 'in_use', text: t('tanks.status_in_use') },
                      { value: 'maintenance', text: t('tanks.status_maintenance') },
                      { value: 'full', text: t('tanks.status_full') },
                    ]}
                  />
                </EuiFormRow>
              </EuiFlexItem>
              <EuiFlexItem css={{ minWidth: '100%' }}>
                <EuiFormRow label="Note"><EuiFieldText value={tankForm.notes} onChange={(e) => setTankForm({ ...tankForm, notes: e.target.value })} /></EuiFormRow>
              </EuiFlexItem>
              <EuiFlexItem css={{ minWidth: '100%' }}>
                <EuiButton type="submit" fill>Salva botte</EuiButton>
              </EuiFlexItem>
            </EuiFlexGroup>
          </EuiForm>
        </EuiPanel>
      )}

      {showMovementForm && (
        <EuiPanel paddingSize="m" hasBorder>
          <EuiForm component="form" onSubmit={handleCreateMovement}>
            <EuiFlexGroup wrap gutterSize="m">
              <EuiFlexItem css={{ minWidth: 220 }}>
                <EuiFormRow label={t('tanks.select_tank')}>
                  <EuiSelect
                    value={movementForm.storage_tank_id}
                    onChange={(e) => setMovementForm({ ...movementForm, storage_tank_id: e.target.value })}
                    hasNoInitialSelection={!movementForm.storage_tank_id}
                    options={tanks.map((tank) => ({ value: tank.id, text: `${tank.code} - ${tank.name}` }))}
                    required
                  />
                </EuiFormRow>
              </EuiFlexItem>
              <EuiFlexItem css={{ minWidth: 220 }}>
                <EuiFormRow label="Tipo">
                  <EuiSelect
                    value={movementForm.movement_type}
                    onChange={(e) => setMovementForm({ ...movementForm, movement_type: e.target.value })}
                    options={[
                      { value: 'load', text: t('tanks.operation_load') },
                      { value: 'unload', text: t('tanks.operation_unload') },
                      { value: 'adjustment', text: t('tanks.operation_adjustment') },
                    ]}
                  />
                </EuiFormRow>
              </EuiFlexItem>
              <EuiFlexItem css={{ minWidth: 220 }}>
                <EuiFormRow label="Litri"><EuiFieldNumber value={movementForm.liters} onChange={(e) => setMovementForm({ ...movementForm, liters: e.target.value })} step={0.01} required /></EuiFormRow>
              </EuiFlexItem>
              <EuiFlexItem css={{ minWidth: 220 }}>
                <EuiFormRow label="Note"><EuiFieldText value={movementForm.notes} onChange={(e) => setMovementForm({ ...movementForm, notes: e.target.value })} /></EuiFormRow>
              </EuiFlexItem>
              <EuiFlexItem css={{ minWidth: '100%' }}>
                <EuiButton type="submit" color="success" fill>Registra movimento</EuiButton>
              </EuiFlexItem>
            </EuiFlexGroup>
          </EuiForm>
        </EuiPanel>
      )}

      {loading ? (
        <EuiText textAlign="center"><p>Caricamento...</p></EuiText>
      ) : (
        <>
          <EuiFlexGroup wrap gutterSize="m">
            {tanks.map((tank) => {
              const displayFill = getDisplayFill(tank)
              return (
                <EuiFlexItem key={tank.id} css={{ minWidth: 260 }}>
                  <EuiPanel paddingSize="m" hasBorder>
                    <EuiFlexGroup justifyContent="spaceBetween" alignItems="flexStart">
                      <EuiFlexItem>
                        <EuiTitle size="xs"><h3>{tank.code}</h3></EuiTitle>
                        <EuiText size="s" color="subdued">{tank.name}</EuiText>
                      </EuiFlexItem>
                      <EuiFlexItem grow={false}>
                        <EuiBadge color={statusColorMap[tank.status] || 'default'}>{statusLabels[tank.status] || tank.status}</EuiBadge>
                      </EuiFlexItem>
                    </EuiFlexGroup>

                    <EuiSpacer size="s" />
                    <EuiText size="s"><strong>{tank.current_liters.toFixed(1)} L</strong> / {Number(tank.capacity_liters).toFixed(1)} L</EuiText>
                    <EuiSpacer size="s" />
                    <div style={{ display: 'flex', justifyContent: 'center' }}>
                      {renderTankSvg(displayFill)}
                    </div>
                    <EuiSpacer size="s" />
                    <div style={{ height: '16px', backgroundColor: euiTheme.colors.lightShade, borderRadius: '999px', overflow: 'hidden' }}>
                      <div style={{ width: `${displayFill}%`, height: '100%', background: `linear-gradient(90deg, ${euiTheme.colors.accent} 0%, ${euiTheme.colors.primary} 100%)` }} />
                    </div>
                    <EuiSpacer size="s" />
                    <EuiFlexGroup direction="column" gutterSize="xs">
                      <EuiFlexItem><EuiText size="s"><strong>Materiale:</strong> {tank.material || '-'}</EuiText></EuiFlexItem>
                      <EuiFlexItem><EuiText size="s"><strong>Posizione:</strong> {tank.location || '-'}</EuiText></EuiFlexItem>
                      <EuiFlexItem><EuiText size="s"><strong>Riempimento:</strong> {tank.fill_percentage.toFixed(1)}%</EuiText></EuiFlexItem>
                      <EuiFlexItem><EuiText size="s"><strong>Note:</strong> {tank.notes || '-'}</EuiText></EuiFlexItem>
                    </EuiFlexGroup>
                  </EuiPanel>
                </EuiFlexItem>
              )
            })}
          </EuiFlexGroup>

          <TableShell compact controls={(
            <EuiTitle size="s"><h2>Movimenti recenti</h2></EuiTitle>
          )}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr>
                  <th style={{ textAlign: 'left', padding: '0.5rem' }}>Botte</th>
                  <th style={{ textAlign: 'left', padding: '0.5rem' }}>Tipo</th>
                  <th style={{ textAlign: 'left', padding: '0.5rem' }}>Litri</th>
                  <th style={{ textAlign: 'left', padding: '0.5rem' }}>Data</th>
                  <th style={{ textAlign: 'left', padding: '0.5rem' }}>Note</th>
                </tr>
              </thead>
              <tbody>
                {movements.length === 0 ? (
                  <TableEmptyState colSpan={5} message='Nessun movimento registrato.' />
                ) : movements.map((movement) => (
                  <tr key={movement.id}>
                    <td style={{ padding: '0.5rem' }}>{movement.storage_tank?.code} - {movement.storage_tank?.name}</td>
                    <td style={{ padding: '0.5rem' }}>{movement.movement_type}</td>
                    <td style={{ padding: '0.5rem' }}>{Number(movement.liters).toFixed(1)} L</td>
                    <td style={{ padding: '0.5rem' }}>{new Date(movement.moved_at).toLocaleString()}</td>
                    <td style={{ padding: '0.5rem' }}><EuiText size="s" color="subdued">{movement.notes || '-'}</EuiText></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableShell>
        </>
      )}
    </div>
  )
}
