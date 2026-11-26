import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { EuiPageTemplate } from '@elastic/eui'
import AnalysesTab from '../features/quality/AnalysesTab'
import LinesTab from '../features/quality/LinesTab'
import MillingsTab from '../features/quality/MillingsTab'
import QualityTanksTab from '../features/quality/QualityTanksTab'
import RegistriesTab from '../features/quality/RegistriesTab'
import SamplesTab from '../features/quality/SamplesTab'
import { paths, qualityErrorText } from '../features/quality/qualityApi'
import useLayoutMode, { TOUCH_TARGET } from '../hooks/useLayoutMode'
import { fetchAll, onDataChanged } from '../lib/api'

// The quality of the oil (docs/specs/parere-ondata-g.md §1, decisions at the top: a page of its
// own), route /quality for the STAFF (can(user, 'quality.read')). Tabs (`quality-tab-<id>`, `?tab=`):
// - "Botti" (`tanks`): the oil of each tank, its category, its classification deadline and stage,
//   the "a freddo", the sign (QualityTanksTab);
// - "Campioni" (`samples`): code per campaign, subject, purpose, laboratory and shipping (SamplesTab);
// - "Analisi" (`analyses`): the test reports with the category table A proposes, the certificate
//   in the protected archive, the void (AnalysesTab);
// - "Moliture e temperature" (`millings`): the eligibility to the "a freddo" and the readings
//   (MillingsTab);
// - "Laboratori e panel" (`registries`): accreditation and recognition (RegistriesTab);
// - "Linee" (`lines`): the processing lines and their extraction system, edited by the ADMINS
//   (LinesTab).
// The writes need can(user, 'quality.write') (the lines can(user, 'quality.policy')); the policy
// is in "Regole amministrative" (QualityPolicyPanel). The laboratories and panels are loaded here
// once for the tabs that choose them, again on the quality events. No undo: what is wrong is voided.
const TABS = Object.freeze(['tanks', 'samples', 'analyses', 'millings', 'registries', 'lines'])

export default function QualityPage({ user }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
  const [params, setParams] = useSearchParams()
  const tab = TABS.includes(params.get('tab')) ? params.get('tab') : 'tanks'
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

  const selectTab = (next) => setParams((previous) => {
    const updated = new URLSearchParams(previous)
    updated.set('tab', next)
    return updated
  }, { replace: true })

  let content
  if (tab === 'samples') content = <SamplesTab user={user} laboratories={laboratories} />
  else if (tab === 'analyses') content = <AnalysesTab user={user} laboratories={laboratories} panels={panels} />
  else if (tab === 'millings') content = <MillingsTab user={user} />
  else if (tab === 'registries') content = <RegistriesTab user={user} laboratories={laboratories} panels={panels} error={registryError} onChanged={loadRegistries} />
  else if (tab === 'lines') content = <LinesTab user={user} />
  else content = <QualityTanksTab user={user} />

  return (
    <div data-test-subj="quality-page">
      <EuiPageTemplate.Header
        pageTitle={t('nav.quality')}
        description={t('quality.description')}
        tabs={TABS.map((id) => ({
          label: t(`quality.tabs.${id}`),
          isSelected: id === tab,
          onClick: () => selectTab(id),
          'data-test-subj': `quality-tab-${id}`,
          css: target,
        }))}
      />
      <EuiPageTemplate.Section>{content}</EuiPageTemplate.Section>
    </div>
  )
}
