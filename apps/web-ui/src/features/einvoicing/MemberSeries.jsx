import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Checkbox, Divider, Skeleton, Stack, Title } from '@mantine/core'
import { can } from '../../capabilities'
import { apiFetch } from '../../lib/api'
import { useOnlineOnly } from '../../offline/OnlineOnly'
import { ErrorAlert, ReasonModal, notify } from '../../ui'
import { AppLink } from './EInvoiceLink'
import { REASON_MAX, REASON_MIN, SERIES_PATH, errorText, loadSeries } from './einvoicingApi'

const MEMBER_SERIES = 'AS'
const ANCHOR = 'einvoice-member-series'
const MEMBER_SERIES_PATH = `/settings#${ANCHOR}`

// The way to the members' series from a refusal (member_series_missing): the settings, at the switch
export function MemberSeriesLink({ 'data-test-subj': testSubj }) {
  const { t } = useTranslation()
  return <AppLink to={MEMBER_SERIES_PATH} data-test-subj={testSubj}>{t('einvoicing.member_series.open')}</AppLink>
}

// The members' series (AS) on or off, for who settles the members (can(user,
// 'cooperative.settlement')), each change with its reason: the invoices on a member's behalf are
// numbered only in it. Nothing shows where the server lists no such series.
export function MemberSeriesSection({ user }) {
  const { t } = useTranslation()
  const offline = useOnlineOnly()
  const allowed = can(user, 'cooperative.settlement')
  const [series, setSeries] = useState(undefined) // the AS row; null without one
  const [loadError, setLoadError] = useState(null)
  const [asking, setAsking] = useState(null) // the state asked: true (on) or false (off)
  const sectionRef = useRef(null)

  const load = useCallback((signal) => {
    setLoadError(null)
    loadSeries({ signal })
      .then((rows) => setSeries((Array.isArray(rows) ? rows : []).find((row) => row.code === MEMBER_SERIES && row.member_settlement) ?? null))
      .catch((failure) => {
        if (failure?.name !== 'AbortError') setLoadError(failure)
      })
  }, [])
  useEffect(() => {
    if (!allowed) return undefined
    const controller = new AbortController()
    load(controller.signal)
    return () => controller.abort()
  }, [allowed, load])

  // reached from a refusal's link (#einvoice-member-series): the switch in view once it is there
  const shown = Boolean(series)
  useEffect(() => {
    if (shown && window.location.hash === `#${ANCHOR}`) sectionRef.current?.scrollIntoView?.({ block: 'center' })
  }, [shown])

  if (!allowed || series === null) return null

  const change = async (reason) => {
    let row
    try {
      row = await apiFetch(`${SERIES_PATH}${MEMBER_SERIES}/`, { method: 'PATCH', body: { is_active: asking, reason } })
    } catch (failure) {
      throw errorText(failure, 'einvoicing.member_series.save_failed')
    }
    setSeries(row)
    setAsking(null)
    notify.success(t(row.is_active ? 'einvoicing.member_series.activated' : 'einvoicing.member_series.deactivated'))
  }

  return (
    <>
      <Divider my="lg" />
      <Stack gap="xs" id={ANCHOR} ref={sectionRef} data-test-subj="settings-einvoice-member-series">
        <Title order={3} size="h5">{t('einvoicing.member_series.title')}</Title>
        <ErrorAlert error={loadError} fallback={t('einvoicing.member_series.load_failed')} onRetry={() => load()} data-test-subj="settings-einvoice-member-series-load-error" />
        {series === undefined && !loadError && <Skeleton height={14} />}
        {series && (
          <Checkbox
            label={t('einvoicing.member_series.active')}
            description={t('einvoicing.member_series.help')}
            checked={series.is_active}
            disabled={offline.disabled}
            title={offline.reason ?? undefined}
            onChange={(event) => setAsking(event.currentTarget.checked)}
            data-test-subj="settings-einvoice-member-series-active"
          />
        )}
        {asking !== null && (
          <ReasonModal
            title={t(asking ? 'einvoicing.member_series.on_title' : 'einvoicing.member_series.off_title')}
            description={t(asking ? 'einvoicing.member_series.on_description' : 'einvoicing.member_series.off_description')}
            confirmLabel={t(asking ? 'einvoicing.member_series.on_confirm' : 'einvoicing.member_series.off_confirm')}
            danger={!asking}
            minLength={REASON_MIN}
            maxLength={REASON_MAX}
            testSubj="settings-einvoice-member-series-change"
            onConfirm={change}
            onClose={() => setAsking(null)}
          />
        )}
      </Stack>
    </>
  )
}
