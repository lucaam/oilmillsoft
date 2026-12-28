import { Button } from '@mantine/core'
import { IconRefresh } from '@tabler/icons-react'

// "Riprova" inside an ErrorAlert, with the subject the page's tests already use (ErrorAlert's own
// retry button is always `<subject>-retry`).
export default function RetryButton({ onClick, label, testSubj }) {
  return (
    <Button display="block" mt="xs" size="xs" variant="outline" color="red" leftSection={<IconRefresh size={14} />} onClick={onClick} data-test-subj={testSubj}>
      {label}
    </Button>
  )
}
