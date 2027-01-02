import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { Box } from '@mantine/core'

// longer than a double-click: its second half lands on the confirmation that replaced the save
export const CONFIRM_ARM_MS = 600

// A confirmation the server asked for (409 confirmation_required, sent again with `acknowledge`).
// `pending` is a new value at each question, null without one. ask(update) renders the question
// at once (`update` sets what `pending` comes from) and reveal()s it: its ConfirmationNotice comes
// into view with the focus. guardSubmit(submit) is a form's submit: with a question pending, Enter
// sends nothing (a form the browser still submits, with one text field, shows the question again).
// The control that confirms is `armed` only CONFIRM_ARM_MS after the question appears, and is no
// submit button: the form's Enter never reaches it.
export default function useConfirmation(pending) {
  const noticeRef = useRef(null)
  const [armedFor, setArmedFor] = useState(null)
  useEffect(() => {
    if (!pending) return undefined
    const timer = setTimeout(() => setArmedFor(pending), CONFIRM_ARM_MS)
    return () => {
      clearTimeout(timer)
      // the same value asked again later is a new question, armed again from its start
      setArmedFor(null)
    }
  }, [pending])
  const reveal = () => {
    const notice = noticeRef.current
    if (!notice) return
    notice.focus({ preventScroll: true })
    notice.scrollIntoView?.({ block: 'center' })
  }
  const ask = (update) => {
    flushSync(update)
    reveal()
  }
  const guardSubmit = (submit) => (event) => {
    if (!pending) return submit(event)
    event?.preventDefault?.()
    return reveal()
  }
  return { noticeRef, reveal, ask, guardSubmit, armed: Boolean(pending) && armedFor === pending }
}

// The frame of the warnings to confirm that the confirmation's reveal() focuses: a group named
// `label` ("Avvisi da confermare" without one).
export function ConfirmationNotice({ confirmation, label, children, 'data-test-subj': testSubj }) {
  const { t } = useTranslation()
  return (
    <Box ref={confirmation.noticeRef} tabIndex={-1} role="group" aria-label={label ?? t('ui.to_confirm')} data-test-subj={testSubj}>
      {children}
    </Box>
  )
}
