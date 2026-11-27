import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { EuiButton, EuiCallOut, EuiFlexGroup, EuiFlexItem, EuiFormRow, EuiLoadingSpinner, EuiPageTemplate, EuiSelect, EuiSpacer } from '@elastic/eui'
import { can } from '../capabilities'
import useLayoutMode, { TOUCH_TARGET } from '../hooks/useLayoutMode'
import ContributionsTab from '../features/cooperative/ContributionsTab'
import MembersTab from '../features/cooperative/MembersTab'
import RistorniTab from '../features/cooperative/RistorniTab'
import SettlementsTab from '../features/cooperative/SettlementsTab'
import SharesTab from '../features/cooperative/SharesTab'
import { loadOverview } from '../features/cooperative/cooperativeApi'
import { cooperativeErrorText } from '../features/cooperative/cooperativeModel'

// [tab, the capability that shows it]
const TABS = Object.freeze([
  ['members', 'cooperative.members'],
  ['shares', 'cooperative.members'],
  ['contributions', 'purchases.write'],
  ['settlements', 'cooperative.settlement'],
  ['ristorni', 'cooperative.settlement'],
])

// The cooperative (docs/specs/parere-ondata-h.md §2, decisions at the top: off by default), route
// /cooperative for the STAFF, one tab each (`cooperative-tab-<id>`, `?tab=`):
//   "Libro soci" (`cooperative-tab-members`): the members' book, the admission (the board's
//     resolution) and the exit, the documents in the protected archive;
//   "Quote" (`cooperative-tab-shares`): the shares subscribed and paid, within the statute's values;
//   "Conferimenti" (`cooperative-tab-contributions`): the contributions of the campaign (OliveIntake
//     `contribution`: A1 with the member's CUAA, then the B3 of the own partita), and for the ADMINS
//     the commitments and the mutual prevalence;
//   "Liquidazioni" (`cooperative-tab-settlements`): the settlement plan by pools, the advances
//     (within advance_max_ratio, or confirmed), the approval with the balances, the payments with the
//     invoice on the member's behalf;
//   "Ristorni" (`cooperative-tab-ristorni`): the meeting's resolution, its allocation and approval.
// The members' book, the shares, the settlements and the ristorni are the ADMINS' (cooperative.members,
// cooperative.settlement: personal and economic data, also to read); the office sees the contributions.
// While cooperative_mode is off (the default) the page shows its "off" state (`cooperative-off`); the
// policy is in "Regole amministrative" (features/cooperative CooperativePolicyPanel). Never a member's
// name in an event or in the audit (§2.2 point 2).
export default function CooperativePage({ user }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const [overview, setOverview] = useState(null)
  const [error, setError] = useState('')
  const [campaignId, setCampaignId] = useState(null)
  const mounted = useRef(true)
  const tabs = TABS.filter(([, capability]) => can(user, capability)).map(([id]) => id)
  const tab = tabs.includes(params.get('tab')) ? params.get('tab') : tabs[0]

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

  const selectTab = (next) => setParams((previous) => {
    const updated = new URLSearchParams(previous)
    updated.set('tab', next)
    return updated
  }, { replace: true })

  const enabled = overview?.enabled
  const campaigns = overview?.campaigns ?? []
  const campaign = campaigns.find((item) => item.id === campaignId) ?? overview?.campaign
  const common = { user, overview, campaign, onOverviewChanged: load }

  return (
    <div data-test-subj="cooperative-page">
      <EuiPageTemplate.Header
        pageTitle={t('nav.cooperative')}
        description={t('cooperative.page.description')}
        tabs={enabled ? tabs.map((id) => ({
          label: t(`cooperative.page.tab_${id}`),
          isSelected: id === tab,
          onClick: () => selectTab(id),
          'data-test-subj': `cooperative-tab-${id}`,
          css: touch ? TOUCH_TARGET : undefined,
        })) : undefined}
      />
      <EuiPageTemplate.Section>
        {error && (
          <>
            <EuiCallOut color="danger" iconType="error" title={error} data-test-subj="cooperative-error">
              <EuiButton size="s" onClick={load} data-test-subj="cooperative-retry">{t('cooperative.retry')}</EuiButton>
            </EuiCallOut>
            <EuiSpacer size="m" />
          </>
        )}
        {!overview && !error && <EuiLoadingSpinner size="l" data-test-subj="cooperative-loading" />}
        {overview && !enabled && (
          <EuiCallOut size="m" iconType="cluster" title={t('cooperative.page.off')} data-test-subj="cooperative-off">
            <p>{t('cooperative.page.off_help')}</p>
            {can(user, 'cooperative.policy') && (
              <EuiButton size="s" onClick={() => navigate('/admin_policies')} iconType="gear" data-test-subj="cooperative-off-policy">{t('cooperative.page.off_policy')}</EuiButton>
            )}
          </EuiCallOut>
        )}
        {overview && enabled && (
          <>
            <EuiFlexGroup gutterSize="m" alignItems="flexEnd" responsive={false} wrap>
              <EuiFlexItem grow={false}>
                <EuiFormRow label={t('cooperative.page.campaign')} display="rowCompressed">
                  <EuiSelect compressed value={campaign?.id ?? ''} onChange={(event) => setCampaignId(Number(event.target.value))}
                    options={campaigns.map((item) => ({ value: item.id, text: item.label }))} data-test-subj="cooperative-campaign" />
                </EuiFormRow>
              </EuiFlexItem>
            </EuiFlexGroup>
            <EuiSpacer size="m" />
            {tab === 'members' && <MembersTab {...common} />}
            {tab === 'shares' && <SharesTab {...common} />}
            {tab === 'contributions' && <ContributionsTab {...common} />}
            {tab === 'settlements' && <SettlementsTab {...common} />}
            {tab === 'ristorni' && <RistorniTab {...common} />}
          </>
        )}
      </EuiPageTemplate.Section>
    </div>
  )
}
