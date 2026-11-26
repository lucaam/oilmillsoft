import { Fragment, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EuiPageTemplate, EuiSpacer } from '@elastic/eui'
import useLayoutMode, { TOUCH_TARGET } from '../hooks/useLayoutMode'
// The panels of the packages, one section of AdminPolicy each (docs/specs/amministrazione-sian-
// pacchetti.md §1.3, §2 E0 and F0; parere-ondata-g.md §0 G0-3; parere-ondata-h.md §0 H0-7, from
// the slot index of each wave H package). Contract of every panel:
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

// The sections in their order, with their panels (the legal thresholds under the compliance
// policy: a policy may be stricter than the law, never looser); wave F adds the bottling
// (ADM-3), the SIAN registry (ADM-4) and the by-products (ADM-6, labelled with its menu entry);
// wave G the pomace fields of the by-products (WG-S, after the pit's), then the quality (WG-Q),
// the spreading (WG-S), the e-invoicing (WG-F) and the HACCP (WG-H); wave H the own account (WH-P),
// the cooperative (WH-C), the booking (WH-B), the labels (WH-E) and the counter (WH-R). The plant
// section (WH-I, optional) stays hidden until WH-I builds its panel: it goes after the counter,
// `{ id: 'plant', panels: [PlantPolicyPanel] }` with the label admin_policies.tabs.plant.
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

// "Regole amministrative" (route /admin_policies, ADMINS): one tab per section of the
// administrative policy (`admin-policies-tab-<section>`), whose content is the panel of the
// package that owns the section (`admin-policies-panel-<section>`). A saved policy may change
// what the user is allowed to do (user.policy_roles of /auth/state/): onSaved reloads the user.
// The page itself calls no API.
export default function AdminPoliciesPage({ user, refreshUser }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
  const [tab, setTab] = useState(SECTIONS[0].id)
  const section = SECTIONS.find((item) => item.id === tab) ?? SECTIONS[0]
  const onSaved = () => {
    // the panel already saved: a failed reload of the user only leaves its policy_roles stale
    Promise.resolve(refreshUser?.()).catch((error) => console.warn('[AdminPoliciesPage] user reload failed', error))
  }

  return (
    <>
      <EuiPageTemplate.Header
        pageTitle={t('nav.admin_policies')}
        description={t('admin_policies.description')}
        tabs={SECTIONS.map((item) => ({
          label: t(item.label ?? `admin_policies.tabs.${item.id}`),
          isSelected: item.id === section.id,
          onClick: () => setTab(item.id),
          'data-test-subj': `admin-policies-tab-${item.id}`,
          css: target,
        }))}
      />
      <EuiPageTemplate.Section>
        <div data-test-subj={`admin-policies-panel-${section.id}`}>
          {section.panels.map((Panel, index) => (
            <Fragment key={`${section.id}-${index}`}>
              {index > 0 && <EuiSpacer size="l" />}
              <Panel user={user} onSaved={onSaved} />
            </Fragment>
          ))}
        </div>
      </EuiPageTemplate.Section>
    </>
  )
}
