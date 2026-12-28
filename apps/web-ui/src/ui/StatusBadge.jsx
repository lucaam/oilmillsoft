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
export default function StatusBadge({ tone = 'neutral', variant = 'light', children, ...rest }) {
  return <Badge color={TONES[tone] ?? TONES.neutral} variant={variant} {...rest}>{children}</Badge>
}
