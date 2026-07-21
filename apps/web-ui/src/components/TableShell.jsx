import React from 'react'

export default function TableShell({ controls, children, compact = false, className = '' }) {
  const compactClass = compact ? ' compact' : ''
  const extraClass = className ? ` ${className}` : ''

  return (
    <section className={`panel-table${compactClass} ui-table-shell${extraClass}`}>
      {controls ? <div className="panel-controls ui-table-controls">{controls}</div> : null}
      <div className="panel-body">{children}</div>
    </section>
  )
}
