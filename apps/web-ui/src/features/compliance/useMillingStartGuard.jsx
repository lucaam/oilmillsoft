import { useCallback, useEffect, useRef, useState } from 'react'
import { Button, Group, Modal, SimpleGrid, Stack, Text } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { formatKg, formatPercent } from '../../lib/format'
import { ErrorAlert } from '../../ui'
import { partitaOwnerText } from '../purchases/purchasesModel'
import { EMPTY_STRUCTURED_REASON, structuredReasonBody, structuredReasonState } from './complianceModel'
import StructuredReasonFields from './StructuredReasonFields'

// The milling start of a partita whose customer needs a fascicolo. The server decides: with the
// policy `warn` the milling starts with `warnings`, with `confirm` it answers 409
// `fascicolo_required` until a reason comes along, with `block` 409 with `overridable: false`.
// ({ user }) -> { beforeStart(ticket), onStartRefused(ticket, response), element }
//   beforeStart     -> Promise<{ proceed: true }>: the server knows the totals
//   onStartRefused  -> Promise<{ retry, body }> on a 409 `fascicolo_required` or `threshold_missing`:
//                   the modal `compliance-override-modal` asks the structured reason and resolves
//                   { retry: true, body: { override_reason_code, override_reason_date, override_reason } };
//                   cancelling resolves { retry: false } and the partita stays in the queue
//   element         the modal, rendered by the page (or null)
// A refusal sent later from the outbox fails on its card (offline.codes.fascicolo_required).
export default function useMillingStartGuard() {
  const { t } = useTranslation()
  const [refusal, setRefusal] = useState(null) // { ticket, response }
  const [reason, setReason] = useState(EMPTY_STRUCTURED_REASON)
  const [touched, setTouched] = useState(false)
  const settle = useRef(null)

  const finish = useCallback((answer) => {
    const resolve = settle.current
    settle.current = null
    setRefusal(null)
    resolve?.(answer)
  }, [])

  // a page that goes away leaves no promise pending
  useEffect(() => () => settle.current?.({ retry: false }), [])

  const beforeStart = useCallback(async () => ({ proceed: true }), [])

  const onStartRefused = useCallback((ticket, response) => {
    settle.current?.({ retry: false })
    return new Promise((resolve) => {
      settle.current = resolve
      setReason(EMPTY_STRUCTURED_REASON)
      setTouched(Boolean(response?.reason_invalid))
      setRefusal({ ticket, response: response || {} })
    })
  }, [])

  const state = structuredReasonState(reason)
  const confirm = () => {
    setTouched(true)
    if (state !== 'ok') return
    finish({ retry: true, body: structuredReasonBody(reason, 'override_') })
  }

  let element = null
  if (refusal) {
    const { ticket, response } = refusal
    const overridable = response.overridable !== false
    const totals = [
      { title: t('compliance.loaded_here'), description: formatKg(response.loaded_kg) },
      { title: t('compliance.external'), description: formatKg(response.external_kg) },
      { title: t('compliance.forecast'), description: formatKg(response.forecast_kg) },
      // the guard's prudent yield, never below the history
      { title: t('compliance.guard.yield'), description: response.forecast_yield_percent != null ? formatPercent(response.forecast_yield_percent) : '' },
      { title: t('compliance.total'), description: formatKg(response.total_kg) },
      { title: t('compliance.threshold'), description: formatKg(response.threshold_kg) },
    ].filter((item) => item.description && !item.description.startsWith('—'))
    let because = t('compliance.guard.because_threshold')
    if (response.code === 'threshold_missing') because = t('compliance.guard.because_threshold_missing')
    else if (response.reason_code === 'destination') because = t('compliance.guard.because_destination')
    element = (
      <Modal
        opened
        onClose={() => finish({ retry: false })}
        title={t('compliance.guard.title')}
        size="lg"
        attributes={{ content: { 'data-test-subj': 'compliance-override-modal' } }}
      >
        <Stack gap="md">
          <Stack gap={4}>
            <Text size="sm">{t('compliance.guard.partita', { number: ticket?.queue_number ?? '—', customer: partitaOwnerText(t, ticket, '') })}</Text>
            <Text size="sm">{because}</Text>
          </Stack>
          {totals.length > 0 && (
            <SimpleGrid component="dl" cols={{ base: 2, sm: 3 }} spacing="xs" verticalSpacing="xs" m={0} data-test-subj="compliance-override-totals">
              {totals.map((item) => (
                <div key={item.title}>
                  <Text component="dt" size="xs" c="dimmed">{item.title}</Text>
                  <Text component="dd" size="sm" fw={500} m={0}>{item.description}</Text>
                </div>
              ))}
            </SimpleGrid>
          )}
          {overridable ? (
            <StructuredReasonFields
              value={reason}
              onChange={setReason}
              showErrors={touched}
              serverRefused={Boolean(response.reason_invalid)}
              idPrefix="compliance-override"
              testSubj="compliance-override-reason"
              autoFocus
            />
          ) : (
            <ErrorAlert error={t('compliance.guard.blocked_title')} data-test-subj="compliance-blocked-callout">
              {t('compliance.guard.blocked_body')}
            </ErrorAlert>
          )}
          <Group justify="flex-end" gap="sm">
            <Button variant="default" onClick={() => finish({ retry: false })} data-test-subj="compliance-override-cancel">
              {overridable ? t('compliance.guard.cancel') : t('compliance.guard.close')}
            </Button>
            {overridable && (
              <Button color="yellow" onClick={confirm} data-test-subj="compliance-override-confirm">
                {t('compliance.guard.confirm')}
              </Button>
            )}
          </Group>
        </Stack>
      </Modal>
    )
  }

  return { beforeStart, onStartRefused, element }
}
