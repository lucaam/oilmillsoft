import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBasicTable,
  EuiButton,
  EuiCallOut,
  EuiModal,
  EuiModalBody,
  EuiModalFooter,
  EuiModalHeader,
  EuiModalHeaderTitle,
} from '@elastic/eui'
import { apiFetch, describeError } from '../../lib/api'
import { formatDateTime, formatKg } from '../../lib/format'

const LIMIT = 50

// "Pesate della partita" from the card menu (`queue-weighings-modal`): the deliveries milled
// together, read when it opens (the weighings are the intake roles': STAFF here).
export default function PartitaWeighingsModal({ ticket, onClose }) {
  const { t } = useTranslation()
  const [weighings, setWeighings] = useState(null)
  const [error, setError] = useState(null)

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
    { field: 'occurred_at', name: t('queue.board.weighing_time'), render: (value) => formatDateTime(value) },
    { field: 'net_kg', name: t('queue.board.weighing_net'), align: 'right', render: (value) => formatKg(value, 3) },
    { field: 'is_validated', name: t('queue.board.weighing_state'), render: (value) => (value ? t('queue.board.weighing_validated') : t('queue.board.weighing_open')) },
  ], [t])

  return (
    <EuiModal onClose={onClose} data-test-subj="queue-weighings-modal">
      <EuiModalHeader>
        <EuiModalHeaderTitle>{t('queue.board.weighings_title', { number: ticket.queue_number })}</EuiModalHeaderTitle>
      </EuiModalHeader>
      <EuiModalBody>
        {error ? (
          <EuiCallOut size="s" color="danger" iconType="error" title={error} data-test-subj="queue-weighings-error" />
        ) : (
          <EuiBasicTable items={weighings || []} columns={columns} loading={weighings === null} tableCaption={t('queue.board.weighings_title', { number: ticket.queue_number })} />
        )}
      </EuiModalBody>
      <EuiModalFooter>
        <EuiButton onClick={onClose} data-test-subj="queue-weighings-close">{t('queue.board.close')}</EuiButton>
      </EuiModalFooter>
    </EuiModal>
  )
}
