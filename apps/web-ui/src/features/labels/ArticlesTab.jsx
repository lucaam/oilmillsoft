import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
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
  EuiSelect,
  EuiSpacer,
  EuiSwitch,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import DataTable from '../../components/DataTable'
import { can } from '../../capabilities'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { onDataChanged } from '../../lib/api'
import { formatEuro } from '../../lib/format'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly from '../../offline/OnlineOnly'
import { capacityText } from '../bottling/bottlingModel'
import { loadArticles, loadFormats, loadTemplates, saveArticle, uploadOrganicLogo } from './labelsApi'
import { CATEGORIES, CLAIMS, FBO_MODES, NUTRITION_BASES, NUTRITION_KEYS, eanValid, labelsErrorText, labelsWarningText } from './labelsModel'

const EMPTY = Object.freeze({
  code: '', name: '', category: 'evo', format_id: '', brand: '', ean: '', storage_text: '', fbo_mode: 'mill', claim_cold: false,
  claim_vintage: false, claim_acidity: false, organoleptic_terms: '', claim_organic: false, organic_control_code: '', claim_dop: false,
  nutrition_basis: '', nutrition: {}, nutrition_exempt_reason: '', template_id: '', is_active: true,
})
const DECIMAL = /^\d{1,5}([.,]\d{1,2})?$/

// One article (`article-flyout`, fields `article-<field>`, `article-save`): the product data, the
// food business operator, the optional statements (each one is refused at the print when the lot
// does not support it), the nutrition declaration per 100 ml with its basis or an exemption with
// its reason, the default template. The storage conditions are mandatory on the label (Reg. UE
// 2022/2104 art. 5, 7: domain fix A-3); with the organic statement the EU logo's image is uploaded on a
// saved article (`article-organic_logo`, `article-organic_logo-upload`, A-4: Reg. UE 2018/848 art. 32).
function ArticleFlyout({ article, formats, templates, onClose, onSaved }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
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
  const nutritionOk = NUTRITION_KEYS.every((key) => !form.nutrition[key] || DECIMAL.test(String(form.nutrition[key]).trim()))
  const exemptOk = form.nutrition_basis !== 'exempt' || form.nutrition_exempt_reason.trim() !== ''
  const valid = form.code.trim() !== '' && form.name.trim() !== '' && form.format_id !== '' && eanValid(form.ean) && nutritionOk && exemptOk

  const submit = async (event) => {
    event?.preventDefault?.()
    if (busy || !valid) return
    setBusy(true)
    setError(null)
    const nutrition = Object.fromEntries(NUTRITION_KEYS.filter((key) => String(form.nutrition[key] ?? '').trim() !== '')
      .map((key) => [key, String(form.nutrition[key]).trim().replace(',', '.')]))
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

  return (
    <EuiFlyout onClose={onClose} size="m" ownFocus aria-labelledby="article-flyout-title" data-test-subj="article-flyout">
      <EuiFlyoutHeader hasBorder>
        <EuiTitle size="m"><h2 id="article-flyout-title">{editing ? t('labels.articles.edit_title', { code: article.code }) : t('labels.articles.new_title')}</h2></EuiTitle>
      </EuiFlyoutHeader>
      <EuiFlyoutBody>
        <EuiForm component="form" id="article-form" onSubmit={submit} noValidate>
          <EuiFlexGroup gutterSize="m" wrap>
            <EuiFlexItem>
              <EuiFormRow label={t('labels.articles.code')}>
                <EuiFieldText maxLength={32} value={form.code} onChange={(event) => set('code')(event.target.value)} disabled={busy} data-test-subj="article-code" />
              </EuiFormRow>
            </EuiFlexItem>
            <EuiFlexItem>
              <EuiFormRow label={t('labels.articles.name')}>
                <EuiFieldText maxLength={120} value={form.name} onChange={(event) => set('name')(event.target.value)} disabled={busy} data-test-subj="article-name" />
              </EuiFormRow>
            </EuiFlexItem>
          </EuiFlexGroup>
          <EuiFlexGroup gutterSize="m" wrap>
            <EuiFlexItem>
              <EuiFormRow label={t('labels.articles.category')}>
                <EuiSelect value={form.category} onChange={(event) => set('category')(event.target.value)} disabled={busy}
                  options={CATEGORIES.map((category) => ({ value: category, text: t(`labels.categories.${category}`) }))} data-test-subj="article-category" />
              </EuiFormRow>
            </EuiFlexItem>
            <EuiFlexItem>
              <EuiFormRow label={t('labels.articles.format')}>
                <EuiSelect value={form.format_id} onChange={(event) => set('format_id')(event.target.value)} disabled={busy} hasNoInitialSelection={!form.format_id}
                  options={formats.map((format) => ({ value: String(format.id), text: `${format.code} - ${format.name} (${capacityText(format.capacity_liters)})` }))}
                  data-test-subj="article-format" />
              </EuiFormRow>
            </EuiFlexItem>
          </EuiFlexGroup>
          <EuiFlexGroup gutterSize="m" wrap>
            <EuiFlexItem>
              <EuiFormRow label={t('labels.articles.brand')}>
                <EuiFieldText maxLength={120} value={form.brand} onChange={(event) => set('brand')(event.target.value)} disabled={busy} data-test-subj="article-brand" />
              </EuiFormRow>
            </EuiFlexItem>
            <EuiFlexItem>
              <EuiFormRow label={t('labels.articles.ean')} isInvalid={!eanValid(form.ean)} error={!eanValid(form.ean) ? t('labels.articles.ean_invalid') : undefined}>
                <EuiFieldText maxLength={14} inputMode="numeric" value={form.ean} onChange={(event) => set('ean')(event.target.value)} disabled={busy} data-test-subj="article-ean" />
              </EuiFormRow>
            </EuiFlexItem>
          </EuiFlexGroup>
          <EuiFormRow label={t('labels.articles.storage_text')} fullWidth helpText={t('labels.articles.storage_help')}
            isInvalid={form.storage_text.trim() === ''}>
            <EuiFieldText fullWidth maxLength={300} value={form.storage_text} onChange={(event) => set('storage_text')(event.target.value)} disabled={busy}
              data-test-subj="article-storage_text" />
          </EuiFormRow>
          <EuiFormRow label={t('labels.articles.fbo_mode')} helpText={t('labels.articles.fbo_help')} fullWidth>
            <EuiSelect fullWidth value={form.fbo_mode} onChange={(event) => set('fbo_mode')(event.target.value)} disabled={busy}
              options={FBO_MODES.map((mode) => ({ value: mode, text: t(`labels.articles.fbo_${mode}`) }))} data-test-subj="article-fbo_mode" />
          </EuiFormRow>
          <EuiFormRow label={t('labels.articles.template')} fullWidth>
            <EuiSelect fullWidth value={form.template_id} onChange={(event) => set('template_id')(event.target.value)} disabled={busy}
              options={[{ value: '', text: t('labels.articles.no_template') },
                ...templates.filter((template) => template.is_active).map((template) => ({ value: String(template.id), text: `${template.code} v${template.version} - ${template.name}` }))]}
              data-test-subj="article-template" />
          </EuiFormRow>
          <EuiSpacer size="m" />
          <EuiTitle size="xxs"><h3>{t('labels.articles.claims')}</h3></EuiTitle>
          <EuiText size="xs" color="subdued"><p>{t('labels.articles.claims_help')}</p></EuiText>
          <EuiSpacer size="s" />
          {CLAIMS.map((claim) => (
            <EuiFormRow key={claim} fullWidth display="rowCompressed">
              <EuiSwitch label={t(`labels.articles.${claim}`)} checked={Boolean(form[claim])} onChange={(event) => set(claim)(event.target.checked)} disabled={busy}
                data-test-subj={`article-${claim}`} />
            </EuiFormRow>
          ))}
          {form.claim_organic && (
            <EuiFormRow label={t('labels.articles.organic_control_code')} fullWidth>
              <EuiFieldText fullWidth maxLength={40} value={form.organic_control_code} onChange={(event) => set('organic_control_code')(event.target.value)}
                disabled={busy} data-test-subj="article-organic_control_code" />
            </EuiFormRow>
          )}
          {form.claim_organic && (
            <EuiFormRow label={t('labels.articles.organic_logo')} fullWidth
              helpText={editing ? t('labels.articles.organic_logo_help') : t('labels.articles.organic_logo_save_first')}>
              <>
                <EuiText size="xs" data-test-subj="article-organic_logo-current">
                  <p>{logo ? t('labels.articles.organic_logo_present', { kb: Math.max(1, Math.round((logo.size_bytes || 0) / 1024)) }) : t('labels.articles.organic_logo_missing')}</p>
                </EuiText>
                {editing && (
                  <EuiFlexGroup gutterSize="s" alignItems="center" responsive={false} wrap>
                    <EuiFlexItem>
                      <EuiFilePicker accept="image/png,image/jpeg" display="default" compressed initialPromptText={t('labels.articles.organic_logo_pick')}
                        onChange={(files) => setLogoFile(files?.[0] ?? null)} disabled={busy} data-test-subj="article-organic_logo" />
                    </EuiFlexItem>
                    <EuiFlexItem grow={false}>
                      <OnlineOnly>
                        <EuiButton size="s" onClick={uploadLogo} isDisabled={!logoFile || busy} isLoading={busy} css={target}
                          data-test-subj="article-organic_logo-upload">{t('labels.articles.organic_logo_upload')}</EuiButton>
                      </OnlineOnly>
                    </EuiFlexItem>
                  </EuiFlexGroup>
                )}
                {logoError && <EuiCallOut size="s" color="danger" iconType="error" title={logoError} data-test-subj="article-organic_logo-error" />}
              </>
            </EuiFormRow>
          )}
          <EuiFormRow label={t('labels.articles.organoleptic_terms')} helpText={t('labels.articles.organoleptic_help')} fullWidth>
            <EuiFieldText fullWidth maxLength={300} value={form.organoleptic_terms} onChange={(event) => set('organoleptic_terms')(event.target.value)}
              disabled={busy} data-test-subj="article-organoleptic_terms" />
          </EuiFormRow>
          <EuiSpacer size="m" />
          <EuiTitle size="xxs"><h3>{t('labels.articles.nutrition')}</h3></EuiTitle>
          <EuiFormRow label={t('labels.articles.nutrition_basis')} fullWidth helpText={t('labels.articles.nutrition_help')}>
            <EuiSelect fullWidth value={form.nutrition_basis} onChange={(event) => set('nutrition_basis')(event.target.value)} disabled={busy}
              options={NUTRITION_BASES.map((basis) => ({ value: basis, text: t(`labels.articles.basis_${basis || 'none'}`) }))} data-test-subj="article-nutrition_basis" />
          </EuiFormRow>
          {form.nutrition_basis === 'exempt' && (
            <EuiFormRow label={t('labels.articles.nutrition_exempt_reason')} fullWidth isInvalid={!exemptOk} error={!exemptOk ? t('labels.articles.exempt_required') : undefined}>
              <EuiFieldText fullWidth maxLength={300} value={form.nutrition_exempt_reason} onChange={(event) => set('nutrition_exempt_reason')(event.target.value)}
                disabled={busy} data-test-subj="article-nutrition_exempt_reason" />
            </EuiFormRow>
          )}
          {['analysis', 'calculation', 'generally_accepted'].includes(form.nutrition_basis) && (
            <EuiFlexGroup gutterSize="s" wrap>
              {NUTRITION_KEYS.map((key) => (
                <EuiFlexItem key={key} style={{ minWidth: '9rem' }}>
                  <EuiFormRow label={t(`labels.nutrition.${key}`)} isInvalid={Boolean(form.nutrition[key]) && !DECIMAL.test(String(form.nutrition[key]).trim())}>
                    <EuiFieldText inputMode="decimal" value={form.nutrition[key] ?? ''} disabled={busy} data-test-subj={`article-nutrition-${key}`}
                      onChange={(event) => set('nutrition')({ ...form.nutrition, [key]: event.target.value })} />
                  </EuiFormRow>
                </EuiFlexItem>
              ))}
            </EuiFlexGroup>
          )}
          <EuiSpacer size="m" />
          <EuiFormRow fullWidth>
            <EuiSwitch label={t('labels.articles.active')} checked={Boolean(form.is_active)} onChange={(event) => set('is_active')(event.target.checked)} disabled={busy}
              data-test-subj="article-active" />
          </EuiFormRow>
          {error && <EuiCallOut size="s" color="danger" iconType="error" title={error} data-test-subj="article-error" />}
        </EuiForm>
      </EuiFlyoutBody>
      <EuiFlyoutFooter>
        <EuiFlexGroup justifyContent="spaceBetween" responsive={false}>
          <EuiFlexItem grow={false}>
            <EuiButtonEmpty onClick={onClose} isDisabled={busy} css={target} data-test-subj="article-cancel">{t('labels.close')}</EuiButtonEmpty>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton type="submit" form="article-form" fill isLoading={busy} isDisabled={!valid} css={target} data-test-subj="article-save">{t('labels.save')}</EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        </EuiFlexGroup>
      </EuiFlyoutFooter>
    </EuiFlyout>
  )
}

// "Articoli" (`products-tab-articles`): the articles of packaged oil (`article-table`, rows
// `article-row-<code>`), with their format, the warnings of their label and their prices of the
// lists in force (kind finished_product, set in the price list); new (`article-new`) and edited
// (`article-edit`) with can(user, 'labels.write').
export default function ArticlesTab({ user }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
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
    { field: 'format', name: t('labels.articles.format'), render: (format) => (format ? `${format.code} (${capacityText(format.capacity_liters)})` : '—') },
    {
      field: 'prices', name: t('labels.articles.price'), sortable: false,
      render: (prices) => (prices?.length ? formatEuro(prices[0].price_non_member) : <EuiText size="xs" color="subdued">{t('labels.articles.no_price')}</EuiText>),
    },
    {
      field: 'warnings', name: t('labels.articles.warnings'), sortable: false,
      render: (warnings, article) => (
        <EuiFlexGroup gutterSize="xs" wrap responsive={false} data-test-subj={`article-warnings-${article.code}`}>
          {(warnings || []).map((warning) => (
            <EuiFlexItem grow={false} key={warning.code}><EuiBadge color="warning" title={labelsWarningText(t, warning)}>{labelsWarningText(t, warning)}</EuiBadge></EuiFlexItem>
          ))}
        </EuiFlexGroup>
      ),
    },
    { field: 'is_active', name: t('labels.articles.active'), render: (active) => (active ? t('labels.yes') : t('labels.no')) },
    ...(editable ? [{
      field: 'id', name: t('labels.actions'), sortable: false,
      render: (_id, article) => (
        <OnlineOnly showReason={false}>
          <EuiButtonEmpty size="s" iconType="pencil" onClick={() => setEditing(article)} css={target} data-test-subj="article-edit">{t('labels.edit')}</EuiButtonEmpty>
        </OnlineOnly>
      ),
    }] : []),
  ]

  return (
    <>
      <EuiFlexGroup justifyContent="spaceBetween" alignItems="center" responsive={false} wrap>
        <EuiFlexItem><EuiText size="s" color="subdued"><p>{t('labels.articles.description')}</p></EuiText></EuiFlexItem>
        {editable && (
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton fill iconType="plus" onClick={() => setEditing('new')} isDisabled={formats.length === 0} css={target} data-test-subj="article-new">{t('labels.articles.new')}</EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        )}
      </EuiFlexGroup>
      <EuiSpacer size="m" />
      <div data-test-subj="article-table">
        <DataTable
          tableId="labels-articles"
          loading={loading && articles.length === 0}
          error={error && articles.length === 0 ? error : undefined}
          onRetry={load}
          items={articles}
          columns={columns}
          rowHeader="name"
          caption={t('labels.articles.caption')}
          searchProps={{ placeholder: t('labels.articles.search') }}
          initialSort={{ field: 'code', direction: 'asc' }}
          noItemsMessage={t('labels.articles.empty')}
          rowProps={(article) => ({ 'data-test-subj': `article-row-${article.code}` })}
        />
      </div>
      {editing && (
        <ArticleFlyout article={editing === 'new' ? null : editing} formats={formats} templates={templates} onClose={() => setEditing(null)}
          onSaved={(saved) => {
            addToast({ title: t('labels.articles.saved', { code: saved?.code ?? '' }), color: 'success' })
            load()
          }} />
      )}
    </>
  )
}
