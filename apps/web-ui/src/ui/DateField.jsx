import { TextInput } from '@mantine/core'

// A date as the API wants it ("2026-12-28"), with the browser's own picker (a calendar on the
// tablet). `withTime` takes a local date and time ("2026-12-28T10:30"). "Today" for a default
// comes from millToday() of lib/format.js, the mill's day.
export default function DateField({ value, onChange, withTime = false, ...rest }) {
  return (
    <TextInput
      type={withTime ? 'datetime-local' : 'date'}
      value={value ?? ''}
      onChange={(event) => onChange(event.currentTarget.value)}
      {...rest}
    />
  )
}
