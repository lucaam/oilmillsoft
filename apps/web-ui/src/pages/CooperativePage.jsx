import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { Button, Loader, NativeSelect } from '@mantine/core'
import { IconSettings, IconUsersGroup } from '@tabler/icons-react'
import { can } from '../capabilities'
import ContributionsTab from '../features/cooperative/ContributionsTab'
import MembersTab from '../features/cooperative/MembersTab'
import RistorniTab from '../features/cooperative/RistorniTab'
import SettlementsTab from '../features/cooperative/SettlementsTab'
import SharesTab from '../features/cooperative/SharesTab'
import { loadOverview } from '../features/cooperative/cooperativeApi'
import { cooperativeErrorText } from '../features/cooperative/cooperativeModel'
import { EmptyState, ErrorAlert, Page, useTabParam } from '../ui'

// [tab, the capability that shows it, its content]
const TABS = Object.freeze([
  ['members', 'cooperative.members', MembersTab],
  ['shares', 'cooperative.members', SharesTab],
  ['contributions', 'purchases.write', ContributionsTab],
  ['settlements', 'cooperative.settlement', SettlementsTab],
  ['ristorni', 'cooperative.settlement', RistorniTab],
])

// The cooperative for the STAFF, one tab each (`?tab=`): the members' book and the shares, the
// settlements and the ristorni are the ADMINS' (personal and economic data, also to read); the office
// sees the contributions. While cooperative_mode is off (the default) the page says so, with the way
// to the rules for the administrators. Never a member's name in an event or in the audit.
export default function CooperativePage({ user }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [overview, setOverview] = useState(null)
  const [error, setError] = useState('')
  const [campaignId, setCampaignId] = useState(null)
  const mounted = useRef(true)
  const tabs = TABS.filter(([, capability]) => can(user, capability))
  const [tab, setTab] = useTabParam(tabs.map(([id]) => id))

  const load = useCallback(async () => {
    setError('')
    try {
      const data = await loadOverview()
      if (!mounted.current) return
      setOverview(data)
      setCampaignId((previous) => previous ?? data.campaign?.id ?? null)
    } catch (failure) {
      if (mounted.current) setError(cooperativeErrorText(t, failure, 'cooperative.page.load_failed'))
    }
  }, [t])

  useEffect(() => {
    mounted.current = true
    load()
    return () => { mounted.current = false }
  }, [load])

  const enabled = overview?.enabled
  const campaigns = overview?.campaigns ?? []
  const campaign = campaigns.find((item) => item.id === campaignId) ?? overview?.campaign
  const Content = enabled ? tabs.find(([id]) => id === tab)?.[2] ?? null : null

  return (
    <Page
      title={t('nav.cooperative')}
      description={t('cooperative.page.description')}
      actions={enabled ? (
        <NativeSelect label={t('cooperative.page.campaign')} value={String(campaign?.id ?? '')} onChange={(event) => setCampaignId(Number(event.currentTarget.value))}
          data={campaigns.map((item) => ({ value: String(item.id), label: item.label }))} data-test-subj="cooperative-campaign" />
      ) : null}
      tabs={enabled ? tabs.map(([id]) => ({ value: id, label: t(`cooperative.page.tab_${id}`), 'data-test-subj': `cooperative-tab-${id}` })) : undefined}
      tab={tab}
      onTabChange={setTab}
      help="cooperative"
      data-test-subj="cooperative-page"
    >
      {error && (
        <ErrorAlert error={error} data-test-subj="cooperative-error">
          <Button mt="xs" size="xs" variant="outline" color="red" onClick={load} data-test-subj="cooperative-retry">{t('cooperative.retry')}</Button>
        </ErrorAlert>
      )}
      {!overview && !error && <Loader data-test-subj="cooperative-loading" />}
      {overview && !enabled && (
        <EmptyState
          icon={<IconUsersGroup size={40} stroke={1.5} aria-hidden />}
          title={t('cooperative.page.off')}
          description={t('cooperative.page.off_help')}
          action={can(user, 'cooperative.policy') ? (
            <Button variant="light" leftSection={<IconSettings size={16} />} onClick={() => navigate('/admin_policies')} data-test-subj="cooperative-off-policy">
              {t('cooperative.page.off_policy')}
            </Button>
          ) : null}
          data-test-subj="cooperative-off"
        />
      )}
      {/* another campaign gets fresh tabs: no row, error, refusal or late answer of the previous one */}
      {Content && <Content key={`${tab}-${campaign?.id}`} user={user} overview={overview} campaign={campaign} onOverviewChanged={load} />}
    </Page>
  )
}
