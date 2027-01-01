import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Group, Modal, NativeSelect, Paper, Stack, Text, TextInput, Title } from '@mantine/core'
import { IconCirclePlus, IconList, IconX } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { onDataChanged } from '../../lib/api'
import { FOUR_DIGIT_YEAR, formatDate, millToday } from '../../lib/format'
import OnlineOnly, { useOnlineOnly } from '../../offline/OnlineOnly'
import { DataTable, DateField, DecimalInput, ErrorAlert, ReasonModal, notify, useConfirmation } from '../../ui'
import ConfirmationFields from './ConfirmationFields'
import { loadMember, loadMembers, recordShares, voidShareMovement } from './cooperativeApi'
import { REASON_MAX, SHARE_KINDS, amountValue, confirmationWarnings, cooperativeErrorText, euro, reasonValid } from './cooperativeModel'

const VOID_REASON_MIN = 3

// The shares (cooperative.members): each member's shares, subscribed, paid and outstanding; a movement
// recorded (subscription by shares × the statute's nominal value, payment, refund, revaluation; outside
// the statute's values a confirmation with a reason), the movements of a member with their void.
export default function SharesTab({ user, overview }) {
  const { t } = useTranslation()
  const offline = useOnlineOnly()
  const [members, setMembers] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [recording, setRecording] = useState(null)
  const [selected, setSelected] = useState(null)
  const [voiding, setVoiding] = useState(null)
  const controller = useRef(null)
  const editable = can(user, 'cooperative.members')

  const load = useCallback(async () => {
    controller.current?.abort()
    const request = new AbortController()
    controller.current = request
    setLoading(true)
    try {
      setMembers(await loadMembers({}, { signal: request.signal }))
      setError('')
    } catch (failure) {
      if (failure?.name === 'AbortError' || request.signal.aborted) return
      setError(cooperativeErrorText(t, failure, 'cooperative.shares.load_failed'))
    } finally {
      if (!request.signal.aborted) setLoading(false)
    }
  }, [t])

  const loadSelected = useCallback(async (id) => {
    if (!id) return
    try {
      setSelected(await loadMember(id))
    } catch (failure) {
      setError(cooperativeErrorText(t, failure, 'cooperative.shares.load_failed'))
    }
  }, [t])

  useEffect(() => {
    load()
    const stop = onDataChanged(['cooperative.'], () => load())
    return () => {
      stop()
      controller.current?.abort()
    }
  }, [load])

  const statute = [overview?.share_nominal_value, overview?.share_value_min, overview?.share_value_max]
  const columns = [
    { field: 'number', name: t('cooperative.members.number'), width: '90px' },
    { field: 'customer', name: t('cooperative.members.name'), render: (customer) => customer.full_name, sortable: (member) => member.customer.full_name },
    { id: 'shares', field: 'shares', name: t('cooperative.shares.count'), align: 'right', render: (shares) => shares.shares, sortable: false },
    { id: 'subscribed', field: 'shares', name: t('cooperative.shares.subscribed'), align: 'right', render: (shares) => euro(shares.subscribed), sortable: false },
    { id: 'paid', field: 'shares', name: t('cooperative.shares.paid'), align: 'right', render: (shares) => euro(shares.paid), sortable: false },
    { id: 'outstanding', field: 'shares', name: t('cooperative.shares.outstanding'), align: 'right', render: (shares) => euro(shares.outstanding), sortable: false },
  ]
  const actions = [
    { name: t('cooperative.shares.movements'), icon: IconList, isPrimary: true, type: 'button', onClick: (member) => loadSelected(member.id),
      'data-test-subj': (member) => `cooperative-shares-show-${member.number}` },
    ...(editable ? [{ name: t('cooperative.shares.record'), icon: IconCirclePlus, isPrimary: true, type: 'button', enabled: () => !offline.disabled,
      onClick: (member) => setRecording(member), 'data-test-subj': (member) => `cooperative-shares-record-${member.number}` }] : []),
  ]
  const movementColumns = [
    { field: 'occurred_on', name: t('cooperative.shares.date'), render: (day) => formatDate(day, FOUR_DIGIT_YEAR) },
    { field: 'kind', name: t('cooperative.shares.kind'), render: (kind) => t(`cooperative.share_kinds.${kind}`) },
    { field: 'shares', name: t('cooperative.shares.count'), align: 'right', render: (value) => value ?? '—' },
    { field: 'amount', name: t('cooperative.shares.amount'), align: 'right', render: euro },
    { field: 'voided_at', name: t('cooperative.shares.state'), render: (voided) => (voided ? t('cooperative.voided') : t('cooperative.live')) },
  ]

  const voidMovement = async (reason) => {
    try {
      setSelected(await voidShareMovement(voiding.id, { reason }))
    } catch (failure) {
      throw cooperativeErrorText(t, failure, 'cooperative.request_failed')
    }
    setVoiding(null)
    load()
  }

  return (
    <Stack gap="md">
      <Text size="sm" c="dimmed" data-test-subj="cooperative-shares-statute">{t('cooperative.shares.statute', {
        nominal: euro(statute[0]), min: euro(statute[1]), max: euro(statute[2]),
      })}</Text>
      <ErrorAlert error={error} data-test-subj="cooperative-shares-error" />
      <DataTable
        tableId="cooperative-shares"
        items={members.filter((member) => member.status === 'active' || Number(member.shares.paid) !== 0)}
        columns={columns}
        loading={loading}
        caption={t('cooperative.shares.caption')}
        noItemsMessage={t('cooperative.members.empty')}
        actions={actions}
        rowProps={(member) => ({ 'data-test-subj': `cooperative-shares-row-${member.number}` })}
        data-test-subj="cooperative-shares-table"
      />
      {selected && (
        <Paper withBorder p="md" data-test-subj="cooperative-shares-movements">
          <Stack gap="sm">
            <Title order={3} size="h5">{t('cooperative.shares.movements_of', { number: selected.number })}</Title>
            <DataTable
              items={selected.share_movements}
              columns={movementColumns}
              searchable={false}
              caption={t('cooperative.shares.movements')}
              actions={editable ? [{
                name: t('cooperative.void'), icon: IconX, color: 'danger', isPrimary: true, type: 'button',
                available: (movement) => !movement.voided_at && movement.kind !== 'ristorno_capital', enabled: () => !offline.disabled,
                onClick: (movement) => setVoiding(movement), 'data-test-subj': (movement) => `cooperative-share-void-${movement.id}`,
              }] : undefined}
              rowProps={(movement) => ({ 'data-test-subj': `cooperative-share-movement-${movement.id}` })}
            />
          </Stack>
        </Paper>
      )}
      {voiding && (
        <ReasonModal title={t('cooperative.shares.void_title')} testSubj="cooperative-share-void-modal" modalTestSubj="cooperative-share-void-modal"
          label={t('cooperative.confirm.reason')} confirmLabel={t('cooperative.void')} minLength={VOID_REASON_MIN} maxLength={REASON_MAX}
          onConfirm={voidMovement} onClose={() => setVoiding(null)} />
      )}
      {recording && (
        <ShareModal member={recording} nominal={statute[0]} onClose={() => setRecording(null)}
          onSaved={(member) => { setRecording(null); setSelected(member); load() }} />
      )}
    </Stack>
  )
}

function ShareModal({ member, nominal, onClose, onSaved }) {
  const { t } = useTranslation()
  const [form, setForm] = useState({ kind: 'subscription', occurred_on: millToday(), shares: '', amount: '', reference: '' })
  const [warnings, setWarnings] = useState(null)
  const confirmation = useConfirmation(warnings)
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const set = (key) => (value) => {
    setForm((previous) => ({ ...previous, [key]: value }))
    setWarnings(null)
  }
  const shares = form.shares.trim() === '' ? null : (/^\d{1,6}$/.test(form.shares.trim()) && Number(form.shares) > 0 ? Number(form.shares) : NaN)
  const amount = form.amount.trim() === '' ? null : amountValue(form.amount)
  const bySharesOnly = form.kind === 'subscription' && nominal
  const valid = !Number.isNaN(shares) && (form.amount.trim() === '' || amount !== null)
    && (bySharesOnly ? (shares !== null || amount !== null) : amount !== null) && form.occurred_on
    && (!warnings || reasonValid(reason))

  const save = async (event) => {
    event?.preventDefault?.()
    if (!valid || saving) return
    setSaving(true)
    setError('')
    const body = { kind: form.kind, occurred_on: form.occurred_on }
    if (shares) body.shares = shares
    if (amount) body.amount = amount
    if (form.reference.trim()) body.reference = form.reference.trim()
    if (warnings) {
      body.acknowledge = warnings.map((warning) => warning.code)
      body.reason = reason.trim()
    }
    try {
      const saved = await recordShares(member.id, body)
      notify.success(t('cooperative.shares.saved'))
      onSaved(saved)
    } catch (failure) {
      const pending = confirmationWarnings(failure)
      if (pending) confirmation.ask(() => setWarnings(pending))
      else setError(cooperativeErrorText(t, failure, 'cooperative.shares.save_failed'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal opened onClose={saving ? () => {} : onClose} title={t('cooperative.shares.record_title', { number: member.number })}
      attributes={{ content: { 'data-test-subj': 'cooperative-shares-modal' } }}>
      {/* with a question pending, Enter sends nothing: only the button confirms */}
      <form id="cooperative-shares-form" onSubmit={confirmation.guardSubmit(save)} noValidate>
        <Stack gap="md">
          <NativeSelect label={t('cooperative.shares.kind')} data={SHARE_KINDS.map((value) => ({ value, label: t(`cooperative.share_kinds.${value}`) }))}
            value={form.kind} onChange={(event) => set('kind')(event.currentTarget.value)} data-test-subj="cooperative-shares-kind" />
          <DateField label={t('cooperative.shares.date')} max={millToday()} value={form.occurred_on} onChange={set('occurred_on')} data-test-subj="cooperative-shares-date" />
          <TextInput label={t('cooperative.shares.count')} description={bySharesOnly ? t('cooperative.shares.count_help', { nominal: euro(nominal) }) : undefined}
            error={Number.isNaN(shares)} inputMode="numeric" value={form.shares} onChange={(event) => set('shares')(event.currentTarget.value)}
            data-test-subj="cooperative-shares-count" />
          <DecimalInput label={t('cooperative.shares.amount')} unit="€" error={form.amount.trim() !== '' && amount === null ? t('cooperative.invalid_amount') : null}
            value={form.amount} onChange={set('amount')} data-test-subj="cooperative-shares-amount" />
          <TextInput label={t('cooperative.shares.reference')} maxLength={64} value={form.reference} onChange={(event) => set('reference')(event.currentTarget.value)}
            data-test-subj="cooperative-shares-reference" />
          <ConfirmationFields warnings={warnings} confirmation={confirmation} reason={reason} onReason={setReason} testSubj="cooperative-shares-confirm" />
          <ErrorAlert error={error} data-test-subj="cooperative-shares-save-error" />
          <Group justify="flex-end" gap="sm">
            <Button variant="default" onClick={onClose} disabled={saving} data-test-subj="cooperative-shares-cancel">{t('cooperative.cancel')}</Button>
            <OnlineOnly>
              <Button variant="filled" {...(warnings ? { onClick: () => save() } : { type: 'submit' })} loading={saving}
                disabled={!valid || (Boolean(warnings) && !confirmation.armed)} data-test-subj="cooperative-shares-save">
                {warnings ? t('cooperative.confirm.save') : t('cooperative.save')}
              </Button>
            </OnlineOnly>
          </Group>
        </Stack>
      </form>
    </Modal>
  )
}
