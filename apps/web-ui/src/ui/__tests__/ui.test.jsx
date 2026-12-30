import { useState } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { DEFAULT_THEME, MantineProvider, mergeMantineTheme } from '@mantine/core'
import { describe, expect, it, vi } from 'vitest'
import { renderUi } from '../../test/renderUi'
import { ApiError } from '../../lib/api'
import i18n from '../../i18n'
import { contrastRatio, readableShade, scale } from '../color'
import { brandColors, buildTheme, DEFAULT_BRAND_COLORS } from '../theme'
import { helpUrlFor, manualUrl } from '../../helpLinks'
import ConfirmModal from '../ConfirmModal'
import DateField from '../DateField'
import DecimalInput, { pastedDecimal } from '../DecimalInput'
import ErrorAlert from '../ErrorAlert'
import FormDrawer from '../FormDrawer'
import Notice from '../Notice'
import Page from '../Page'
import ReasonModal from '../ReasonModal'
import StatusBadge from '../StatusBadge'

describe('theme', () => {
  it('puts the brand colour, darkened to read, at shade 6 and keeps it as primary', () => {
    const theme = buildTheme()
    expect(theme.colors.brand[6]).toBe('#8e4c14') // the terracotta at 6.5:1 on white
    expect(theme.colors.secondary[6]).toBe(DEFAULT_BRAND_COLORS.secondary)
    expect(theme.primaryColor).toBe('brand')
    expect(theme.black).toBe(DEFAULT_BRAND_COLORS.text)
  })

  it('takes valid overrides only', () => {
    expect(brandColors({ primary: '#123ABC', secondary: 'red', text: '' })).toEqual({
      ...DEFAULT_BRAND_COLORS,
      primary: '#123abc',
    })
  })

  it('writes the olive in a darker shade, readable on white', () => {
    const olive = scale(DEFAULT_BRAND_COLORS.secondary)
    const shade = readableShade(olive, '#ffffff')
    expect(shade).toBeGreaterThan(6)
    expect(contrastRatio(olive[shade], '#ffffff')).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(DEFAULT_BRAND_COLORS.primary, '#ffffff')).toBeGreaterThanOrEqual(4.5)
  })

  it('opens tooltips on keyboard focus and on touch too', () => {
    expect(buildTheme().components.Tooltip.defaultProps.events).toEqual({ hover: true, focus: true, touch: true })
  })

  it("keeps the browser's 16 px root font size: no scale on Mantine's rem sizes", () => {
    expect(mergeMantineTheme(DEFAULT_THEME, buildTheme()).scale).toBe(1)
  })

  it('sizes inputs and buttons for touch', () => {
    expect(buildTheme({ touch: true }).components.Button.defaultProps.size).toBe('lg')
    expect(buildTheme({ touch: false }).components.Button.defaultProps.size).toBe('sm')
    expect(buildTheme({ touch: true }).components.Tabs.styles.tab.minHeight).toBe(48)
    expect(buildTheme({ touch: false }).components.Tabs).toBeUndefined()
  })

  it('never lets a badge shrink below its text, so a crowded row cannot cut a state', () => {
    renderUi(<StatusBadge data-test-subj="state">Attende la seconda conferma</StatusBadge>)
    expect(screen.getByTestId('state')).toHaveStyle({ minWidth: 'max-content' })
  })
})

describe('ErrorAlert', () => {
  it('shows the message of an API refusal and offers a retry', () => {
    const retry = vi.fn()
    renderUi(<ErrorAlert error={new ApiError('Cliente già presente', 409, { detail: 'Cliente già presente' })} onRetry={retry} data-test-subj="save-error" />)
    expect(screen.getByTestId('save-error')).toHaveTextContent('Cliente già presente')
    fireEvent.click(screen.getByTestId('save-error-retry'))
    expect(retry).toHaveBeenCalledTimes(1)
  })

  it('renders nothing without an error', () => {
    renderUi(<ErrorAlert error={null} />)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})

describe('Notice', () => {
  it('shows a warning with its title and what to do', () => {
    renderUi(<Notice title="Versione cambiata" data-test-subj="conflict-notice">Ricarica prima di salvare.</Notice>)
    expect(screen.getByTestId('conflict-notice')).toHaveTextContent('Versione cambiata')
    expect(screen.getByTestId('conflict-notice')).toHaveTextContent('Ricarica prima di salvare.')
  })
})

describe('ConfirmModal', () => {
  it('a dangerous action opens with the focus on Cancel, the subject on the visible dialog', async () => {
    renderUi(<ConfirmModal title="Elimina" danger onConfirm={() => {}} onClose={() => {}}>Elimina C0067?</ConfirmModal>)
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveAttribute('data-test-subj', 'confirm-modal')
    expect(dialog).toHaveTextContent('C0067')
    await waitFor(() => expect(screen.getByTestId('confirmModalCancelButton')).toHaveFocus())
  })
})

describe('ReasonModal', () => {
  it('refuses a short reason, sends the trimmed one, and keeps a refusal on screen', async () => {
    const onConfirm = vi.fn()
      .mockRejectedValueOnce(new ApiError('Documento già annullato', 409, { detail: 'Documento già annullato' }))
      .mockResolvedValueOnce(undefined)
    renderUi(<ReasonModal title="Annulla" testSubj="void" onConfirm={onConfirm} onClose={() => {}} />)
    // on the visible dialog, not on Mantine's root (which has no box: E2E's toBeVisible)
    expect(screen.getByRole('dialog')).toHaveAttribute('data-test-subj', 'void-modal')
    fireEvent.change(screen.getByTestId('void-reason'), { target: { value: '  corto ' } })
    fireEvent.click(screen.getByTestId('void-confirm'))
    expect(onConfirm).not.toHaveBeenCalled()
    expect(screen.getByTestId('void-modal')).toHaveTextContent('Da 10 a 200 caratteri')

    fireEvent.change(screen.getByTestId('void-reason'), { target: { value: '  errore di battitura  ' } })
    fireEvent.click(screen.getByTestId('void-confirm'))
    await waitFor(() => expect(screen.getByTestId('void-error')).toHaveTextContent('Documento già annullato'))
    expect(onConfirm).toHaveBeenCalledWith('errore di battitura')

    fireEvent.click(screen.getByTestId('void-confirm'))
    await waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(screen.queryByTestId('void-error')).not.toBeInTheDocument())
  })
})

describe('FormDrawer', () => {
  it('submits from the footer button, outside the form', () => {
    const onSubmit = vi.fn()
    renderUi(
      <FormDrawer title="Nuovo cliente" onSubmit={onSubmit} onClose={() => {}} data-test-subj="customer-drawer">
        <input aria-label="name" />
      </FormDrawer>,
    )
    const panel = screen.getByRole('dialog')
    expect(panel).toHaveAttribute('data-test-subj', 'customer-drawer')
    // the column is the panel's: on its wrapper the drawer opened on the left, as wide as its content
    expect(panel).toHaveStyle({ display: 'flex', flexDirection: 'column' })
    expect(panel.parentElement.style.flexDirection).toBe('')
    fireEvent.click(screen.getByTestId('customer-drawer-submit'))
    expect(onSubmit).toHaveBeenCalledTimes(1)
  })

  it('does not submit while busy', () => {
    const onSubmit = vi.fn()
    renderUi(<FormDrawer title="x" onSubmit={onSubmit} busy onClose={() => {}} data-test-subj="d"><span /></FormDrawer>)
    fireEvent.submit(screen.getByTestId('d-submit').closest('div').ownerDocument.querySelector('form'))
    expect(onSubmit).not.toHaveBeenCalled()
  })
})

describe('Page', () => {
  it('shows the title, one line of description, the actions and the tabs', () => {
    const onTabChange = vi.fn()
    renderUi(
      <Page
        title="Pesate"
        description="13 pesate"
        actions={<button type="button">Nuova pesata</button>}
        tabs={[{ value: 'board', label: 'Bacheca' }, { value: 'archive', label: 'Archivio', 'data-test-subj': 'tab-archive' }]}
        tab="board"
        onTabChange={onTabChange}
        data-test-subj="weighings-page"
      >
        <p>content</p>
      </Page>,
    )
    expect(screen.getByRole('heading', { level: 1, name: 'Pesate' })).toBeInTheDocument()
    expect(screen.getByTestId('page-description')).toHaveTextContent('13 pesate')
    fireEvent.click(screen.getByTestId('tab-archive'))
    expect(onTabChange).toHaveBeenCalledWith('archive')
    expect(screen.queryByTestId('page-help')).not.toBeInTheDocument()
  })
})

describe('helpLinks', () => {
  it('links the page of a tab, else of its route, and nothing for a page the manual does not cover', () => {
    expect(helpUrlFor('quality', 'samples')).toBe('/manuale/funzioni/molitura/qualita/#registrare-un-campione')
    expect(helpUrlFor('quality', 'unknown_tab')).toBe('/manuale/funzioni/molitura/qualita/')
    expect(helpUrlFor('no_such_page')).toBeNull()
    expect(manualUrl('/funzioni/pesate/')).toBe('/manuale/funzioni/pesate/')
  })
})

describe('DecimalInput', () => {
  function Probe({ initial = '', allowNegative = false, onValue = () => {} }) {
    const [value, setValue] = useState(initial)
    const change = (next) => {
      onValue(next)
      setValue(next)
    }
    return <DecimalInput label="Netto" unit="kg" value={value} onChange={change} allowNegative={allowNegative} data-test-subj="net" />
  }

  it('shows the API value with the decimal comma, without thousands separators', () => {
    renderUi(<Probe initial="5500.000" />)
    expect(screen.getByTestId('net')).toHaveValue('5500,000')
  })

  it('takes a comma or a dot and gives the page the API form with a dot', () => {
    const onValue = vi.fn()
    renderUi(<Probe onValue={onValue} />)
    const input = screen.getByTestId('net')
    fireEvent.change(input, { target: { value: '12,5' } })
    expect(onValue).toHaveBeenLastCalledWith('12.5')
    expect(input).toHaveValue('12,5')
    fireEvent.change(input, { target: { value: '0.9160' } })
    expect(onValue).toHaveBeenLastCalledWith('0.9160')
    expect(input).toHaveValue('0,9160')
  })

  it('keeps a trailing separator while typing and an empty field empty', () => {
    const onValue = vi.fn()
    renderUi(<Probe onValue={onValue} />)
    const input = screen.getByTestId('net')
    fireEvent.change(input, { target: { value: '5,' } })
    expect(onValue).toHaveBeenLastCalledWith('5.')
    expect(input).toHaveValue('5,')
    fireEvent.change(input, { target: { value: '' } })
    expect(onValue).toHaveBeenLastCalledWith('')
    expect(input).toHaveValue('')
  })

  it('ignores what is not a decimal, and a minus unless the field allows one', () => {
    const onValue = vi.fn()
    renderUi(<Probe initial="12.5" onValue={onValue} />)
    const input = screen.getByTestId('net')
    fireEvent.change(input, { target: { value: '12,5a' } })
    fireEvent.change(input, { target: { value: '-3' } })
    fireEvent.change(input, { target: { value: '1,2,3' } })
    expect(onValue).not.toHaveBeenCalled()
    expect(input).toHaveValue('12,5')
  })

  it('takes a negative value where the field allows one', () => {
    const onValue = vi.fn()
    renderUi(<Probe allowNegative onValue={onValue} />)
    const input = screen.getByTestId('net')
    fireEvent.change(input, { target: { value: '-' } })
    expect(onValue).toHaveBeenLastCalledWith('-')
    fireEvent.change(input, { target: { value: '-2,5' } })
    expect(onValue).toHaveBeenLastCalledWith('-2.5')
    expect(input).toHaveValue('-2,5')
  })

  it('reads a pasted number with thousands separators', () => {
    const onValue = vi.fn()
    renderUi(<Probe onValue={onValue} />)
    const input = screen.getByTestId('net')
    fireEvent.paste(input, { clipboardData: { getData: () => '1.234,56' } })
    expect(onValue).toHaveBeenLastCalledWith('1234.56')
    expect(input).toHaveValue('1234,56')
    fireEvent.paste(input, { clipboardData: { getData: () => 'dodici' } })
    expect(onValue).toHaveBeenCalledTimes(1)
  })

  it('shows the dot in English', async () => {
    await i18n.changeLanguage('en')
    try {
      renderUi(<Probe initial="0.9160" />)
      expect(screen.getByTestId('net')).toHaveValue('0.9160')
    } finally {
      await i18n.changeLanguage('it')
    }
  })
})

describe('DateField', () => {
  const minWidthOf = (subj) => screen.getByTestId(subj).closest('.mantine-TextInput-root').style.minWidth

  it('never gets narrower than the browser\'s own field in the font of its size', () => {
    renderUi(<>
      <DateField label="Data" value="2026-12-29" onChange={() => {}} data-test-subj="day" />
      <DateField label="Data" size="lg" value="2026-12-29" onChange={() => {}} data-test-subj="day-lg" />
      <DateField label="Data e ora" withTime value="2026-12-29T15:02" onChange={() => {}} data-test-subj="moment" />
    </>)
    expect(minWidthOf('day')).toBe('calc(var(--mantine-font-size-sm) * 11.25)')
    expect(minWidthOf('day-lg')).toBe('calc(var(--mantine-font-size-lg) * 11.25)')
    expect(minWidthOf('moment')).toMatch(/^calc\(var\(--mantine-font-size-sm\) \* (15|17)\.75\)$/)
  })

  it('takes the size of the touch theme', () => {
    render(<MantineProvider theme={buildTheme({ touch: true })}><DateField label="Data" value="" onChange={() => {}} data-test-subj="day" /></MantineProvider>)
    expect(minWidthOf('day')).toBe('calc(var(--mantine-font-size-lg) * 11.25)')
  })
})

describe('pastedDecimal', () => {
  it.each([
    ['12,5', '12,5'],
    [' 12.5 ', '12.5'],
    ['1.234,56', '1234.56'],
    ['1,234.56', '1234.56'],
    ['1 234,56', '1234,56'],
    ['1.234.567', '1234567'],
  ])('%s -> %s', (text, expected) => {
    expect(pastedDecimal(text)).toBe(expected)
  })
})
