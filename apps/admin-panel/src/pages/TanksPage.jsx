import React, { useEffect, useState } from 'react'
import { getApiConfig, getJsonHeaders } from '../config'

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
  const [simulatedFill, setSimulatedFill] = useState({})
  const [loading, setLoading] = useState(true)
  const [showTankForm, setShowTankForm] = useState(false)
  const [showMovementForm, setShowMovementForm] = useState(false)
  const [tankForm, setTankForm] = useState({ code: '', name: '', capacity_liters: '', material: '', location: '', status: 'available', notes: '' })
  const [movementForm, setMovementForm] = useState({ storage_tank_id: '', movement_type: 'load', liters: '', notes: '' })

  useEffect(() => {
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
        setTankForm({ code: '', name: '', capacity_liters: '', material: '', location: '', status: 'available', notes: '' })
        setShowTankForm(false)
        window.location.reload()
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
        setMovementForm({ storage_tank_id: '', movement_type: 'load', liters: '', notes: '' })
        setShowMovementForm(false)
        window.location.reload()
      }
    } catch (error) {
      console.error('Failed to create movement:', error)
    }
  }

  const getDisplayFill = (tank) => {
    const base = Number(tank.fill_percentage || 0)
    if (simulatedFill[tank.id] === undefined) return base
    return Math.max(0, Math.min(100, simulatedFill[tank.id]))
  }

  const setFillSimulation = (tankId, nextValue) => {
    setSimulatedFill((prev) => ({ ...prev, [tankId]: Number(nextValue) }))
  }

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

  const totalSimulatedLiters = tanks.reduce((acc, tank) => {
    const fill = getDisplayFill(tank) / 100
    return acc + (Number(tank.capacity_liters || 0) * fill)
  }, 0)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      <div>
        <h1 style={{ fontSize: '1.875rem', fontWeight: 'bold', marginBottom: '0.5rem' }}>Botti e Serbatoi</h1>
        <p style={{ color: '#4b5563' }}>Gestione della capacità, stato e movimenti di carico/scarico dell'olio.</p>
      </div>

      <div style={{ display: 'flex', gap: '0.75rem' }}>
        <button onClick={() => setShowMovementForm(!showMovementForm)} style={{ backgroundColor: '#14532d', color: 'white', border: 'none', borderRadius: '8px', padding: '0.75rem 1rem', cursor: 'pointer' }}>Registra movimento</button>
        <button onClick={() => setShowTankForm(!showTankForm)} style={{ backgroundColor: '#1d4ed8', color: 'white', border: 'none', borderRadius: '8px', padding: '0.75rem 1rem', cursor: 'pointer' }}>Nuova botte</button>
      </div>

      {showTankForm && (
        <form onSubmit={handleCreateTank} style={{ backgroundColor: 'white', border: '1px solid #e5e7eb', borderRadius: '12px', padding: '1rem', display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '0.75rem' }}>
          <input value={tankForm.code} onChange={(e) => setTankForm({ ...tankForm, code: e.target.value })} placeholder="Codice botte" required />
          <input value={tankForm.name} onChange={(e) => setTankForm({ ...tankForm, name: e.target.value })} placeholder="Nome" required />
          <input value={tankForm.capacity_liters} onChange={(e) => setTankForm({ ...tankForm, capacity_liters: e.target.value })} placeholder="Capacità litri" type="number" step="0.01" required />
          <input value={tankForm.material} onChange={(e) => setTankForm({ ...tankForm, material: e.target.value })} placeholder="Materiale" />
          <input value={tankForm.location} onChange={(e) => setTankForm({ ...tankForm, location: e.target.value })} placeholder="Posizione" />
          <select value={tankForm.status} onChange={(e) => setTankForm({ ...tankForm, status: e.target.value })}>
            <option value="available">Disponibile</option>
            <option value="in_use">In uso</option>
            <option value="maintenance">Manutenzione</option>
            <option value="full">Piena</option>
          </select>
          <input value={tankForm.notes} onChange={(e) => setTankForm({ ...tankForm, notes: e.target.value })} placeholder="Note" style={{ gridColumn: '1 / -1' }} />
          <button type="submit" style={{ gridColumn: '1 / -1', backgroundColor: '#1d4ed8', color: 'white', border: 'none', borderRadius: '8px', padding: '0.75rem', cursor: 'pointer' }}>Salva botte</button>
        </form>
      )}

      {showMovementForm && (
        <form onSubmit={handleCreateMovement} style={{ backgroundColor: 'white', border: '1px solid #e5e7eb', borderRadius: '12px', padding: '1rem', display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '0.75rem' }}>
          <select value={movementForm.storage_tank_id} onChange={(e) => setMovementForm({ ...movementForm, storage_tank_id: e.target.value })} required>
            <option value="">Seleziona botte</option>
            {tanks.map((tank) => <option key={tank.id} value={tank.id}>{tank.code} - {tank.name}</option>)}
          </select>
          <select value={movementForm.movement_type} onChange={(e) => setMovementForm({ ...movementForm, movement_type: e.target.value })}>
            <option value="load">Carico</option>
            <option value="unload">Scarico</option>
            <option value="adjustment">Rettifica</option>
          </select>
          <input value={movementForm.liters} onChange={(e) => setMovementForm({ ...movementForm, liters: e.target.value })} placeholder="Litri" type="number" step="0.01" required />
          <input value={movementForm.notes} onChange={(e) => setMovementForm({ ...movementForm, notes: e.target.value })} placeholder="Note" />
          <button type="submit" style={{ gridColumn: '1 / -1', backgroundColor: '#14532d', color: 'white', border: 'none', borderRadius: '8px', padding: '0.75rem', cursor: 'pointer' }}>Registra movimento</button>
        </form>
      )}

      {loading ? (
        <div style={{ textAlign: 'center', paddingTop: '3rem' }}>Caricamento...</div>
      ) : (
        <>
          <section style={{ backgroundColor: 'var(--surface-panel)', border: '1px solid var(--border-soft)', borderRadius: '16px', padding: '1rem 1.25rem' }}>
            <h2 style={{ marginBottom: '0.4rem' }}>Simulatore riempimento botti</h2>
            <p style={{ color: 'var(--text-secondary)', marginBottom: '0.5rem' }}>
              Muovi i cursori per simulare scenario di riempimento generale senza alterare i dati reali.
            </p>
            <div style={{ fontWeight: 700, color: 'var(--color-marrone)' }}>Totale simulato: {totalSimulatedLiters.toFixed(1)} L</div>
          </section>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '1rem' }}>
            {tanks.map((tank) => {
              const status = statusColors[tank.status] || statusColors.available
              const displayFill = getDisplayFill(tank)
              const simulatedLiters = (Number(tank.capacity_liters || 0) * (displayFill / 100))
              return (
                <div key={tank.id} style={{ backgroundColor: 'white', borderRadius: '18px', padding: '1.25rem', border: '1px solid #e5e7eb', boxShadow: '0 12px 30px rgba(15, 23, 42, 0.06)' }}>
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
                    <div style={{ width: `${displayFill}%`, height: '100%', background: 'linear-gradient(90deg, #2563eb 0%, #0ea5e9 100%)' }} />
                  </div>
                  <input
                    type='range'
                    min='0'
                    max='100'
                    step='1'
                    value={displayFill}
                    onChange={(e) => setFillSimulation(tank.id, e.target.value)}
                    style={{ width: '100%', marginBottom: '0.6rem' }}
                  />
                  <div style={{ fontSize: '0.84rem', color: '#5a4633', marginBottom: '0.75rem' }}>
                    Simulato: {simulatedLiters.toFixed(1)} L ({displayFill.toFixed(1)}%)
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

          <section style={{ backgroundColor: 'white', borderRadius: '18px', border: '1px solid #e5e7eb', overflow: 'hidden' }}>
            <div style={{ padding: '1rem 1.25rem', borderBottom: '1px solid #e5e7eb' }}>
              <h2 style={{ fontSize: '1.1rem', fontWeight: '700' }}>Movimenti recenti</h2>
            </div>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead style={{ backgroundColor: '#f9fafb' }}>
                <tr>
                  <th style={{ padding: '0.75rem 1rem', textAlign: 'left' }}>Botte</th>
                  <th style={{ padding: '0.75rem 1rem', textAlign: 'left' }}>Tipo</th>
                  <th style={{ padding: '0.75rem 1rem', textAlign: 'left' }}>Litri</th>
                  <th style={{ padding: '0.75rem 1rem', textAlign: 'left' }}>Data</th>
                  <th style={{ padding: '0.75rem 1rem', textAlign: 'left' }}>Note</th>
                </tr>
              </thead>
              <tbody>
                {movements.map((movement) => (
                  <tr key={movement.id} style={{ borderTop: '1px solid #e5e7eb' }}>
                    <td style={{ padding: '0.75rem 1rem' }}>{movement.storage_tank?.code} - {movement.storage_tank?.name}</td>
                    <td style={{ padding: '0.75rem 1rem' }}>{movement.movement_type}</td>
                    <td style={{ padding: '0.75rem 1rem' }}>{Number(movement.liters).toFixed(1)} L</td>
                    <td style={{ padding: '0.75rem 1rem' }}>{new Date(movement.moved_at).toLocaleString()}</td>
                    <td style={{ padding: '0.75rem 1rem', color: '#4b5563' }}>{movement.notes || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}
    </div>
  )
}