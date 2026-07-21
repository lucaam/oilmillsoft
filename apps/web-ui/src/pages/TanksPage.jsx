import React, { useEffect, useState } from 'react'
import { getApiConfig, getJsonHeaders } from '../config'
import undoStore from '../lib/undoStore'
import PageSectionHeader from '../components/PageSectionHeader'
import TableShell from '../components/TableShell'
import TableEmptyState from '../components/TableEmptyState'

import { useTranslation } from 'react-i18next';


const statusLabels = {
  available: 'Disponibile',
  in_use: 'In uso',
  maintenance: 'Manutenzione',
  full: 'Piena',
}

const statusColors = {
  available: { bg: '#dcfce7', text: '#166534' },
  in_use: { bg: '#dbeafe', text: '#1d4ed8' },
  maintenance: { bg: '#fee2e2', text: '#991b1b' },
  full: { bg: '#fef3c7', text: '#92400e' },
}

export default function TanksPage() {
  const [tanks, setTanks] = useState([])
  const [movements, setMovements] = useState([])
  const [loading, setLoading] = useState(true)
  const [showTankForm, setShowTankForm] = useState(false)
  const [showMovementForm, setShowMovementForm] = useState(false)
  const [tankForm, setTankForm] = useState({ code: '', name: '', capacity_liters: '', material: '', location: '', status: 'available', notes: '' })
  const [movementForm, setMovementForm] = useState({ storage_tank_id: '', movement_type: 'load', liters: '', notes: '' })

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

      <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
        <button onClick={() => setShowMovementForm(!showMovementForm)} className='ui-btn' style={{ backgroundColor: '#14532d', borderColor: '#14532d', color: '#fff' }}>Registra movimento</button>
        <button onClick={() => setShowTankForm(!showTankForm)} className='ui-btn' style={{ backgroundColor: '#1d4ed8', borderColor: '#1d4ed8', color: '#fff' }}>Nuova botte</button>
      </div>

      {showTankForm && (
        <form onSubmit={handleCreateTank} className='ui-form-card ui-form-grid'>
          <input value={tankForm.code} onChange={(e) => setTankForm({ ...tankForm, code: e.target.value })} placeholder="Codice botte" required />
          <input value={tankForm.name} onChange={(e) => setTankForm({ ...tankForm, name: e.target.value })} placeholder="Nome" required />
          <input value={tankForm.capacity_liters} onChange={(e) => setTankForm({ ...tankForm, capacity_liters: e.target.value })} placeholder="Capacità litri" type="number" step="0.01" required />
          <input value={tankForm.material} onChange={(e) => setTankForm({ ...tankForm, material: e.target.value })} placeholder="Materiale" />
          <input value={tankForm.location} onChange={(e) => setTankForm({ ...tankForm, location: e.target.value })} placeholder="Posizione" />
          <select value={tankForm.status} onChange={(e) => setTankForm({ ...tankForm, status: e.target.value })}>
            <option value="available">{t('tanks.status_available')}</option>
            <option value="in_use">{t('tanks.status_in_use')}</option>
            <option value="maintenance">{t('tanks.status_maintenance')}</option>
            <option value="full">{t('tanks.status_full')}</option>
          </select>
          <input value={tankForm.notes} onChange={(e) => setTankForm({ ...tankForm, notes: e.target.value })} placeholder="Note" style={{ gridColumn: '1 / -1' }} />
          <button type="submit" className='ui-btn' style={{ gridColumn: '1 / -1', backgroundColor: '#1d4ed8', borderColor: '#1d4ed8', color: '#fff' }}>Salva botte</button>
        </form>
      )}

      {showMovementForm && (
        <form onSubmit={handleCreateMovement} className='ui-form-card' style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '0.75rem' }}>
          <select value={movementForm.storage_tank_id} onChange={(e) => setMovementForm({ ...movementForm, storage_tank_id: e.target.value })} required>
            <option value="">{t('tanks.select_tank')}</option>
            {tanks.map((tank) => <option key={tank.id} value={tank.id}>{tank.code} - {tank.name}</option>)}
          </select>
          <select value={movementForm.movement_type} onChange={(e) => setMovementForm({ ...movementForm, movement_type: e.target.value })}>
            <option value="load">{t('tanks.operation_load')}</option>
            <option value="unload">{t('tanks.operation_unload')}</option>
            <option value="adjustment">{t('tanks.operation_adjustment')}</option>
          </select>
          <input value={movementForm.liters} onChange={(e) => setMovementForm({ ...movementForm, liters: e.target.value })} placeholder="Litri" type="number" step="0.01" required />
          <input value={movementForm.notes} onChange={(e) => setMovementForm({ ...movementForm, notes: e.target.value })} placeholder="Note" />
          <button type="submit" className='ui-btn' style={{ gridColumn: '1 / -1', backgroundColor: '#14532d', borderColor: '#14532d', color: '#fff' }}>Registra movimento</button>
        </form>
      )}

      {loading ? (
        <div style={{ textAlign: 'center', paddingTop: '3rem' }}>Caricamento...</div>
      ) : (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '1rem' }}>
            {tanks.map((tank) => {
              const status = statusColors[tank.status] || statusColors.available
              const displayFill = getDisplayFill(tank)
              return (
                <div key={tank.id} className='ui-card' style={{ borderRadius: '18px', padding: '1.25rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '1rem' }}>
                    <div>
                      <div style={{ fontWeight: '700', fontSize: '1.05rem' }}>{tank.code}</div>
                      <div style={{ color: '#4b5563' }}>{tank.name}</div>
                    </div>
                    <span style={{ backgroundColor: status.bg, color: status.text, padding: '0.25rem 0.6rem', borderRadius: '999px', fontSize: '0.8rem', fontWeight: '600' }}>
                      {statusLabels[tank.status] || tank.status}
                    </span>
                  </div>

                  <div style={{ marginBottom: '0.75rem', color: '#374151' }}>
                    <strong>{tank.current_liters.toFixed(1)} L</strong> / {Number(tank.capacity_liters).toFixed(1)} L
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '0.65rem' }}>
                    {renderTankSvg(displayFill)}
                  </div>
                  <div style={{ height: '16px', backgroundColor: '#e5e7eb', borderRadius: '999px', overflow: 'hidden', marginBottom: '0.85rem' }}>
                    <div style={{ width: `${displayFill}%`, height: '100%', background: 'linear-gradient(90deg, var(--color-verde-oliva) 0%, var(--color-terracotta) 100%)' }} />
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', fontSize: '0.9rem', color: '#4b5563' }}>
                    <div><strong>Materiale:</strong> {tank.material || '-'}</div>
                    <div><strong>Posizione:</strong> {tank.location || '-'}</div>
                    <div><strong>Riempimento:</strong> {tank.fill_percentage.toFixed(1)}%</div>
                    <div><strong>Note:</strong> {tank.notes || '-'}</div>
                  </div>
                </div>
              )
            })}
          </div>

          <TableShell compact className='compact' controls={(
            <div style={{ padding: '0.5rem 0.5rem 0 0.5rem' }}>
              <h2 style={{ fontSize: '1.1rem', fontWeight: '700' }}>Movimenti recenti</h2>
            </div>
          )}>
              <table className='ui-table'>
              <thead>
                <tr>
                  <th>Botte</th>
                  <th>Tipo</th>
                  <th>Litri</th>
                  <th>Data</th>
                  <th>Note</th>
                </tr>
              </thead>
              <tbody>
                {movements.length === 0 ? (
                  <TableEmptyState colSpan={5} message='Nessun movimento registrato.' />
                ) : movements.map((movement) => (
                  <tr key={movement.id}>
                    <td>{movement.storage_tank?.code} - {movement.storage_tank?.name}</td>
                    <td>{movement.movement_type}</td>
                    <td>{Number(movement.liters).toFixed(1)} L</td>
                    <td>{new Date(movement.moved_at).toLocaleString()}</td>
                    <td style={{ color: '#4b5563' }}>{movement.notes || '-'}</td>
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
