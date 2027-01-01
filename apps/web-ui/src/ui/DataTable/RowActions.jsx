import { useId } from 'react'
import { ActionIcon, Button, Group, Menu, Stack, Text, Tooltip, VisuallyHidden } from '@mantine/core'
import { IconDots } from '@tabler/icons-react'
import { useTranslation } from 'react-i18next'
import { iconNode, mantineColor, rowActions } from './actions'

// A click on an action is not a click on the row (rows may open a detail on click).
const stop = (event) => event.stopPropagation()

const linkProps = (action) => (action.href ? { component: 'a', href: action.href, target: action.target } : {})

// why a disabled action cannot run (its description), else nothing
const reasonOf = (action) => (action.enabled ? undefined : action.hint)

function InlineAction({ action, row, touch }) {
  const reasonId = useId()
  if (action.render) return action.render(row, action.enabled)
  const icon = iconNode(action.icon, 18)
  const reason = reasonOf(action)
  // disabled through aria-disabled, not `disabled`: a disabled button gets no hover and the
  // tooltip that says why never opens
  const onClick = (event) => {
    if (!action.enabled) {
      event.preventDefault()
      return
    }
    action.source.onClick?.(row)
  }
  const common = {
    color: action.color,
    'data-disabled': !action.enabled || undefined,
    'aria-disabled': !action.enabled || undefined,
    onClick,
    'aria-describedby': reason ? reasonId : undefined,
    'data-test-subj': action.testSubj,
    ...linkProps(action),
  }
  // the tooltip shows only while hovered or focused: the reason stays in the page for a screen reader
  const withReason = (control, label) => (reason ? (
    <>
      <Tooltip label={label ? <Stack gap={0}><span>{label}</span><span>{reason}</span></Stack> : reason}>{control}</Tooltip>
      <VisuallyHidden id={reasonId}>{reason}</VisuallyHidden>
    </>
  ) : control)
  if (action.asButton || !icon) {
    return withReason(
      <Button variant="subtle" size={touch ? undefined : 'xs'} leftSection={icon} {...common}>
        {action.name}
      </Button>,
    )
  }
  const button = (
    <ActionIcon variant="subtle" aria-label={action.label} {...common}>
      {icon}
    </ActionIcon>
  )
  if (reason) return withReason(button, action.label)
  return action.label ? <Tooltip label={action.label}>{button}</Tooltip> : button
}

// An action of the ⋯ menu; a disabled one says why under its name (named by the name alone).
function MenuAction({ action, row }) {
  const id = useId()
  const reason = reasonOf(action)
  return (
    <Menu.Item
      leftSection={iconNode(action.icon, 16)}
      color={action.color === 'gray' ? undefined : action.color}
      disabled={!action.enabled}
      onClick={() => {
        if (action.enabled) action.source.onClick?.(row)
      }}
      mod={{ reason: Boolean(reason) }}
      aria-labelledby={reason ? `${id}-name` : undefined}
      aria-describedby={reason ? `${id}-reason` : undefined}
      data-test-subj={action.testSubj}
      {...(action.enabled ? linkProps(action) : {})}
    >
      {reason ? (
        <>
          <span id={`${id}-name`}>{action.name}</span>
          <Text component="span" display="block" size="xs" c="dimmed" id={`${id}-reason`} data-test-subj={`${action.testSubj}-reason`}>{reason}</Text>
        </>
      ) : action.name}
    </Menu.Item>
  )
}

// isPrimary actions (and custom `render` ones) in the row, the others in the ⋯ menu.
export default function RowActions({ actions, row, touch }) {
  const { t } = useTranslation()
  const resolved = rowActions(actions, row)
  if (resolved.length === 0) return null
  const inline = resolved.filter((action) => action.isPrimary || action.render)
  const inMenu = resolved.filter((action) => !action.isPrimary && !action.render)
  return (
    <Group gap={4} wrap="nowrap" justify="flex-end" onClick={stop}>
      {inline.map((action) => <InlineAction key={action.key} action={action} row={row} touch={touch} />)}
      {inMenu.length > 0 && (
        <Menu position="bottom-end" shadow="md" withinPortal>
          <Menu.Target>
            <ActionIcon variant="subtle" color="gray" aria-label={t('table.row_actions')} data-test-subj="data-table-row-menu">
              <IconDots size={18} />
            </ActionIcon>
          </Menu.Target>
          <Menu.Dropdown>
            {inMenu.map((action) => <MenuAction key={action.key} action={action} row={row} />)}
          </Menu.Dropdown>
        </Menu>
      )}
    </Group>
  )
}

// The one visible action of a row: full width at the bottom of a card.
export function PrimaryActionButton({ action, row, fullWidth = false, touch }) {
  return (
    <Button
      variant="light"
      size={fullWidth || touch ? undefined : 'xs'}
      fullWidth={fullWidth}
      color={mantineColor(action.color)}
      leftSection={iconNode(action.icon, 16)}
      disabled={Boolean(action.isDisabled)}
      loading={Boolean(action.isLoading)}
      onClick={(event) => {
        stop(event)
        action.onClick?.(row)
      }}
      data-test-subj={action['data-test-subj'] ?? 'data-table-primary-action'}
    >
      {action.name}
    </Button>
  )
}
