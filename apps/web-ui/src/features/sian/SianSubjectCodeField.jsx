import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiCallOut,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFormRow,
  EuiPanel,
  EuiSpacer,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import { can } from '../../capabilities'
import { apiFetch } from '../../lib/api'
import { useOnlineOnly } from '../../offline/OnlineOnly'
import { paths, sianErrorText } from './sianApi'

const SUBJECT_CODE = /^[A-Za-z0-9]{0,20}$/

// The customer's subject code at the SIAN (ANAGFCTO, §9.2 `Customer.sian_subject_code`): letters
// and digits, at most 20; empty clears it. PUT /customers/{id}/sian-subject/ (STAFF,
// can(user, 'sian.edit')); the audit keeps only whether a code is set. Mounted in the customer's
// flyout (existing customers) and in the flyout of a SIAN line (the `subject_code` check).
// The customer's API gives the code to the office (read-only `sian_subject_code`, STAFF only):
// the current code is shown, and follows a reload of the customer while the input is not being
// edited; without it (a SIAN line's customer) `hasCode` (`customer.has_subject_code`) says whether
// one is set. Props: { customer, user, hasCode?, onChanged?, embedded? (no panel of its own) }
export default function SianSubjectCodeField({ customer, user, hasCode, onChanged, embedded = false }) {
  const { t } = useTranslation()
  const offline = useOnlineOnly()
  const known = typeof customer?.sian_subject_code === 'string'
  const [saved, setSaved] = useState(known ? customer.sian_subject_code : null)
  const [value, setValue] = useState(known ? customer.sian_subject_code : '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  // the code of the customer as the API gives it now (another customer, a reload): it replaces
  // what is shown unless the user is typing a new one
  const editing = useRef(false)
  const current = known ? customer.sian_subject_code : null
  useEffect(() => {
    if (current === null) return
    setSaved(current)
    if (!editing.current) setValue(current)
  }, [current, customer?.id])
  if (!customer?.id || !can(user, 'sian.edit')) return null
  const invalid = !SUBJECT_CODE.test(value.trim())
  const unchanged = saved !== null && value.trim() === saved

  const save = async () => {
    if (busy || invalid || unchanged) return
    setBusy(true)
    setError('')
    setDone(false)
    try {
      const data = await apiFetch(paths.subjectCode(customer.id), { method: 'PUT', body: { sian_subject_code: value.trim() } })
      setSaved(data?.sian_subject_code ?? value.trim())
      setValue(data?.sian_subject_code ?? value.trim())
      editing.current = false
      setDone(true)
      onChanged?.(data)
    } catch (err) {
      setError(sianErrorText(err, 'sian.subject.failed'))
    } finally {
      setBusy(false)
    }
  }

  const state = saved !== null
    ? (saved ? t('sian.subject.current', { code: saved }) : t('sian.subject.none'))
    : hasCode === true ? t('sian.subject.set') : hasCode === false ? t('sian.subject.none') : t('sian.subject.unknown')

  const content = (
    <>
      {!embedded && (
        <>
          <EuiTitle size="xxs"><h4>{t('sian.subject.title')}</h4></EuiTitle>
          <EuiSpacer size="xs" />
        </>
      )}
      <EuiText size="xs" color="subdued"><p data-test-subj="sian-subject-code-state">{state}</p></EuiText>
      <EuiFlexGroup gutterSize="s" alignItems="flexEnd" responsive={false}>
        <EuiFlexItem>
          <EuiFormRow fullWidth label={t('sian.subject.label')} helpText={t('sian.subject.help')} isInvalid={invalid}
            error={invalid ? t('sian.subject.invalid') : undefined}>
            <EuiFieldText fullWidth maxLength={20} value={value} isInvalid={invalid} onChange={(event) => { editing.current = true; setValue(event.target.value); setDone(false) }}
              data-test-subj="sian-subject-code-input" />
          </EuiFormRow>
        </EuiFlexItem>
        <EuiFlexItem grow={false}>
          <EuiFormRow hasEmptyLabelSpace>
            <EuiButton isLoading={busy} isDisabled={busy || invalid || unchanged || offline.disabled} onClick={save} data-test-subj="sian-subject-code-save">
              {t('sian.subject.save')}
            </EuiButton>
          </EuiFormRow>
        </EuiFlexItem>
      </EuiFlexGroup>
      {offline.reason && <EuiText size="xs" color="subdued"><p>{offline.reason}</p></EuiText>}
      {error && <EuiCallOut size="s" color="danger" iconType="error" title={error} data-test-subj="sian-subject-code-error" />}
      {done && <EuiCallOut size="s" color="success" iconType="check" title={t('sian.subject.saved')} data-test-subj="sian-subject-code-saved" />}
    </>
  )
  if (embedded) return <div data-test-subj="sian-subject-code">{content}</div>
  return (
    <>
      <EuiSpacer size="m" />
      <EuiPanel hasBorder paddingSize="m" data-test-subj="sian-subject-code">{content}</EuiPanel>
    </>
  )
}
