import { List, Stack } from '@mantine/core'
import Notice from './Notice'

// The warnings of an answer ({ code, ... }) in a Notice, a row each: `testSubj` names the notice,
// `<itemTestSubj ?? testSubj>-<code>` a row. textOf(warning) is a row's text, extra(warning) what
// follows it (a link to the remedy), `children` what goes under the list (the reason that confirms
// them). Nothing renders without a warning that has a code.
export default function WarningList({ warnings, textOf, title, tone = 'warning', extra, testSubj, itemTestSubj, children }) {
  const list = (warnings || []).filter((warning) => warning?.code)
  if (list.length === 0) return null
  const prefix = itemTestSubj ?? testSubj
  const rows = (
    <List size="sm">
      {list.map((warning, index) => (
        <List.Item key={`${warning.code}-${index}`} data-test-subj={prefix ? `${prefix}-${warning.code}` : undefined}>
          {textOf(warning)}
          {extra?.(warning)}
        </List.Item>
      ))}
    </List>
  )
  return (
    <Notice tone={tone} title={title} data-test-subj={testSubj}>
      {children ? <Stack gap="xs">{rows}{children}</Stack> : rows}
    </Notice>
  )
}
