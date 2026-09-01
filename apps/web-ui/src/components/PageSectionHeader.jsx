import React from 'react'
import { EuiPageHeader } from '@elastic/eui'

export default function PageSectionHeader({ title, subtitle, actions }) {
  return (
    <EuiPageHeader
      pageTitle={title}
      description={subtitle}
      rightSideItems={actions ? [actions] : undefined}
      bottomBorder
    />
  )
}
