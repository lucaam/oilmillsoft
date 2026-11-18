// Pure helpers of the provenance flyout (docs/specs/fase-2-funzioni-competitor.md F2): the
// form from the API body, the PUT body from the form, the checks the server also makes, and
// the non-blocking warnings of the expert's opinion (DOP/IGP olives picked up from the ground,
// olives harvested days before the weighing). No personal data here: parcels are cadastral
// references, never stored on the device.

export const MAX_PARCELS = 20
export const HARVEST_METHODS = Object.freeze(['hand', 'mechanical', 'ground'])
export const CERTIFICATIONS = Object.freeze(['dop', 'igp'])
export const PARCEL_LIMITS = Object.freeze({ sezione: 4, foglio: 8, particella: 12 })
export const HARVEST_WARNING_DAYS = 2

const text = (value) => (value === null || value === undefined ? '' : String(value).trim())

export const emptyParcel = () => ({ comune_code: '', comune_name: '', sezione: '', foglio: '', particella: '' })

export function formFromApi(body = {}) {
  return {
    cultivar_id: body.cultivar_id ?? null,
    cultivar: body.cultivar ?? null,
    harvest_date: body.harvest_date ?? null, // YYYY-MM-DD
    harvest_method: body.harvest_method ?? '',
    is_organic: Boolean(body.is_organic),
    certification: body.certification ?? '',
    certification_name: body.certification_name ?? '',
    parcels: (body.parcels ?? []).map((parcel) => ({ ...emptyParcel(), ...parcel })),
  }
}

export const parcelKey = (parcel) => [text(parcel.comune_code), text(parcel.sezione).toUpperCase(), text(parcel.foglio), text(parcel.particella)].join('|')

// The PUT body: the whole provenance (the server replaces it).
export function payloadFromForm(form) {
  return {
    cultivar_id: form.cultivar_id ?? null,
    harvest_date: form.harvest_date || null,
    harvest_method: form.harvest_method || '',
    is_organic: Boolean(form.is_organic),
    certification: form.certification || '',
    certification_name: form.certification ? text(form.certification_name) : '',
    parcels: form.parcels.map((parcel) => ({
      comune_code: text(parcel.comune_code),
      sezione: text(parcel.sezione).toUpperCase(),
      foglio: text(parcel.foglio),
      particella: text(parcel.particella),
    })),
  }
}

// { field: i18n key } of the errors the server would answer with a 400 (index-keyed for parcels,
// as the server: `parcels[0].foglio`).
export function validateForm(form) {
  const errors = {}
  if (form.parcels.length > MAX_PARCELS) errors.parcels = 'provenance.error_too_many_parcels'
  const seen = new Set()
  form.parcels.forEach((parcel, index) => {
    if (!text(parcel.comune_code)) errors[`parcels[${index}].comune_code`] = 'provenance.error_comune_required'
    for (const field of ['foglio', 'particella']) {
      if (!text(parcel[field])) errors[`parcels[${index}].${field}`] = 'provenance.error_required'
    }
    for (const [field, limit] of Object.entries(PARCEL_LIMITS)) {
      if (text(parcel[field]).length > limit) errors[`parcels[${index}].${field}`] = 'provenance.error_too_long'
    }
    const key = parcelKey(parcel)
    if (seen.has(key)) errors[`parcels[${index}]`] = 'provenance.error_duplicate_parcel'
    seen.add(key)
  })
  if (text(form.certification_name).length > 120) errors.certification_name = 'provenance.error_too_long'
  return errors
}

const dayNumber = (isoDate) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate || '')
  return match ? Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) / 86_400_000 : null
}

// Warnings that never block the save (the rules are per production specification): i18n keys.
// `weighedOn`: the local date (YYYY-MM-DD) of the weighing.
export function warningsFor(form, weighedOn) {
  const warnings = []
  if (form.certification && form.harvest_method === 'ground') warnings.push('provenance.warning_ground_certified')
  const harvested = dayNumber(form.harvest_date)
  const weighed = dayNumber(weighedOn)
  if (harvested !== null && weighed !== null) {
    if (harvested > weighed) warnings.push('provenance.warning_harvest_after_weighing')
    else if (weighed - harvested > HARVEST_WARNING_DAYS) warnings.push('provenance.warning_harvest_old')
  }
  return warnings
}

// Whether a weighing (list row, `weighing.provenance`) has no provenance recorded at all.
export function isProvenanceMissing(provenance) {
  if (!provenance) return true
  return !provenance.cultivar && !provenance.is_organic && !provenance.certification && !provenance.harvest_date
    && !provenance.harvest_method && !(provenance.parcels_count > 0)
}

// The suggested parcels the form does not hold yet.
export function freshSuggestions(suggestions, parcels) {
  const taken = new Set(parcels.map(parcelKey))
  return suggestions.filter((parcel) => !taken.has(parcelKey(parcel)))
}

// "Bari 12/345", or "Bari (A) 12/345" with a section
export const parcelLabel = (parcel) => {
  const comune = parcel.comune_name || parcel.comune_code
  const section = text(parcel.sezione) ? ` (${text(parcel.sezione)})` : ''
  return `${comune}${section} ${text(parcel.foglio)}/${text(parcel.particella)}`
}
