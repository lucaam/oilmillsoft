import { Children, cloneElement, isValidElement } from 'react'
import { useTranslation } from 'react-i18next'
import { EuiText } from '@elastic/eui'
import { useConnectivity } from './ConnectivityProvider'

// The actions that never work offline (docs/specs/fase-2-ux-offline.md §3.1: deletions,
// prices, settings, notices, users, advancing the queue, undo). Without the server:
//   <OnlineOnly><EuiButton data-test-subj="weighing-delete" ...>Elimina</EuiButton></OnlineOnly>
// disables its child (same data-test-subj) and writes the reason under it, visible also on a
// touch screen (no tooltip only). `showReason={false}` where the page shows the reason itself.
// useOnlineOnly() -> { disabled, reason } for menus and custom controls.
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
  const disabledChild = cloneElement(child, { isDisabled: true, disabled: true, title: text, 'aria-disabled': true })
  if (!showReason) return disabledChild
  return (
    <span css={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}>
      {disabledChild}
      <EuiText size="xs" color="subdued" data-test-subj={subject ? `${subject}-offline-reason` : 'online-only-reason'}>{text}</EuiText>
    </span>
  )
}
