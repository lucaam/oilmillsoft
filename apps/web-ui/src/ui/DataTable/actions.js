import { createElement, isValidElement } from 'react'

// The tones the pages give an action (danger, success...) as Mantine colours.
const COLORS = { primary: undefined, danger: 'red', success: 'green', warning: 'yellow', accent: 'highlight', text: 'gray', subdued: 'gray' }

export const mantineColor = (color) => (Object.hasOwn(COLORS, color ?? '') ? COLORS[color] : color)

// A React node as it is, a component (a Tabler icon) drawn at `size`; anything else draws nothing.
export function iconNode(icon, size = 16) {
  if (!icon) return null
  if (isValidElement(icon)) return icon
  if (typeof icon === 'function' || (typeof icon === 'object' && icon.$$typeof)) return createElement(icon, { size, stroke: 1.75 })
  return null
}

const read = (value, row) => (typeof value === 'function' ? value(row) : value)

const safely = (check, row, fallback) => {
  if (typeof check !== 'function') return fallback
  try {
    return Boolean(check(row))
  } catch (error) {
    console.error(error)
    return fallback
  }
}

// The actions of a row with every per-row value read. `available` false: left out;
// `enabled` false: shown disabled, saying why with `disabledReason` (a string or a function of the
// row; the description says what the action does, never why it cannot run).
export function rowActions(actions, row) {
  return (actions || [])
    .filter((action) => safely(action.available, row, true))
    .map((action, index) => {
      const name = read(action.name, row)
      const description = read(action.description, row)
      const enabled = safely(action.enabled, row, true)
      const reason = enabled ? null : read(action.disabledReason, row)
      return {
        key: `${index}-${typeof name === 'string' ? name : ''}`,
        source: action,
        name,
        label: typeof name === 'string' ? name : (typeof description === 'string' ? description : undefined),
        icon: action.icon,
        color: mantineColor(read(action.color, row)),
        href: read(action.href, row),
        target: action.target,
        enabled,
        disabledReason: typeof reason === 'string' && reason ? reason : undefined,
        isPrimary: Boolean(action.isPrimary),
        asButton: action.type === 'button',
        render: typeof action.render === 'function' ? action.render : null,
        testSubj: read(action['data-test-subj'], row) || 'data-table-row-action',
      }
    })
}

// { disabled, reason } of a bulk action for the selected rows (`enabled` and `disabled` take a
// boolean or a function of the selection; a failing function never disables).
export function bulkActionState(bulk, selected) {
  const value = (setting, fallback) => {
    if (typeof setting !== 'function') return setting === undefined ? fallback : setting
    try {
      return setting(selected)
    } catch (error) {
      console.error(error)
      return fallback
    }
  }
  const disabled = Boolean(value(bulk.disabled, false)) || !value(bulk.enabled, true)
  const reason = disabled ? (value(bulk.disabledReason, null) || null) : null
  return { disabled, reason }
}
