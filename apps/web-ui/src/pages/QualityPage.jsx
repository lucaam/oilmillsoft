import { useTranslation } from 'react-i18next'
import { EuiPageTemplate } from '@elastic/eui'

// Placeholder of the oil quality (docs/specs/parere-ondata-g.md §1, decisions at the top: a page
// of its own), route /quality for the STAFF (can(user, 'quality.read')): WG-Q builds it here, with
// its own tabs (`quality-tab-<id>`), for instance:
// - the samples (§1.2 "Campionamento": code per campaign, tank and owner or partita, batch or
//   lot, kg represented, method, aliquots and seals, laboratory and sending date, purpose);
// - the analyses with the proposed category (services/quality.category_for), the category of the
//   laboratory, the certificate (downloaded by the STAFF, never under MEDIA) and its void;
// - the laboratories (ISO/IEC 17025 accreditation) and the tasting panels (recognition);
// - the milling temperatures and the cold extraction ("a freddo": eligibility per batch, the
//   declaration), the tank sign and the classification deadlines.
// Writes with can(user, 'quality.write'), the quality policy in "Regole amministrative"
// (QualityPolicyPanel, quality.policy). Refusals and warnings by code (§1.4); no undo on an
// analysis (it is voided); `onDataChanged(['quality.'])`. Until then it calls no API.
export default function QualityPage() {
  const { t } = useTranslation()
  return (
    <EuiPageTemplate.EmptyPrompt
      iconType="inspect"
      title={<h2>{t('nav.quality')}</h2>}
      body={<p>{t('common.no_data_available')}</p>}
      data-test-subj="quality-placeholder"
    />
  )
}
