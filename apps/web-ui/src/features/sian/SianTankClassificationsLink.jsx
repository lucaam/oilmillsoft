import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { EuiButtonEmpty } from '@elastic/eui'
import { can } from '../../capabilities'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'

// The registry's route (`sian_registry`): a literal path, as in SianDeadlinesPanel (importing
// routes.jsx from a feature is a cycle).
export const tankClassificationsLink = (tankId) => `/sian_registry?${new URLSearchParams({ tab: 'classifications', tank_id: String(tankId) })}`

// From a tank (the tank's flyout of the stock) to the classifications of its oil in the SIAN
// registry (`sian-tank-classifications`, fix round A1), for can(user, 'sian.read'): there the
// office classifies the oil "in attesa di classificazione" after the analysis.
// Props: { tank, user }
export default function SianTankClassificationsLink({ tank, user }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { touch } = useLayoutMode()
  if (!tank?.id || !can(user, 'sian.read')) return null
  return (
    <EuiButtonEmpty iconType="tag" css={touch ? TOUCH_TARGET : undefined} onClick={() => navigate(tankClassificationsLink(tank.id))}
      data-test-subj="sian-tank-classifications">
      {t('sian.classifications.from_tank')}
    </EuiButtonEmpty>
  )
}
