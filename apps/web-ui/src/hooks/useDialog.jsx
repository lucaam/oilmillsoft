import { useCallback, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EuiConfirmModal, EuiText } from '@elastic/eui'
import { useNotificationContext } from '../notifications/NotificationProvider'

// confirm() opens an EuiConfirmModal (render `dialog` in the page); alert() shows a toast.
// A `danger` confirmation starts with the focus on "Cancel": Enter or a stray tap on a tablet
// keeps the data, deleting takes a deliberate choice.
export default function useDialog() {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const [state, setState] = useState(null)
  const resolver = useRef(null)

  const open = useCallback((config) => new Promise((resolve) => {
    resolver.current = resolve
    setState(config)
  }), [])

  const close = (result) => {
    setState(null)
    if (resolver.current) resolver.current(result)
    resolver.current = null
  }

  const confirm = useCallback((message, { title, confirmText, cancelText, danger = false } = {}) => (
    open({
      kind: 'confirm',
      message,
      title: title ?? t('common.confirm'),
      confirmText: confirmText ?? t('common.confirm'),
      cancelText: cancelText ?? t('common.cancel'),
      danger,
    })
  ), [open, t])

  const alert = useCallback(async (message, { title, color = 'warning' } = {}) => {
    addToast({ title: title ?? t('common.warning'), text: message, color })
  }, [addToast, t])

  let dialog = null
  if (state?.kind === 'confirm') {
    dialog = (
      <EuiConfirmModal
        title={state.title}
        onCancel={() => close(false)}
        onConfirm={() => close(true)}
        cancelButtonText={state.cancelText}
        confirmButtonText={state.confirmText}
        buttonColor={state.danger ? 'danger' : 'primary'}
        defaultFocusedButton={state.danger ? 'cancel' : 'confirm'}
      >
        <EuiText><p>{state.message}</p></EuiText>
      </EuiConfirmModal>
    )
  }

  return { confirm, alert, dialog }
}
