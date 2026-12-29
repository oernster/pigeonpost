// Tests for the app's own dropdown: what it reports, its keys and that an open list keeps its keys from the
// dialog and window handlers behind it. Its geometry is held by dropdownMenu.test.ts; jsdom runs no layout.
import {afterEach, describe, expect, it, vi} from 'vitest'
import {cleanup, fireEvent, render, screen} from '@testing-library/react'
import {Dropdown} from './Dropdown'
import {optionLabels, pickOption, shownValue} from '../test/dropdown'

const OPTIONS = [
    {value: 'a', label: 'Apple'},
    {value: 'b', label: 'Banana', disabled: true},
    {value: 'c', label: 'Cherry'},
    {value: 'd', label: 'Damson plum'},
]

function setup(props: Partial<Parameters<typeof Dropdown>[0]> = {}) {
    const onChange = vi.fn()
    render(<Dropdown value="a" options={OPTIONS} ariaLabel="Fruit" onChange={onChange} {...props}/>)
    return {onChange, control: screen.getByRole('combobox', {name: 'Fruit'})}
}

const cursorLabel = (control: HTMLElement) =>
    document.getElementById(control.getAttribute('aria-activedescendant') ?? '')?.textContent

afterEach(cleanup)

describe('Dropdown', () => {
    it('shows the current value and offers every option', () => {
        const {control} = setup()
        expect(shownValue(control)).toBe('Apple')
        expect(optionLabels(control)).toEqual(['Apple', 'Banana', 'Cherry', 'Damson plum'])
        expect(screen.queryByRole('listbox')).toBeNull()
    })

    it('draws the open list on the body, clear of any scrolling container', () => {
        const {control} = setup()
        fireEvent.click(control)
        expect(screen.getByRole('listbox').parentElement).toBe(document.body)
    })

    it('reports a pick and closes', () => {
        const {onChange, control} = setup()
        pickOption(control, 'Cherry')
        expect(onChange).toHaveBeenCalledExactlyOnceWith('c')
        expect(screen.queryByRole('listbox')).toBeNull()
    })

    it('ignores a disabled option and stays silent on the current one', () => {
        const {onChange, control} = setup()
        pickOption(control, 'Banana')
        expect(screen.getByRole('listbox')).toBeInTheDocument()
        pickOption(control, 'Apple')
        expect(onChange).not.toHaveBeenCalled()
    })

    it('shows the placeholder while nothing is chosen', () => {
        expect(shownValue(setup({value: '', placeholder: 'Pick one'}).control)).toBe('Pick one')
    })

    it('opens, moves and picks from the keyboard, skipping a disabled option', () => {
        const {onChange, control} = setup()
        fireEvent.keyDown(control, {key: 'ArrowDown'})
        expect(cursorLabel(control)).toBe('Apple')
        fireEvent.keyDown(control, {key: 'ArrowDown'})
        expect(cursorLabel(control)).toBe('Cherry')
        fireEvent.keyDown(control, {key: 'End'})
        expect(cursorLabel(control)).toBe('Damson plum')
        fireEvent.keyDown(control, {key: 'Home'})
        fireEvent.keyDown(control, {key: 'ArrowUp'})
        expect(cursorLabel(control)).toBe('Damson plum')
        fireEvent.keyDown(control, {key: 'Enter'})
        expect(onChange).toHaveBeenCalledExactlyOnceWith('d')
    })

    it('jumps to a typed prefix, a space inside it included', () => {
        const {control} = setup()
        for (const key of 'damson p') {
            fireEvent.keyDown(control, {key})
        }
        expect(cursorLabel(control)).toBe('Damson plum')
        expect(screen.getByRole('listbox')).toBeInTheDocument()
    })

    it('keeps the keys it uses from the dialog and window behind it', () => {
        const behind = vi.fn()
        window.addEventListener('keydown', behind)
        try {
            const {control} = setup()
            fireEvent.keyDown(control, {key: 'ArrowDown'})
            fireEvent.keyDown(control, {key: 'Escape'})
            expect(screen.queryByRole('listbox')).toBeNull()
            expect(behind).not.toHaveBeenCalled()
            // Closed, Escape is the dialog's again.
            fireEvent.keyDown(control, {key: 'Escape'})
            expect(behind).toHaveBeenCalledTimes(1)
        } finally {
            window.removeEventListener('keydown', behind)
        }
    })

    it('closes on Tab, letting the key through to the focus ring', () => {
        const {control} = setup()
        fireEvent.click(control)
        expect(fireEvent.keyDown(control, {key: 'Tab'})).toBe(true)
        expect(screen.queryByRole('listbox')).toBeNull()
    })

    it('closes on a press elsewhere without choosing', () => {
        const {onChange, control} = setup()
        fireEvent.click(control)
        fireEvent.mouseDown(document.body)
        expect(screen.queryByRole('listbox')).toBeNull()
        expect(onChange).not.toHaveBeenCalled()
    })
})
