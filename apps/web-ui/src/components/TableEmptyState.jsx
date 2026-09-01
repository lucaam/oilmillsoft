import React from 'react'
import { EuiEmptyPrompt } from '@elastic/eui'

export default function TableEmptyState({ colSpan, message }) {
  return (
    <tr>
      <td colSpan={colSpan}>
        <EuiEmptyPrompt titleSize="xs" body={<p>{message}</p>} />
      </td>
    </tr>
  )
}
