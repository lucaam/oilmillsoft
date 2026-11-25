import { useTranslation } from 'react-i18next'
import { EuiPageTemplate } from '@elastic/eui'

// Placeholder of the light HACCP (docs/specs/parere-ondata-g.md §4, decisions at the top: a page
// of its own), route /haccp for the STAFF: WG-H builds it here, with its own tabs
// (`haccp-tab-<id>`), for instance:
// - the registers of §4.2 (seeded HaccpRegisterType, each one can be switched on) and their
//   entries: instant, area or equipment, values, outcome, operator, notes, attachment;
// - the non-conformities with their corrective action (closing without one is refused,
//   `corrective_action_required`) and the lots, tanks or partite involved;
// - the compliance documents with their expiry (the plan, MOCA declarations, calibrations,
//   water analyses); the staff training holds personal data: the ADMINS only (§4.2).
// Writes with can(user, 'haccp.write'), the HACCP policy in "Regole amministrative"
// (HaccpPolicyPanel, haccp.policy). An entry in the future is refused; a KO outcome without a
// non-conformity is a warning (`ko_without_nc`); `onDataChanged(['haccp.'])`. Until then it calls
// no API.
export default function HaccpPage() {
  const { t } = useTranslation()
  return (
    <EuiPageTemplate.EmptyPrompt
      iconType="checkCircle"
      title={<h2>{t('nav.haccp')}</h2>}
      body={<p>{t('common.no_data_available')}</p>}
      data-test-subj="haccp-placeholder"
    />
  )
}
