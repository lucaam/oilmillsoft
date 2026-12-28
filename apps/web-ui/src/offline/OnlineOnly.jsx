import { Children, cloneElement, isValidElement } from 'react'
import { useTranslation } from 'react-i18next'
import { useConnectivity } from './ConnectivityProvider'

// Actions that never work offline (deletions, prices, settings, notices, users, the queue's
// advance, undo). Without the server it disables its child (same data-test-subj) and writes the
// reason under it, readable on a touch screen too. `showReason={false}` where the page writes
// the reason itself; useOnlineOnly() -> { disabled, reason } for menus and custom controls.
// Works for EUI (isDisabled) and Mantine (disabled) children alike.
export function useOnlineOnly() {
  const { online } = useConnectivity()
  const { t } = useTranslation()
  return { disabled: !online, reason: online ? null : t('offline.online_only.reason') }
}

export default function OnlineOnly({ children, showReason = true, reason: customReason }) {
  const { disabled, reason } = useOnlineOnly()
  if (!disabled) return children
  const child = Children.only(children)
  if (!isValidElement(child)) return children
  const text = customReason ?? reason
  const subject = child.props['data-test-subj']
  const mantine = String(child.type?.displayName ?? '').startsWith('@mantine/')
  const disabledChild = cloneElement(child, { ...(mantine ? {} : { isDisabled: true }), disabled: true, title: text, 'aria-disabled': true })
  if (!showReason) return disabledChild
  return (
    <span style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}>
      {disabledChild}
      <small style={{ fontSize: 12, color: 'var(--mantine-color-dimmed)' }} data-test-subj={subject ? `${subject}-offline-reason` : 'online-only-reason'}>{text}</small>
    </span>
  )
}
