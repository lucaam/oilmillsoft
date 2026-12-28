import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import AnalysesTab from '../features/quality/AnalysesTab'
import LinesTab from '../features/quality/LinesTab'
import MillingsTab from '../features/quality/MillingsTab'
import QualityTanksTab from '../features/quality/QualityTanksTab'
import RegistriesTab from '../features/quality/RegistriesTab'
import SamplesTab from '../features/quality/SamplesTab'
import { paths, qualityErrorText } from '../features/quality/qualityApi'
import { fetchAll, onDataChanged } from '../lib/api'
import { Page, useTabParam } from '../ui'

// The quality of the oil, for the STAFF (can(user, 'quality.read')), one tab each (`?tab=`): the
// tanks, the samples, the analyses, the millings with their temperatures, the laboratories and
// panels, the processing lines. The writes need can(user, 'quality.write') (the lines
// can(user, 'quality.policy')); the policy is in "Regole amministrative". The laboratories and
// panels are loaded here once for the tabs that choose them, again on the quality events. No
// undo: what is wrong is voided.
const TABS = Object.freeze(['tanks', 'samples', 'analyses', 'millings', 'registries', 'lines'])

export default function QualityPage({ user }) {
  const { t } = useTranslation()
  const [tab, setTab] = useTabParam(TABS)
  const [laboratories, setLaboratories] = useState([])
  const [panels, setPanels] = useState([])
  const [registryError, setRegistryError] = useState('')

  const loadRegistries = useCallback(async () => {
    try {
      const [labs, tasting] = await Promise.all([fetchAll(paths.laboratories), fetchAll(paths.panels)])
      setLaboratories(labs)
      setPanels(tasting)
      setRegistryError('')
    } catch (err) {
      if (err?.name === 'AbortError') return
      setRegistryError(qualityErrorText(err, 'quality.registries.load_failed'))
    }
  }, [])
  useEffect(() => { loadRegistries() }, [loadRegistries])
  useEffect(() => onDataChanged(['quality.'], loadRegistries), [loadRegistries])

  let content
  if (tab === 'samples') content = <SamplesTab user={user} laboratories={laboratories} />
  else if (tab === 'analyses') content = <AnalysesTab user={user} laboratories={laboratories} panels={panels} />
  else if (tab === 'millings') content = <MillingsTab user={user} />
  else if (tab === 'registries') content = <RegistriesTab user={user} laboratories={laboratories} panels={panels} error={registryError} onChanged={loadRegistries} />
  else if (tab === 'lines') content = <LinesTab user={user} />
  else content = <QualityTanksTab user={user} />

  return (
    <Page
      title={t('nav.quality')}
      description={t('quality.description')}
      tabs={TABS.map((id) => ({ value: id, label: t(`quality.tabs.${id}`), 'data-test-subj': `quality-tab-${id}` }))}
      tab={tab}
      onTabChange={setTab}
      help="quality"
      data-test-subj="quality-page"
    >
      {content}
    </Page>
  )
}
