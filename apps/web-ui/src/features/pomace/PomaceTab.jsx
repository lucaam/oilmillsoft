import { useTranslation } from 'react-i18next'
import { EuiEmptyPrompt } from '@elastic/eui'

// The "Sansa" tab of the by-products page (docs/specs/parere-ondata-g.md §2.2, §2.4, §2.6; the
// orchestrator's decision: next to the pit, on /byproducts?tab=pomace): the pomace register.
// - the theoretical production of each completed milling (olives_kg x sian_pomace_percent, no
//   SIAN draft) and the physical stock from the exit weighings and the inventories;
// - the exits by destination (G3, G4, G5, G9: drafts `pomace:<id>` with pomace_kg), with the
//   weighing, the DDT of the pomace and the counterparty; the inventory (G6, G7:
//   `pomace_inventory:<id>`);
// - the refusals and warnings of §2.5 (`pomace_percent_missing`, `counterparty_required`,
//   `fir_required`; `pomace_theoretical_negative`).
// Owner: WG-S.
// Contract: { user }
//   mounted by ByProductsPage while its tab `byprod-tab-pomace` is open, never waiting for the
//   pit's articles (their loading or error is not this tab's); it loads its own data through
//   lib/api.js with its own loading, empty and error states, writes with
//   can(user, 'byproducts.pomace') and reloads on onDataChanged(['pomace.']).
// Today (G0): the placeholder `pomace-placeholder`, no API call.
export default function PomaceTab() {
  const { t } = useTranslation()
  return (
    <EuiEmptyPrompt
      iconType="layers"
      title={<h2>{t('byproducts.tabs.pomace')}</h2>}
      body={<p>{t('common.no_data_available')}</p>}
      data-test-subj="pomace-placeholder"
    />
  )
}
