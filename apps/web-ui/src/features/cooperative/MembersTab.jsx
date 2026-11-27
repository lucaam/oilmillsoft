import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiBasicTable,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiComboBox,
  EuiDatePicker,
  EuiDescriptionList,
  EuiFieldText,
  EuiFilePicker,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFlyout,
  EuiFlyoutBody,
  EuiFlyoutFooter,
  EuiFlyoutHeader,
  EuiForm,
  EuiFormRow,
  EuiRadioGroup,
  EuiSelect,
  EuiSpacer,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import moment from 'moment'
import { can } from '../../capabilities'
import { onDataChanged } from '../../lib/api'
import { millToday } from '../../lib/format'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly from '../../offline/OnlineOnly'
import { downloadApiFile } from '../../lib/download'
import {
  admitMember, exitMember, loadMember, loadMembers, memberDocumentPath, searchCustomers, updateMember, uploadMemberDocument,
} from './cooperativeApi'
import { CATEGORIES, EXIT_STATUSES, cooperativeErrorText, dayText, euro } from './cooperativeModel'

const DOCUMENT_SLOTS = Object.freeze(['application', 'admission', 'exit'])
const dayValue = (value) => (value ? value.format('YYYY-MM-DD') : '')
const STATUS_COLORS = { active: 'success', withdrawn: 'default', excluded: 'warning', deceased: 'hollow' }

// The members' book (WH-C §2.2 point 2, cooperative.members: ADMINS, personal data): the members with
// their number, status and shares (`cooperative-member-row-<number>`), the admission of a customer
// (`cooperative-member-new` → `cooperative-admit-flyout`) and a member's flyout
// (`cooperative-member-flyout`) with its documents and its exit. Contract: { user, overview }.
export default function MembersTab({ user }) {
  const { t } = useTranslation()
  const [members, setMembers] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [admitting, setAdmitting] = useState(false)
  const [open, setOpen] = useState(null)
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
      setError(cooperativeErrorText(t, failure, 'cooperative.members.load_failed'))
    } finally {
      if (!request.signal.aborted) setLoading(false)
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

  const columns = [
    { field: 'number', name: t('cooperative.members.number'), width: '90px' },
    { field: 'customer', name: t('cooperative.members.name'), render: (customer) => `${customer.full_name} (${customer.customer_number})` },
    { field: 'category', name: t('cooperative.members.category'), render: (category) => t(`cooperative.categories.${category}`) },
    { field: 'status', name: t('cooperative.members.status'), render: (status) => <EuiBadge color={STATUS_COLORS[status]}>{t(`cooperative.statuses.${status}`)}</EuiBadge> },
    { field: 'admission_date', name: t('cooperative.members.admission_date'), render: dayText },
    { field: 'exit_date', name: t('cooperative.members.exit_date'), render: dayText },
    { field: 'shares', name: t('cooperative.members.subscribed'), render: (shares) => euro(shares.subscribed) },
    {
      name: t('cooperative.actions'), render: (member) => (
        <EuiButtonEmpty size="s" iconType="inspect" onClick={() => setOpen(member.id)} data-test-subj={`cooperative-member-open-${member.number}`}>
          {t('cooperative.open')}
        </EuiButtonEmpty>
      ),
    },
  ]

  return (
    <>
      <EuiFlexGroup justifyContent="spaceBetween" alignItems="center" responsive={false} wrap>
        <EuiFlexItem><EuiText size="s" color="subdued"><p>{t('cooperative.members.description')}</p></EuiText></EuiFlexItem>
        {editable && (
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton fill iconType="plus" onClick={() => setAdmitting(true)} data-test-subj="cooperative-member-new">{t('cooperative.members.new')}</EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        )}
      </EuiFlexGroup>
      <EuiSpacer size="m" />
      {error && <EuiCallOut color="danger" iconType="error" title={error} data-test-subj="cooperative-members-error" />}
      <EuiBasicTable
        tableCaption={t('cooperative.members.caption')}
        items={members}
        columns={columns}
        loading={loading}
        noItemsMessage={t('cooperative.members.empty')}
        rowProps={(member) => ({ 'data-test-subj': `cooperative-member-row-${member.number}` })}
        data-test-subj="cooperative-members-table"
      />
      {admitting && <AdmitFlyout onClose={() => setAdmitting(false)} onSaved={(member) => { setAdmitting(false); load(); setOpen(member.id) }} />}
      {open && <MemberFlyout memberId={open} editable={editable} onClose={() => setOpen(null)} onChanged={load} />}
    </>
  )
}

// A customer picked by its number or name (the STAFF's customers list): { value, onChange }.
export function CustomerPicker({ value, onChange, testSubj }) {
  const { t } = useTranslation()
  const [options, setOptions] = useState([])
  const [loading, setLoading] = useState(false)
  const request = useRef(null)
  const search = useCallback(async (text) => {
    request.current?.abort()
    if (!text || text.trim().length < 2) return
    const controller = new AbortController()
    request.current = controller
    setLoading(true)
    try {
      const data = await searchCustomers(text.trim(), { signal: controller.signal })
      setOptions((data?.results ?? data ?? []).map((customer) => ({ label: `${customer.customer_number} - ${customer.full_name}`, value: customer.id })))
    } catch {
      if (!controller.signal.aborted) setOptions([])
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }, [])
  useEffect(() => () => request.current?.abort(), [])
  return (
    <EuiComboBox
      async
      singleSelection={{ asPlainText: true }}
      placeholder={t('cooperative.members.customer_placeholder')}
      isLoading={loading}
      options={options}
      selectedOptions={value ? [value] : []}
      onSearchChange={search}
      onChange={(next) => onChange(next[0] ?? null)}
      data-test-subj={testSubj}
    />
  )
}

function AdmitFlyout({ onClose, onSaved }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const [customer, setCustomer] = useState(null)
  const [form, setForm] = useState({ admission_date: moment(millToday()), admission_resolution: '', admission_resolution_date: null,
    application_date: null, category: 'cooperator', number: '' })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const set = (key) => (value) => setForm((previous) => ({ ...previous, [key]: value }))
  const numberValid = form.number === '' || /^\d{1,7}$/.test(form.number)
  const valid = customer && form.admission_date && form.admission_resolution.trim() && numberValid

  const save = async (event) => {
    event?.preventDefault?.()
    if (!valid) return
    setSaving(true)
    setError('')
    try {
      const body = {
        customer_id: customer.value, category: form.category, admission_date: dayValue(form.admission_date),
        admission_resolution: form.admission_resolution.trim(),
      }
      if (form.admission_resolution_date) body.admission_resolution_date = dayValue(form.admission_resolution_date)
      if (form.application_date) body.application_date = dayValue(form.application_date)
      if (form.number) body.number = Number(form.number)
      const member = await admitMember(body)
      addToast({ title: t('cooperative.members.admitted', { number: member.number }), color: 'success' })
      onSaved(member)
    } catch (failure) {
      setError(cooperativeErrorText(t, failure, 'cooperative.members.admit_failed'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <EuiFlyout onClose={onClose} size="s" ownFocus aria-labelledby="cooperative-admit-title" data-test-subj="cooperative-admit-flyout">
      <EuiFlyoutHeader hasBorder><EuiTitle size="m"><h2 id="cooperative-admit-title">{t('cooperative.members.new')}</h2></EuiTitle></EuiFlyoutHeader>
      <EuiFlyoutBody>
        <EuiForm component="form" id="cooperative-admit-form" onSubmit={save}>
          <EuiFormRow label={t('cooperative.members.customer')}>
            <CustomerPicker value={customer} onChange={setCustomer} testSubj="cooperative-admit-customer" />
          </EuiFormRow>
          <EuiFormRow label={t('cooperative.members.category')}>
            <EuiSelect options={CATEGORIES.map((value) => ({ value, text: t(`cooperative.categories.${value}`) }))} value={form.category}
              onChange={(event) => set('category')(event.target.value)} data-test-subj="cooperative-admit-category" />
          </EuiFormRow>
          <EuiFormRow label={t('cooperative.members.application_date')}>
            <EuiDatePicker selected={form.application_date} onChange={set('application_date')} maxDate={moment(millToday())} dateFormat="DD/MM/YYYY"
              data-test-subj="cooperative-admit-application-date" />
          </EuiFormRow>
          <EuiFormRow label={t('cooperative.members.admission_date')}>
            <EuiDatePicker selected={form.admission_date} onChange={set('admission_date')} maxDate={moment(millToday())} dateFormat="DD/MM/YYYY"
              data-test-subj="cooperative-admit-date" />
          </EuiFormRow>
          <EuiFormRow label={t('cooperative.members.resolution')} helpText={t('cooperative.members.resolution_help')}>
            <EuiFieldText value={form.admission_resolution} maxLength={120} onChange={(event) => set('admission_resolution')(event.target.value)}
              data-test-subj="cooperative-admit-resolution" />
          </EuiFormRow>
          <EuiFormRow label={t('cooperative.members.resolution_date')}>
            <EuiDatePicker selected={form.admission_resolution_date} onChange={set('admission_resolution_date')} maxDate={moment(millToday())}
              dateFormat="DD/MM/YYYY" data-test-subj="cooperative-admit-resolution-date" />
          </EuiFormRow>
          <EuiFormRow label={t('cooperative.members.number')} helpText={t('cooperative.members.number_help')} isInvalid={!numberValid}
            error={t('cooperative.members.number_invalid')}>
            <EuiFieldText value={form.number} inputMode="numeric" onChange={(event) => set('number')(event.target.value.trim())}
              data-test-subj="cooperative-admit-number" />
          </EuiFormRow>
          {error && <><EuiSpacer size="m" /><EuiCallOut color="danger" iconType="error" title={error} data-test-subj="cooperative-admit-error" /></>}
        </EuiForm>
      </EuiFlyoutBody>
      <EuiFlyoutFooter>
        <EuiFlexGroup justifyContent="spaceBetween" responsive={false}>
          <EuiFlexItem grow={false}><EuiButtonEmpty onClick={onClose} data-test-subj="cooperative-admit-cancel">{t('cooperative.cancel')}</EuiButtonEmpty></EuiFlexItem>
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton fill type="submit" form="cooperative-admit-form" isLoading={saving} isDisabled={!valid} data-test-subj="cooperative-admit-save">
                {t('cooperative.members.admit')}
              </EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        </EuiFlexGroup>
      </EuiFlyoutFooter>
    </EuiFlyout>
  )
}

function MemberFlyout({ memberId, editable, onClose, onChanged }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const [member, setMember] = useState(null)
  const [error, setError] = useState('')
  const [exit, setExit] = useState({ status: 'withdrawn', exit_date: moment(millToday()), exit_cause: '', exit_resolution: '' })
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    try {
      setMember(await loadMember(memberId))
      setError('')
    } catch (failure) {
      setError(cooperativeErrorText(t, failure, 'cooperative.members.load_failed'))
    }
  }, [memberId, t])

  useEffect(() => { load() }, [load])

  const upload = async (slot, files) => {
    const file = files?.[0]
    if (!file) return
    try {
      setMember(await uploadMemberDocument(memberId, slot, file))
      addToast({ title: t('cooperative.members.document_saved'), color: 'success' })
    } catch (failure) {
      setError(cooperativeErrorText(t, failure, 'cooperative.members.document_failed'))
    }
  }

  // a file of the book is downloaded, never opened in a tab of the app (lib/download.js)
  const download = async (slot) => {
    try {
      await downloadApiFile(memberDocumentPath(memberId, slot), member.files[slot]?.filename || `socio-${member.number}-${slot}`)
    } catch (failure) {
      setError(cooperativeErrorText(t, failure, 'cooperative.members.document_download_failed'))
    }
  }

  // the 12.50 % on the ristorni to capital: the user confirms what the data propose (null: not confirmed)
  const saveWithholding = async (value) => {
    try {
      setMember(await updateMember(memberId, { withholding_eligible: value }))
      addToast({ title: t('cooperative.members.withholding_saved'), color: 'success' })
      onChanged()
    } catch (failure) {
      setError(cooperativeErrorText(t, failure, 'cooperative.members.withholding_failed'))
    }
  }

  const leave = async (event) => {
    event?.preventDefault?.()
    setSaving(true)
    setError('')
    try {
      const body = { status: exit.status, exit_date: dayValue(exit.exit_date), exit_cause: exit.exit_cause.trim() }
      if (exit.exit_resolution.trim()) body.exit_resolution = exit.exit_resolution.trim()
      setMember(await exitMember(memberId, body))
      addToast({ title: t('cooperative.members.exited'), color: 'success' })
      onChanged()
    } catch (failure) {
      setError(cooperativeErrorText(t, failure, 'cooperative.members.exit_failed'))
    } finally {
      setSaving(false)
    }
  }

  const exitValid = exit.exit_date && exit.exit_cause.trim() && (exit.status === 'deceased' || exit.exit_resolution.trim())
  return (
    <EuiFlyout onClose={onClose} size="m" ownFocus aria-labelledby="cooperative-member-title" data-test-subj="cooperative-member-flyout">
      <EuiFlyoutHeader hasBorder>
        <EuiTitle size="m"><h2 id="cooperative-member-title">{member ? t('cooperative.members.title', { number: member.number }) : t('cooperative.loading')}</h2></EuiTitle>
      </EuiFlyoutHeader>
      <EuiFlyoutBody>
        {error && <><EuiCallOut color="danger" iconType="error" title={error} data-test-subj="cooperative-member-error" /><EuiSpacer size="m" /></>}
        {member && (
          <>
            <EuiDescriptionList compressed type="column" data-test-subj="cooperative-member-details" listItems={[
              { title: t('cooperative.members.name'), description: `${member.customer.full_name} (${member.customer.customer_number})` },
              { title: t('cooperative.members.status'), description: t(`cooperative.statuses.${member.status}`) },
              { title: t('cooperative.members.category'), description: t(`cooperative.categories.${member.category}`) },
              { title: t('cooperative.members.admission_date'), description: dayText(member.admission_date) },
              { title: t('cooperative.members.resolution'), description: member.admission_resolution || '—' },
              { title: t('cooperative.members.exit_date'), description: dayText(member.exit_date) },
              { title: t('cooperative.members.subscribed'), description: euro(member.shares.subscribed) },
              { title: t('cooperative.members.paid'), description: euro(member.shares.paid) },
            ]} />
            <EuiSpacer size="l" />
            <EuiTitle size="xs"><h3>{t('cooperative.members.withholding')}</h3></EuiTitle>
            <EuiText size="xs" color="subdued">
              <p data-test-subj="cooperative-member-withholding-proposal" data-proposed={String(member.withholding_proposal?.proposed ?? null)}>
                {t(`cooperative.members.withholding_proposal_${member.withholding_proposal?.reason ?? 'vat_regime_unknown'}`)}
              </p>
            </EuiText>
            <EuiRadioGroup disabled={!editable} name="cooperative-member-withholding" data-test-subj="cooperative-member-withholding"
              idSelected={`withholding-${member.withholding_eligible === null || member.withholding_eligible === undefined ? 'unset' : String(member.withholding_eligible)}`}
              onChange={(id) => saveWithholding({ 'withholding-true': true, 'withholding-false': false }[id] ?? null)}
              options={[
                { id: 'withholding-unset', label: t('cooperative.members.withholding_unset'), 'data-test-subj': 'cooperative-member-withholding-unset' },
                { id: 'withholding-true', label: t('cooperative.members.withholding_true'), 'data-test-subj': 'cooperative-member-withholding-true' },
                { id: 'withholding-false', label: t('cooperative.members.withholding_false'), 'data-test-subj': 'cooperative-member-withholding-false' },
              ]} />
            <EuiSpacer size="l" />
            <EuiTitle size="xs"><h3>{t('cooperative.members.documents')}</h3></EuiTitle>
            <EuiSpacer size="s" />
            {DOCUMENT_SLOTS.filter((slot) => slot !== 'exit' || member.status !== 'active').map((slot) => (
              <EuiFormRow key={slot} label={t(`cooperative.members.document_${slot}`)}
                helpText={member.files[slot] ? t('cooperative.members.document_present', { name: member.files[slot].filename }) : t('cooperative.members.document_none')}>
                <EuiFlexGroup gutterSize="s" alignItems="center" responsive={false}>
                  <EuiFlexItem>
                    <EuiFilePicker compressed display="default" disabled={!editable} onChange={(files) => upload(slot, files)}
                      data-test-subj={`cooperative-member-document-${slot}`} />
                  </EuiFlexItem>
                  {member.files[slot] && (
                    <EuiFlexItem grow={false}>
                      <EuiButtonEmpty size="s" iconType="download" onClick={() => download(slot)} data-test-subj={`cooperative-member-document-${slot}-download`}>
                        {t('cooperative.members.document_download')}
                      </EuiButtonEmpty>
                    </EuiFlexItem>
                  )}
                </EuiFlexGroup>
              </EuiFormRow>
            ))}
            {editable && member.status === 'active' && (
              <>
                <EuiSpacer size="l" />
                <EuiTitle size="xs"><h3>{t('cooperative.members.exit')}</h3></EuiTitle>
                <EuiForm component="form" id="cooperative-exit-form" onSubmit={leave}>
                  <EuiFormRow label={t('cooperative.members.exit_status')}>
                    <EuiSelect options={EXIT_STATUSES.map((value) => ({ value, text: t(`cooperative.statuses.${value}`) }))} value={exit.status}
                      onChange={(event) => setExit((previous) => ({ ...previous, status: event.target.value }))} data-test-subj="cooperative-exit-status" />
                  </EuiFormRow>
                  <EuiFormRow label={t('cooperative.members.exit_date')}>
                    <EuiDatePicker selected={exit.exit_date} onChange={(value) => setExit((previous) => ({ ...previous, exit_date: value }))}
                      maxDate={moment(millToday())} dateFormat="DD/MM/YYYY" data-test-subj="cooperative-exit-date" />
                  </EuiFormRow>
                  <EuiFormRow label={t('cooperative.members.exit_cause')}>
                    <EuiFieldText value={exit.exit_cause} maxLength={200} onChange={(event) => setExit((previous) => ({ ...previous, exit_cause: event.target.value }))}
                      data-test-subj="cooperative-exit-cause" />
                  </EuiFormRow>
                  <EuiFormRow label={t('cooperative.members.exit_resolution')}>
                    <EuiFieldText value={exit.exit_resolution} maxLength={120}
                      onChange={(event) => setExit((previous) => ({ ...previous, exit_resolution: event.target.value }))} data-test-subj="cooperative-exit-resolution" />
                  </EuiFormRow>
                  <EuiSpacer size="s" />
                  <OnlineOnly>
                    <EuiButton color="warning" type="submit" isLoading={saving} isDisabled={!exitValid} data-test-subj="cooperative-exit-save">{t('cooperative.members.exit_save')}</EuiButton>
                  </OnlineOnly>
                </EuiForm>
              </>
            )}
          </>
        )}
      </EuiFlyoutBody>
      <EuiFlyoutFooter>
        <EuiButtonEmpty onClick={onClose} data-test-subj="cooperative-member-close">{t('cooperative.close')}</EuiButtonEmpty>
      </EuiFlyoutFooter>
    </EuiFlyout>
  )
}
