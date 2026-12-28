import { forwardRef } from 'react'
import { Badge } from '@mantine/core'

const TONES = {
  neutral: 'gray',
  info: 'blue',
  success: 'green',
  warning: 'yellow',
  danger: 'red',
  brand: 'brand',
  secondary: 'secondary',
}

// The state of a row or a record, by meaning: the colour comes from the tone, never chosen per page.
// Forwards its ref, so it can be the target of a Tooltip.
const StatusBadge = forwardRef(function StatusBadge({ tone = 'neutral', variant = 'light', children, ...rest }, ref) {
  return <Badge ref={ref} color={TONES[tone] ?? TONES.neutral} variant={variant} {...rest}>{children}</Badge>
})

export default StatusBadge
