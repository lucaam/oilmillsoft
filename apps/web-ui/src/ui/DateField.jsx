import { TextInput, useMantineTheme, useProps } from '@mantine/core'

// The width of the browser's own field with its calendar icon, in the input's font size: a
// narrower one cuts the year under the icon («29/12/202»). The field follows the browser's
// language, whose 12-hour clock adds AM/PM to the time.
const twelveHours = () => ['h11', 'h12'].includes(new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hourCycle)
const minWidth = (withTime) => (withTime ? (twelveHours() ? 17.75 : 15.75) : 11.25)

// A date as the API wants it ("2026-12-28"), with the browser's own picker (a calendar on the
// tablet). `withTime` takes a local date and time ("2026-12-28T10:30"). "Today" for a default
// comes from millToday() of lib/format.js, the mill's day.
export default function DateField({ value, onChange, withTime = false, ...rest }) {
  const { size } = useProps('TextInput', { size: 'sm' }, { size: rest.size })
  // in touch mode a field types at 16 px whatever its size (theme.js)
  const fontSize = useMantineTheme().other?.touch ? 'md' : size
  const type = withTime ? 'datetime-local' : 'date'
  return (
    <TextInput
      type={type}
      miw={`calc(var(--mantine-font-size-${fontSize}) * ${minWidth(withTime)})`}
      value={value ?? ''}
      onChange={(event) => onChange(event.currentTarget.value)}
      {...rest}
    />
  )
}
