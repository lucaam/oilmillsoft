import { useId } from 'react'
import { Box, Flex, Group, Paper, SimpleGrid, Skeleton, Text, UnstyledButton } from '@mantine/core'
import { columnKey } from './columns'
import { RowCheckbox, cellContent, highlightAttributes, isEmptyContent, keepsWhole, rowAttributes, truncated } from './cells'
import RowActions, { PrimaryActionButton } from './RowActions'
import classes from './TableView.module.css'

const SELECTED_BG = 'var(--app-selection)'
const renderList = (props) => <dl {...props} />

// The parts of a card: the title (the row header, else the enlarged or the first column), a
// line of the columns without a label (badges, states, the expander's toggle), then
// label/value pairs.
export function cardLayout(columns, rowHeader) {
  const shown = columns.filter((column) => column.mobileOptions?.show !== false)
  const title = shown.find((column) => rowHeader && column.field === rowHeader)
    ?? shown.find((column) => column.mobileOptions?.enlarge)
    ?? shown.find((column) => !column.isExpander)
    ?? null
  const rest = shown.filter((column) => column !== title)
  const unlabelled = (column) => column.isExpander || column.mobileOptions?.header === false
  return {
    title,
    inline: rest.filter(unlabelled),
    pairs: rest.filter((column) => !unlabelled(column)),
  }
}

// cardAction { name, onClick(row), data-test-subj }: the whole card is the action. A button named
// by `name` and described by the card's title lies under the card's content, which lets a tap
// through to it except on its own controls (checkbox, ⋯, a badge with a tooltip).
function Card({ row, id, layout, selection, primaryAction, actions, cardAction, rowProps, expanded, highlighted, highlightRef, touch }) {
  const titleId = useId()
  const selected = selection?.selected.has(id) ?? false
  const primary = primaryAction ? primaryAction(row) : null
  const inline = layout.inline.map((column) => ({ column, content: cellContent(column, row) })).filter(({ content }) => !isEmptyContent(content))
  const pairs = layout.pairs.map((column) => ({ column, content: cellContent(column, row) })).filter(({ content }) => !isEmptyContent(content))
  const attributes = rowAttributes(rowProps, row)
  return (
    <Paper
      component="li"
      withBorder
      p="sm"
      bg={selected ? SELECTED_BG : undefined}
      {...attributes}
      className={cardAction ? [attributes.className, classes.actionCard].filter(Boolean).join(' ') : attributes.className}
      {...highlightAttributes(highlighted, highlightRef)}
    >
      {cardAction && (
        <UnstyledButton
          className={classes.cardAction}
          aria-label={cardAction.name}
          aria-describedby={layout.title ? titleId : undefined}
          onClick={() => cardAction.onClick?.(row)}
          data-test-subj={cardAction['data-test-subj']}
        />
      )}
      <Group gap="xs" wrap="nowrap" align="flex-start">
        {selection && (
          <Box onClick={(event) => event.stopPropagation()} pt={2}>
            <RowCheckbox selection={selection} row={row} id={id} />
          </Box>
        )}
        <Box flex={1} miw={0}>
          {layout.title && <Text component="div" id={titleId} fw={600} size="sm">{cellContent(layout.title, row)}</Text>}
          {inline.length > 0 && (
            <Group gap={6} mt={4} wrap="wrap">
              {inline.map(({ column, content }, index) => <Box key={`${index}-${columnKey(column)}`}>{content}</Box>)}
            </Group>
          )}
        </Box>
        {/* the ⋯ reaches into the card's padding: a touch-size button would make the title line taller */}
        {actions?.length > 0 && <Box mt={-6} mr={-6}><RowActions actions={actions} row={row} touch={touch} /></Box>}
      </Group>
      {pairs.length > 0 && (
        <SimpleGrid cols={2} spacing="xs" verticalSpacing={2} mt={4} mb={0} renderRoot={renderList}>
          {/* the value beside its label, or under it when it does not fit: read whole, a number or a
              date broken only at a space («kg», the time); only a long free text (truncateText) is
              cut, as in the table */}
          {pairs.map(({ column, content }, index) => (
            <Group key={`${index}-${columnKey(column)}`} gap={4} wrap="wrap" align="baseline" miw={0}>
              <Text component="dt" size="xs" c="dimmed" flex="none">{column.name}</Text>
              <Text component="dd" size="xs" m={0} miw={0} className={keepsWhole(column) ? classes.words : classes.wraps}>{truncated(column, content)}</Text>
            </Group>
          ))}
        </SimpleGrid>
      )}
      {primary && (
        <Box mt={8}>
          <PrimaryActionButton action={primary} row={row} fullWidth touch={touch} />
        </Box>
      )}
      {expanded !== undefined && expanded !== null && <Box mt="xs">{expanded}</Box>}
    </Paper>
  )
}

// A list on a phone: one compact card per row, each a list item.
export default function CardList({ columns, rows, idOf, rowHeader, caption, selection, primaryAction, actions, cardAction, rowProps, expandedRows, highlightKey, highlightRef, skeletonRows = 0, touch }) {
  const listProps = { component: 'ul', direction: 'column', gap: 'xs', p: 0, m: 0, role: 'list', 'aria-label': typeof caption === 'string' ? caption : undefined, style: { listStyle: 'none' } }
  if (skeletonRows > 0) {
    return (
      <Flex {...listProps} aria-busy data-test-subj="data-table-loading">
        {Array.from({ length: skeletonRows }, (_, index) => (
          <Paper component="li" key={index} withBorder p="sm">
            <Skeleton height={14} width="55%" radius="sm" />
            <Skeleton height={10} mt={10} radius="sm" />
            <Skeleton height={10} mt={6} width="70%" radius="sm" />
          </Paper>
        ))}
      </Flex>
    )
  }
  const layout = cardLayout(columns, rowHeader)
  return (
    <Flex {...listProps} data-test-subj="data-table-cards">
      {rows.map((row) => {
        const id = idOf(row)
        return (
          <Card
            key={id}
            row={row}
            id={id}
            layout={layout}
            selection={selection}
            primaryAction={primaryAction}
            actions={actions}
            cardAction={cardAction}
            rowProps={rowProps}
            expanded={expandedRows?.[id]}
            highlighted={highlightKey != null && String(id) === highlightKey}
            highlightRef={highlightRef}
            touch={touch}
          />
        )
      })}
    </Flex>
  )
}
