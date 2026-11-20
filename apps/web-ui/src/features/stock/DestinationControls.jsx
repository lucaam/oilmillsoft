import { useTranslation } from 'react-i18next'
import { EuiButtonGroup, EuiCallOut, EuiFormRow, EuiSpacer, EuiSuperSelect, EuiText } from '@elastic/eui'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { describeError } from '../../lib/api'
import { litersText, mixedOrigin, tankLabel } from './stockFormat'

const TOUCH_SELECT = { '.euiFormControlLayout, .euiSuperSelectControl': { minHeight: 48 } }

// The destination of a milling as controls (MillingDestinationField, the badge's modal):
// T0A "Restituzione immediata" or T0B "In deposito" (`stock-destination`) and, for T0B, the tank
// (`stock-destination-tank`: label, name, free litres). value { destination, tank_id }; onChange
// gets the whole new value. A T0B without a tank is invalid. `error`: a refusal of the server,
// shown on the last row. The mixed-origin warning comes before the server's refusal: the oil
// of this partita and the oil in the chosen tank have a different provenance (BIO, DOP/IGP).
// The tablet sees no owner of a tank here, only its free litres.
export default function DestinationControls({
  ticket,
  value,
  onChange,
  tanks,
  tanksLoading = false,
  tanksError = null,
  isInvalid = false,
  error = null,
  disabled = false,
  currentTank = null,
  mixedHint,
}) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const destination = value?.destination ?? null
  const tankId = value?.tank_id ?? null
  const t0b = destination === 't0b'
  // the tank the oil is in now stays a choice even when the list leaves it out (retired since)
  const choices = currentTank?.id && !(tanks || []).some((item) => item.id === currentTank.id) ? [...(tanks || []), currentTank] : (tanks || [])
  const tank = t0b ? choices.find((item) => item.id === tankId) ?? null : null
  const missingTank = t0b && !tankId
  const mixed = Boolean(tank) && mixedOrigin(tank.origins, ticket?.provenance)
  const serverError = isInvalid ? error : null

  const options = choices.map((item) => ({
    value: String(item.id),
    inputDisplay: tankLabel(item),
    dropdownDisplay: (
      <>
        <strong>{tankLabel(item)}</strong>
        <EuiText size="xs" color="subdued">
          <p>{[item.name, t('stock.destination.free', { liters: litersText(item.free_liters) })].filter(Boolean).join(' · ')}</p>
        </EuiText>
      </>
    ),
    'data-test-subj': `stock-destination-tank-option-${item.code}`,
  }))

  const tankErrors = []
  if (missingTank) tankErrors.push(t('stock.destination.tank_required'))
  if (serverError) tankErrors.push(serverError)

  return (
    <>
      <EuiFormRow
        label={t('stock.destination.label')}
        fullWidth
        isInvalid={Boolean(serverError) && !t0b}
        error={!t0b && serverError ? serverError : undefined}
      >
        <EuiButtonGroup
          legend={t('stock.destination.label')}
          data-test-subj="stock-destination"
          buttonSize={touch ? 'm' : 'compressed'}
          isFullWidth
          isDisabled={disabled}
          idSelected={destination ?? ''}
          onChange={(id) => onChange?.({ destination: id, tank_id: id === 't0b' ? tankId : null })}
          css={touch ? { '.euiButtonGroupButton': TOUCH_TARGET } : undefined}
          options={[
            { id: 't0a', label: t('stock.destination.t0a'), 'data-test-subj': 'stock-destination-t0a' },
            { id: 't0b', label: t('stock.destination.t0b'), 'data-test-subj': 'stock-destination-t0b' },
          ]}
        />
      </EuiFormRow>
      {t0b && (
        <EuiFormRow
          label={t('stock.destination.tank')}
          fullWidth
          isInvalid={tankErrors.length > 0}
          error={tankErrors.length > 0 ? tankErrors : undefined}
          helpText={tanksError ? describeError(tanksError, t('stock.destination.tanks_failed')) : !tanksLoading && options.length === 0 ? t('stock.destination.no_tanks') : undefined}
          css={touch ? TOUCH_SELECT : undefined}
        >
          <EuiSuperSelect
            fullWidth
            data-test-subj="stock-destination-tank"
            options={options}
            valueOfSelected={tankId ? String(tankId) : ''}
            placeholder={t('stock.destination.tank_placeholder')}
            onChange={(next) => onChange?.({ destination: 't0b', tank_id: Number(next) })}
            isInvalid={tankErrors.length > 0}
            isLoading={tanksLoading}
            disabled={disabled}
            hasDividers
          />
        </EuiFormRow>
      )}
      {mixed && (
        <>
          <EuiSpacer size="s" />
          <EuiCallOut
            size="s"
            color="warning"
            iconType="warning"
            title={t('stock.destination.mixed_origin', { tank: tankLabel(tank) })}
            data-test-subj="stock-destination-mixed-origin"
          >
            <p>{mixedHint ?? t('stock.destination.mixed_origin_hint')}</p>
          </EuiCallOut>
        </>
      )}
    </>
  )
}
