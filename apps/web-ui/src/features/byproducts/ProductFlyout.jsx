import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFlyout,
  EuiFlyoutBody,
  EuiFlyoutFooter,
  EuiFlyoutHeader,
  EuiFormRow,
  EuiHorizontalRule,
  EuiSelect,
  EuiSpacer,
  EuiSwitch,
  EuiText,
  EuiTextArea,
  EuiTitle,
} from '@elastic/eui'
import { apiFetch } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly from '../../offline/OnlineOnly'
import { CLASSIFICATIONS, KINDS, PRODUCTS_PATH, REASON_MIN, errorText, parseWeight, productPath } from './byproductsApi'

// An article of the by-products (ADMINS: can(user, 'byproducts.classify'); docs/specs/
// amministrazione-sian-pacchetti.md §10.2-§10.5, domain opinion of wave F §3): code, name, kind,
// the weight of a bag (fixed, with the code, once the article has movements), active, and the
// classification (`byprod-classify`) with the note that points to the technical sheet or the
// opinion (`byprod-classify-note`, at least 10 characters). `kind` is only for solid by-products
// that are not waste: sansa and vegetation water have their SIAN codes and rules
// (`byprod-product-scope-note`). Until verified (art. 184-bis, Allegato X) the article shows
// `byprod-unverified-callout`.
// Props: { product|null, onClose, onSaved(product) }
const NOTE_MAX = 300

export default function ProductFlyout({ product = null, onClose, onSaved }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const inUse = Boolean(product?.in_use)
  const [code, setCode] = useState(product?.code ?? '')
  const [name, setName] = useState(product?.name ?? '')
  const [kind, setKind] = useState(product?.kind ?? 'nocciolino')
  const [weight, setWeight] = useState(product?.unit_weight_kg ?? '20')
  const [active, setActive] = useState(product?.is_active ?? true)
  const [classification, setClassification] = useState(product?.classification ?? 'unverified')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const classificationChanged = classification !== (product?.classification ?? 'unverified')
  const noteShort = classificationChanged && note.trim().length < REASON_MIN
  const weightValue = parseWeight(weight)
  const valid = code.trim() && name.trim() && weightValue && !noteShort

  const save = async () => {
    if (!valid) return
    const body = {}
    const put = (key, value, original) => { if (!product || value !== original) body[key] = value }
    put('code', code.trim().toUpperCase(), product?.code)
    put('name', name.trim(), product?.name)
    put('kind', kind, product?.kind)
    if (!product || weightValue !== parseWeight(product.unit_weight_kg)) body.unit_weight_kg = weightValue
    put('is_active', active, product?.is_active)
    if (classificationChanged) {
      body.classification = classification
      body.classification_note = note.trim()
    }
    if (product && !Object.keys(body).length) {
      onClose?.()
      return
    }
    setBusy(true)
    setError('')
    try {
      const saved = await apiFetch(product ? productPath(product.id) : PRODUCTS_PATH, { method: product ? 'PATCH' : 'POST', body })
      addToast({ title: t('byproducts.product.saved', { code: saved.code }), color: 'success' })
      onSaved?.(saved)
    } catch (err) {
      setError(errorText(err, 'byproducts.product.save_failed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <EuiFlyout onClose={onClose} size="s" ownFocus aria-labelledby="byprod-product-title" data-test-subj="byprod-product-flyout">
      <EuiFlyoutHeader hasBorder>
        <EuiTitle size="s">
          <h2 id="byprod-product-title">{product ? t('byproducts.product.edit_title', { code: product.code }) : t('byproducts.product.new_title')}</h2>
        </EuiTitle>
      </EuiFlyoutHeader>
      <EuiFlyoutBody>
        <EuiCallOut size="s" iconType="iInCircle" title={t('byproducts.product.scope_note')} data-test-subj="byprod-product-scope-note" />
        <EuiSpacer size="m" />
        <EuiFlexGroup gutterSize="m">
          <EuiFlexItem grow={1}>
            <EuiFormRow label={t('byproducts.product.code')} helpText={inUse ? t('byproducts.product.fixed_in_use') : undefined}>
              <EuiFieldText value={code} maxLength={32} disabled={inUse} onChange={(event) => setCode(event.target.value)} data-test-subj="byprod-product-code" />
            </EuiFormRow>
          </EuiFlexItem>
          <EuiFlexItem grow={2}>
            <EuiFormRow label={t('byproducts.product.name')}>
              <EuiFieldText value={name} maxLength={80} onChange={(event) => setName(event.target.value)} data-test-subj="byprod-product-name" />
            </EuiFormRow>
          </EuiFlexItem>
        </EuiFlexGroup>
        <EuiFlexGroup gutterSize="m">
          <EuiFlexItem>
            <EuiFormRow label={t('byproducts.product.kind')}>
              <EuiSelect options={KINDS.map((value) => ({ value, text: t(`byproducts.kinds.${value}`) }))} value={kind}
                onChange={(event) => setKind(event.target.value)} data-test-subj="byprod-product-kind" />
            </EuiFormRow>
          </EuiFlexItem>
          <EuiFlexItem>
            <EuiFormRow label={t('byproducts.product.unit_weight')} isInvalid={!weightValue} helpText={inUse ? t('byproducts.product.fixed_in_use') : undefined}>
              <EuiFieldText value={weight} inputMode="decimal" append="kg" disabled={inUse} isInvalid={!weightValue}
                onChange={(event) => setWeight(event.target.value)} data-test-subj="byprod-product-weight" />
            </EuiFormRow>
          </EuiFlexItem>
        </EuiFlexGroup>
        <EuiFormRow>
          <EuiSwitch label={t('byproducts.product.active')} checked={active} onChange={(event) => setActive(event.target.checked)} data-test-subj="byprod-product-active" />
        </EuiFormRow>

        <EuiHorizontalRule margin="m" />
        <EuiTitle size="xxs"><h3>{t('byproducts.product.classification')}</h3></EuiTitle>
        <EuiSpacer size="s" />
        {classification === 'unverified' && (
          <>
            <EuiCallOut color="warning" iconType="warning" size="s" title={t('byproducts.unverified_callout')} data-test-subj="byprod-unverified-callout" />
            <EuiSpacer size="s" />
          </>
        )}
        <EuiFormRow label={t('byproducts.product.classification')} helpText={t('byproducts.product.classification_help')}>
          <EuiSelect options={CLASSIFICATIONS.map((value) => ({ value, text: t(`byproducts.classifications.${value}`) }))} value={classification}
            onChange={(event) => setClassification(event.target.value)} data-test-subj="byprod-classify" />
        </EuiFormRow>
        {classificationChanged && (
          <EuiFormRow label={t('byproducts.product.classification_note')} isInvalid={noteShort}
            helpText={`${t('byproducts.reason_min', { min: REASON_MIN })} ${t('credits.no_personal_data')}`}>
            <EuiTextArea rows={3} maxLength={NOTE_MAX} value={note} isInvalid={noteShort} onChange={(event) => setNote(event.target.value)}
              data-test-subj="byprod-classify-note" />
          </EuiFormRow>
        )}
        {product?.classified_at && (
          <EuiText size="xs" color="subdued" data-test-subj="byprod-product-classified">
            <p>{t('byproducts.product.classified', { who: product.classified_by ?? '—', when: formatDateTime(product.classified_at) })}</p>
            {product.classification_note && <p>{product.classification_note}</p>}
          </EuiText>
        )}
        {error && <><EuiSpacer size="s" /><EuiCallOut color="danger" size="s" title={error} data-test-subj="byprod-product-error" /></>}
      </EuiFlyoutBody>
      <EuiFlyoutFooter>
        <EuiFlexGroup justifyContent="spaceBetween">
          <EuiFlexItem grow={false}>
            <EuiButtonEmpty onClick={onClose} data-test-subj="byprod-product-cancel">{t('byproducts.cancel')}</EuiButtonEmpty>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton fill isLoading={busy} isDisabled={!valid} onClick={save} data-test-subj="byprod-product-save">{t('byproducts.product.save')}</EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        </EuiFlexGroup>
      </EuiFlyoutFooter>
    </EuiFlyout>
  )
}
