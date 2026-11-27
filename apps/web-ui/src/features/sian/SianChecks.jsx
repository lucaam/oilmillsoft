import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiButtonEmpty,
  EuiFlexGroup,
  EuiFlexItem,
  EuiHealth,
  EuiListGroup,
  EuiPanel,
  EuiSpacer,
  EuiText,
  EuiToolTip,
} from '@elastic/eui'
import { formatDateTime, formatNumber } from '../../lib/format'
import { HEALTH_COLORS, failedChecks, kgText, litersText } from './sianApi'

// The checks of a SIAN line (docs/specs/amministrazione-sian-pacchetti.md §9.3 "Controlli";
// domain opinion of wave F §2 "Controlli prima della conferma"): a block keeps the line from the
// confirmation, a warning is confirmed only once acknowledged. Each check has its label and what
// it verifies (`sian.checks.<code>`, `sian.check_help.<code>`), the details the backend gives (ids,
// kg, dates only) and, where there is one, the action that fixes it.

// The details of a failed check, as a sentence (or '' when there is nothing to add).
export function checkDetail(t, result) {
  const category = (code) => t(`sian.categories.${code}`, { defaultValue: code ?? '—' })
  switch (result?.code) {
    case 'stock_non_negative':
      return result.available_kg != null ? t('sian.check_details.stock', { available: kgText(result.available_kg), required: kgText(result.required_kg) }) : ''
    // WH-P: the mill's olives in the register (B3, B0, A9-A13, A15 after their A1/A2/A3/AP)
    case 'olive_stock_non_negative':
      return result.available_kg != null
        ? t('sian.check_details.olive_stock', { available: kgText(result.available_kg), required: kgText(result.required_kg), day: result.day ?? '—' })
        : ''
    case 'deadline':
      return result.days_late ? t('sian.check_details.deadline', { count: result.days_late, date: result.due_date }) : ''
    case 'code_valid':
      if (result.needs_code) return result.suggested_code ? t('sian.check_details.suggested_code', { code: result.suggested_code }) : t('sian.check_details.needs_code')
      // guida v6 §11.2 pp. 104-105: a code the DOP/IGP oil cannot use
      if (result.dop_forbidden) return t('sian.check_details.dop_forbidden', { code: result.operation_code ?? '' })
      return result.operation_code ? t('sian.check_details.code_validity', { code: result.operation_code, from: result.valid_from, to: result.valid_to || '—' }) : ''
    case 'tank_code':
      return (result.missing || []).map((item) => t(`sian.check_details.tank_missing.${item}`, { defaultValue: item })).join(' · ')
    case 'subject_code':
      return result.has_cuaa === false ? t('sian.check_details.no_cuaa') : ''
    case 'density_range':
      return result.density ? t('sian.check_details.density', { density: formatNumber(result.density, { minimumFractionDigits: 4, maximumFractionDigits: 4 }) }) : ''
    case 'tl_t9_balance':
      return result.tl_liters != null ? t('sian.check_details.tl_t9', { tl: litersText(result.tl_liters), t9: litersText(result.t9_liters) }) : ''
    case 'older_drafts_pending':
    case 'chronological_order':
      return result.count ? t('sian.check_details.count', { count: result.count }) : ''
    case 'category_consistent':
      return [
        ...(result.problems || []).map((problem) => t(`sian.check_details.category.${problem}`, { defaultValue: problem })),
        // the start and the end of a change of category (T10/O0 from "in attesa", T11/O1)
        result.category_end ? t('sian.check_details.category_change', { from: category(result.category), to: category(result.category_end) }) : '',
        result.expected?.length ? t('sian.check_details.category_expected', { categories: result.expected.map(category).join(', ') }) : '',
      ].filter(Boolean).join(' · ')
    case 'origin_required': {
      if (!result.problem) return ''
      const problem = t(`sian.check_details.origin.${result.problem}`, { defaultValue: result.problem })
      const code = result.at_end ? result.origin_code_end : result.origin_code
      return [
        result.at_end ? t('sian.check_details.origin_at_end', { problem }) : problem,
        code ? t('sian.check_details.origin_code', { code }) : '',
      ].filter(Boolean).join(' · ')
    }
    case 'dop_fields_required':
      return (result.missing || []).length > 0
        ? t('sian.check_details.dop_missing', { fields: result.missing.map((name) => t(`sian.fields.dop.${name}`, { defaultValue: name })).join(', ') })
        : ''
    case 'original_registered':
      return result.original_id
        ? t('sian.check_details.original', { id: result.original_id, status: t(`sian.statuses.${result.original_status}`, { defaultValue: result.original_status ?? '—' }) })
        : t('sian.check_details.original_missing')
    case 'campaign_from_date':
      return result.expected ? t('sian.check_details.campaign', { campaign: result.campaign, expected: result.expected }) : ''
    case 'operation_in_future':
      return result.operation_date ? t('sian.check_details.operation_in_future', { date: formatDateTime(result.operation_date, { dateStyle: 'short' }) }) : ''
    case 'document_required':
      // M7: the molenda's T6 with the placeholder of the purchase invoice in its notes
      if (result.invoice_reference_missing) return t('sian.check_details.invoice_reference_missing')
      return result.document_type === 'see_notes' ? t('sian.check_details.see_notes') : ''
    case 'fascicolo':
      return result.threshold_missing ? t('sian.check_details.fascicolo_threshold') : ''
    default:
      return ''
  }
}

export const checkLabel = (t, code) => t(`sian.checks.${code}`, { defaultValue: code })

// The state of the checks of a line in a table cell: an EuiHealth with the failed checks in its
// tooltip (`sian-checks-<id>`, `data-state` block | warn | ok | unchecked).
export function ChecksHealth({ line }) {
  const { t } = useTranslation()
  const summary = line?.checks_summary ?? { state: 'unchecked', blocks: 0, warnings: 0 }
  const failed = failedChecks(line?.check_results)
  const text = summary.state === 'block'
    ? t('sian.checks_state.block', { count: summary.blocks })
    : summary.state === 'warn' ? t('sian.checks_state.warn', { count: summary.warnings }) : t(`sian.checks_state.${summary.state}`)
  const health = <EuiHealth color={HEALTH_COLORS[summary.state] ?? 'subdued'} data-state={summary.state} data-test-subj={`sian-checks-${line.id}`}>{text}</EuiHealth>
  if (failed.length === 0) return health
  return (
    <EuiToolTip
      position="left"
      content={(
        <ul>
          {failed.map((result) => <li key={result.code}>{checkLabel(t, result.code)}</li>)}
        </ul>
      )}
    >
      <span tabIndex={0}>{health}</span>
    </EuiToolTip>
  )
}

// The checks of a line in its flyout (`sian-op-checks`, one `sian-op-check-<code>` each): the
// failed ones first with what they verify, the backend's message and details, the action that
// fixes them (`onAction(name, result)`: 'subject_code', 'suggested_code', 'tank'); the passed
// ones in a short list. `canFix` says which actions the user may take.
export function ChecksList({ results, onAction, canFix = {} }) {
  const { t, i18n } = useTranslation()
  const failed = failedChecks(results)
  const passed = (results || []).filter((result) => result?.passed)
  if (!results || results.length === 0) {
    return <EuiText size="s" color="subdued" data-test-subj="sian-op-checks-none"><p>{t('sian.flyout.checks_none')}</p></EuiText>
  }
  return (
    <div data-test-subj="sian-op-checks">
      {failed.map((result) => {
        const detail = checkDetail(t, result)
        // the backend's message is Italian: an Italian user reads it, anyone else the translation
        const message = i18n.language?.startsWith('it') && result.message ? result.message : ''
        return (
          <EuiPanel key={result.code} paddingSize="s" hasBorder color={result.severity === 'block' ? 'danger' : 'warning'}
            data-test-subj={`sian-op-check-${result.code}`} data-severity={result.severity}>
            <EuiFlexGroup gutterSize="s" alignItems="center" responsive={false} wrap>
              <EuiFlexItem grow={false}>
                <EuiBadge color={result.severity === 'block' ? 'danger' : 'warning'}>{t(`sian.severity.${result.severity}`)}</EuiBadge>
              </EuiFlexItem>
              <EuiFlexItem><strong>{checkLabel(t, result.code)}</strong></EuiFlexItem>
            </EuiFlexGroup>
            <EuiText size="xs">
              <p>{t(`sian.check_help.${result.code}`, { defaultValue: '' })}</p>
              {message && <p>{message}</p>}
              {detail && <p data-test-subj={`sian-op-check-${result.code}-detail`}>{detail}</p>}
            </EuiText>
            {result.code === 'subject_code' && canFix.subjectCode && (
              <EuiButtonEmpty size="xs" iconType="pencil" onClick={() => onAction?.('subject_code', result)} data-test-subj="sian-set-subject-code">
                {t('sian.actions.set_subject_code')}
              </EuiButtonEmpty>
            )}
            {result.code === 'code_valid' && result.suggested_code && canFix.code && (
              <EuiButtonEmpty size="xs" iconType="check" onClick={() => onAction?.('suggested_code', result)} data-test-subj="sian-use-suggested-code">
                {t('sian.actions.use_suggested_code', { code: result.suggested_code })}
              </EuiButtonEmpty>
            )}
            {result.code === 'tank_code' && (
              <EuiButtonEmpty size="xs" iconType="flask" onClick={() => onAction?.('tank', result)} data-test-subj="sian-open-tanks">{t('sian.actions.open_tanks')}</EuiButtonEmpty>
            )}
          </EuiPanel>
        )
      }).reduce((list, item, index) => (index === 0 ? [item] : [...list, <EuiSpacer key={`space-${index}`} size="xs" />, item]), [])}
      {passed.length > 0 && (
        <>
          <EuiSpacer size="s" />
          <EuiText size="xs" color="subdued"><p>{t('sian.flyout.checks_passed', { count: passed.length })}</p></EuiText>
          <EuiListGroup flush gutterSize="none" size="xs" data-test-subj="sian-op-checks-passed"
            listItems={passed.map((result) => ({ label: checkLabel(t, result.code), iconType: 'check', size: 'xs' }))} />
        </>
      )}
    </div>
  )
}
