import React, { useState, useEffect } from 'react'
import { getApiConfig, getJsonHeaders } from '../config'
import { Plus, Trash2 } from 'lucide-react'

export default function CustomersPage({ user }) {
  const [customers, setCustomers] = useState([])
  const [loading, setLoading] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [formData, setFormData] = useState({ customer_number: '', full_name: '' })

  const canManage = user?.role === 'admin' || user?.role === 'office'

  useEffect(() => {
    fetchCustomers()
  }, [])

  const fetchCustomers = async () => {
    try {
      const config = getApiConfig()
      const response = await fetch(`${config.api.base}/customers/`, {
        credentials: 'include',
      })
      const data = await response.json()
      setCustomers(Array.isArray(data) ? data : data.results || [])
    } catch (err) {
      console.error('Failed to load customers:', err)
    } finally {
      setLoading(false)
    }
  }

  const handleAddCustomer = async (e) => {
    e.preventDefault()
    try {
      const config = getApiConfig()
      const response = await fetch(`${config.api.base}/customers/`, {
        method: 'POST',
        credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
        body: JSON.stringify(formData),
      })
      if (response.ok) {
        setFormData({ customer_number: '', full_name: '' })
        setShowForm(false)
        await fetchCustomers()
      }
    } catch (err) {
      console.error('Failed to add customer:', err)
    }
  }

  const handleDeleteCustomer = async (id) => {
    if (!confirm('Sei sicuro di voler eliminare questo cliente?')) return
    try {
      const config = getApiConfig()
      await fetch(`${config.api.base}/customers/${id}/`, {
        method: 'DELETE',
        credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
      })
      await fetchCustomers()
    } catch (err) {
      console.error('Failed to delete customer:', err)
    }
  }

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
        <h1 style={{ fontSize: '1.875rem', fontWeight: 'bold' }}>Clienti</h1>
        {canManage && (
          <button
            onClick={() => setShowForm(!showForm)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
              backgroundColor: '#2563eb',
              color: 'white',
              padding: '0.5rem 1rem',
              borderRadius: '8px',
              border: 'none',
              cursor: 'pointer',
            }}
          >
            <Plus size={20} /> Aggiungi Cliente
          </button>
        )}
      </div>

      {showForm && canManage && (
        <form onSubmit={handleAddCustomer} style={{
          backgroundColor: 'white',
          padding: '1.5rem',
          borderRadius: '8px',
          border: '1px solid #e5e7eb',
          marginBottom: '1.5rem',
        }}>
          <input
            type="text"
            placeholder="Numero cliente"
            value={formData.customer_number}
            onChange={(e) => setFormData({ ...formData, customer_number: e.target.value })}
            required
            style={{
              width: '100%',
              padding: '0.5rem 1rem',
              border: '1px solid #d1d5db',
              borderRadius: '8px',
              marginBottom: '0.75rem',
            }}
          />
          <input
            type="text"
            placeholder="Nome completo"
            value={formData.full_name}
            onChange={(e) => setFormData({ ...formData, full_name: e.target.value })}
            required
            style={{
              width: '100%',
              padding: '0.5rem 1rem',
              border: '1px solid #d1d5db',
              borderRadius: '8px',
              marginBottom: '0.75rem',
            }}
          />
          <button
            type="submit"
            style={{
              width: '100%',
              backgroundColor: '#2563eb',
              color: 'white',
              padding: '0.5rem',
              borderRadius: '8px',
              border: 'none',
              cursor: 'pointer',
            }}
          >
            Salva
          </button>
        </form>
      )}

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
                <th style={{padding: '0.75rem 1.5rem', textAlign: 'left', fontSize: '0.875rem', fontWeight: '600'}}>Numero</th>
                <th style={{padding: '0.75rem 1.5rem', textAlign: 'left', fontSize: '0.875rem', fontWeight: '600'}}>Nome</th>
                <th style={{padding: '0.75rem 1.5rem', textAlign: 'left', fontSize: '0.875rem', fontWeight: '600'}}>CF/P.IVA</th>
                <th style={{padding: '0.75rem 1.5rem', textAlign: 'left', fontSize: '0.875rem', fontWeight: '600'}}>Telefono</th>
                {canManage && <th style={{padding: '0.75rem 1.5rem', textAlign: 'left', fontSize: '0.875rem', fontWeight: '600'}}>Azioni</th>}
              </tr>
            </thead>
            <tbody>
              {customers.map((customer) => (
                <tr key={customer.id} style={{borderBottom: '1px solid #e5e7eb'}}>
                  <td style={{padding: '0.75rem 1.5rem'}}>{customer.customer_number}</td>
                  <td style={{padding: '0.75rem 1.5rem'}}>{customer.full_name}</td>
                  <td style={{padding: '0.75rem 1.5rem', fontSize: '0.875rem', color: '#4b5563'}}>
                    {customer.tax_code || customer.vat_number || '-'}
                  </td>
                  <td style={{padding: '0.75rem 1.5rem', fontSize: '0.875rem', color: '#4b5563'}}>{customer.phone || '-'}</td>
                  {canManage && (
                    <td style={{padding: '0.75rem 1.5rem'}}>
                      <button
                        onClick={() => handleDeleteCustomer(customer.id)}
                        style={{color: '#dc2626', cursor: 'pointer', border: 'none', background: 'none'}}
                      >
                        <Trash2 size={16} />
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
