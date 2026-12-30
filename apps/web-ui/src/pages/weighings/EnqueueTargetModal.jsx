import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Group, Modal, Radio, Stack, Text } from '@mantine/core'

const RULE = 'rule'

// The partita of an enqueue when the customer has partite that can take the deliveries
// (`joinable_partite` of the server, same day first): one of them, or a new one. With
// `partita_join_mode` "ask" nothing is chosen in advance; otherwise the partita of the same day
// is, as the server's own rule would do. `offline`: the rows come from the device, which knows no
// partite: the server's rule (chosen in advance) or a new one.
// A weighing's (`weighing`), or a suggestion's of the queue (`suggestion`: its joinable_partite,
// title and texts of its own).
//   onConfirm('new' | <partita id> | null)
export default function EnqueueTargetModal({ weighing = null, suggestion = null, offline = false, joinMode = null, onConfirm, onClose }) {
  const { t } = useTranslation()
  const queue = Boolean(suggestion)
  const partite = offline ? [] : (suggestion ?? weighing)?.joinable_partite ?? []
  const sameDay = joinMode === 'ask' ? null : partite.find((partita) => partita.same_day)
  const [choice, setChoice] = useState(() => {
    if (offline) return RULE
    return sameDay ? String(sameDay.id) : ''
  })
  const chosen = partite.find((partita) => String(partita.id) === choice)

  let confirmLabel = queue ? t('queue.board.enqueue') : t('weighings.enqueue')
  if (choice === 'new') confirmLabel = t('weighings_lifecycle.enqueue_new')
  else if (chosen) confirmLabel = t('weighings_lifecycle.enqueue_join', { number: chosen.queue_number })
  const target = () => {
    if (choice === 'new') return 'new'
    return choice === RULE ? null : chosen.id
  }

  return (
    <Modal
      opened
      onClose={onClose}
      title={queue
        ? t('queue.board.enqueue_choice_title', { customer: suggestion.customer_number ?? '—' })
        : t('weighings_lifecycle.enqueue_choice_title', { id: weighing.id })}
      attributes={{ content: { 'data-test-subj': queue ? 'queue-suggestion-target-modal' : 'weighing-enqueue-modal' } }}
    >
      <Stack gap="md">
        {offline && <Text size="sm" data-test-subj="weighing-enqueue-offline">{t('weighings_lifecycle.enqueue_offline')}</Text>}
        <Radio.Group
          label={t('weighings_lifecycle.enqueue_choice_label')}
          name={queue ? `enqueue-suggestion-${suggestion.customer_id}` : `enqueue-target-${weighing.id}`}
          value={choice}
          onChange={setChoice}
        >
          <Stack gap="sm" mt="xs">
            {partite.map((partita) => (
              <Radio
                key={partita.id}
                value={String(partita.id)}
                label={t('weighings_lifecycle.enqueue_join', { number: partita.queue_number })}
                description={t(partita.same_day ? 'weighings_lifecycle.enqueue_same_day' : 'weighings_lifecycle.enqueue_other_day', {
                  status: t(`offline.queue_status.${partita.status}`),
                })}
                wrapperProps={{ 'data-test-subj': queue ? `queue-suggestion-target-${partita.id}` : `weighing-enqueue-target-${partita.id}` }}
              />
            ))}
            {offline && (
              <Radio value={RULE} label={t('weighings_lifecycle.enqueue_rule')} wrapperProps={{ 'data-test-subj': 'weighing-enqueue-target-rule' }} />
            )}
            <Radio
              value="new"
              label={t('weighings_lifecycle.enqueue_new')}
              description={t('weighings_lifecycle.enqueue_new_help')}
              wrapperProps={{ 'data-test-subj': queue ? 'queue-suggestion-target-new' : 'weighing-enqueue-target-new' }}
            />
          </Stack>
        </Radio.Group>
        {!choice && <Text size="xs" c="dimmed">{queue ? t('queue.board.enqueue_choose') : t('weighings_lifecycle.enqueue_choose')}</Text>}
        <Group justify="flex-end" gap="sm">
          <Button variant="default" onClick={onClose} data-autofocus data-test-subj={queue ? 'queue-suggestion-target-cancel' : 'weighing-enqueue-cancel'}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="filled"
            disabled={!choice}
            onClick={() => onConfirm(target())}
            data-test-subj={queue ? 'queue-suggestion-target-submit' : 'weighing-enqueue-submit'}
          >
            {confirmLabel}
          </Button>
        </Group>
      </Stack>
    </Modal>
  )
}
