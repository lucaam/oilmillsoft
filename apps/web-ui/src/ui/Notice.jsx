import { Alert } from '@mantine/core'
import { IconAlertTriangle, IconCircleCheck, IconInfoCircle } from '@tabler/icons-react'

const TONES = {
  warning: { color: 'yellow', Icon: IconAlertTriangle },
  info: { color: 'blue', Icon: IconInfoCircle },
  success: { color: 'green', Icon: IconCircleCheck },
}

// Something the user must know or confirm before acting, where it applies (a version conflict,
// a read-only record, a warning to acknowledge). Errors are ErrorAlert's; a done action is a toast.
export default function Notice({ tone = 'warning', title, children, 'data-test-subj': testSubj, ...rest }) {
  const { color, Icon } = TONES[tone] ?? TONES.warning
  return (
    <Alert color={color} variant="light" icon={<Icon size={18} />} title={title} data-test-subj={testSubj} {...rest}>
      {children}
    </Alert>
  )
}
