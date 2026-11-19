import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiFlexItem,
  EuiModal,
  EuiModalBody,
  EuiModalFooter,
  EuiModalHeader,
  EuiModalHeaderTitle,
  EuiSkeletonText,
  EuiSpacer,
  EuiText,
} from '@elastic/eui'
import { can } from '../../capabilities'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { apiFetch } from '../../lib/api'
import undoStore from '../../lib/undoStore'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import { useOnlineOnly } from '../../offline/OnlineOnly'
import DestinationControls from './DestinationControls'
import { acknowledgeCodes, stockErrorText, tankLabel, warningText } from './stockFormat'
import useStockTanks from './useStockTanks'

// The destination of a completed milling on its queue card (docs/specs/amministrazione-sian-
// pacchetti.md §4.5): EuiBadge `stock-destination-badge`, "T0A" or "T0B · S1". For the queue
// operators (can(user, 'milling.destination')), on a `completed` partita (no delivery yet), a
// click opens `stock-destination-modal`: PUT /milling-batches/{id}/destination/, with the
// confirmation of its warnings (409 confirmation_required, sent again with `acknowledge`), and
// the undo of the opposite change registered after an `ok` answer only. Owner: F6+ADM-2.
// Contract: { ticket, user, onChanged }
//   ticket     the partita of a queue card, mounted only on `completed` and `collected` cards
//              (ticket.batch.sian_mode, ticket.batch.storage_tank)
//   onChanged  after a change the server accepted: the board reloads
// It sits among the card's badges: an EuiFlexItem, or null. The tablet never sees the owners
// of a tank.
const modeOf = (sianMode) => (sianMode === 't0b' ? 't0b' : 't0a') // "" (before wave E) reads as T0A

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
  const { addToast } = useNotificationContext()
  const { touch } = useLayoutMode()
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
  const busyRef = useRef(false)
  const target = touch ? TOUCH_TARGET : undefined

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
      const answer = await apiFetch(path, { method: 'PUT', body: bodyOf(value, confirmWarnings ? acknowledgeCodes(confirmWarnings) : null) })
      // the undo is the opposite change, registered only now that the server applied this one
      undoStore.setLastAction({
        type: 'milling_destination',
        page: 'queue',
        description: t('stock.destination.undo', { number, destination: destinationText(t, current.sian_mode, current.storage_tank) }),
        undo: { endpoint: path, method: 'PUT', body: bodyOf(currentValue) },
      })
      addToast({
        title: t('stock.destination.saved', { number, destination: destinationText(t, answer?.sian_mode ?? value.destination, answer?.storage_tank) }),
        text: (answer?.warnings || []).map((warning) => warningText(t, warning)).join(' · ') || undefined,
        color: 'success',
      })
      onChanged?.()
      onClose()
    } catch (failure) {
      if (failure?.code === 'confirmation_required') {
        setConfirmWarnings(failure.data?.warnings || [])
      } else {
        setError({ code: failure?.code || 'request', message: stockErrorText(t, failure, 'stock.destination.save_failed') })
      }
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  return (
    <EuiModal onClose={onClose} data-test-subj="stock-destination-modal" css={{ maxWidth: 560 }}>
      <EuiModalHeader>
        <EuiModalHeaderTitle>{t('stock.destination.modal_title', { number })}</EuiModalHeaderTitle>
      </EuiModalHeader>
      <EuiModalBody>
        {loadError && <EuiCallOut size="s" color="danger" iconType="error" title={loadError} data-test-subj="stock-destination-load-error" />}
        {!current && !loadError && <EuiSkeletonText lines={3} />}
        {current && (
          <>
            <EuiText size="s" color="subdued">
              <p data-test-subj="stock-destination-current">{t('stock.destination.current', { destination: destinationText(t, current.sian_mode, current.storage_tank) })}</p>
            </EuiText>
            {locked && (
              <>
                <EuiSpacer size="s" />
                <EuiCallOut size="s" color="warning" iconType="lock" title={t('stock.errors.destination_locked')} data-test-subj="stock-destination-locked" />
              </>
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
              <>
                <EuiSpacer size="s" />
                <EuiCallOut size="s" color="warning" iconType="warning" title={t('stock.destination.confirm_title')} data-test-subj="stock-destination-warnings">
                  <ul>
                    {confirmWarnings.map((warning, index) => (
                      <li key={`${warning.code}-${index}`} data-test-subj={`stock-destination-warning-${warning.code}`}>{warningText(t, warning)}</li>
                    ))}
                  </ul>
                </EuiCallOut>
              </>
            )}
          </>
        )}
      </EuiModalBody>
      <EuiModalFooter>
        <EuiButtonEmpty onClick={onClose} isDisabled={busy} css={target} data-test-subj="stock-destination-cancel">{t('stock.cancel')}</EuiButtonEmpty>
        <EuiButton
          fill
          onClick={save}
          isLoading={busy}
          isDisabled={!current || locked || invalid || unchanged || offline.disabled}
          css={target}
          data-test-subj="stock-destination-save"
        >
          {confirmWarnings ? t('stock.destination.save_confirm') : t('stock.destination.save')}
        </EuiButton>
      </EuiModalFooter>
    </EuiModal>
  )
}

export default function DestinationBadge({ ticket, user, onChanged }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const [open, setOpen] = useState(false)
  const batch = ticket?.batch
  if (!batch?.id) return null
  const mode = modeOf(batch.sian_mode)
  const text = destinationText(t, batch.sian_mode, batch.storage_tank)
  const editable = can(user, 'milling.destination') && ticket.status === 'completed' && !ticket.settlement
  const number = ticket.queue_number ?? ticket.id
  const click = editable ? { onClick: () => setOpen(true), onClickAriaLabel: t('stock.destination.change_aria', { number, destination: text }) } : {}
  return (
    <EuiFlexItem grow={false}>
      <EuiBadge
        color={mode === 't0b' ? 'primary' : 'hollow'}
        iconType={editable ? 'pencil' : undefined}
        iconSide="right"
        data-test-subj="stock-destination-badge"
        data-destination={mode}
        css={editable && touch ? TOUCH_TARGET : undefined}
        {...click}
      >
        {text}
      </EuiBadge>
      {open && <DestinationModal ticket={ticket} onClose={() => setOpen(false)} onChanged={onChanged} />}
    </EuiFlexItem>
  )
}
