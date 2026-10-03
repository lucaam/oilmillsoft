import React, { useCallback, useRef, useState } from 'react'
import { EuiConfirmModal, EuiText } from '@elastic/eui'
import { useNotificationContext } from '../notifications/NotificationProvider'

// confirm() opens an EuiConfirmModal (render `dialog` in the page); alert() shows a toast.
export default function useDialog() {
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

  const confirm = useCallback((message, { title = 'Conferma', confirmText = 'Conferma', cancelText = 'Annulla', danger = false } = {}) => (
    open({ kind: 'confirm', message, title, confirmText, cancelText, danger })
  ), [open])

  const alert = useCallback(async (message, { title = 'Attenzione', color = 'warning' } = {}) => {
    addToast({ title, text: message, color })
  }, [addToast])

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
        defaultFocusedButton="confirm"
      >
        <EuiText><p>{state.message}</p></EuiText>
      </EuiConfirmModal>
    )
  }

  return { confirm, alert, dialog }
}
