import { useTranslation } from 'react-i18next'
import { Stack } from '@mantine/core'
import { Page, useTabParam } from '../ui'
// Each section of AdminPolicy has the panel of the package that owns it. Contract of a panel:
// { user, onSaved }; it reads GET /admin-policy/<section>/ and saves with PATCH (ADMINS), with
// its own loading, error and saved states, and calls onSaved() after a PATCH the server accepted.
import CompliancePolicyPanel from '../features/compliance/CompliancePolicyPanel'
import ThresholdsPanel from '../features/compliance/ThresholdsPanel'
import StockPolicyPanel from '../features/stock/StockPolicyPanel'
import CreditsPolicyPanel from '../features/credits/CreditsPolicyPanel'
import StaffAlertsPolicyPanel from '../features/notifications/StaffAlertsPolicyPanel'
import BottlingPolicyPanel from '../features/bottling/BottlingPolicyPanel'
import SianPolicyPanel from '../features/sian/SianPolicyPanel'
import ByProductsPolicyPanel from '../features/byproducts/ByProductsPolicyPanel'
import PomacePolicyPanel from '../features/pomace/PomacePolicyPanel'
import QualityPolicyPanel from '../features/quality/QualityPolicyPanel'
import SpreadingPolicyPanel from '../features/pomace/SpreadingPolicyPanel'
import EInvoicingPolicyPanel from '../features/einvoicing/EInvoicingPolicyPanel'
import HaccpPolicyPanel from '../features/haccp/HaccpPolicyPanel'
import { OwnAccountPolicyPanel } from '../features/purchases'
import { CooperativePolicyPanel } from '../features/cooperative'
import { BookingPolicyPanel } from '../features/booking'
import { LabelsPolicyPanel } from '../features/labels'
import { RetailPolicyPanel } from '../features/retail'

// The sections in their order, with their panels; the legal thresholds under the compliance
// policy, which may be stricter than the law, never looser.
const SECTIONS = Object.freeze([
  { id: 'compliance', panels: [CompliancePolicyPanel, ThresholdsPanel] },
  { id: 'stock', panels: [StockPolicyPanel] },
  { id: 'credits', panels: [CreditsPolicyPanel] },
  { id: 'notifications', panels: [StaffAlertsPolicyPanel] },
  { id: 'bottling', panels: [BottlingPolicyPanel] },
  { id: 'sian', panels: [SianPolicyPanel] },
  { id: 'byproducts', panels: [ByProductsPolicyPanel, PomacePolicyPanel], label: 'nav.byproducts' },
  { id: 'quality', panels: [QualityPolicyPanel] },
  { id: 'spreading', panels: [SpreadingPolicyPanel] },
  { id: 'einvoicing', panels: [EInvoicingPolicyPanel] },
  { id: 'haccp', panels: [HaccpPolicyPanel] },
  { id: 'own_account', panels: [OwnAccountPolicyPanel] },
  { id: 'cooperative', panels: [CooperativePolicyPanel] },
  { id: 'booking', panels: [BookingPolicyPanel] },
  { id: 'labels', panels: [LabelsPolicyPanel] },
  { id: 'retail', panels: [RetailPolicyPanel] },
])
const SECTION_IDS = SECTIONS.map((section) => section.id)

// One tab per section of the administrative policy, its panel as the content. A saved policy may
// change what the user is allowed to do (user.policy_roles of /auth/state/): onSaved reloads
// the user. The page itself calls no API.
export default function AdminPoliciesPage({ user, refreshUser }) {
  const { t } = useTranslation()
  const [tab, setTab] = useTabParam(SECTION_IDS)
  const section = SECTIONS.find((item) => item.id === tab)
  const onSaved = () => {
    // the panel already saved: a failed reload of the user only leaves its policy_roles stale
    Promise.resolve(refreshUser?.()).catch((error) => console.warn('[AdminPoliciesPage] user reload failed', error))
  }

  return (
    <Page
      title={t('nav.admin_policies')}
      description={t('admin_policies.description')}
      help="admin_policies"
      tabs={SECTIONS.map((item) => ({
        value: item.id,
        label: t(item.label ?? `admin_policies.tabs.${item.id}`),
        'data-test-subj': `admin-policies-tab-${item.id}`,
      }))}
      tab={tab}
      onTabChange={setTab}
    >
      <Stack gap="lg" data-test-subj={`admin-policies-panel-${section.id}`}>
        {section.panels.map((Panel, index) => <Panel key={`${section.id}-${index}`} user={user} onSaved={onSaved} />)}
      </Stack>
    </Page>
  )
}
