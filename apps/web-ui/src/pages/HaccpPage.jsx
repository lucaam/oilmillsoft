import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { EuiCallOut, EuiPageTemplate, EuiSpacer } from '@elastic/eui'
import useLayoutMode, { TOUCH_TARGET } from '../hooks/useLayoutMode'
import DocumentsTab from '../features/haccp/DocumentsTab'
import NonConformitiesTab from '../features/haccp/NonConformitiesTab'
import RegistersTab from '../features/haccp/RegistersTab'
import TemperaturesTab from '../features/haccp/TemperaturesTab'

const TABS = Object.freeze(['registers', 'non_conformities', 'documents', 'temperatures'])

// The light HACCP (docs/specs/parere-ondata-g.md §4, decisions at the top: a page of its own),
// route /haccp for the STAFF, one tab each (`haccp-tab-<id>`, `?tab=`):
//   "Registri" (`haccp-tab-registers`): the registers of §4.2 (obligation or good practice, active
//     or not, the frequency, the warnings) and the entries of the one chosen, with the structured
//     fields its register declares; a KO outcome without a non-conformity is a warning with the
//     pre-filled proposal (H-01); an entry is voided with a reason, never edited;
//   "Non conformità" (`haccp-tab-non_conformities`): numbered per year, with the tanks, lots and
//     partite involved, closed only with a corrective action (H-02), the DDT of their lots (H-04);
//   "Documenti" (`haccp-tab-documents`): the plan, the water analyses, the contracts, the MOCA
//     declarations, the calibrations with their expiry; the training certificates name a person:
//     the ADMINS see them (can(user, 'haccp.training')), the office their counts only;
//   "Temperature" (`haccp-tab-temperatures`): the millings' readings (read only, WG-Q's) and the
//     storage room's entries.
// Writes with can(user, 'haccp.write'), online only; activation, frequencies, thresholds and
// retention in "Regole amministrative" (HaccpPolicyPanel). No undo: entries and documents are
// voided. The tabs reload on the `haccp.` events.
export default function HaccpPage({ user }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const [params, setParams] = useSearchParams()
  const tab = TABS.includes(params.get('tab')) ? params.get('tab') : TABS[0]
  const selectTab = (next) => setParams((previous) => {
    const updated = new URLSearchParams(previous)
    updated.set('tab', next)
    return updated
  }, { replace: true })

  return (
    <div data-test-subj="haccp-page">
      <EuiPageTemplate.Header
        pageTitle={t('nav.haccp')}
        description={t('haccp.page.description')}
        tabs={TABS.map((id) => ({
          label: t(`haccp.page.tab_${id}`),
          isSelected: id === tab,
          onClick: () => selectTab(id),
          'data-test-subj': `haccp-tab-${id}`,
          css: touch ? TOUCH_TARGET : undefined,
        }))}
      />
      <EuiPageTemplate.Section>
        <EuiCallOut size="s" iconType="iInCircle" title={t('haccp.page.unverified')} data-test-subj="haccp-unverified-notice" />
        <EuiSpacer size="m" />
        {tab === 'registers' && <RegistersTab user={user} onOpenTab={selectTab} />}
        {tab === 'non_conformities' && <NonConformitiesTab user={user} />}
        {tab === 'documents' && <DocumentsTab user={user} />}
        {tab === 'temperatures' && <TemperaturesTab user={user} />}
      </EuiPageTemplate.Section>
    </div>
  )
}
