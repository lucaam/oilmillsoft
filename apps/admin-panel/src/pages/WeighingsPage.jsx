import React, { useState, useEffect } from 'react'
import { getApiConfig } from '../config'

export default function WeighingsPage({ user }) {
  const [weighings, setWeighings] = useState([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    fetchWeighings()
  }, [])

  const fetchWeighings = async () => {
    try {
      const config = getApiConfig()
      const response = await fetch(`${config.api.base}/weighings/`, {
        credentials: 'include',
      })
      const data = await response.json()
      setWeighings(Array.isArray(data) ? data : data.results || [])
    } catch (err) {
      console.error('Failed to load weighings:', err)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div>
      <h1 style={{ fontSize: '1.875rem', fontWeight: 'bold', marginBottom: '1.5rem' }}>Pesate</h1>

      {loading ? (
        <div style={{ textAlign: 'center', paddingTop: '3rem' }}>Caricamento...</div>
      ) : (
        <div style={{
          backgroundColor: 'white',
          borderRadius: '8px',
          border: '1px solid #e5e7eb',
          overflow: 'hidden',
        }}>
          <table style={{width: '100%', borderCollapse: 'collapse'}}>
            <thead style={{ backgroundColor: '#f9fafb', borderBottom: '1px solid #e5e7eb' }}>
              <tr>
                <th style={{padding: '0.75rem 1.5rem', textAlign: 'left', fontSize: '0.875rem', fontWeight: '600'}}>Cliente</th>
                <th style={{padding: '0.75rem 1.5rem', textAlign: 'left', fontSize: '0.875rem', fontWeight: '600'}}>Data/Ora</th>
                <th style={{padding: '0.75rem 1.5rem', textAlign: 'left', fontSize: '0.875rem', fontWeight: '600'}}>Netto (kg)</th>
                <th style={{padding: '0.75rem 1.5rem', textAlign: 'left', fontSize: '0.875rem', fontWeight: '600'}}>Tara (kg)</th>
                <th style={{padding: '0.75rem 1.5rem', textAlign: 'left', fontSize: '0.875rem', fontWeight: '600'}}>Fonte</th>
              </tr>
            </thead>
            <tbody>
              {weighings.map((w) => (
                <tr key={w.id} style={{borderBottom: '1px solid #e5e7eb'}}>
                  <td style={{padding: '0.75rem 1.5rem'}}>{w.customer?.customer_number || '-'}</td>
                  <td style={{padding: '0.75rem 1.5rem', fontSize: '0.875rem'}}>{new Date(w.occurred_at).toLocaleString()}</td>
                  <td style={{padding: '0.75rem 1.5rem'}}>{parseFloat(w.net_kg).toFixed(2)}</td>
                  <td style={{padding: '0.75rem 1.5rem'}}>{w.tare_kg ? parseFloat(w.tare_kg).toFixed(2) : '-'}</td>
                  <td style={{padding: '0.75rem 1.5rem', fontSize: '0.875rem', color: '#4b5563'}}>{w.source}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
