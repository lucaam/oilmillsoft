import React from 'react'

export default function TableEmptyState({ colSpan, message }) {
  return (
    <tr>
      <td colSpan={colSpan} className="ui-table-empty-cell">
        {message}
      </td>
    </tr>
  )
}
