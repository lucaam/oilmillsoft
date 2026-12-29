import { render } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import UiProvider from '../ui/UiProvider'

// Renders a Mantine component the way the app does: the theme (test env: no transitions, no
// portals) and, unless `router: false`, a router at `route`.
export function renderUi(ui, { route = '/', router = true, colorScheme = 'light' } = {}) {
  const Wrapper = ({ children }) => (
    <UiProvider env="test" colorScheme={colorScheme}>
      {router ? <MemoryRouter initialEntries={[route]}>{children}</MemoryRouter> : children}
    </UiProvider>
  )
  return render(ui, { wrapper: Wrapper })
}
