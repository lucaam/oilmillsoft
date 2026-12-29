import { useTranslation } from 'react-i18next'
import { Box, Combobox, Input, InputBase, Loader, ScrollArea, Stack, Text, useCombobox } from '@mantine/core'
import { can } from '../../capabilities'
import { describeError } from '../../lib/api'
import { Notice } from '../../ui'
import { litersText, tankLabel } from '../stock/stockFormat'
import useStockTanks from '../stock/useStockTanks'
import { reservedForCustomers } from './purchasesModel'

// Where the oil of an own partita goes when it is completed: always a tank of the mill (destination
// `own`, its B3 drafted by the server), required (400 tank_required otherwise; a reopened milling
// keeps its tank). A tank reserved to the customers' oil is said in its option and under the field
// before the completion, never a block (the answer brings the warning tank_reserved_mismatch).
// As stock MillingDestinationField, which hands an own partita here:
//   { ticket, value: { destination, tank_id }, onChange(value), user, isInvalid, error }
// onChange({ destination: 'own', tank_id }) once a tank is chosen. The list opens in place: the
// field also sits in dialogs that are not Mantine's. No autoFocus: the oil field has the focus.
export default function OwnDestinationField({ ticket, value, onChange, user, isInvalid = false, error = null }) {
  const { t } = useTranslation()
  const allowed = can(user, 'milling.destination')
  const { active, loading, error: tanksError } = useStockTanks({ enabled: allowed })
  const combobox = useCombobox({ onDropdownClose: () => combobox.resetSelectedOption() })
  if (!allowed) return null
  const current = ticket?.batch?.storage_tank ?? null
  const choices = current?.id && !active.some((tank) => tank.id === current.id) ? [...active, current] : active
  const tankId = value?.tank_id ?? current?.id ?? null
  const errors = [...(!tankId ? [t('purchases.partite.tank_required')] : []), ...(isInvalid && error ? [error] : [])]
  const chosen = tankId ? choices.find((tank) => String(tank.id) === String(tankId)) ?? null : null
  const help = tanksError ? describeError(tanksError, t('stock.destination.tanks_failed')) : t('purchases.partite.destination_help')

  return (
    <Stack gap="xs" mt="xs" data-test-subj="own-destination-field" data-loading={loading ? 'true' : undefined}>
      <Combobox
        store={combobox}
        withinPortal={false}
        floatingStrategy="fixed"
        onOptionSubmit={(next) => {
          onChange?.({ destination: 'own', tank_id: Number(next) })
          combobox.closeDropdown()
        }}
      >
        <Combobox.Target>
          <InputBase
            component="button"
            type="button"
            pointer
            label={t('purchases.partite.destination')}
            description={help}
            error={errors.length > 0 ? errors.map((text) => <div key={text}>{text}</div>) : null}
            rightSection={loading ? <Loader size="xs" /> : <Combobox.Chevron />}
            rightSectionPointerEvents="none"
            onClick={() => combobox.toggleDropdown()}
            data-test-subj="own-destination-tank"
          >
            {chosen ? tankLabel(chosen) : <Input.Placeholder>{t('stock.destination.tank_placeholder')}</Input.Placeholder>}
          </InputBase>
        </Combobox.Target>
        <Combobox.Dropdown>
          <Combobox.Options>
            <ScrollArea.Autosize mah={280} type="scroll">
              {choices.map((tank) => (
                <Combobox.Option key={tank.id} value={String(tank.id)} active={String(tank.id) === String(tankId)}
                  data-test-subj={`own-destination-tank-option-${tank.code}`}>
                  <Box>
                    <Text size="sm" fw={600}>{tankLabel(tank)}</Text>
                    <Text size="xs" c="dimmed">
                      {[tank.name, tank.free_liters != null ? t('stock.destination.free', { liters: litersText(tank.free_liters) }) : null,
                        reservedForCustomers(tank) ? t('purchases.tanks.reserved_third_party') : null].filter(Boolean).join(' · ')}
                    </Text>
                  </Box>
                </Combobox.Option>
              ))}
            </ScrollArea.Autosize>
          </Combobox.Options>
        </Combobox.Dropdown>
      </Combobox>
      {reservedForCustomers(chosen) && (
        <Notice tone="warning" title={t('purchases.tanks.reserved_warning', { tank: tankLabel(chosen) })} data-test-subj="own-destination-reserved">
          {t('purchases.tanks.reserved_own_help')}
        </Notice>
      )}
    </Stack>
  )
}
