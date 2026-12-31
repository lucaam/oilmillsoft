import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  ActionIcon,
  Anchor,
  Button,
  Checkbox,
  Grid,
  Group,
  List,
  Loader,
  NativeSelect,
  Paper,
  Select,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
  Title,
} from '@mantine/core'
import { IconLock, IconPlus, IconRefresh, IconTrash } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { ApiError, apiFetch, apiRequest, describeError } from '../../lib/api'
import { addDays, formatDateTime, millToday } from '../../lib/format'
import undoStore, { withUndo } from '../../lib/undoStore'
import OnlineOnly from '../../offline/OnlineOnly'
import { DateField, ErrorAlert, FormDrawer, Notice } from '../../ui'
import CultivarsModal from './CultivarsModal'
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

const MILLED = new Set(['milling', 'completed', 'collected'])
const CREATE = '__create__'
const SEARCH_DELAY_MS = 250
const weighedOn = (occurredAt) => (occurredAt ? millToday(new Date(occurredAt)) : millToday())
// the server already filtered the communes: no second filter on the label
const KEEP_ALL = ({ options }) => options
// a parcel row's own id, given when the row is added or loaded: the React key, so the state of a
// removed row (its commune suggestions) never passes to the row after it. Never sent.
let lastRowId = 0
const withRowId = (parcel) => {
  lastRowId += 1
  return { ...parcel, rowId: lastRowId }
}

// The comune of a parcel: an ISTAT search (/istat/communes/?search=), at least two letters.
function CommuneField({ parcel, index, disabled, error, onChange }) {
  const { t } = useTranslation()
  const [options, setOptions] = useState([])
  const [loading, setLoading] = useState(false)
  const timer = useRef(null)
  useEffect(() => () => clearTimeout(timer.current), [])
  const selected = parcel.comune_code
    ? (options.find((item) => item.value === parcel.comune_code) ?? { value: parcel.comune_code, label: parcel.comune_name || parcel.comune_code, name: parcel.comune_name })
    : null
  const data = selected && !options.some((item) => item.value === selected.value) ? [selected, ...options] : options

  const search = (value) => {
    clearTimeout(timer.current)
    const text = (value || '').trim()
    if (text.length < 2 || text === selected?.label) return
    timer.current = setTimeout(async () => {
      setLoading(true)
      try {
        const found = await apiFetch(`/istat/communes/?search=${encodeURIComponent(text)}`)
        setOptions((Array.isArray(found) ? found.slice(0, 20) : []).map((item) => ({ value: item.code, label: `${item.name} (${item.province})`, name: item.name })))
      } catch {
        setOptions([])
      } finally {
        setLoading(false)
      }
    }, SEARCH_DELAY_MS)
  }

  return (
    <Select
      label={t('provenance.parcel_comune')}
      placeholder={t('provenance.parcel_comune_placeholder')}
      searchable
      filter={KEEP_ALL}
      data={data.map(({ value, label }) => ({ value, label }))}
      value={selected?.value ?? null}
      onSearchChange={search}
      onChange={(code) => {
        const item = data.find((candidate) => candidate.value === code)
        onChange(index, { comune_code: item?.value ?? '', comune_name: item?.name ?? '' })
      }}
      renderOption={({ option }) => <span data-test-subj={`prov-comune-option-${option.value}`}>{option.label}</span>}
      rightSection={loading ? <Loader size="xs" /> : undefined}
      disabled={disabled}
      error={error}
      data-test-subj={`prov-parcel-comune-${index}`}
    />
  )
}

// The provenance of one weighing: cultivar, harvest, organic farming, DOP/IGP and the cadastral
// parcels, with the customer's parcels as suggestions. Online only: the save is a PUT with
// If-Match, and the header's undo puts the previous provenance back. `onClose(saved)`.
export default function ProvenanceFlyout({ weighing, user, onClose, onSaved }) {
  const { t } = useTranslation()
  const canCreateCultivar = can(user, 'cultivars.write')

  const [loaded, setLoaded] = useState(null) // the GET body
  const [form, setForm] = useState(null)
  const [cultivars, setCultivars] = useState([])
  const [cultivarSearch, setCultivarSearch] = useState('')
  const [suggestions, setSuggestions] = useState([])
  const [loadError, setLoadError] = useState('')
  const [suggestionsFailed, setSuggestionsFailed] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [serverErrors, setServerErrors] = useState({})
  const [conflict, setConflict] = useState(false)
  const [saving, setSaving] = useState(false)
  const [touched, setTouched] = useState(false)
  const [managing, setManaging] = useState(false)

  // the active cultivars; an inactive one already on the weighing stays selectable. A failed read
  // is the load's error (with its retry), never an empty list that hides the cultivars
  const readCultivars = async (current) => {
    const list = await apiFetch('/cultivars/?active=1')
    const active = Array.isArray(list) ? list : []
    return current?.id && !active.some((c) => c.id === current.id)
      ? [...active, { id: current.id, name: current.name, is_active: false }]
      : active
  }

  const load = useCallback(async () => {
    setLoadError('')
    try {
      const body = await apiFetch(`/weighings/${weighing.id}/provenance/`)
      const [list, parcels] = await Promise.all([
        readCultivars({ id: body.cultivar_id, name: body.cultivar }),
        // the parcels of past deliveries are suggestions: a failed read says so, the form still works
        body.customer_id ? apiFetch(`/provenance/customer-parcels/?customer_id=${body.customer_id}`).catch(() => null) : Promise.resolve([]),
      ])
      setCultivars(list)
      setSuggestions(Array.isArray(parcels) ? parcels : [])
      setSuggestionsFailed(parcels === null)
      setLoaded(body)
      const fresh = formFromApi(body)
      setForm({ ...fresh, parcels: fresh.parcels.map(withRowId) })
      setConflict(false)
      setServerErrors({})
    } catch (error) {
      setLoadError(describeError(error, t('provenance.load_failed')))
    }
  }, [weighing.id, t])

  useEffect(() => {
    load()
  }, [load])

  // after the administrator changed the list: the form keeps what was typed
  const cultivarsChanged = async () => {
    let list
    try {
      list = await readCultivars({ id: form?.cultivar_id, name: form?.cultivar })
    } catch (error) {
      console.warn('cultivars not read again', error) // the list stays as it was
      return
    }
    setCultivars(list)
    const chosen = list.find((c) => c.id === form?.cultivar_id)
    if (form?.cultivar_id && chosen && chosen.name !== form.cultivar) update({ cultivar: chosen.name })
  }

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
    setForm((previous) => (previous.parcels.length >= MAX_PARCELS ? previous : { ...previous, parcels: [...previous.parcels, withRowId({ ...emptyParcel(), ...parcel })] }))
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
      const data = await withUndo(async () => {
        const answer = (await apiRequest(`/weighings/${weighing.id}/provenance/`, {
          method: 'PUT', body: payloadFromForm(form), ifMatch: loaded.version,
        })).data
        if (answer?.changed) {
          // only after the server said ok: the header's undo puts the previous provenance back
          undoStore.setLastAction({
            type: 'provenance_put',
            page: 'weighings',
            description: t('provenance.undo_description', { id: weighing.id }),
            undo: { endpoint: `/weighings/${weighing.id}/provenance/`, method: 'PUT', body: previous, ifMatch: answer.version },
          })
        }
        return answer
      })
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

  const typed = cultivarSearch.trim()
  const cultivarData = cultivars.map((c) => ({
    value: String(c.id),
    label: c.is_active === false ? t('provenance.cultivar_inactive', { name: c.name }) : c.name,
  }))
  const offerCreate = canCreateCultivar && typed !== '' && !cultivars.some((c) => c.name.toLowerCase() === typed.toLowerCase())
    && !cultivarData.some((option) => option.label === typed)
  const cultivarOptions = offerCreate ? [...cultivarData, { value: CREATE, label: t('provenance.cultivar_create', { name: typed }) }] : cultivarData

  const parcelRowErrors = form ? form.parcels.map((_parcel, index) => fieldError(`parcels[${index}]`) || fieldError(`parcels[${index}].comune_code`)).filter(Boolean) : []
  const tomorrow = addDays(millToday(), 1)

  const footer = (
    <Group justify="space-between" gap="sm">
      <Button variant="default" onClick={() => onClose(false)} data-test-subj="prov-cancel">
        {readOnly ? t('provenance.close') : t('provenance.cancel')}
      </Button>
      {!readOnly && (
        <OnlineOnly>
          <Button variant="filled" onClick={save} loading={saving} disabled={!form || conflict} data-test-subj="prov-save">
            {t('provenance.save')}
          </Button>
        </OnlineOnly>
      )}
    </Group>
  )

  return (
    <FormDrawer
      title={t('provenance.title')}
      subtitle={t('provenance.subtitle', { customer: weighing.customer_label || weighing.customer?.customer_number || '—', when: formatDateTime(weighing.occurred_at) })}
      size="lg"
      onClose={() => onClose(false)}
      footer={footer}
      data-test-subj="prov-flyout"
    >
      <ErrorAlert error={loadError} onRetry={load} retryTestSubj="prov-retry" data-test-subj="prov-load-error" />
      {!loadError && !form && <Loader data-test-subj="prov-loading" />}
      {form && (
        <>
          {readOnly && (
            <Notice tone="warning" icon={<IconLock size={18} />} title={t(MILLED.has(loaded.queue_ticket_status) ? 'provenance.read_only_milling' : 'provenance.read_only_validated')} data-test-subj="prov-read-only" />
          )}
          {conflict && (
            <Notice tone="warning" icon={<IconRefresh size={18} />} title={t('provenance.conflict')} data-test-subj="prov-conflict">
              <Button size="xs" variant="outline" onClick={load} data-test-subj="prov-reload">{t('provenance.reload')}</Button>
            </Notice>
          )}
          <Select
            label={t('provenance.cultivar')}
            description={canCreateCultivar ? t('provenance.cultivar_create_help') : undefined}
            placeholder={t('provenance.cultivar_placeholder')}
            searchable
            clearable
            data={cultivarOptions}
            value={form.cultivar_id ? String(form.cultivar_id) : null}
            searchValue={cultivarSearch}
            onSearchChange={setCultivarSearch}
            onChange={(value) => {
              if (value === CREATE) {
                createCultivar(typed)
                return
              }
              const chosen = cultivars.find((c) => String(c.id) === value)
              update({ cultivar_id: chosen?.id ?? null, cultivar: chosen?.name ?? null })
            }}
            renderOption={({ option }) => (
              <span data-test-subj={option.value === CREATE ? 'prov-cultivar-create' : `prov-cultivar-option-${option.value}`}>{option.label}</span>
            )}
            disabled={readOnly}
            error={fieldError('cultivar_id')}
            data-test-subj="prov-cultivar"
          />
          {canCreateCultivar && (
            <Anchor component="button" type="button" size="sm" mt={-8} onClick={() => setManaging(true)} data-test-subj="prov-cultivars-manage">
              {t('provenance.cultivars.manage')}
            </Anchor>
          )}
          {managing && <CultivarsModal onClose={() => setManaging(false)} onChanged={cultivarsChanged} />}
          <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
            <DateField
              label={t('provenance.harvest_date')}
              value={form.harvest_date ?? ''}
              onChange={(value) => update({ harvest_date: value || null })}
              max={tomorrow}
              disabled={readOnly}
              error={fieldError('harvest_date')}
              data-test-subj="prov-harvest-date"
            />
            <NativeSelect
              label={t('provenance.harvest_method')}
              data={[{ value: '', label: t('provenance.harvest_method_none') }, ...HARVEST_METHODS.map((value) => ({ value, label: t(`provenance.harvest_${value}`) }))]}
              value={form.harvest_method}
              onChange={(event) => update({ harvest_method: event.currentTarget.value })}
              disabled={readOnly}
              error={fieldError('harvest_method')}
              data-test-subj="prov-harvest-method"
            />
          </SimpleGrid>
          <Checkbox
            label={t('provenance.organic')}
            description={t('provenance.organic_help')}
            checked={form.is_organic}
            onChange={(event) => update({ is_organic: event.currentTarget.checked })}
            disabled={readOnly}
            aria-checked={form.is_organic}
            data-test-subj="prov-organic"
          />
          <Grid gap="md">
            <Grid.Col span={{ base: 12, sm: 4 }}>
              <NativeSelect
                label={t('provenance.certification')}
                data={[{ value: '', label: t('provenance.certification_none') }, ...CERTIFICATIONS.map((value) => ({ value, label: t(`provenance.cert_${value}`) }))]}
                value={form.certification}
                onChange={(event) => update({ certification: event.currentTarget.value })}
                disabled={readOnly}
                error={fieldError('certification')}
                data-test-subj="prov-certification"
              />
            </Grid.Col>
            <Grid.Col span={{ base: 12, sm: 8 }}>
              <TextInput
                label={t('provenance.certification_name')}
                description={t('provenance.certification_name_help')}
                value={form.certification_name}
                onChange={(event) => update({ certification_name: event.currentTarget.value })}
                disabled={readOnly || !form.certification}
                placeholder={t('provenance.certification_name_placeholder')}
                error={fieldError('certification_name')}
                data-test-subj="prov-certification-name"
              />
            </Grid.Col>
          </Grid>

          <Stack gap="xs">
            <Title order={4}>{t('provenance.parcels_title', { count: form.parcels.length, max: MAX_PARCELS })}</Title>
            <Text size="xs" c="dimmed">{t('provenance.parcels_help')}</Text>
            <Stack gap="xs" aria-label={t('provenance.parcels_caption')} data-test-subj="prov-parcels">
              {form.parcels.length === 0 && <Text size="sm" c="dimmed">{t('provenance.parcels_empty')}</Text>}
              {form.parcels.map((parcel, index) => (
                <Paper key={parcel.rowId} withBorder p="xs" data-test-subj={`prov-parcel-row-${index}`}>
                  <Group gap="xs" wrap="nowrap" align="flex-start">
                    <Grid columns={24} gap="xs" flex={1}>
                      <Grid.Col span={{ base: 24, sm: 10 }}>
                        <CommuneField parcel={parcel} index={index} disabled={readOnly} error={Boolean(errors[`parcels[${index}].comune_code`])} onChange={updateParcel} />
                      </Grid.Col>
                      {['sezione', 'foglio', 'particella'].map((field) => (
                        <Grid.Col key={field} span={{ base: 8, sm: field === 'sezione' ? 4 : 5 }}>
                          <TextInput
                            label={t(`provenance.parcel_${field}`)}
                            value={parcel[field]}
                            onChange={(event) => updateParcel(index, { [field]: event.currentTarget.value })}
                            error={fieldError(`parcels[${index}].${field}`)}
                            disabled={readOnly}
                            data-test-subj={`prov-parcel-${field}-${index}`}
                          />
                        </Grid.Col>
                      ))}
                    </Grid>
                    <ActionIcon
                      variant="subtle"
                      color="red"
                      mt={26}
                      aria-label={t('provenance.parcel_remove')}
                      onClick={() => removeParcel(index)}
                      disabled={readOnly}
                      data-test-subj={`prov-parcel-remove-${index}`}
                    >
                      <IconTrash size={18} />
                    </ActionIcon>
                  </Group>
                </Paper>
              ))}
            </Stack>
            {parcelRowErrors.length > 0 && <Text size="xs" c="red" data-test-subj="prov-parcel-errors">{parcelRowErrors.join(' · ')}</Text>}
            {fieldError('parcels') && <Text size="xs" c="red">{fieldError('parcels')}</Text>}
            <Group>
              <Button
                variant="subtle"
                leftSection={<IconPlus size={16} />}
                onClick={() => addParcel()}
                disabled={readOnly || form.parcels.length >= MAX_PARCELS}
                data-test-subj="prov-parcel-add"
              >
                {t('provenance.parcel_add')}
              </Button>
            </Group>
          </Stack>

          {!readOnly && suggestionsFailed && (
            <Text size="sm" c="dimmed" data-test-subj="prov-parcel-suggestions-failed">{t('provenance.suggestions_failed')}</Text>
          )}
          {!readOnly && available.length > 0 && (
            <Stack gap="xs">
              <Title order={5}>{t('provenance.suggestions_title')}</Title>
              <Group gap="xs" wrap="wrap" data-test-subj="prov-parcel-suggestions">
                {available.map((parcel) => (
                  <Button
                    key={parcelKey(parcel)}
                    variant="light"
                    leftSection={<IconPlus size={14} />}
                    onClick={() => addParcel(parcel)}
                    data-test-subj={`prov-parcel-suggestion-${parcel.foglio}-${parcel.particella}`}
                  >
                    {parcelLabel(parcel)}
                  </Button>
                ))}
              </Group>
            </Stack>
          )}
          {warnings.length > 0 && (
            <Notice tone="warning" title={t('provenance.warnings_title')} data-test-subj="prov-warnings">
              <List size="sm" spacing={2} listStyleType="none" pl="md">
                {warnings.map((key) => <List.Item key={key}>{t(key)}</List.Item>)}
              </List>
            </Notice>
          )}
          <ErrorAlert error={saveError} data-test-subj="prov-save-error" />
        </>
      )}
    </FormDrawer>
  )
}
