import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Group, Modal, Stack } from '@mantine/core'
import { DataTable, ErrorAlert } from '../../ui'
import { apiFetch, describeError } from '../../lib/api'
import { formatDateTime, formatKg } from '../../lib/format'

const LIMIT = 50

// The deliveries milled together, read when the modal opens (the weighings are the intake
// roles': STAFF here).
export default function PartitaWeighingsModal({ ticket, onClose }) {
  const { t } = useTranslation()
  const [weighings, setWeighings] = useState(null)
  const [error, setError] = useState(null)
  const title = t('queue.board.weighings_title', { number: ticket.queue_number })

  useEffect(() => {
    const controller = new AbortController()
    const ids = (ticket.weighings || []).slice(0, LIMIT)
    Promise.all(ids.map((id) => apiFetch(`/weighings/${id}/`, { signal: controller.signal })))
      .then((rows) => setWeighings(rows))
      .catch((err) => {
        if (err?.name !== 'AbortError') setError(describeError(err, t('queue.board.weighings_failed')))
      })
    return () => controller.abort()
  }, [ticket, t])

  const columns = useMemo(() => [
    { field: 'occurred_at', name: t('queue.board.weighing_time'), sortable: false, render: (value) => formatDateTime(value) },
    { field: 'net_kg', name: t('queue.board.weighing_net'), align: 'right', sortable: false, render: (value) => formatKg(value, 3) },
    { field: 'is_validated', name: t('queue.board.weighing_state'), sortable: false, render: (value) => (value ? t('queue.board.weighing_validated') : t('queue.board.weighing_open')) },
  ], [t])

  return (
    <Modal opened onClose={onClose} title={title} size="lg" attributes={{ content: { 'data-test-subj': 'queue-weighings-modal' } }}>
      <Stack gap="md">
        {error ? (
          <ErrorAlert error={error} data-test-subj="queue-weighings-error" />
        ) : (
          <DataTable items={weighings ?? undefined} columns={columns} loading={weighings === null} searchable={false} caption={title} />
        )}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose} data-test-subj="queue-weighings-close">{t('queue.board.close')}</Button>
        </Group>
      </Stack>
    </Modal>
  )
}
