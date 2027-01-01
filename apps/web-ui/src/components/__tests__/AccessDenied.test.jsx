import { fireEvent, screen } from '@testing-library/react'
import { Route, Routes } from 'react-router-dom'
import { expect, it } from 'vitest'
import { renderUi } from '../../test/renderUi'
import AccessDenied from '../AccessDenied'

it('says the page is not for this role and leads back to the role\'s start page', () => {
  renderUi(
    <Routes>
      <Route path="/notification_templates" element={<AccessDenied home="/queue" />} />
      <Route path="/queue" element={<p>coda</p>} />
    </Routes>,
    { route: '/notification_templates' },
  )
  expect(screen.getByTestId('access-denied')).toHaveTextContent('Accesso non autorizzato')
  const home = screen.getByRole('link', { name: 'Torna alla pagina iniziale' })
  expect(home).toHaveAttribute('href', '/queue')
  fireEvent.click(home)
  expect(screen.getByText('coda')).toBeInTheDocument()
})
