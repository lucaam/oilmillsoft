import React, { useEffect, useMemo, useState } from 'react'
import { getApiConfig } from '../config'

const STATUS_LABEL = {
  queued: 'In attesa',
  milling: 'In molitura',
  completed: 'Pronto',
  collected: 'Ritirato',
}

export default function PublicWeighingPage() {
  const params = useMemo(() => new URLSearchParams(window.location.search), [])
  const weighingId = params.get('weighing_id')
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const load = async () => {
      if (!weighingId) {
        setError('weighing_id mancante nella URL')
        setLoading(false)
        return
      }
      try {
        const config = getApiConfig()
        const response = await fetch(`${config.api.base}/public-weighings/${weighingId}/`, { credentials: 'include' })
        const payload = await response.json().catch(() => null)
        if (!response.ok) {
          setError(payload?.detail || 'Impossibile caricare la pesata pubblica.')
          return
        }
        setData(payload)
      } catch (loadError) {
        console.error(loadError)
        setError('Errore durante il caricamento della pesata pubblica.')
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [weighingId])

  if (loading) {
    return <div style={{ textAlign: 'center', paddingTop: '4rem' }}>Caricamento...</div>
  }

  if (error) {
    return <div style={{ maxWidth: '760px', margin: '2rem auto', padding: '1rem', color: 'var(--color-marrone)', backgroundColor: '#fff4f1', border: '1px solid var(--border-soft)', borderRadius: '16px' }}>{error}</div>
  }

  const branding = data?.branding || {}
  const weighing = data?.weighing || {}
  const prediction = data?.prediction || null

  return (
    <div style={{ maxWidth: '960px', margin: '0 auto', display: 'grid', gap: '1rem' }}>
      <section style={{ backgroundColor: 'var(--surface-panel)', border: '1px solid var(--border-soft)', borderRadius: '18px', padding: '1.25rem 1.4rem', display: 'flex', alignItems: 'center', gap: '0.9rem' }}>
        {branding.mill_logo_url ? <img src={branding.mill_logo_url} alt={branding.mill_name || 'OilMill'} style={{ width: '56px', height: '56px', objectFit: 'cover', borderRadius: '10px', border: '1px solid var(--border-soft)', backgroundColor: '#fff' }} /> : null}
        <div>
          <div style={{ fontSize: '1.6rem', fontWeight: 900, color: 'var(--color-marrone)' }}>{branding.mill_name || 'OilMill'}</div>
          <div style={{ color: 'var(--text-secondary)' }}>Scheda pubblica pesata</div>
        </div>
      </section>

      <section style={{ backgroundColor: 'var(--surface-panel)', border: '1px solid var(--border-soft)', borderRadius: '18px', padding: '1.4rem', display: 'grid', gap: '1rem' }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
          <div>
            <div style={{ fontSize: '0.82rem', textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--text-secondary)' }}>Pesata</div>
            <div style={{ fontSize: '2rem', fontWeight: 900, color: 'var(--color-marrone)' }}>#{weighing.id}</div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: '0.82rem', textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--text-secondary)' }}>Stato</div>
            <div style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--color-terracotta)' }}>{weighing.queue_status ? (STATUS_LABEL[weighing.queue_status] || weighing.queue_status) : (weighing.is_validated ? 'Validata' : 'Da validare')}</div>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.9rem' }}>
          <div style={{ backgroundColor: '#fffaf0', border: '1px solid var(--border-soft)', borderRadius: '14px', padding: '1rem' }}>
            <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>Netto</div>
            <div style={{ fontSize: '1.9rem', fontWeight: 900 }}>{Number(weighing.net_kg || 0).toFixed(3)} kg</div>
          </div>
          <div style={{ backgroundColor: '#fffaf0', border: '1px solid var(--border-soft)', borderRadius: '14px', padding: '1rem' }}>
            <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>Tara</div>
            <div style={{ fontSize: '1.9rem', fontWeight: 900 }}>{Number(weighing.tare_kg || 0).toFixed(3)} kg</div>
          </div>
          <div style={{ backgroundColor: '#fffaf0', border: '1px solid var(--border-soft)', borderRadius: '14px', padding: '1rem' }}>
            <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>Cliente</div>
            <div style={{ fontSize: '1.2rem', fontWeight: 800 }}>{weighing.customer_masked || weighing.customer_number || 'Non associato'}</div>
          </div>
          <div style={{ backgroundColor: '#fffaf0', border: '1px solid var(--border-soft)', borderRadius: '14px', padding: '1rem' }}>
            <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>Numero coda</div>
            <div style={{ fontSize: '1.9rem', fontWeight: 900 }}>{weighing.queue_number ? `#${weighing.queue_number}` : '-'}</div>
          </div>
        </div>
      </section>

      <section style={{ backgroundColor: 'var(--surface-panel)', border: '1px solid var(--border-soft)', borderRadius: '18px', padding: '1.25rem 1.4rem' }}>
        <div style={{ fontSize: '1rem', fontWeight: 800, marginBottom: '0.75rem' }}>Dettagli</div>
        <div style={{ display: 'grid', gap: '0.55rem' }}>
          <div><strong>Data/Ora:</strong> {weighing.occurred_at ? new Date(weighing.occurred_at).toLocaleString('it-IT') : '-'}</div>
          <div><strong>Fonte:</strong> {weighing.source || '-'}</div>
          <div><strong>Codice cliente:</strong> {weighing.customer_number || '-'}</div>
          {prediction?.estimated_start_at ? <div><strong>Inizio stimato:</strong> {new Date(prediction.estimated_start_at).toLocaleString('it-IT')}</div> : null}
          {prediction?.estimated_end_at ? <div><strong>Fine stimata:</strong> {new Date(prediction.estimated_end_at).toLocaleString('it-IT')}</div> : null}
        </div>
        {weighing.public_unlock_url ? (
          <div style={{ marginTop: '1rem' }}>
            <button type='button' onClick={() => window.open(weighing.public_unlock_url, '_blank')} style={{ padding: '0.7rem 1rem', borderRadius: '10px', border: '1px solid var(--border-soft)', backgroundColor: '#fff', cursor: 'pointer' }}>
              Apri sblocco nome cliente
            </button>
          </div>
        ) : null}
      </section>
    </div>
  )
}
