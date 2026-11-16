import { useCallback, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EuiBadge } from '@elastic/eui'
import { can } from '../../capabilities'
import { useOnlineOnly } from '../../offline/OnlineOnly'
import ProvenanceFlyout from './ProvenanceFlyout'
import { isProvenanceMissing } from './provenanceModel'
import { ProvenanceBadgeList } from './QueueProvenanceBadges'

// Provenance of a weighing (docs/specs/fase-2-funzioni-competitor.md F2 and §5.5): the row
// action `prov-open` and its flyout in WeighingsPage. Owner: WP-PROV.
// Contract: ({ user, onChanged }) -> { actions, element, onWeighingCreated(weighing) }
//   actions            EuiTableAction[] appended to the weighing row actions: `prov-open`, for
//                      the intake roles on weighings the server knows (not the ones still in
//                      the outbox). Its label carries the weighing's BIO, DOP/IGP and cultivar
//                      badges, or "missing" when nothing is recorded: a weighing created
//                      offline never gets the automatic flyout (the page calls
//                      onWeighingCreated only for creations answered online), the badge says
//                      it still needs its provenance
//   element            the flyout (`prov-flyout`), or null
//   onWeighingCreated  opens the flyout on the weighing just created by hand; the Promise
//                      settles when the flyout closes (the receipt waits for it)
// Online only: the flyout reads and writes through the API (the server decides who may still
// edit: intake until validation, office until milling, then administrators).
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
        <span css={{ display: 'inline-flex', flexWrap: 'wrap', gap: 4, alignItems: 'center' }}>
          <span>{offline ? t('provenance.action_offline', { label }) : label}</span>
          {isProvenanceMissing(weighing.provenance)
            ? <EuiBadge color="warning" data-test-subj="prov-badge-missing">{t('provenance.badge_missing')}</EuiBadge>
            : <ProvenanceBadgeList provenance={weighing.provenance} showCultivars />}
        </span>
      ),
      description: t('provenance.action_description'),
      type: 'button',
      icon: 'mapMarker',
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
