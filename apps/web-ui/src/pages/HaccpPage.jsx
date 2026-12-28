import { useTranslation } from 'react-i18next'
import DocumentsTab from '../features/haccp/DocumentsTab'
import NonConformitiesTab from '../features/haccp/NonConformitiesTab'
import RegistersTab from '../features/haccp/RegistersTab'
import TemperaturesTab from '../features/haccp/TemperaturesTab'
import { Notice, Page, useTabParam } from '../ui'

const TABS = Object.freeze(['registers', 'non_conformities', 'documents', 'temperatures'])

// The light HACCP for the STAFF, one tab each (`?tab=`): the registers with their entries, the
// non-conformities closed only with a corrective action, the documents with their expiry (the
// training certificates name a person: the ADMINS see them, the office their counts), the
// temperatures of the millings (read only) and of the storage room. Writes with
// can(user, 'haccp.write'), online only; the rules in "Regole amministrative". No undo: entries
// and documents are voided. The tabs reload on the `haccp.` events.
export default function HaccpPage({ user }) {
  const { t } = useTranslation()
  const [tab, setTab] = useTabParam(TABS)

  return (
    <Page
      title={t('nav.haccp')}
      description={t('haccp.page.description')}
      tabs={TABS.map((id) => ({ value: id, label: t(`haccp.page.tab_${id}`), 'data-test-subj': `haccp-tab-${id}` }))}
      tab={tab}
      onTabChange={setTab}
      help="haccp"
      data-test-subj="haccp-page"
    >
      <Notice tone="info" title={t('haccp.page.unverified')} data-test-subj="haccp-unverified-notice" />
      {tab === 'registers' && <RegistersTab user={user} onOpenTab={setTab} />}
      {tab === 'non_conformities' && <NonConformitiesTab user={user} />}
      {tab === 'documents' && <DocumentsTab user={user} />}
      {tab === 'temperatures' && <TemperaturesTab user={user} />}
    </Page>
  )
}
