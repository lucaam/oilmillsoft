import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import moment from 'moment'
import {
  EuiBasicTable,
  EuiButton,
  EuiButtonEmpty,
  EuiButtonIcon,
  EuiCallOut,
  EuiComboBox,
  EuiDatePicker,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFlyout,
  EuiFlyoutBody,
  EuiFlyoutFooter,
  EuiFlyoutHeader,
  EuiFormRow,
  EuiLoadingSpinner,
  EuiSelect,
  EuiSelectable,
  EuiSpacer,
  EuiSwitch,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import { can } from '../../capabilities'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { ApiError, apiFetch, apiRequest, describeError } from '../../lib/api'
import { formatDateTime, millToday } from '../../lib/format'
import undoStore from '../../lib/undoStore'
import OnlineOnly from '../../offline/OnlineOnly'
import {
  CERTIFICATIONS,
  HARVEST_METHODS,
  MAX_PARCELS,
  emptyParcel,
  formFromApi,
  freshSuggestions,
  parcelKey,
  parcelLabel,
  payloadFromForm,
  validateForm,
  warningsFor,
} from './provenanceModel'

const DATE_FORMAT = 'YYYY-MM-DD'
const MILLED = new Set(['milling', 'completed', 'collected'])
const weighedOn = (occurredAt) => (occurredAt ? millToday(new Date(occurredAt)) : millToday())

// The comune of a parcel: an ISTAT search (/istat/communes/?search=), at least two letters.
function CommuneField({ parcel, index, disabled, invalid, onChange }) {
  const { t } = useTranslation()
  const [options, setOptions] = useState([])
  const [loading, setLoading] = useState(false)
  const timer = useRef(null)
  useEffect(() => () => clearTimeout(timer.current), [])
  const search = (value) => {
    clearTimeout(timer.current)
    if ((value || '').trim().length < 2) {
      setOptions([])
      return
    }
    timer.current = setTimeout(async () => {
      setLoading(true)
      try {
        const data = await apiFetch(`/istat/communes/?search=${encodeURIComponent(value.trim())}`)
        setOptions((Array.isArray(data) ? data.slice(0, 20) : []).map((item) => ({
          label: `${item.name} (${item.province})`, value: item.code, name: item.name,
          'data-test-subj': `prov-comune-option-${item.code}`,
        })))
      } catch {
        setOptions([])
      } finally {
        setLoading(false)
      }
    }, 250)
  }
  const selected = parcel.comune_code ? [{ label: parcel.comune_name || parcel.comune_code, value: parcel.comune_code }] : []
  return (
    <EuiComboBox
      aria-label={t('provenance.parcel_comune')}
      placeholder={t('provenance.parcel_comune_placeholder')}
      singleSelection={{ asPlainText: true }}
      async
      isLoading={loading}
      options={options}
      selectedOptions={selected}
      onSearchChange={search}
      onChange={(choice) => {
        const option = choice[0]
        onChange(index, { comune_code: option?.value ?? '', comune_name: option?.name ?? '' })
      }}
      isDisabled={disabled}
      isInvalid={invalid}
      fullWidth
      compressed
      data-test-subj={`prov-parcel-comune-${index}`}
    />
  )
}

// The provenance of one weighing (docs/specs/fase-2-funzioni-competitor.md F2): cultivar,
// harvest, organic farming, DOP/IGP and the cadastral parcels, with the customer's parcels as
// suggestions. Online only: the save is a PUT with If-Match, and the header's undo puts the
// previous provenance back. `onClose(saved)`.
export default function ProvenanceFlyout({ weighing, user, onClose, onSaved }) {
  const { t } = useTranslation()
  const { touch, layout } = useLayoutMode()
  const big = touch || layout === 'phone'
  const touchCss = big ? TOUCH_TARGET : undefined
  const canCreateCultivar = can(user, 'cultivars.write')

  const [loaded, setLoaded] = useState(null) // the GET body
  const [form, setForm] = useState(null)
  const [cultivars, setCultivars] = useState([])
  const [suggestions, setSuggestions] = useState([])
  const [loadError, setLoadError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [serverErrors, setServerErrors] = useState({})
  const [conflict, setConflict] = useState(false)
  const [saving, setSaving] = useState(false)
  const [touched, setTouched] = useState(false)

  const load = useCallback(async () => {
    setLoadError('')
    try {
      const body = await apiFetch(`/weighings/${weighing.id}/provenance/`)
      const [list, parcels] = await Promise.all([
        apiFetch('/cultivars/?active=1').catch(() => []),
        body.customer_id ? apiFetch(`/provenance/customer-parcels/?customer_id=${body.customer_id}`).catch(() => []) : Promise.resolve([]),
      ])
      const active = Array.isArray(list) ? list : []
      // an inactive cultivar already on the weighing stays selectable
      const withCurrent = body.cultivar_id && !active.some((c) => c.id === body.cultivar_id)
        ? [...active, { id: body.cultivar_id, name: body.cultivar, is_active: false }]
        : active
      setCultivars(withCurrent)
      setSuggestions(Array.isArray(parcels) ? parcels : [])
      setLoaded(body)
      setForm(formFromApi(body))
      setConflict(false)
      setServerErrors({})
    } catch (error) {
      setLoadError(describeError(error, t('provenance.load_failed')))
    }
  }, [weighing.id, t])

  useEffect(() => {
    load()
  }, [load])

  const readOnly = loaded ? !loaded.can_edit : true
  const localErrors = useMemo(() => (form ? validateForm(form) : {}), [form])
  const errors = { ...serverErrors, ...(touched ? localErrors : {}) }
  const fieldError = (key) => {
    const value = errors[key]
    if (!value) return null
    return value.startsWith('provenance.') ? t(value) : value
  }
  const warnings = form ? warningsFor(form, weighedOn(weighing.occurred_at)) : []
  const available = form ? freshSuggestions(suggestions, form.parcels) : []

  const update = (changes) => {
    setForm((previous) => ({ ...previous, ...changes }))
    setServerErrors({})
  }
  const updateParcel = (index, changes) => {
    setForm((previous) => ({ ...previous, parcels: previous.parcels.map((parcel, i) => (i === index ? { ...parcel, ...changes } : parcel)) }))
    setServerErrors({})
  }
  const addParcel = (parcel = emptyParcel()) => {
    setForm((previous) => (previous.parcels.length >= MAX_PARCELS ? previous : { ...previous, parcels: [...previous.parcels, { ...emptyParcel(), ...parcel }] }))
  }
  const removeParcel = (index) => {
    setForm((previous) => ({ ...previous, parcels: previous.parcels.filter((_parcel, i) => i !== index) }))
    setServerErrors({})
  }

  const createCultivar = async (name) => {
    const clean = (name || '').trim()
    if (!clean) return
    try {
      const created = await apiFetch('/cultivars/', { method: 'POST', body: { name: clean } })
      setCultivars((previous) => [...previous, created].sort((a, b) => a.name.localeCompare(b.name)))
      update({ cultivar_id: created.id, cultivar: created.name })
    } catch (error) {
      setSaveError(describeError(error, t('provenance.cultivar_create_failed')))
    }
  }

  const save = async () => {
    setTouched(true)
    if (Object.keys(localErrors).length > 0) return
    setSaving(true)
    setSaveError('')
    const previous = payloadFromForm(formFromApi(loaded))
    try {
      const { data } = await apiRequest(`/weighings/${weighing.id}/provenance/`, {
        method: 'PUT', body: payloadFromForm(form), ifMatch: loaded.version,
      })
      if (data?.changed) {
        // only after the server said ok: the header's undo puts the previous provenance back
        undoStore.setLastAction({
          type: 'provenance_put',
          page: 'weighings',
          description: t('provenance.undo_description', { id: weighing.id }),
          undo: { endpoint: `/weighings/${weighing.id}/provenance/`, method: 'PUT', body: previous, ifMatch: data.version },
        })
      }
      onSaved?.(data)
      onClose(true)
    } catch (error) {
      if (error instanceof ApiError && error.code === 'version_mismatch') {
        setConflict(true)
      } else if (error instanceof ApiError && error.code === 'invalid_provenance' && error.data?.errors) {
        setServerErrors(error.data.errors)
        setSaveError(t('provenance.save_invalid'))
      } else {
        setSaveError(describeError(error, t('provenance.save_failed')))
      }
    } finally {
      setSaving(false)
    }
  }

  const cultivarOptions = cultivars.map((c) => ({
    label: c.is_active === false ? t('provenance.cultivar_inactive', { name: c.name }) : c.name,
    value: c.id,
    'data-test-subj': `prov-cultivar-option-${c.id}`,
  }))
  const selectedCultivar = form?.cultivar_id ? cultivarOptions.filter((o) => o.value === form.cultivar_id) : []

  const parcelColumns = [
    {
      field: 'comune_code',
      name: t('provenance.parcel_comune'),
      width: '16em',
      render: (_value, parcel) => {
        const index = form.parcels.indexOf(parcel)
        return <CommuneField parcel={parcel} index={index} disabled={readOnly} invalid={Boolean(errors[`parcels[${index}].comune_code`])} onChange={updateParcel} />
      },
    },
    ...['sezione', 'foglio', 'particella'].map((field) => ({
      field,
      name: t(`provenance.parcel_${field}`),
      render: (_value, parcel) => {
        const index = form.parcels.indexOf(parcel)
        const message = fieldError(`parcels[${index}].${field}`)
        return (
          <EuiFieldText
            aria-label={t(`provenance.parcel_${field}`)}
            value={parcel[field]}
            onChange={(event) => updateParcel(index, { [field]: event.target.value })}
            isInvalid={Boolean(message)}
            title={message || undefined}
            disabled={readOnly}
            compressed
            data-test-subj={`prov-parcel-${field}-${index}`}
          />
        )
      },
    })),
    {
      name: '',
      width: '3rem',
      render: (parcel) => {
        const index = form.parcels.indexOf(parcel)
        return (
          <EuiButtonIcon iconType="trash" color="danger" aria-label={t('provenance.parcel_remove')} title={t('provenance.parcel_remove')}
            onClick={() => removeParcel(index)} isDisabled={readOnly} data-test-subj={`prov-parcel-remove-${index}`} css={touchCss} />
        )
      },
    },
  ]
  const parcelRowErrors = form ? form.parcels.map((_parcel, index) => fieldError(`parcels[${index}]`) || fieldError(`parcels[${index}].comune_code`)).filter(Boolean) : []

  return (
    <EuiFlyout onClose={() => onClose(false)} size={big ? '100%' : 'm'} maxWidth={big ? false : undefined} ownFocus
      aria-labelledby="prov-flyout-title" data-test-subj="prov-flyout">
      <EuiFlyoutHeader hasBorder>
        <EuiTitle size="m"><h2 id="prov-flyout-title">{t('provenance.title')}</h2></EuiTitle>
        <EuiText size="s" color="subdued">
          {t('provenance.subtitle', { customer: weighing.customer_label || weighing.customer?.customer_number || '—', when: formatDateTime(weighing.occurred_at) })}
        </EuiText>
      </EuiFlyoutHeader>
      <EuiFlyoutBody>
        {loadError && (
          <EuiCallOut color="danger" iconType="error" title={loadError} data-test-subj="prov-load-error">
            <EuiButton size="s" onClick={load} data-test-subj="prov-retry">{t('provenance.retry')}</EuiButton>
          </EuiCallOut>
        )}
        {!loadError && !form && <EuiLoadingSpinner size="l" data-test-subj="prov-loading" />}
        {form && (
          <>
            {readOnly && (
              <>
                <EuiCallOut color="warning" iconType="lock" size="s" title={t(MILLED.has(loaded.queue_ticket_status) ? 'provenance.read_only_milling' : 'provenance.read_only_validated')} data-test-subj="prov-read-only" />
                <EuiSpacer size="m" />
              </>
            )}
            {conflict && (
              <>
                <EuiCallOut color="warning" iconType="refresh" title={t('provenance.conflict')} data-test-subj="prov-conflict">
                  <EuiButton size="s" onClick={load} data-test-subj="prov-reload">{t('provenance.reload')}</EuiButton>
                </EuiCallOut>
                <EuiSpacer size="m" />
              </>
            )}
            <EuiFormRow label={t('provenance.cultivar')} fullWidth helpText={canCreateCultivar ? t('provenance.cultivar_create_help') : undefined}
              isInvalid={Boolean(errors.cultivar_id)} error={fieldError('cultivar_id')}>
              <EuiComboBox
                aria-label={t('provenance.cultivar')}
                placeholder={t('provenance.cultivar_placeholder')}
                singleSelection={{ asPlainText: true }}
                options={cultivarOptions}
                selectedOptions={selectedCultivar}
                onChange={(choice) => update({ cultivar_id: choice[0]?.value ?? null, cultivar: choice[0]?.label ?? null })}
                onCreateOption={canCreateCultivar ? createCultivar : undefined}
                customOptionText={canCreateCultivar ? t('provenance.cultivar_create', { name: '{searchValue}' }) : undefined}
                isDisabled={readOnly}
                fullWidth
                data-test-subj="prov-cultivar"
              />
            </EuiFormRow>
            <EuiFlexGroup gutterSize="m" responsive={big}>
              <EuiFlexItem>
                <EuiFormRow label={t('provenance.harvest_date')} isInvalid={Boolean(errors.harvest_date)} error={fieldError('harvest_date')}>
                  <EuiDatePicker
                    selected={form.harvest_date ? moment(form.harvest_date, DATE_FORMAT) : null}
                    onChange={(date) => update({ harvest_date: date ? date.format(DATE_FORMAT) : null })}
                    onClear={() => update({ harvest_date: null })}
                    dateFormat="DD/MM/YYYY"
                    maxDate={moment().add(1, 'day')}
                    disabled={readOnly}
                    data-test-subj="prov-harvest-date"
                  />
                </EuiFormRow>
              </EuiFlexItem>
              <EuiFlexItem>
                <EuiFormRow label={t('provenance.harvest_method')} isInvalid={Boolean(errors.harvest_method)} error={fieldError('harvest_method')}>
                  <EuiSelect
                    options={[{ value: '', text: t('provenance.harvest_method_none') },
                      ...HARVEST_METHODS.map((value) => ({ value, text: t(`provenance.harvest_${value}`) }))]}
                    value={form.harvest_method}
                    onChange={(event) => update({ harvest_method: event.target.value })}
                    disabled={readOnly}
                    data-test-subj="prov-harvest-method"
                  />
                </EuiFormRow>
              </EuiFlexItem>
            </EuiFlexGroup>
            <EuiFormRow fullWidth helpText={t('provenance.organic_help')}>
              <EuiSwitch
                label={t('provenance.organic')}
                checked={form.is_organic}
                onChange={(event) => update({ is_organic: event.target.checked })}
                disabled={readOnly}
                data-test-subj="prov-organic"
                css={touchCss}
              />
            </EuiFormRow>
            <EuiFlexGroup gutterSize="m" responsive={big}>
              <EuiFlexItem grow={1}>
                <EuiFormRow label={t('provenance.certification')} isInvalid={Boolean(errors.certification)} error={fieldError('certification')}>
                  <EuiSelect
                    options={[{ value: '', text: t('provenance.certification_none') },
                      ...CERTIFICATIONS.map((value) => ({ value, text: t(`provenance.cert_${value}`) }))]}
                    value={form.certification}
                    onChange={(event) => update({ certification: event.target.value })}
                    disabled={readOnly}
                    data-test-subj="prov-certification"
                  />
                </EuiFormRow>
              </EuiFlexItem>
              <EuiFlexItem grow={2}>
                <EuiFormRow label={t('provenance.certification_name')} helpText={t('provenance.certification_name_help')}
                  isInvalid={Boolean(errors.certification_name)} error={fieldError('certification_name')}>
                  <EuiFieldText
                    value={form.certification_name}
                    onChange={(event) => update({ certification_name: event.target.value })}
                    disabled={readOnly || !form.certification}
                    placeholder={t('provenance.certification_name_placeholder')}
                    data-test-subj="prov-certification-name"
                  />
                </EuiFormRow>
              </EuiFlexItem>
            </EuiFlexGroup>
            <EuiSpacer size="m" />
            <EuiTitle size="xs"><h3>{t('provenance.parcels_title', { count: form.parcels.length, max: MAX_PARCELS })}</h3></EuiTitle>
            <EuiText size="xs" color="subdued"><p>{t('provenance.parcels_help')}</p></EuiText>
            <EuiSpacer size="s" />
            <EuiBasicTable
              items={form.parcels}
              columns={parcelColumns}
              rowProps={(parcel) => ({ 'data-test-subj': `prov-parcel-row-${form.parcels.indexOf(parcel)}` })}
              noItemsMessage={t('provenance.parcels_empty')}
              tableCaption={t('provenance.parcels_caption')}
              data-test-subj="prov-parcels"
            />
            {parcelRowErrors.length > 0 && (
              <EuiText size="xs" color="danger" data-test-subj="prov-parcel-errors"><p>{parcelRowErrors.join(' · ')}</p></EuiText>
            )}
            {fieldError('parcels') && <EuiText size="xs" color="danger"><p>{fieldError('parcels')}</p></EuiText>}
            <EuiSpacer size="s" />
            <EuiButtonEmpty iconType="plusInCircle" onClick={() => addParcel()} isDisabled={readOnly || form.parcels.length >= MAX_PARCELS}
              data-test-subj="prov-parcel-add" css={touchCss}>
              {t('provenance.parcel_add')}
            </EuiButtonEmpty>
            {!readOnly && available.length > 0 && (
              <>
                <EuiSpacer size="m" />
                <EuiTitle size="xxs"><h4>{t('provenance.suggestions_title')}</h4></EuiTitle>
                <EuiSpacer size="xs" />
                <EuiSelectable
                  aria-label={t('provenance.suggestions_title')}
                  singleSelection={false}
                  options={available.map((parcel) => ({
                    label: parcelLabel(parcel),
                    key: parcelKey(parcel),
                    checked: undefined,
                    'data-test-subj': `prov-parcel-suggestion-${parcel.foglio}-${parcel.particella}`,
                  }))}
                  onChange={(_options, _event, changed) => {
                    const parcel = available.find((p) => parcelKey(p) === changed?.key)
                    if (parcel) addParcel(parcel)
                  }}
                  listProps={{ bordered: true, showIcons: false, isVirtualized: false }}
                  data-test-subj="prov-parcel-suggestions"
                >
                  {(list) => list}
                </EuiSelectable>
              </>
            )}
            {warnings.length > 0 && (
              <>
                <EuiSpacer size="m" />
                <EuiCallOut color="warning" iconType="warning" size="s" title={t('provenance.warnings_title')} data-test-subj="prov-warnings">
                  <ul>{warnings.map((key) => <li key={key}>{t(key)}</li>)}</ul>
                </EuiCallOut>
              </>
            )}
            {saveError && (
              <>
                <EuiSpacer size="m" />
                <EuiCallOut color="danger" iconType="error" size="s" title={saveError} data-test-subj="prov-save-error" />
              </>
            )}
          </>
        )}
      </EuiFlyoutBody>
      <EuiFlyoutFooter>
        <EuiFlexGroup justifyContent="spaceBetween" responsive={false}>
          <EuiFlexItem grow={false}>
            <EuiButtonEmpty onClick={() => onClose(false)} data-test-subj="prov-cancel" css={touchCss}>
              {readOnly ? t('provenance.close') : t('provenance.cancel')}
            </EuiButtonEmpty>
          </EuiFlexItem>
          {!readOnly && (
            <EuiFlexItem grow={false}>
              <OnlineOnly>
                <EuiButton fill onClick={save} isLoading={saving} isDisabled={!form || conflict} data-test-subj="prov-save" css={touchCss}>
                  {t('provenance.save')}
                </EuiButton>
              </OnlineOnly>
            </EuiFlexItem>
          )}
        </EuiFlexGroup>
      </EuiFlyoutFooter>
    </EuiFlyout>
  )
}
