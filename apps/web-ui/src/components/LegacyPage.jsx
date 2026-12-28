import { useEffect } from 'react'
import { EuiPageTemplate } from '@elastic/eui'

export const HEADER_HEIGHT = 56

// The frame of the pages still written with EUI, inside the Mantine shell; removed with EUI.
// EUI's flyouts and sticky table headers stop below the shell's header.
export default function LegacyPage({ children }) {
  useEffect(() => {
    const root = document.documentElement
    root.style.setProperty('--euiFixedHeadersOffset', `${HEADER_HEIGHT}px`)
    return () => root.style.removeProperty('--euiFixedHeadersOffset')
  }, [])
  return (
    <EuiPageTemplate panelled={false} grow={false} restrictWidth={false} minHeight="0" offset={0} style={{ background: 'transparent' }}>
      {children}
    </EuiPageTemplate>
  )
}
