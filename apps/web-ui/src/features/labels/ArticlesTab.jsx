import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Box, Button, FileInput, Group, NativeSelect, SimpleGrid, Stack, Switch, Text, TextInput, Title } from '@mantine/core'
import { IconPencil, IconPlus, IconUpload } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { onDataChanged } from '../../lib/api'
import { apiDecimal, formatEuro } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { DataTable, DecimalInput, ErrorAlert, FormDrawer, StatusBadge, notify } from '../../ui'
import { capacityText } from '../bottling/bottlingModel'
import { loadArticles, loadFormats, loadTemplates, saveArticle, uploadOrganicLogo } from './labelsApi'
import { CATEGORIES, CLAIMS, FBO_MODES, NUTRITION_BASES, NUTRITION_KEYS, eanValid, labelsErrorText, labelsWarningText } from './labelsModel'

const EMPTY = Object.freeze({
  code: '', name: '', category: 'evo', format_id: '', brand: '', ean: '', storage_text: '', fbo_mode: 'mill', claim_cold: false,
  claim_vintage: false, claim_acidity: false, organoleptic_terms: '', claim_organic: false, organic_control_code: '', claim_dop: false,
  nutrition_basis: '', nutrition: {}, nutrition_exempt_reason: '', template_id: '', is_active: true,
})
const DECIMAL = /^\d{1,5}([.,]\d{1,2})?$/

// One article: the product data, the food business operator, the optional statements (each one is
// refused at the print when the lot does not support it), the nutrition declaration per 100 ml
// with its basis or an exemption with its reason, the default template. The storage conditions
// are mandatory on the label; with the organic statement the EU logo's image is uploaded on a
// saved article.
function ArticleFlyout({ article, formats, templates, onClose, onSaved }) {
  const { t } = useTranslation()
  const editing = Boolean(article)
  const [form, setForm] = useState(() => (article ? {
    ...EMPTY, ...article, format_id: String(article.format?.id ?? ''), template_id: String(article.template?.id ?? ''),
    nutrition: { ...(article.nutrition || {}) },
  } : { ...EMPTY, format_id: String(formats[0]?.id ?? '') }))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [logoFile, setLogoFile] = useState(null)
  const [logo, setLogo] = useState(article?.organic_logo ?? null)
  const [logoError, setLogoError] = useState(null)
  const uploadLogo = async () => {
    if (busy || !logoFile || !editing) return
    setBusy(true)
    setLogoError(null)
    try {
      const saved = await uploadOrganicLogo(article.id, logoFile)
      setLogo(saved.organic_logo)
      setLogoFile(null)
      onSaved(saved)
    } catch (failure) {
      setLogoError(labelsErrorText(t, failure, 'labels.articles.logo_failed'))
    } finally {
      setBusy(false)
    }
  }
  const set = (key) => (value) => {
    setForm((previous) => ({ ...previous, [key]: value }))
    setError(null)
  }
  const text = (key) => (event) => set(key)(event.currentTarget.value)
  const nutritionOk = NUTRITION_KEYS.every((key) => !form.nutrition[key] || DECIMAL.test(String(form.nutrition[key]).trim()))
  const exemptOk = form.nutrition_basis !== 'exempt' || form.nutrition_exempt_reason.trim() !== ''
  const valid = form.code.trim() !== '' && form.name.trim() !== '' && form.format_id !== '' && eanValid(form.ean) && nutritionOk && exemptOk

  const submit = async (event) => {
    event?.preventDefault?.()
    if (busy || !valid) return
    setBusy(true)
    setError(null)
    const nutrition = Object.fromEntries(NUTRITION_KEYS.filter((key) => String(form.nutrition[key] ?? '').trim() !== '')
      .map((key) => [key, apiDecimal(form.nutrition[key])]))
    const body = {
      code: form.code.trim().toUpperCase(), name: form.name.trim(), category: form.category, format_id: Number(form.format_id),
      brand: form.brand.trim(), ean: form.ean.trim(), storage_text: form.storage_text.trim(), fbo_mode: form.fbo_mode,
      organoleptic_terms: form.organoleptic_terms.trim(), organic_control_code: form.organic_control_code.trim(),
      nutrition_basis: form.nutrition_basis, nutrition, nutrition_exempt_reason: form.nutrition_exempt_reason.trim(),
      template_id: form.template_id ? Number(form.template_id) : null, is_active: form.is_active,
      ...Object.fromEntries(CLAIMS.map((claim) => [claim, Boolean(form[claim])])),
    }
    try {
      onSaved(await saveArticle(editing ? article.id : null, body))
      onClose()
    } catch (failure) {
      setError(labelsErrorText(t, failure, 'labels.articles.failed'))
    } finally {
      setBusy(false)
    }
  }

  const footer = (
    <Group justify="flex-end" gap="sm">
      <Button variant="default" onClick={onClose} disabled={busy} data-test-subj="article-cancel">{t('labels.close')}</Button>
      <OnlineOnly>
        <Button variant="filled" onClick={submit} loading={busy} disabled={!valid} data-test-subj="article-save">{t('labels.save')}</Button>
      </OnlineOnly>
    </Group>
  )

  return (
    <FormDrawer
      title={editing ? t('labels.articles.edit_title', { code: article.code }) : t('labels.articles.new_title')}
      onClose={onClose}
      onSubmit={submit}
      busy={busy}
      footer={footer}
      data-test-subj="article-flyout"
    >
      <ErrorAlert error={error} data-test-subj="article-error" />
      <Stack gap="sm">
        <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="sm">
          <TextInput label={t('labels.articles.code')} maxLength={32} value={form.code} onChange={text('code')} disabled={busy} withAsterisk data-test-subj="article-code" />
          <TextInput label={t('labels.articles.name')} maxLength={120} value={form.name} onChange={text('name')} disabled={busy} withAsterisk data-test-subj="article-name" />
        </SimpleGrid>
        {/* the whole width: code, name and capacity of a format are cut in half of it */}
        <NativeSelect
          label={t('labels.articles.format')}
          value={form.format_id}
          onChange={text('format_id')}
          data={[
            ...(form.format_id ? [] : [{ value: '', label: '', disabled: true }]),
            ...formats.map((format) => ({ value: String(format.id), label: `${format.code} - ${format.name} (${capacityText(format.capacity_liters)})` })),
          ]}
          disabled={busy}
          withAsterisk
          data-test-subj="article-format"
        />
        <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="sm">
          <NativeSelect
            label={t('labels.articles.category')}
            value={form.category}
            onChange={text('category')}
            data={CATEGORIES.map((category) => ({ value: category, label: t(`labels.categories.${category}`) }))}
            disabled={busy}
            data-test-subj="article-category"
          />
          <TextInput label={t('labels.articles.brand')} maxLength={120} value={form.brand} onChange={text('brand')} disabled={busy} data-test-subj="article-brand" />
          <TextInput
            label={t('labels.articles.ean')}
            maxLength={14}
            inputMode="numeric"
            value={form.ean}
            onChange={text('ean')}
            error={!eanValid(form.ean) ? t('labels.articles.ean_invalid') : null}
            disabled={busy}
            data-test-subj="article-ean"
          />
        </SimpleGrid>
      </Stack>
      <TextInput
        label={t('labels.articles.storage_text')}
        description={t('labels.articles.storage_help')}
        maxLength={300}
        value={form.storage_text}
        onChange={text('storage_text')}
        error={form.storage_text.trim() === ''}
        disabled={busy}
        withAsterisk
        data-test-subj="article-storage_text"
      />
      <NativeSelect
        label={t('labels.articles.fbo_mode')}
        description={t('labels.articles.fbo_help')}
        value={form.fbo_mode}
        onChange={text('fbo_mode')}
        data={FBO_MODES.map((mode) => ({ value: mode, label: t(`labels.articles.fbo_${mode}`) }))}
        disabled={busy}
        data-test-subj="article-fbo_mode"
      />
      <NativeSelect
        label={t('labels.articles.template')}
        value={form.template_id}
        onChange={text('template_id')}
        data={[{ value: '', label: t('labels.articles.no_template') },
          ...templates.filter((template) => template.is_active).map((template) => ({ value: String(template.id), label: `${template.code} v${template.version} - ${template.name}` }))]}
        disabled={busy}
        data-test-subj="article-template"
      />
      <Stack gap="xs">
        <Title order={4}>{t('labels.articles.claims')}</Title>
        <Text size="xs" c="dimmed">{t('labels.articles.claims_help')}</Text>
        {CLAIMS.map((claim) => (
          <Switch
            key={claim}
            label={t(`labels.articles.${claim}`)}
            checked={Boolean(form[claim])}
            onChange={(event) => set(claim)(event.currentTarget.checked)}
            disabled={busy}
            data-test-subj={`article-${claim}`}
          />
        ))}
        {form.claim_organic && (
          <TextInput
            label={t('labels.articles.organic_control_code')}
            maxLength={40}
            value={form.organic_control_code}
            onChange={text('organic_control_code')}
            disabled={busy}
            data-test-subj="article-organic_control_code"
          />
        )}
        {form.claim_organic && (
          <Stack gap={4}>
            <Text size="sm" fw={500}>{t('labels.articles.organic_logo')}</Text>
            <Text size="xs" data-test-subj="article-organic_logo-current">
              {logo ? t('labels.articles.organic_logo_present', { kb: Math.max(1, Math.round((logo.size_bytes || 0) / 1024)) }) : t('labels.articles.organic_logo_missing')}
            </Text>
            {editing && (
              <Group gap="xs" align="flex-end" wrap="wrap">
                <FileInput
                  flex={1}
                  miw={200}
                  aria-label={t('labels.articles.organic_logo')}
                  accept="image/png,image/jpeg"
                  placeholder={t('labels.articles.organic_logo_pick')}
                  value={logoFile}
                  onChange={setLogoFile}
                  clearable
                  disabled={busy}
                  fileInputProps={{ 'data-test-subj': 'article-organic_logo' }}
                />
                <OnlineOnly>
                  <Button variant="default" leftSection={<IconUpload size={16} />} onClick={uploadLogo} disabled={!logoFile || busy} loading={busy}
                    data-test-subj="article-organic_logo-upload">{t('labels.articles.organic_logo_upload')}</Button>
                </OnlineOnly>
              </Group>
            )}
            <Text size="xs" c="dimmed">{editing ? t('labels.articles.organic_logo_help') : t('labels.articles.organic_logo_save_first')}</Text>
            <ErrorAlert error={logoError} data-test-subj="article-organic_logo-error" />
          </Stack>
        )}
        <TextInput
          label={t('labels.articles.organoleptic_terms')}
          description={t('labels.articles.organoleptic_help')}
          maxLength={300}
          value={form.organoleptic_terms}
          onChange={text('organoleptic_terms')}
          disabled={busy}
          data-test-subj="article-organoleptic_terms"
        />
      </Stack>
      <Stack gap="xs">
        <Title order={4}>{t('labels.articles.nutrition')}</Title>
        <NativeSelect
          label={t('labels.articles.nutrition_basis')}
          description={t('labels.articles.nutrition_help')}
          value={form.nutrition_basis}
          onChange={text('nutrition_basis')}
          data={NUTRITION_BASES.map((basis) => ({ value: basis, label: t(`labels.articles.basis_${basis || 'none'}`) }))}
          disabled={busy}
          data-test-subj="article-nutrition_basis"
        />
        {form.nutrition_basis === 'exempt' && (
          <TextInput
            label={t('labels.articles.nutrition_exempt_reason')}
            maxLength={300}
            value={form.nutrition_exempt_reason}
            onChange={text('nutrition_exempt_reason')}
            error={!exemptOk ? t('labels.articles.exempt_required') : null}
            disabled={busy}
            withAsterisk
            data-test-subj="article-nutrition_exempt_reason"
          />
        )}
        {['analysis', 'calculation', 'generally_accepted'].includes(form.nutrition_basis) && (
          <SimpleGrid cols={{ base: 2, xs: 4 }} spacing="sm">
            {NUTRITION_KEYS.map((key) => (
              <DecimalInput
                key={key}
                label={t(`labels.nutrition.${key}`)}
                value={form.nutrition[key] ?? ''}
                onChange={(value) => set('nutrition')({ ...form.nutrition, [key]: value })}
                error={Boolean(form.nutrition[key]) && !DECIMAL.test(String(form.nutrition[key]).trim())}
                disabled={busy}
                data-test-subj={`article-nutrition-${key}`}
              />
            ))}
          </SimpleGrid>
        )}
      </Stack>
      <Switch
        label={t('labels.articles.active')}
        checked={Boolean(form.is_active)}
        onChange={(event) => set('is_active')(event.currentTarget.checked)}
        disabled={busy}
        data-test-subj="article-active"
      />
    </FormDrawer>
  )
}

// The articles of packaged oil with their format, the warnings of their label and their prices
// of the lists in force (kind finished_product, set in the price list); new and edited with
// can(user, 'labels.write').
export default function ArticlesTab({ user }) {
  const { t } = useTranslation()
  const editable = can(user, 'labels.write')
  const [articles, setArticles] = useState([])
  const [formats, setFormats] = useState([])
  const [templates, setTemplates] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [editing, setEditing] = useState(null)
  const controller = useRef(null)

  const load = useCallback(async () => {
    controller.current?.abort()
    const request = new AbortController()
    controller.current = request
    setLoading(true)
    try {
      const [list, formatList, templateList] = await Promise.all([loadArticles({ signal: request.signal }), loadFormats({ signal: request.signal }),
        loadTemplates({ signal: request.signal })])
      setArticles(list)
      setFormats(formatList)
      setTemplates(templateList)
      setError(null)
    } catch (failure) {
      if (failure?.name === 'AbortError' || request.signal.aborted) return
      setError(labelsErrorText(t, failure, 'labels.articles.load_failed'))
    } finally {
      if (!request.signal.aborted) setLoading(false)
    }
  }, [t])

  useEffect(() => {
    load()
    const stop = onDataChanged(['labels.', 'bottling.'], () => load())
    return () => {
      stop()
      controller.current?.abort()
    }
  }, [load])

  const columns = [
    { field: 'code', name: t('labels.articles.code') },
    { field: 'name', name: t('labels.articles.name') },
    { field: 'category', name: t('labels.articles.category'), render: (category) => t(`labels.categories.${category}`, { defaultValue: category }) },
    { field: 'format', name: t('labels.articles.format'), sortable: false, render: (format) => (format ? `${format.code} (${capacityText(format.capacity_liters)})` : '—') },
    {
      field: 'prices', name: t('labels.articles.price'), sortable: false, align: 'right',
      render: (prices) => (prices?.length ? formatEuro(prices[0].price_non_member) : <Text size="xs" c="dimmed">{t('labels.articles.no_price')}</Text>),
    },
    {
      field: 'warnings', name: t('labels.articles.warnings'), sortable: false,
      render: (warnings, article) => (
        <Group gap={4} wrap="wrap" data-test-subj={`article-warnings-${article.code}`}>
          {(warnings || []).map((warning) => (
            <StatusBadge key={warning.code} tone="warning" title={labelsWarningText(t, warning)}>{labelsWarningText(t, warning)}</StatusBadge>
          ))}
        </Group>
      ),
    },
    { field: 'is_active', name: t('labels.articles.active'), render: (active) => (active ? t('labels.yes') : t('labels.no')) },
  ]

  const actions = editable ? [{
    name: t('labels.edit'),
    isPrimary: true,
    render: (article) => (
      <OnlineOnly showReason={false}>
        <Button variant="subtle" size="xs" leftSection={<IconPencil size={14} />} onClick={() => setEditing(article)} data-test-subj="article-edit">{t('labels.edit')}</Button>
      </OnlineOnly>
    ),
  }] : undefined

  return (
    <Stack gap="md">
      <Group justify="flex-end">
        {editable && (
          <OnlineOnly>
            <Button variant="filled" leftSection={<IconPlus size={16} />} onClick={() => setEditing('new')} disabled={formats.length === 0} data-test-subj="article-new">{t('labels.articles.new')}</Button>
          </OnlineOnly>
        )}
      </Group>
      <Box data-test-subj="article-table">
        <DataTable
          tableId="labels-articles"
          loading={loading && articles.length === 0}
          error={error && articles.length === 0 ? error : undefined}
          onRetry={load}
          items={articles}
          columns={columns}
          actions={actions}
          rowHeader="name"
          caption={t('labels.articles.caption')}
          searchProps={{ placeholder: t('labels.articles.search') }}
          initialSort={{ field: 'code', direction: 'asc' }}
          noItemsMessage={t('labels.articles.empty')}
          rowProps={(article) => ({ 'data-test-subj': `article-row-${article.code}` })}
        />
      </Box>
      {editing && (
        <ArticleFlyout article={editing === 'new' ? null : editing} formats={formats} templates={templates} onClose={() => setEditing(null)}
          onSaved={(saved) => {
            notify.success(t('labels.articles.saved', { code: saved?.code ?? '' }))
            load()
          }} />
      )}
    </Stack>
  )
}
