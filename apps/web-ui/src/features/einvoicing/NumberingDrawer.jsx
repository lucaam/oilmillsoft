import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Group, NativeSelect, Skeleton, Stack, Text, TextInput, Title } from '@mantine/core'
import { IconPencil } from '@tabler/icons-react'
import { apiFetch } from '../../lib/api'
import { formatDate, millToday } from '../../lib/format'
import { DateField, ErrorAlert, FormDrawer, ReasonModal, notify } from '../../ui'
import { useSubmissionKeys } from '../credits/creditsApi'
import { DDT_SERIES, NUMBERING_PROGRESSIVE_PATH, NUMBERING_START_PATH, REASON_MIN, errorText, loadSeries } from './einvoicingApi'

// the server's bound on the reasons of the numbering
const REASON_MAX = 300
const PROGRESSIVE = /^[0-9A-Z]{5}$/
const NUMBER = /^\d{1,7}$/

// Where the numbering continues from another program, for the administrators: the last progressive
// of the files sent to the SdI (only forward), and the last document of a series in a year,
// declared once before the series' first document of that year. Each change asks its reason.
// Props: { onClose }
export default function NumberingDrawer({ onClose }) {
  const { t } = useTranslation()
  const submissions = useSubmissionKeys()
  const thisYear = Number(millToday().slice(0, 4))
  const years = [thisYear - 1, thisYear, thisYear + 1]
  const [progressive, setProgressive] = useState(null)
  const [progressiveError, setProgressiveError] = useState(null)
  const [series, setSeries] = useState(null)
  const [choice, setChoice] = useState({ series: '', year: thisYear })
  const [start, setStart] = useState(null)
  const [startError, setStartError] = useState(null)
  const [modal, setModal] = useState(null) // 'progressive' | 'start'
  const [form, setForm] = useState({ last_progressive: '', last_number: '', last_date: '' })

  useEffect(() => {
    const request = new AbortController()
    apiFetch(NUMBERING_PROGRESSIVE_PATH, { signal: request.signal }).then(setProgressive).catch((err) => {
      if (err?.name !== 'AbortError') setProgressiveError(err)
    })
    loadSeries({ signal: request.signal }).then((rows) => setSeries(Array.isArray(rows) ? rows : [])).catch((err) => {
      if (err?.name !== 'AbortError') setSeries([])
    })
    return () => request.abort()
  }, [])

  const seriesOptions = [
    ...(series ?? []).filter((row) => row.is_active).map((row) => ({ value: row.code, label: row.description ? `${row.code} · ${row.description}` : row.code })),
    { value: DDT_SERIES, label: t('einvoicing.numbering.ddt') },
  ]
  const seriesCode = choice.series || seriesOptions[0]?.value

  useEffect(() => {
    if (series === null || !seriesCode) return undefined
    const request = new AbortController()
    setStart(null)
    setStartError(null)
    const query = new URLSearchParams({ series: seriesCode, year: String(choice.year) })
    apiFetch(`${NUMBERING_START_PATH}?${query}`, { signal: request.signal }).then(setStart).catch((err) => {
      if (err?.name !== 'AbortError') setStartError(err)
    })
    return () => request.abort()
  }, [series, seriesCode, choice.year])

  const put = (name, path, body) => submissions.send(name, (idempotencyKey) => apiFetch(path, { method: 'PUT', body, idempotencyKey }))

  // ReasonModal's onConfirm: a refusal is a text the modal shows, and it stays open
  const saveProgressive = async (reason) => {
    try {
      setProgressive(await put('progressive', NUMBERING_PROGRESSIVE_PATH, { last_progressive: form.last_progressive, reason }))
    } catch (err) {
      throw errorText(err, 'einvoicing.numbering.save_failed')
    }
    setModal(null)
    notify.success(t('einvoicing.numbering.progressive_saved'))
  }
  const saveStart = async (reason) => {
    const declared = Number(form.last_number) > 0
    const body = { series: seriesCode, year: choice.year, last_number: form.last_number, ...(declared ? { last_date: form.last_date } : {}), reason }
    try {
      setStart(await put(`start:${seriesCode}:${choice.year}`, NUMBERING_START_PATH, body))
    } catch (err) {
      throw errorText(err, 'einvoicing.numbering.save_failed')
    }
    setModal(null)
    notify.success(t('einvoicing.numbering.start_saved', { series: seriesCode, year: choice.year }))
  }

  const openProgressive = () => {
    setForm((previous) => ({ ...previous, last_progressive: progressive?.last_progressive ?? '' }))
    setModal('progressive')
  }
  const openStart = () => {
    setForm((previous) => ({ ...previous, last_number: start?.last_number != null ? String(start.last_number) : '', last_date: start?.last_date ?? '' }))
    setModal('start')
  }
  const numberValid = NUMBER.test(form.last_number)
  const dateNeeded = numberValid && Number(form.last_number) > 0
  const dateInYear = form.last_date.startsWith(`${choice.year}-`)

  return (
    <>
      <FormDrawer title={t('einvoicing.numbering.title')} subtitle={t('einvoicing.numbering.description')} size="md" onClose={onClose}
        data-test-subj="numbering-drawer">
        <Stack gap="sm" data-test-subj="numbering-progressive">
          <Title order={4} size="h6">{t('einvoicing.numbering.progressive_title')}</Title>
          <ErrorAlert error={progressiveError} fallback={t('einvoicing.numbering.load_failed')} data-test-subj="numbering-progressive-error" />
          {!progressive && !progressiveError && <Skeleton height={14} />}
          {progressive && (
            <>
              <Text size="sm" data-test-subj="numbering-progressive-last">
                {progressive.last_progressive
                  ? t('einvoicing.numbering.progressive_last', { progressive: progressive.last_progressive })
                  : t('einvoicing.numbering.progressive_none')}
              </Text>
              <Text size="sm" c="dimmed" data-test-subj="numbering-progressive-next">{t('einvoicing.numbering.progressive_next', { name: progressive.next_name })}</Text>
              {progressive.editable && (
                <Group>
                  <Button variant="default" leftSection={<IconPencil size={16} />} onClick={openProgressive} data-test-subj="numbering-progressive-edit">
                    {t('einvoicing.numbering.progressive_edit')}
                  </Button>
                </Group>
              )}
            </>
          )}
        </Stack>
        <Stack gap="sm" data-test-subj="numbering-start">
          <Title order={4} size="h6">{t('einvoicing.numbering.start_title')}</Title>
          <Group gap="sm" align="flex-end" wrap="wrap">
            <NativeSelect miw={200} label={t('einvoicing.fields.series')} data={seriesOptions} value={seriesCode ?? ''} disabled={series === null}
              onChange={(event) => setChoice({ ...choice, series: event.currentTarget.value })} data-test-subj="numbering-start-series" />
            <NativeSelect label={t('einvoicing.numbering.year')} data={years.map((year) => ({ value: String(year), label: String(year) }))} value={String(choice.year)}
              onChange={(event) => setChoice({ ...choice, year: Number(event.currentTarget.value) })} data-test-subj="numbering-start-year" />
          </Group>
          <ErrorAlert error={startError} fallback={t('einvoicing.numbering.load_failed')} data-test-subj="numbering-start-error" />
          {!start && !startError && <Skeleton height={14} />}
          {start && (
            <>
              <Text size="sm" data-test-subj="numbering-start-last">
                {start.last_number
                  ? t('einvoicing.numbering.start_last', { number: start.last_number, date: formatDate(start.last_date) })
                  : t('einvoicing.numbering.start_none')}
              </Text>
              {start.reason && <Text size="xs" c="dimmed">{t('einvoicing.numbering.reason_given', { reason: start.reason })}</Text>}
              {start.editable ? (
                <Group>
                  <Button variant="default" leftSection={<IconPencil size={16} />} onClick={openStart} data-test-subj="numbering-start-edit">
                    {t('einvoicing.numbering.start_edit')}
                  </Button>
                </Group>
              ) : (
                <Text size="sm" c="dimmed" data-test-subj="numbering-start-locked">{t('einvoicing.numbering.start_locked', { series: start.series, year: start.year })}</Text>
              )}
            </>
          )}
        </Stack>
      </FormDrawer>
      {modal === 'progressive' && (
        <ReasonModal
          title={t('einvoicing.numbering.progressive_edit')}
          description={t('einvoicing.numbering.progressive_help')}
          confirmLabel={t('einvoicing.numbering.save')}
          danger={false}
          minLength={REASON_MIN}
          maxLength={REASON_MAX}
          canConfirm={PROGRESSIVE.test(form.last_progressive)}
          testSubj="numbering-progressive-set"
          onConfirm={saveProgressive}
          onClose={() => setModal(null)}
        >
          <TextInput label={t('einvoicing.numbering.progressive_field')} maxLength={5} value={form.last_progressive}
            error={form.last_progressive && !PROGRESSIVE.test(form.last_progressive) ? t('einvoicing.codes.invalid_progressive') : null}
            onChange={(event) => {
              const value = event.currentTarget.value.toUpperCase().trim()
              setForm((previous) => ({ ...previous, last_progressive: value }))
            }}
            data-test-subj="numbering-progressive-value" />
        </ReasonModal>
      )}
      {modal === 'start' && (
        <ReasonModal
          title={t('einvoicing.numbering.start_edit_title', { series: seriesCode, year: choice.year })}
          description={t('einvoicing.numbering.start_help')}
          confirmLabel={t('einvoicing.numbering.save')}
          danger={false}
          minLength={REASON_MIN}
          maxLength={REASON_MAX}
          canConfirm={numberValid && (!dateNeeded || dateInYear)}
          testSubj="numbering-start-set"
          onConfirm={saveStart}
          onClose={() => setModal(null)}
        >
          <TextInput label={t('einvoicing.numbering.start_number')} description={t('einvoicing.numbering.start_number_help')} inputMode="numeric" maxLength={7}
            value={form.last_number} error={form.last_number && !numberValid ? t('einvoicing.codes.invalid_number') : null}
            onChange={(event) => {
              const value = event.currentTarget.value.trim()
              setForm((previous) => ({ ...previous, last_number: value }))
            }}
            data-test-subj="numbering-start-number" />
          {dateNeeded && (
            <DateField label={t('einvoicing.numbering.start_date')} required value={form.last_date}
              error={form.last_date && !dateInYear ? t('einvoicing.codes.start_date_outside_year') : null}
              onChange={(value) => setForm((previous) => ({ ...previous, last_date: value }))} data-test-subj="numbering-start-date" />
          )}
        </ReasonModal>
      )}
    </>
  )
}
