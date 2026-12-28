import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Checkbox, Divider, Group, NativeSelect, Stack, Text, TextInput, Textarea, Title } from '@mantine/core'
import { apiFetch } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import { DecimalInput, Notice, notify } from '../../ui'
import { CLASSIFICATIONS, KINDS, PRODUCTS_PATH, REASON_MIN, errorText, parseWeight, productPath } from './byproductsApi'
import FormPanel from './FormPanel'

// An article of the by-products (ADMINS: can(user, 'byproducts.classify')): code, name, kind, the
// weight of a bag (fixed, with the code, once the article has movements), active, and the
// classification with a note that points to the technical sheet or the opinion.
const NOTE_MAX = 300

export default function ProductFlyout({ product = null, onClose, onSaved }) {
  const { t } = useTranslation()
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
    if (!valid || busy) return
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
      notify.success(t('byproducts.product.saved', { code: saved.code }))
      onSaved?.(saved)
    } catch (err) {
      setError(errorText(err, 'byproducts.product.save_failed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <FormPanel
      title={product ? t('byproducts.product.edit_title', { code: product.code }) : t('byproducts.product.new_title')}
      testSubj="byprod-product"
      panelTestSubj="byprod-product-flyout"
      busy={busy}
      disabled={!valid}
      error={error}
      saveLabel={t('byproducts.product.save')}
      onSave={save}
      onClose={onClose}
    >
      <Stack gap="sm">
        <Notice tone="info" title={t('byproducts.product.scope_note')} data-test-subj="byprod-product-scope-note" />
        <Group grow align="flex-start" gap="sm">
          <TextInput label={t('byproducts.product.code')} required maxLength={32} disabled={inUse} value={code}
            description={inUse ? t('byproducts.product.fixed_in_use') : undefined} onChange={(event) => setCode(event.currentTarget.value)}
            data-test-subj="byprod-product-code" />
          <TextInput label={t('byproducts.product.name')} required maxLength={80} value={name} onChange={(event) => setName(event.currentTarget.value)}
            data-test-subj="byprod-product-name" />
        </Group>
        <Group grow align="flex-start" gap="sm">
          <NativeSelect label={t('byproducts.product.kind')} value={kind} onChange={(event) => setKind(event.currentTarget.value)}
            data={KINDS.map((value) => ({ value, label: t(`byproducts.kinds.${value}`) }))} data-test-subj="byprod-product-kind" />
          <DecimalInput label={t('byproducts.product.unit_weight')} required unit="kg" disabled={inUse} value={weight} error={!weightValue}
            description={inUse ? t('byproducts.product.fixed_in_use') : undefined} onChange={setWeight} data-test-subj="byprod-product-weight" />
        </Group>
        <Checkbox label={t('byproducts.product.active')} checked={active} onChange={(event) => setActive(event.currentTarget.checked)} data-test-subj="byprod-product-active" />
        <Divider />
        <Title order={4}>{t('byproducts.product.classification')}</Title>
        {classification === 'unverified' && <Notice title={t('byproducts.unverified_callout')} data-test-subj="byprod-unverified-callout" />}
        <NativeSelect label={t('byproducts.product.classification')} description={t('byproducts.product.classification_help')} value={classification}
          onChange={(event) => setClassification(event.currentTarget.value)}
          data={CLASSIFICATIONS.map((value) => ({ value, label: t(`byproducts.classifications.${value}`) }))} data-test-subj="byprod-classify" />
        {classificationChanged && (
          <Textarea label={t('byproducts.product.classification_note')} required autosize minRows={3} maxLength={NOTE_MAX} value={note} error={noteShort}
            description={`${t('byproducts.reason_min', { min: REASON_MIN })} ${t('credits.no_personal_data')}`}
            onChange={(event) => setNote(event.currentTarget.value)} data-test-subj="byprod-classify-note" />
        )}
        {product?.classified_at && (
          <Stack gap={2} data-test-subj="byprod-product-classified">
            <Text size="xs" c="dimmed">{t('byproducts.product.classified', { who: product.classified_by ?? '—', when: formatDateTime(product.classified_at) })}</Text>
            {product.classification_note && <Text size="xs" c="dimmed">{product.classification_note}</Text>}
          </Stack>
        )}
      </Stack>
    </FormPanel>
  )
}
