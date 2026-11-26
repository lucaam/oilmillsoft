import { useTranslation } from 'react-i18next'
import { EuiPageTemplate } from '@elastic/eui'

// Placeholder of the cooperative (docs/specs/parere-ondata-h.md §2, decisions at the top: off by
// default), route /cooperative for the STAFF: WH-C builds it here, with its own tabs
// (`cooperative-tab-<id>`, `?tab=`), for instance:
// - the members' register (Member, MemberShareMovement): personal and economic data, for the
//   ADMINS only (can(user, 'cooperative.members'); the server answers 403 to the office);
// - the contributions (OliveIntake `contribution` in an `own` partita) and the commitments of the
//   campaign (MemberCommitment);
// - the settlement plans by pool, the advances, the balances and the ristorni
//   (can(user, 'cooperative.settlement'), ADMINS), paid with the SupplierPayment of WH-P.
// While cooperative_mode is off (the default) the page shows its "off" state
// (`cooperative-off`), as the spreading tab of the by-products does (`spreading-off`). The
// cooperative policy is in "Regole amministrative" (features/cooperative CooperativePolicyPanel,
// cooperative.policy). Never a member's name in an event or in the audit (§2.2 point 2). Until
// then it calls no API.
export default function CooperativePage() {
  const { t } = useTranslation()
  return (
    <EuiPageTemplate.EmptyPrompt
      iconType="cluster"
      title={<h2>{t('nav.cooperative')}</h2>}
      body={<p>{t('common.no_data_available')}</p>}
      data-test-subj="cooperative-placeholder"
    />
  )
}
