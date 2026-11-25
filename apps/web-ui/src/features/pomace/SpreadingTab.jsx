import { useTranslation } from 'react-i18next'
import { EuiEmptyPrompt } from '@elastic/eui'

// The "Spandimento" tab of the by-products page (docs/specs/parere-ondata-g.md §2.3 points 4-7,
// §2.6 S-08…S-13; on /byproducts?tab=spreading): the spreading plan of L. 574/1996.
// - the parcels (SpreadingParcel: cadastre, hectares, holder, the art. 5 exclusions with their
//   last check); the cadastre and the holder are personal data, for the STAFF only (S-16);
// - the notices to the municipality (SpreadingNotice) with the technical report;
// - the events (SpreadingEvent) with the m³ of the year per hectare against the limit of the
//   region's rule set; refusals by code (`notice_missing`, `notice_too_recent`,
//   `spreading_limit_exceeded`, `limit_missing`, `parcel_excluded`, `region_not_configured`).
// Owner: WG-S.
// Contract: { user }
//   mounted by ByProductsPage while its tab `byprod-tab-spreading` is open, never waiting for
//   the pit's articles; its own data, loading, empty and error states through lib/api.js;
//   writes with can(user, 'spreading.write'); onDataChanged(['spreading.']).
// Today (G0): the placeholder `spreading-placeholder`, no API call.
export default function SpreadingTab() {
  const { t } = useTranslation()
  return (
    <EuiEmptyPrompt
      iconType="layers"
      title={<h2>{t('byproducts.tabs.spreading')}</h2>}
      body={<p>{t('common.no_data_available')}</p>}
      data-test-subj="spreading-placeholder"
    />
  )
}
