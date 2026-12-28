import { useCallback, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Group } from '@mantine/core'
import { IconMapPin } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { useOnlineOnly } from '../../offline/OnlineOnly'
import { StatusBadge } from '../../ui'
import ProvenanceFlyout from './ProvenanceFlyout'
import { isProvenanceMissing } from './provenanceModel'
import { ProvenanceBadgeList } from './QueueProvenanceBadges'

// The provenance of a weighing: the row action `prov-open` with the weighing's badges (or "to
// be given"), its drawer, and onWeighingCreated, which opens the drawer on a weighing just
// created by hand and settles when it closes (the receipt waits for it). Online only; the
// server decides who may still edit (intake until validation, office until milling, then
// administrators).
//   ({ user, onChanged }) -> { actions, element, onWeighingCreated }
export default function useProvenanceActions({ user, onChanged } = {}) {
  const { t } = useTranslation()
  const { disabled: offline } = useOnlineOnly()
  const [target, setTarget] = useState(null)
  const settle = useRef(null)
  const allowed = can(user, 'provenance.edit')

  const open = useCallback((weighing) => {
    settle.current?.()
    return new Promise((resolve) => {
      settle.current = resolve
      setTarget(weighing)
    })
  }, [])

  const close = useCallback((saved) => {
    setTarget(null)
    const resolve = settle.current
    settle.current = null
    resolve?.(saved)
    if (saved) onChanged?.({ quiet: true })
  }, [onChanged])

  const actions = useMemo(() => {
    if (!allowed) return []
    const label = t('provenance.action')
    return [{
      name: (weighing) => (
        <Group component="span" display="inline-flex" gap={4} wrap="wrap">
          <span>{offline ? t('provenance.action_offline', { label }) : label}</span>
          {isProvenanceMissing(weighing.provenance)
            ? <StatusBadge tone="warning" data-test-subj="prov-badge-missing">{t('provenance.badge_missing')}</StatusBadge>
            : <ProvenanceBadgeList provenance={weighing.provenance} showCultivars />}
        </Group>
      ),
      description: t('provenance.action_description'),
      type: 'button',
      icon: IconMapPin,
      'data-test-subj': 'prov-open',
      available: (weighing) => Number.isInteger(weighing?.id) && !weighing.provisional,
      enabled: () => !offline,
      onClick: (weighing) => {
        open(weighing)
      },
    }]
  }, [allowed, offline, open, t])

  const onWeighingCreated = useCallback((weighing) => {
    if (!allowed || !Number.isInteger(weighing?.id)) return undefined
    return open(weighing)
  }, [allowed, open])

  const element = target ? <ProvenanceFlyout weighing={target} user={user} onClose={close} /> : null
  return { actions, element, onWeighingCreated }
}
