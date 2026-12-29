// Helpers for driving components/Dropdown.tsx the way a user does: open it, then pick from the list. The open
// list is drawn on the document body, so it is reached through the control's aria-controls rather than by
// looking inside the control.
import {fireEvent, within} from '@testing-library/react'

function openedList(control: HTMLElement): HTMLElement {
    if (control.getAttribute('aria-expanded') !== 'true') {
        fireEvent.click(control)
    }
    const list = document.getElementById(control.getAttribute('aria-controls') ?? '')
    if (!list) {
        throw new Error('the dropdown did not open')
    }
    return list
}

// pickOption chooses the option with the given label.
export function pickOption(control: HTMLElement, label: string): void {
    fireEvent.click(within(openedList(control)).getByRole('option', {name: label}))
}

// optionLabels lists what the dropdown offers, leaving it closed.
export function optionLabels(control: HTMLElement): string[] {
    const labels = within(openedList(control)).getAllByRole('option').map((o) => o.textContent ?? '')
    fireEvent.click(control)
    return labels
}

// shownValue is the label the closed control displays.
export function shownValue(control: HTMLElement): string {
    return control.querySelector('.dropdown-value')?.textContent ?? ''
}
