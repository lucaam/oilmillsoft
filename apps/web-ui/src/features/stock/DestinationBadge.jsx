import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Group, Modal, Skeleton, Stack, Text } from '@mantine/core'
import { IconLock, IconPencil } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { apiFetch } from '../../lib/api'
import undoStore, { withUndo } from '../../lib/undoStore'
import { useOnlineOnly } from '../../offline/OnlineOnly'
import { ConfirmationNotice, ErrorAlert, Notice, StatusBadge, WarningList, notify, useConfirmation } from '../../ui'
import DestinationControls from './DestinationControls'
import { acknowledgeCodes, stockErrorText, tankLabel, warningText } from './stockFormat'
import useStockTanks from './useStockTanks'

// The destination of a completed milling on its queue card: "T0A" or "T0B · S1". For the queue
// operators (can(user, 'milling.destination')), on a `completed` partita not yet delivered, a
// click opens the change: PUT /milling-batches/{id}/destination/, with the confirmation of its
// warnings (409 confirmation_required, sent again with `acknowledge` once the button is armed), and
// the undo of the opposite change registered after an `ok` answer only.
//   ticket     the partita of a queue card (ticket.batch.sian_mode, ticket.batch.storage_tank)
//   onChanged  after a change the server accepted: the board reloads
// The tablet never sees the owners of a tank.
const modeOf = (sianMode) => (sianMode === 't0b' ? 't0b' : 't0a') // "" (older batches) reads as T0A

export function destinationText(t, sianMode, tank) {
  if (modeOf(sianMode) === 't0a') return t('stock.destination.badge_t0a')
  const label = tankLabel(tank)
  return label ? t('stock.destination.badge_t0b', { tank: label }) : t('stock.destination.badge_t0b_no_tank')
}

const bodyOf = (value, acknowledge) => ({
  sian_mode: value.destination,
  ...(value.destination === 't0b' && value.tank_id ? { tank_id: value.tank_id } : {}),
  ...(acknowledge?.length ? { acknowledge } : {}),
})

function DestinationModal({ ticket, onClose, onChanged }) {
  const { t } = useTranslation()
  const offline = useOnlineOnly()
  const tanks = useStockTanks()
  const path = `/milling-batches/${ticket.batch.id}/destination/`
  const number = ticket.queue_number ?? ticket.id
  const [current, setCurrent] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const [value, setValue] = useState({ destination: null, tank_id: null })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [confirmWarnings, setConfirmWarnings] = useState(null)
  const confirmation = useConfirmation(confirmWarnings)
  const busyRef = useRef(false)

  const load = useCallback(async (signal) => {
    setLoadError(null)
    try {
      const data = await apiFetch(path, { signal })
      setCurrent(data)
      setValue({ destination: modeOf(data?.sian_mode), tank_id: data?.storage_tank?.id ?? null })
    } catch (failure) {
      if (failure?.name === 'AbortError') return
      setLoadError(stockErrorText(t, failure, 'stock.destination.load_failed'))
    }
  }, [path, t])

  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal)
    return () => controller.abort()
  }, [load])

  const currentValue = current ? { destination: modeOf(current.sian_mode), tank_id: current.storage_tank?.id ?? null } : null
  // the same T0B destination saves again while the tank does not hold the milling's oil (oil
  // recorded after a completion without oil, or corrected by hand): the server loads the rest
  const unchanged = Boolean(currentValue) && currentValue.destination === value.destination
    && (value.destination === 't0a' || currentValue.tank_id === value.tank_id)
    && current?.in_sync !== false
  const invalid = !value.destination || (value.destination === 't0b' && !value.tank_id)
  const locked = Boolean(current?.locked)

  const change = (next) => {
    setValue(next)
    setError(null)
    setConfirmWarnings(null)
  }

  const save = async () => {
    if (busyRef.current || !current || locked || invalid || unchanged) return
    busyRef.current = true
    setBusy(true)
    setError(null)
    try {
      const answer = await withUndo(async () => {
        const saved = await apiFetch(path, { method: 'PUT', body: bodyOf(value, confirmWarnings ? acknowledgeCodes(confirmWarnings) : null) })
        // the undo is the opposite change, registered only now that the server applied this one
        undoStore.setLastAction({
          type: 'milling_destination',
          page: 'queue',
          description: t('stock.destination.undo', { number, destination: destinationText(t, current.sian_mode, current.storage_tank) }),
          undo: { endpoint: path, method: 'PUT', body: bodyOf(currentValue) },
        })
        return saved
      })
      notify.success(
        t('stock.destination.saved', { number, destination: destinationText(t, answer?.sian_mode ?? value.destination, answer?.storage_tank) }),
        (answer?.warnings || []).map((warning) => warningText(t, warning)).join(' · ') || undefined,
      )
      onChanged?.()
      onClose()
    } catch (failure) {
      if (failure?.code === 'confirmation_required') {
        confirmation.ask(() => setConfirmWarnings(failure.data?.warnings || []))
      } else {
        setError({ code: failure?.code || 'request', message: stockErrorText(t, failure, 'stock.destination.save_failed') })
      }
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  return (
    <Modal opened onClose={busy ? () => {} : onClose} title={t('stock.destination.modal_title', { number })} attributes={{ content: { 'data-test-subj': 'stock-destination-modal' } }}>
      <Stack gap="md">
        <ErrorAlert error={loadError} data-test-subj="stock-destination-load-error" />
        {!current && !loadError && <Skeleton height={72} />}
        {current && (
          <>
            <Text size="sm" c="dimmed" data-test-subj="stock-destination-current">
              {t('stock.destination.current', { destination: destinationText(t, current.sian_mode, current.storage_tank) })}
            </Text>
            {locked && (
              <Notice tone="info" icon={<IconLock size={18} />} title={t('stock.errors.destination_locked')} data-test-subj="stock-destination-locked" />
            )}
            <DestinationControls
              ticket={ticket}
              value={value}
              onChange={change}
              tanks={tanks.active}
              tanksLoading={tanks.loading}
              tanksError={tanks.error}
              currentTank={current.storage_tank}
              disabled={locked || busy}
              isInvalid={Boolean(error)}
              error={error?.message}
              mixedHint={t('stock.destination.mixed_origin_confirm')}
            />
            {confirmWarnings && (
              <ConfirmationNotice confirmation={confirmation} data-test-subj="stock-destination-confirmation">
                <WarningList warnings={confirmWarnings} textOf={(warning) => warningText(t, warning)} title={t('stock.destination.confirm_title')}
                  testSubj="stock-destination-warnings" itemTestSubj="stock-destination-warning" />
              </ConfirmationNotice>
            )}
          </>
        )}
        <Group justify="flex-end" gap="sm">
          <Button variant="default" onClick={onClose} disabled={busy} data-test-subj="stock-destination-cancel">{t('stock.cancel')}</Button>
          <Button
            variant="filled"
            onClick={save}
            loading={busy}
            disabled={!current || locked || invalid || unchanged || offline.disabled || (Boolean(confirmWarnings) && !confirmation.armed)}
            data-test-subj="stock-destination-save"
          >
            {confirmWarnings ? t('stock.destination.save_confirm') : t('stock.destination.save')}
          </Button>
        </Group>
      </Stack>
    </Modal>
  )
}

// Among the badges of a queue card: a badge, or a button that looks like one for whom may change it.
export default function DestinationBadge({ ticket, user, onChanged }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const batch = ticket?.batch
  if (!batch?.id) return null
  const mode = modeOf(batch.sian_mode)
  const text = destinationText(t, batch.sian_mode, batch.storage_tank)
  const editable = can(user, 'milling.destination') && ticket.status === 'completed' && !ticket.settlement
  const number = ticket.queue_number ?? ticket.id
  return (
    <>
      {editable ? (
        <Button
          variant={mode === 't0b' ? 'light' : 'default'}
          rightSection={<IconPencil size={14} />}
          onClick={() => setOpen(true)}
          aria-label={t('stock.destination.change_aria', { number, destination: text })}
          data-test-subj="stock-destination-badge"
          data-destination={mode}
        >
          {text}
        </Button>
      ) : (
        <StatusBadge tone={mode === 't0b' ? 'info' : 'neutral'} variant={mode === 't0b' ? 'light' : 'outline'} data-test-subj="stock-destination-badge" data-destination={mode}>
          {text}
        </StatusBadge>
      )}
      {open && <DestinationModal ticket={ticket} onClose={() => setOpen(false)} onChanged={onChanged} />}
    </>
  )
}
