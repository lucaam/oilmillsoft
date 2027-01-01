import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Popover, Stack, Text, Tooltip } from '@mantine/core'
import { IconArrowBackUp } from '@tabler/icons-react'
import undoStore from '../lib/undoStore'
import { apiFetch, describeError } from '../lib/api'
import { useNotificationContext } from '../notifications/NotificationProvider'
import { useConnectivity } from '../offline/ConnectivityProvider'
import useLayoutMode from '../hooks/useLayoutMode'

// The one "undo the last action" of the app, in the header on every page. Pages register it
// only after the server accepted their action:
//   undoStore.setLastAction({ type, page, description, undo: { endpoint, method, body, ifMatch } })
// With `ifMatch` a 412 means the record changed since: the undo is dropped, nothing overwritten.
// The operator reads the whole description before undoing: in the tooltip with a mouse, in a
// popover on a phone or when the label is cut on a touch screen. Disabled offline, with the
// reason written in the button (no hover on touch).

// The request that undoes `action`, then the toast and the reload of the page that shows the
// undone data. Refused (4xx: the record changed or is gone): dropped and explained. Network
// error: kept for a retry. Only the action undone is cleared: one registered meanwhile stays.
// -> 'done' | 'failed' | 'skipped' (nothing to undo, or offline: nothing is sent)
export async function undoAction(action, { online = true, currentPage, addToast, t }) {
  const undo = action?.undo
  if (!undo?.endpoint || online === false) return 'skipped'
  // being run: an action on its way that registers no undo never gives this one back
  undoStore.consume(action)
  const clearThis = () => { if (undoStore.getLastAction() === action) undoStore.clearLastAction() }
  try {
    const ifMatch = undo.ifMatch ?? null
    await apiFetch(undo.endpoint, { method: undo.method || 'POST', body: undo.body, ...(ifMatch !== null ? { ifMatch } : {}) })
    clearThis()
    addToast({ title: t('undo.done'), text: action.description, color: 'success' })
    // any other page has nothing stale, and reloading it would throw away what is being typed
    if (!action.page || action.page === currentPage) {
      window.dispatchEvent(new CustomEvent('oilmill:refresh-current-page', {
        detail: { page: currentPage, source: 'undo' },
      }))
    }
    return 'done'
  } catch (err) {
    if (err?.status >= 400 && err.status < 500) clearThis()
    if (err?.status === 412) {
      // changed by someone else after this action: undoing would overwrite their edit
      addToast({ title: t('undo.stale'), text: action.description, color: 'warning' })
      return 'failed'
    }
    addToast({ title: describeError(err, t('undo.failed')), color: 'danger' })
    return 'failed'
  }
}

const ELLIPSIS = { display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }

const isTruncated = (element) => Boolean(element) && element.scrollWidth - element.clientWidth > 1

export default function UndoButton({ currentPage }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const { online } = useConnectivity()
  const { layout, touch } = useLayoutMode()
  const [lastAction, setLastAction] = useState(() => undoStore.getLastAction())
  const [busy, setBusy] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const labelRef = useRef(null)

  useEffect(() => {
    const unsubscribe = undoStore.subscribe(setLastAction)
    setLastAction(undoStore.getLastAction())
    return unsubscribe
  }, [])

  const phone = layout === 'phone'
  const available = Boolean(lastAction?.undo?.endpoint)
  const offline = online === false
  const disabled = !available || offline || busy
  const description = lastAction?.description || t('undo.generic')
  const showConfirm = confirmOpen && !disabled
  const offlineReason = offline && available && (touch || phone)

  const runUndo = async () => {
    if (busy) return
    setBusy(true)
    try {
      if ((await undoAction(lastAction, { online, currentPage, addToast, t })) === 'done') setConfirmOpen(false)
    } finally {
      setBusy(false)
    }
  }

  const onClick = () => {
    if (phone || (touch && isTruncated(labelRef.current))) setConfirmOpen((open) => !open)
    else runUndo()
  }

  // «Annulla ultima azione», not the «Annulla» of the forms; a phone has room for the word only
  const named = phone ? t('undo.label_short') : t('undo.label')
  let label = description
  if (busy) label = t('undo.undoing')
  else if (!available) label = named
  else if (offline) label = phone ? t('undo.label_offline_short') : t('undo.label_offline')
  else if (phone) label = named
  let hint = description
  if (!available) hint = t('undo.nothing')
  else if (offline) hint = t('undo.offline')
  // the description says what the undo does («Elimina il cliente 65»): read out alone it would
  // sound like that action, so the name says it is the undo of the last one
  let ariaLabel
  if (available && !busy && !offline) ariaLabel = t('undo.label_action', { description })
  else if (!available && phone) ariaLabel = t('undo.label')

  const button = (
    <Button
      variant="subtle"
      color={disabled ? 'gray' : undefined}
      leftSection={<IconArrowBackUp size={18} />}
      data-test-subj="undo-button"
      disabled={disabled}
      loading={busy}
      aria-expanded={phone || touch ? showConfirm : undefined}
      aria-label={ariaLabel}
      onClick={onClick}
      maw={phone ? undefined : layout === 'desktop' ? '28rem' : '16rem'}
      styles={{ inner: { minWidth: 0 }, label: { minWidth: 0 } }}
    >
      {offlineReason ? (
        <Stack gap={0} align="flex-start" component="span">
          <span>{label}</span>
          <Text component="span" size="xs" c="dimmed" data-test-subj="undo-offline-reason">{t('undo.offline_short')}</Text>
        </Stack>
      ) : <span ref={labelRef} style={ELLIPSIS} data-test-subj="undo-label">{label}</span>}
    </Button>
  )

  if (phone || touch) {
    return (
      <Popover opened={showConfirm} onChange={setConfirmOpen} position="bottom-end" width={300} shadow="md" withArrow>
        <Popover.Target>{button}</Popover.Target>
        <Popover.Dropdown data-test-subj="undo-popover" aria-label={t('undo.title')}>
          <Stack gap="sm">
            <Text fw={600}>{t('undo.title')}</Text>
            <Text size="sm" data-test-subj="undo-description">{description}</Text>
            <Button variant="filled" fullWidth leftSection={<IconArrowBackUp size={18} />} data-test-subj="undo-confirm" loading={busy} onClick={runUndo}>
              {t('undo.confirm')}
            </Button>
          </Stack>
        </Popover.Dropdown>
      </Popover>
    )
  }
  // a disabled button gets no mouse events: the tooltip listens on the wrapper
  return <Tooltip label={hint} position="bottom"><span style={{ display: 'inline-flex', minWidth: 0 }}>{button}</span></Tooltip>
}
