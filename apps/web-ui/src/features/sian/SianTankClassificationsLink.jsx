import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { Button } from '@mantine/core'
import { IconTag } from '@tabler/icons-react'
import { can } from '../../capabilities'

// The registry's route (`sian_registry`): a literal path, as in SianDeadlinesPanel (importing
// routes.jsx from a feature is a cycle).
export const tankClassificationsLink = (tankId) => `/sian_registry?${new URLSearchParams({ tab: 'classifications', tank_id: String(tankId) })}`

// From a tank (the tank's flyout of the stock) to the classifications of its oil in the SIAN
// registry (`sian-tank-classifications`), for can(user, 'sian.read'): there the office classifies
// the oil "in attesa di classificazione" after the analysis.
export default function SianTankClassificationsLink({ tank, user }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  if (!tank?.id || !can(user, 'sian.read')) return null
  return (
    <Button variant="subtle" leftSection={<IconTag size={16} />} onClick={() => navigate(tankClassificationsLink(tank.id))} data-test-subj="sian-tank-classifications">
      {t('sian.classifications.from_tank')}
    </Button>
  )
}
