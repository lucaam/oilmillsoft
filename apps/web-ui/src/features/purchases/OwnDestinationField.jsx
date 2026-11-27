import { useTranslation } from 'react-i18next'
import { EuiCallOut, EuiFormRow, EuiSpacer, EuiSuperSelect, EuiText } from '@elastic/eui'
import { can } from '../../capabilities'
import useLayoutMode from '../../hooks/useLayoutMode'
import { describeError } from '../../lib/api'
import { litersText, tankLabel } from '../stock/stockFormat'
import useStockTanks from '../stock/useStockTanks'
import { reservedForCustomers } from './purchasesModel'

const TOUCH_SELECT = { '.euiFormControlLayout, .euiSuperSelectControl': { minHeight: 48 } }

// Where the oil of an own partita goes when it is completed (WH-P, docs/specs/parere-ondata-h.md
// §1.2 point 5): always a tank of the mill (destination `own`, owner null), its B3 (or B0 + B1/B2)
// drafted by the server. The tank (`own-destination-tank`, with code, name and free litres) is
// required: without one the server answers 400 tank_required (a reopened milling keeps its tank);
// a tank reserved to the customers' oil (`reserved_for: third_party`) gives the warning
// tank_reserved_mismatch in the answer: it is said in the option and under the field
// (`own-destination-reserved`) before the completion, never a block. Without `reserved_for` (a
// backend before it) nothing is said here, and the answer's warning still comes.
// Contract (as stock MillingDestinationField, which hands an own partita here):
//   { ticket, value: { destination, tank_id }, onChange(value), user, isInvalid, error }
//   onChange({ destination: 'own', tank_id }) once a tank is chosen; nothing is sent before.
// No autoFocus: the oil field has the focus (and no keyboard opens on the tablet).
export default function OwnDestinationField({ ticket, value, onChange, user, isInvalid = false, error = null }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const allowed = can(user, 'milling.destination')
  const { active, loading, error: tanksError } = useStockTanks({ enabled: allowed })
  if (!allowed) return null
  const current = ticket?.batch?.storage_tank ?? null
  const choices = current?.id && !active.some((tank) => tank.id === current.id) ? [...active, current] : active
  const tankId = value?.tank_id ?? current?.id ?? null
  const serverError = isInvalid ? error : null
  const options = choices.map((tank) => ({
    value: String(tank.id),
    inputDisplay: tankLabel(tank),
    dropdownDisplay: (
      <>
        <strong>{tankLabel(tank)}</strong>
        <EuiText size="xs" color="subdued">
          <p>{[tank.name, tank.free_liters != null ? t('stock.destination.free', { liters: litersText(tank.free_liters) }) : null,
            reservedForCustomers(tank) ? t('purchases.tanks.reserved_third_party') : null].filter(Boolean).join(' · ')}</p>
        </EuiText>
      </>
    ),
    'data-test-subj': `own-destination-tank-option-${tank.code}`,
  }))
  const errors = [...(!tankId ? [t('purchases.partite.tank_required')] : []), ...(serverError ? [serverError] : [])]
  const chosen = tankId ? choices.find((tank) => String(tank.id) === String(tankId)) ?? null : null

  return (
    <div data-test-subj="own-destination-field" data-loading={loading ? 'true' : undefined}>
      <EuiSpacer size="s" />
      <EuiFormRow
        label={t('purchases.partite.destination')}
        fullWidth
        helpText={tanksError ? describeError(tanksError, t('stock.destination.tanks_failed')) : t('purchases.partite.destination_help')}
        isInvalid={errors.length > 0}
        error={errors.length > 0 ? errors : undefined}
        css={touch ? TOUCH_SELECT : undefined}
      >
        <EuiSuperSelect
          fullWidth
          data-test-subj="own-destination-tank"
          options={options}
          valueOfSelected={tankId ? String(tankId) : ''}
          placeholder={t('stock.destination.tank_placeholder')}
          onChange={(next) => onChange?.({ destination: 'own', tank_id: Number(next) })}
          isInvalid={errors.length > 0}
          isLoading={loading}
          hasDividers
        />
      </EuiFormRow>
      {reservedForCustomers(chosen) && (
        <EuiCallOut size="s" color="warning" iconType="warning" data-test-subj="own-destination-reserved"
          title={t('purchases.tanks.reserved_warning', { tank: tankLabel(chosen) })}>
          <p>{t('purchases.tanks.reserved_own_help')}</p>
        </EuiCallOut>
      )}
    </div>
  )
}
