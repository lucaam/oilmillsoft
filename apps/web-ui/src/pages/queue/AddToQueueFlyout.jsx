import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiButton,
  EuiCallOut,
  EuiEmptyPrompt,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFlyout,
  EuiFlyoutBody,
  EuiFlyoutHeader,
  EuiForm,
  EuiFormRow,
  EuiPanel,
  EuiSpacer,
  EuiTab,
  EuiTabs,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import CustomerComboBox from '../../components/CustomerComboBox'
import { formatDateTime, formatKg } from '../../lib/format'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
// F2 slot: QueueProvenanceBadges { provenance } (here the suggestion's `group`): organic and
// DOP/IGP badges, or null.
import QueueProvenanceBadges from '../../features/provenance/QueueProvenanceBadges'
import { decimalText, isDecimalText, suggestionKey } from './queueModel'

// EUI gives the field and its layout a fixed 40 px height: 48 px on touch
const TOUCH_FIELD = { '.euiFormControlLayout, .euiFieldText': { height: 48 } }
// kilos as the API takes them: up to 8 digits and 2 decimals, more than zero
const KG_PATTERN = /^\d{1,8}(\.\d{1,2})?$/

// "Aggiungi partita" (`queue-add-flyout`, opened by `queue-add-open`): every suggestion of the
// server in FIFO order, each with its own "Accoda" (`queue-suggestion-enqueue`: the card itself
// is not a button any more), and the manual entry (`queue-quick-enqueue-*`). Full screen on a
// phone. Errors stay inside the flyout, next to what caused them.
export default function AddToQueueFlyout({
  suggestions,
  suggestionsError,
  loading = false,
  busyKey = null,
  suggestionErrors = {},
  manualBusy = false,
  manualError = null,
  onEnqueueSuggestion,
  onEnqueueManual,
  onRetry,
  onClose,
}) {
  const { t } = useTranslation()
  const { layout, touch } = useLayoutMode()
  const [tab, setTab] = useState('suggestions')
  const [customerId, setCustomerId] = useState('')
  const [kg, setKg] = useState('')
  const [formError, setFormError] = useState(null)
  const [kgError, setKgError] = useState(null)
  const target = touch ? TOUCH_TARGET : undefined

  const submitManual = async (event) => {
    event.preventDefault()
    if (manualBusy) return
    if (!customerId) {
      setFormError(t('queue.select_customer'))
      return
    }
    setFormError(null)
    // as CompleteDialog: an empty or unreadable quantity is never sent as 0 kg
    const value = decimalText(kg)
    if (value === '') {
      setKgError(t('queue.board.kg_required'))
      return
    }
    if (!isDecimalText(value) || !KG_PATTERN.test(value) || Number(value) <= 0) {
      setKgError(t('queue.board.kg_invalid'))
      return
    }
    setKgError(null)
    const done = await onEnqueueManual?.({ customerId: Number(customerId), kg: value })
    if (done) {
      setCustomerId('')
      setKg('')
    }
  }

  let suggestionsBody
  if (suggestionsError && suggestions.length === 0) {
    suggestionsBody = (
      <EuiCallOut color="danger" iconType="error" size="s" title={t('queue.board.suggestions_failed')} data-test-subj="queue-suggestions-error">
        <EuiButton size="s" onClick={onRetry} data-test-subj="queue-suggestions-retry" css={target}>{t('queue.board.retry')}</EuiButton>
      </EuiCallOut>
    )
  } else if (suggestions.length === 0) {
    suggestionsBody = (
      <EuiEmptyPrompt iconType="checkInCircleFilled" titleSize="xs" title={<h3>{t('queue.board.suggestions_empty')}</h3>} data-test-subj="queue-suggestions-empty" />
    )
  } else {
    suggestionsBody = (
      <EuiFlexGroup direction="column" gutterSize="s" responsive={false}>
        {suggestions.map((suggestion) => {
          const key = suggestionKey(suggestion)
          const name = suggestion.full_name || suggestion.masked || ''
          const error = suggestionErrors[key]
          return (
            <EuiFlexItem key={key} grow={false}>
              <EuiPanel hasBorder paddingSize="s" data-test-subj="queue-suggestion-card">
                <EuiFlexGroup gutterSize="s" alignItems="center" responsive={false} wrap>
                  <EuiFlexItem css={{ minWidth: 0 }}>
                    <EuiText size="s" css={{ overflowWrap: 'anywhere' }}>
                      <strong>{suggestion.customer_number}</strong>{name ? ` - ${name}` : ''}
                    </EuiText>
                    <EuiText size="xs" color="subdued">
                      {t('queue.board.suggestion_details', { count: suggestion.weighings_count ?? 0, kg: formatKg(suggestion.total_kg) })}
                    </EuiText>
                    <EuiFlexGroup gutterSize="xs" wrap responsive={false}>
                      {suggestion.due_date && (
                        <EuiFlexItem grow={false}>
                          <EuiBadge color={suggestion.is_overdue ? 'danger' : 'hollow'} data-test-subj="queue-suggestion-due">
                            {suggestion.is_overdue
                              ? t('queue.board.suggestion_overdue', { date: formatDateTime(suggestion.due_date, { dateStyle: 'short' }) })
                              : t('queue.board.suggestion_due', { date: formatDateTime(suggestion.due_date, { dateStyle: 'short' }) })}
                          </EuiBadge>
                        </EuiFlexItem>
                      )}
                      <QueueProvenanceBadges provenance={suggestion.group} />
                    </EuiFlexGroup>
                  </EuiFlexItem>
                  <EuiFlexItem grow={false}>
                    <EuiButton
                      fill
                      size={touch ? 'm' : 's'}
                      iconType="plusInCircle"
                      data-test-subj="queue-suggestion-enqueue"
                      isLoading={busyKey === key}
                      isDisabled={Boolean(busyKey)}
                      onClick={() => onEnqueueSuggestion?.(suggestion)}
                      css={target}
                    >
                      {t('queue.board.enqueue')}
                    </EuiButton>
                  </EuiFlexItem>
                </EuiFlexGroup>
                {error && (
                  <>
                    <EuiSpacer size="xs" />
                    <EuiCallOut size="s" color="danger" iconType="error" title={error} data-test-subj="queue-suggestion-error" />
                  </>
                )}
              </EuiPanel>
            </EuiFlexItem>
          )
        })}
      </EuiFlexGroup>
    )
  }

  return (
    <EuiFlyout
      onClose={onClose}
      size={layout === 'phone' ? '100%' : 'm'}
      ownFocus
      aria-labelledby="queue-add-title"
      data-test-subj="queue-add-flyout"
    >
      <EuiFlyoutHeader hasBorder>
        <EuiTitle size="s"><h2 id="queue-add-title">{t('queue.board.add_title')}</h2></EuiTitle>
        <EuiSpacer size="s" />
        <EuiTabs bottomBorder={false}>
          <EuiTab isSelected={tab === 'suggestions'} onClick={() => setTab('suggestions')} data-test-subj="queue-add-tab-suggestions" css={target}>
            {t('queue.board.tab_suggestions', { count: suggestions.length })}
          </EuiTab>
          <EuiTab isSelected={tab === 'manual'} onClick={() => setTab('manual')} data-test-subj="queue-add-tab-manual" css={target}>
            {t('queue.board.tab_manual')}
          </EuiTab>
        </EuiTabs>
      </EuiFlyoutHeader>
      <EuiFlyoutBody>
        {tab === 'suggestions' ? (
          <>
            <EuiText size="s" color="subdued"><p>{t('queue.board.suggestions_hint')}</p></EuiText>
            <EuiSpacer size="s" />
            {loading && suggestions.length === 0 ? <EuiText size="s" color="subdued">{t('queue.board.loading')}</EuiText> : suggestionsBody}
          </>
        ) : (
          <EuiForm component="form" onSubmit={submitManual} data-test-subj="queue-quick-enqueue-form">
            <EuiText size="s" color="subdued"><p>{t('queue.board.manual_hint')}</p></EuiText>
            <EuiSpacer size="s" />
            <EuiFormRow label={t('queue.customer')} fullWidth isInvalid={Boolean(formError)} error={formError}>
              <CustomerComboBox value={customerId} onChange={(value) => { setCustomerId(value); setFormError(null) }} data-test-subj="queue-quick-enqueue-customer" />
            </EuiFormRow>
            <EuiFormRow label={t('queue.kg_placeholder')} fullWidth css={touch ? TOUCH_FIELD : undefined} isInvalid={Boolean(kgError)} error={kgError}>
              {/* text, not number: a number field reads "12,5" as empty in some browsers */}
              <EuiFieldText
                fullWidth
                append="kg"
                inputMode="decimal"
                placeholder="0"
                value={kg}
                isInvalid={Boolean(kgError)}
                onChange={(event) => {
                  setKg(event.target.value)
                  setKgError(null)
                }}
                data-test-subj="queue-quick-enqueue-kg"
              />
            </EuiFormRow>
            {manualError && (
              <>
                <EuiCallOut size="s" color="danger" iconType="error" title={manualError} data-test-subj="queue-quick-enqueue-error" />
                <EuiSpacer size="s" />
              </>
            )}
            <EuiButton type="submit" fill iconType="plus" isLoading={manualBusy} isDisabled={manualBusy} data-test-subj="queue-quick-enqueue-submit" css={target}>
              {t('queue.insert')}
            </EuiButton>
          </EuiForm>
        )}
      </EuiFlyoutBody>
    </EuiFlyout>
  )
}
