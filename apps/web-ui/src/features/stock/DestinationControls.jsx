import { useTranslation } from 'react-i18next'
import { Alert, Box, Button, Combobox, Input, InputBase, Loader, ScrollArea, Stack, Text, useCombobox } from '@mantine/core'
import { IconAlertTriangle } from '@tabler/icons-react'
import { describeError } from '../../lib/api'
import { litersText, mixedOrigin, tankLabel } from './stockFormat'

// The destination of a milling as controls (MillingDestinationField, the badge's modal):
// T0A "Restituzione immediata" or T0B "In deposito" and, for T0B, the tank (label, name, free
// litres). value { destination, tank_id }; onChange gets the whole new value. A T0B without a
// tank is invalid. `error`: a refusal of the server, shown on the last field. The mixed-origin
// warning comes before the server's refusal: the oil of this partita and the oil in the chosen
// tank have a different provenance (BIO, DOP/IGP). The tablet sees no owner of a tank here.
// The tank's list opens in place, not in a portal: the controls also sit in dialogs still on EUI.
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
  const combobox = useCombobox({ onDropdownClose: () => combobox.resetSelectedOption() })
  const destination = value?.destination ?? null
  const tankId = value?.tank_id ?? null
  const t0b = destination === 't0b'
  // the tank the oil is in now stays a choice even when the list leaves it out (retired since)
  const choices = currentTank?.id && !(tanks || []).some((item) => item.id === currentTank.id) ? [...(tanks || []), currentTank] : (tanks || [])
  const tank = t0b ? choices.find((item) => item.id === tankId) ?? null : null
  const missingTank = t0b && !tankId
  const mixed = Boolean(tank) && mixedOrigin(tank.origins, ticket?.provenance)
  const serverError = isInvalid ? error : null

  const tankErrors = []
  if (missingTank) tankErrors.push(t('stock.destination.tank_required'))
  if (serverError) tankErrors.push(serverError)
  const tankHelp = tanksError
    ? describeError(tanksError, t('stock.destination.tanks_failed'))
    : !tanksLoading && choices.length === 0 ? t('stock.destination.no_tanks') : undefined

  return (
    <Stack gap="sm">
      <Input.Wrapper label={t('stock.destination.label')} error={!t0b && serverError ? serverError : null}>
        <Button.Group role="group" aria-label={t('stock.destination.label')} data-test-subj="stock-destination">
          {[['t0a', t('stock.destination.t0a'), 'stock-destination-t0a'], ['t0b', t('stock.destination.t0b'), 'stock-destination-t0b']].map(([id, label, subject]) => (
            <Button
              key={id}
              flex={1}
              variant={destination === id ? 'filled' : 'default'}
              aria-pressed={destination === id}
              disabled={disabled}
              onClick={() => onChange?.({ destination: id, tank_id: id === 't0b' ? tankId : null })}
              data-test-subj={subject}
            >
              {label}
            </Button>
          ))}
        </Button.Group>
      </Input.Wrapper>
      {t0b && (
        <Combobox
          store={combobox}
          withinPortal={false}
          floatingStrategy="fixed"
          disabled={disabled}
          onOptionSubmit={(next) => {
            onChange?.({ destination: 't0b', tank_id: Number(next) })
            combobox.closeDropdown()
          }}
        >
          <Combobox.Target>
            <InputBase
              component="button"
              type="button"
              pointer
              label={t('stock.destination.tank')}
              description={tankHelp}
              error={tankErrors.length > 0 ? tankErrors.map((text) => <div key={text}>{text}</div>) : null}
              rightSection={tanksLoading ? <Loader size="xs" /> : <Combobox.Chevron />}
              rightSectionPointerEvents="none"
              disabled={disabled}
              onClick={() => combobox.toggleDropdown()}
              data-test-subj="stock-destination-tank"
            >
              {tank ? tankLabel(tank) : <Input.Placeholder>{t('stock.destination.tank_placeholder')}</Input.Placeholder>}
            </InputBase>
          </Combobox.Target>
          <Combobox.Dropdown>
            <Combobox.Options>
              <ScrollArea.Autosize mah={280} type="scroll">
                {choices.map((item) => (
                  <Combobox.Option key={item.id} value={String(item.id)} active={item.id === tankId} data-test-subj={`stock-destination-tank-option-${item.code}`}>
                    <Box>
                      <Text size="sm" fw={600}>{tankLabel(item)}</Text>
                      <Text size="xs" c="dimmed">{[item.name, t('stock.destination.free', { liters: litersText(item.free_liters) })].filter(Boolean).join(' · ')}</Text>
                    </Box>
                  </Combobox.Option>
                ))}
              </ScrollArea.Autosize>
            </Combobox.Options>
          </Combobox.Dropdown>
        </Combobox>
      )}
      {mixed && (
        <Alert color="yellow" icon={<IconAlertTriangle size={18} />} title={t('stock.destination.mixed_origin', { tank: tankLabel(tank) })} data-test-subj="stock-destination-mixed-origin">
          {mixedHint ?? t('stock.destination.mixed_origin_hint')}
        </Alert>
      )}
    </Stack>
  )
}
