import React from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import StatsPage from '../StatsPage'

global.fetch = vi.fn(() => Promise.resolve({ json: () => Promise.resolve({ kpis: {}, charts: { period_weights: [] }, queue_snapshot: {} }) }))

describe('StatsPage', () => {
  it('renders and loads data', async () => {
    render(<StatsPage />)
    expect(screen.getByRole('progressbar', { name: /Caricamento statistiche/i })).toBeInTheDocument()
    await waitFor(() => expect(global.fetch).toHaveBeenCalled())
  })
})
