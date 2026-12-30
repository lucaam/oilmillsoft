import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Divider, FileInput, Group, Input, NativeSelect, Radio, Stack, Text, TextInput, Title } from '@mantine/core'
import { IconDownload, IconEye, IconPlus } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { onDataChanged } from '../../lib/api'
import { downloadApiFile } from '../../lib/download'
import { FOUR_DIGIT_YEAR, formatDate, millToday } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { CustomerPicker, DataTable, DateField, DetailList, ErrorAlert, FormDrawer, StatusBadge, notify } from '../../ui'
import { admitMember, exitMember, loadMember, loadMembers, memberDocumentPath, updateMember, uploadMemberDocument } from './cooperativeApi'
import { CATEGORIES, EXIT_STATUSES, cooperativeErrorText, euro } from './cooperativeModel'

const DOCUMENT_SLOTS = Object.freeze(['application', 'admission', 'exit'])
const STATUS_TONES = Object.freeze({ active: 'success', withdrawn: 'neutral', excluded: 'warning', deceased: 'neutral' })
// the withholding as the radio's value: null (not confirmed), true, false
const WITHHOLDING = Object.freeze({ unset: null, true: true, false: false })
const withholdingValue = (eligible) => (eligible === null || eligible === undefined ? 'unset' : String(eligible))

// The members' book (cooperative.members: ADMINS, personal data): the members with their number,
// status and shares, the admission of a customer and a member's detail with its documents, the
// withholding on its ristorni and its exit.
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
    { field: 'customer', name: t('cooperative.members.name'), render: (customer) => `${customer.full_name} (${customer.customer_number})`, sortable: (member) => member.customer.full_name },
    { field: 'category', name: t('cooperative.members.category'), render: (category) => t(`cooperative.categories.${category}`) },
    { field: 'status', name: t('cooperative.members.status'), render: (status) => <StatusBadge tone={STATUS_TONES[status]}>{t(`cooperative.statuses.${status}`)}</StatusBadge> },
    { field: 'admission_date', name: t('cooperative.members.admission_date'), render: (day) => formatDate(day, FOUR_DIGIT_YEAR) },
    { field: 'exit_date', name: t('cooperative.members.exit_date'), render: (day) => formatDate(day, FOUR_DIGIT_YEAR) },
    { field: 'shares', name: t('cooperative.members.subscribed'), align: 'right', render: (shares) => euro(shares.subscribed), sortable: (member) => Number(member.shares.subscribed) },
  ]

  return (
    <Stack gap="md">
      <Group justify="flex-end" align="center" wrap="wrap">
        {editable && (
          <OnlineOnly>
            <Button variant="filled" leftSection={<IconPlus size={16} />} onClick={() => setAdmitting(true)} data-test-subj="cooperative-member-new">{t('cooperative.members.new')}</Button>
          </OnlineOnly>
        )}
      </Group>
      <ErrorAlert error={error} data-test-subj="cooperative-members-error" />
      {!(error && members.length === 0) && (
        <DataTable
          tableId="cooperative-members"
          items={members}
          columns={columns}
          loading={loading}
          caption={t('cooperative.members.caption')}
          noItemsMessage={t('cooperative.members.empty')}
          primaryAction={(member) => ({ name: t('cooperative.open'), icon: <IconEye size={16} />, onClick: () => setOpen(member.id), 'data-test-subj': `cooperative-member-open-${member.number}` })}
          rowProps={(member) => ({ 'data-test-subj': `cooperative-member-row-${member.number}` })}
          data-test-subj="cooperative-members-table"
        />
      )}
      {admitting && <AdmitFlyout onClose={() => setAdmitting(false)} onSaved={(member) => { setAdmitting(false); load(); setOpen(member.id) }} />}
      {open && <MemberFlyout memberId={open} editable={editable} onClose={() => setOpen(null)} onChanged={load} />}
    </Stack>
  )
}

function AdmitFlyout({ onClose, onSaved }) {
  const { t } = useTranslation()
  const [customerId, setCustomerId] = useState('')
  const [form, setForm] = useState({ admission_date: millToday(), admission_resolution: '', admission_resolution_date: '', application_date: '',
    category: 'cooperator', number: '' })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const set = (key) => (value) => setForm((previous) => ({ ...previous, [key]: value }))
  const numberValid = form.number === '' || /^\d{1,7}$/.test(form.number)
  const valid = customerId && form.admission_date && form.admission_resolution.trim() && numberValid

  const save = async (event) => {
    event?.preventDefault?.()
    if (!valid || saving) return
    setSaving(true)
    setError('')
    try {
      const body = { customer_id: Number(customerId), category: form.category, admission_date: form.admission_date, admission_resolution: form.admission_resolution.trim() }
      if (form.admission_resolution_date) body.admission_resolution_date = form.admission_resolution_date
      if (form.application_date) body.application_date = form.application_date
      if (form.number) body.number = Number(form.number)
      const member = await admitMember(body)
      notify.success(t('cooperative.members.admitted', { number: member.number }))
      onSaved(member)
    } catch (failure) {
      setError(cooperativeErrorText(t, failure, 'cooperative.members.admit_failed'))
    } finally {
      setSaving(false)
    }
  }

  const footer = (
    <Group justify="space-between" gap="sm">
      <Button variant="default" onClick={onClose} disabled={saving} data-test-subj="cooperative-admit-cancel">{t('cooperative.cancel')}</Button>
      <OnlineOnly>
        <Button variant="filled" type="submit" form="cooperative-admit-form" loading={saving} disabled={!valid} data-test-subj="cooperative-admit-save">{t('cooperative.members.admit')}</Button>
      </OnlineOnly>
    </Group>
  )

  return (
    <FormDrawer opened size="sm" title={t('cooperative.members.new')} onClose={onClose} busy={saving} footer={footer} data-test-subj="cooperative-admit-flyout">
      <form id="cooperative-admit-form" onSubmit={save} noValidate>
        <Stack gap="md">
          <CustomerPicker label={t('cooperative.members.customer')} withAsterisk value={customerId} onChange={(id) => setCustomerId(id ? String(id) : '')}
            data-test-subj="cooperative-admit-customer" />
          <NativeSelect label={t('cooperative.members.category')} data={CATEGORIES.map((value) => ({ value, label: t(`cooperative.categories.${value}`) }))}
            value={form.category} onChange={(event) => set('category')(event.currentTarget.value)} data-test-subj="cooperative-admit-category" />
          <DateField label={t('cooperative.members.application_date')} max={millToday()} value={form.application_date} onChange={set('application_date')}
            data-test-subj="cooperative-admit-application-date" />
          <DateField label={t('cooperative.members.admission_date')} withAsterisk max={millToday()} value={form.admission_date} onChange={set('admission_date')}
            data-test-subj="cooperative-admit-date" />
          <TextInput label={t('cooperative.members.resolution')} description={t('cooperative.members.resolution_help')} withAsterisk maxLength={120}
            value={form.admission_resolution} onChange={(event) => set('admission_resolution')(event.currentTarget.value)} data-test-subj="cooperative-admit-resolution" />
          <DateField label={t('cooperative.members.resolution_date')} max={millToday()} value={form.admission_resolution_date} onChange={set('admission_resolution_date')}
            data-test-subj="cooperative-admit-resolution-date" />
          <TextInput label={t('cooperative.members.number')} description={t('cooperative.members.number_help')} inputMode="numeric"
            error={numberValid ? null : t('cooperative.members.number_invalid')} value={form.number}
            onChange={(event) => set('number')(event.currentTarget.value.trim())} data-test-subj="cooperative-admit-number" />
          <ErrorAlert error={error} data-test-subj="cooperative-admit-error" />
        </Stack>
      </form>
    </FormDrawer>
  )
}

function MemberFlyout({ memberId, editable, onClose, onChanged }) {
  const { t } = useTranslation()
  const [member, setMember] = useState(null)
  const [error, setError] = useState('')
  const [exit, setExit] = useState({ status: 'withdrawn', exit_date: millToday(), exit_cause: '', exit_resolution: '' })
  const [saving, setSaving] = useState(false)
  const setExitField = (key) => (value) => setExit((previous) => ({ ...previous, [key]: value }))

  const load = useCallback(async () => {
    try {
      setMember(await loadMember(memberId))
      setError('')
    } catch (failure) {
      setError(cooperativeErrorText(t, failure, 'cooperative.members.load_failed'))
    }
  }, [memberId, t])

  useEffect(() => { load() }, [load])

  const upload = async (slot, file) => {
    if (!file) return
    try {
      setMember(await uploadMemberDocument(memberId, slot, file))
      notify.success(t('cooperative.members.document_saved'))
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
      notify.success(t('cooperative.members.withholding_saved'))
      onChanged()
    } catch (failure) {
      setError(cooperativeErrorText(t, failure, 'cooperative.members.withholding_failed'))
    }
  }

  const leave = async (event) => {
    event?.preventDefault?.()
    if (saving) return
    setSaving(true)
    setError('')
    try {
      const body = { status: exit.status, exit_date: exit.exit_date, exit_cause: exit.exit_cause.trim() }
      if (exit.exit_resolution.trim()) body.exit_resolution = exit.exit_resolution.trim()
      setMember(await exitMember(memberId, body))
      notify.success(t('cooperative.members.exited'))
      onChanged()
    } catch (failure) {
      setError(cooperativeErrorText(t, failure, 'cooperative.members.exit_failed'))
    } finally {
      setSaving(false)
    }
  }

  const exitValid = exit.exit_date && exit.exit_cause.trim() && (exit.status === 'deceased' || exit.exit_resolution.trim())
  const footer = <Button variant="default" onClick={onClose} data-test-subj="cooperative-member-close">{t('cooperative.close')}</Button>
  return (
    <FormDrawer opened title={member ? t('cooperative.members.title', { number: member.number }) : t('cooperative.loading')} onClose={onClose}
      footer={footer} data-test-subj="cooperative-member-flyout">
      <ErrorAlert error={error} data-test-subj="cooperative-member-error" />
      {member && (
        <>
          <DetailList data-test-subj="cooperative-member-details" items={[
            { title: t('cooperative.members.name'), description: `${member.customer.full_name} (${member.customer.customer_number})` },
            { title: t('cooperative.members.status'), description: t(`cooperative.statuses.${member.status}`) },
            { title: t('cooperative.members.category'), description: t(`cooperative.categories.${member.category}`) },
            { title: t('cooperative.members.admission_date'), description: formatDate(member.admission_date, FOUR_DIGIT_YEAR) },
            { title: t('cooperative.members.resolution'), description: member.admission_resolution || '—' },
            { title: t('cooperative.members.exit_date'), description: formatDate(member.exit_date, FOUR_DIGIT_YEAR) },
            { title: t('cooperative.members.subscribed'), description: euro(member.shares.subscribed) },
            { title: t('cooperative.members.paid'), description: euro(member.shares.paid) },
          ]} />
          <Divider />
          <Title order={3} size="h5">{t('cooperative.members.withholding')}</Title>
          <Text size="xs" c="dimmed" data-test-subj="cooperative-member-withholding-proposal" data-proposed={String(member.withholding_proposal?.proposed ?? null)}>
            {t(`cooperative.members.withholding_proposal_${member.withholding_proposal?.reason ?? 'vat_regime_unknown'}`)}
          </Text>
          <Radio.Group value={withholdingValue(member.withholding_eligible)} onChange={(value) => saveWithholding(WITHHOLDING[value] ?? null)}
            aria-label={t('cooperative.members.withholding')} data-test-subj="cooperative-member-withholding">
            <Stack gap={6}>
              {Object.keys(WITHHOLDING).map((value) => (
                <Radio key={value} value={value} disabled={!editable} label={t(`cooperative.members.withholding_${value}`)}
                  wrapperProps={{ 'data-test-subj': `cooperative-member-withholding-${value}` }} />
              ))}
            </Stack>
          </Radio.Group>
          <Divider />
          <Title order={3} size="h5">{t('cooperative.members.documents')}</Title>
          {DOCUMENT_SLOTS.filter((slot) => slot !== 'exit' || member.status !== 'active').map((slot) => (
            <Input.Wrapper key={slot} label={t(`cooperative.members.document_${slot}`)}
              description={member.files[slot] ? t('cooperative.members.document_present', { name: member.files[slot].filename }) : t('cooperative.members.document_none')}>
              <Group gap="sm" align="center" wrap="nowrap" mt={4}>
                <FileInput flex={1} value={null} disabled={!editable} onChange={(file) => upload(slot, file)} aria-label={t(`cooperative.members.document_${slot}`)}
                  data-test-subj={`cooperative-member-document-${slot}`} />
                {member.files[slot] && (
                  <Button variant="subtle" leftSection={<IconDownload size={16} />} onClick={() => download(slot)} data-test-subj={`cooperative-member-document-${slot}-download`}>
                    {t('cooperative.members.document_download')}
                  </Button>
                )}
              </Group>
            </Input.Wrapper>
          ))}
          {editable && member.status === 'active' && (
            <>
              <Divider />
              <Title order={3} size="h5">{t('cooperative.members.exit')}</Title>
              <form id="cooperative-exit-form" onSubmit={leave} noValidate>
                <Stack gap="sm">
                  <NativeSelect label={t('cooperative.members.exit_status')} data={EXIT_STATUSES.map((value) => ({ value, label: t(`cooperative.statuses.${value}`) }))}
                    value={exit.status} onChange={(event) => setExitField('status')(event.currentTarget.value)} data-test-subj="cooperative-exit-status" />
                  <DateField label={t('cooperative.members.exit_date')} max={millToday()} value={exit.exit_date} onChange={setExitField('exit_date')}
                    data-test-subj="cooperative-exit-date" />
                  <TextInput label={t('cooperative.members.exit_cause')} maxLength={200} value={exit.exit_cause}
                    onChange={(event) => setExitField('exit_cause')(event.currentTarget.value)} data-test-subj="cooperative-exit-cause" />
                  <TextInput label={t('cooperative.members.exit_resolution')} maxLength={120} value={exit.exit_resolution}
                    onChange={(event) => setExitField('exit_resolution')(event.currentTarget.value)} data-test-subj="cooperative-exit-resolution" />
                  <Group>
                    <OnlineOnly>
                      <Button color="yellow" type="submit" loading={saving} disabled={!exitValid} data-test-subj="cooperative-exit-save">{t('cooperative.members.exit_save')}</Button>
                    </OnlineOnly>
                  </Group>
                </Stack>
              </form>
            </>
          )}
        </>
      )}
    </FormDrawer>
  )
}
