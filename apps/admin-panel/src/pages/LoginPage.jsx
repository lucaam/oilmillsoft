import React from 'react'

export default function LoginPage() {
  return (
    <div style={{
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: '100vh',
      backgroundColor: '#f3f4f6',
    }}>
      <div style={{
        backgroundColor: 'white',
        padding: '2rem',
        borderRadius: '8px',
        boxShadow: '0 1px 3px rgba(0,0,0,0.1)',
        maxWidth: '28rem',
        width: '100%',
      }}>
        <h1 style={{ fontSize: '1.5rem', fontWeight: 'bold', marginBottom: '1.5rem', textAlign: 'center' }}>OilMill Admin Panel</h1>
        <p style={{ color: '#4b5563', textAlign: 'center', marginBottom: '1.5rem' }}>Autenticazione richiesta</p>
        <p style={{ fontSize: '0.875rem', color: '#9ca3af', textAlign: 'center' }}>
          Contattare l'amministratore per accedere
        </p>
      </div>
    </div>
  )
}
