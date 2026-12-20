// The reworked contacts dialog: the card grid without per-row delete, Delete contact living at the
// end of an open contact's editor (still confirmed) and the auto-collect toggle persisting its
// setting.
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react'
import {ContactsModal} from './ContactsModal'
import {AUTO_COLLECT_KEY} from '../autoCollect'
import type {Contact} from '../api'
import {spiesNotInApi, unstubbedNames} from '../test/apiMock'
import {clickBesideDialog} from '../test/backdrop'

const apiSpies = vi.hoisted(() => ({
    listContactGroups: vi.fn(),
    saveContact: vi.fn(),
    deleteContact: vi.fn(),
    saveContactGroup: vi.fn(),
    deleteContactGroup: vi.fn(),
    importContactsFromFile: vi.fn(),
    exportContactsToFile: vi.fn(),
}))

// The mock is built from the real api rather than hand-listed here, so a method reached with no spy
// fails the test by name instead of throwing a TypeError into the nearest catch and passing. The
// afterEach below reports any that were reached. See src/test/apiMock.ts.
const unstubbedCalls = vi.hoisted(() => new Set<string>())
vi.mock('../api', async () => {
    const actual = await vi.importActual<typeof import('../api')>('../api')
    const {buildApiStubs} = await import('../test/apiMock')
    return {...actual, api: buildApiStubs(actual, apiSpies as unknown as Record<string, unknown>, unstubbedCalls)}
})

function contact(id: string, name: string, address: string): Contact {
    return {
        id, uid: '', formattedName: name, givenName: name.split(' ')[0] ?? '', middleName: '',
        familyName: name.split(' ')[1] ?? '', namePrefix: '', nameSuffix: '',
        organization: '', title: '', note: '', birthday: '',
        emails: [{label: '', address}], phones: [], addresses: [],
    } as unknown as Contact
}

const jane = contact('c1', 'Jane Doe', 'jane@example.com')

function renderContacts(contacts: Contact[] = [jane]) {
    const onChanged = vi.fn()
    render(<ContactsModal contacts={contacts} onChanged={onChanged} onClose={vi.fn()}/>)
    return {onChanged}
}

beforeEach(() => {
    apiSpies.listContactGroups.mockReset().mockResolvedValue([])
    apiSpies.saveContact.mockReset().mockResolvedValue(undefined)
    apiSpies.deleteContact.mockReset().mockResolvedValue(undefined)
    window.localStorage.removeItem(AUTO_COLLECT_KEY)
})

afterEach(() => {
    window.localStorage.removeItem(AUTO_COLLECT_KEY)
    cleanup()
    // Unmounting can reach the api too, so this is read after cleanup rather than before it.
    expect(unstubbedNames(unstubbedCalls), 'api methods reached with no stub: declare them in apiSpies')
        .toEqual([])
})

describe('ContactsModal: layout and delete placement', () => {
    it('lists contacts without a per-row delete control', () => {
        renderContacts()
        expect(screen.getByText('Jane Doe')).toBeInTheDocument()
        expect(screen.queryByRole('button', {name: 'Delete Jane Doe'})).toBeNull()
    })

    it('opens the editor from the pencil button on a card', () => {
        renderContacts()
        fireEvent.click(screen.getByRole('button', {name: 'Edit Jane Doe'}))
        expect(screen.getByRole('button', {name: 'Save changes'})).toBeInTheDocument()
        expect(screen.getByDisplayValue('Jane')).toBeInTheDocument()
    })

    it('offers Delete contact at the end of an open contact and deletes after confirming', async () => {
        const {onChanged} = renderContacts()
        fireEvent.click(screen.getByText('Jane Doe'))
        fireEvent.click(screen.getByRole('button', {name: 'Delete contact'}))
        expect(screen.getByText(/Delete "Jane Doe"\?/)).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', {name: 'Delete'}))
        await waitFor(() => expect(apiSpies.deleteContact).toHaveBeenCalledWith('c1'))
        expect(onChanged).toHaveBeenCalled()
    })

    it('shows no Delete contact button on a new, unsaved contact', () => {
        renderContacts()
        fireEvent.click(screen.getByRole('button', {name: 'New contact'}))
        expect(screen.queryByRole('button', {name: 'Delete contact'})).toBeNull()
    })

    it('every added address carries a visible remove control that removes it', () => {
        renderContacts()
        fireEvent.click(screen.getByText('Jane Doe'))
        fireEvent.click(screen.getByRole('button', {name: 'Add address'}))
        fireEvent.click(screen.getByRole('button', {name: 'Add address'}))
        fireEvent.change(screen.getAllByPlaceholderText('street')[0], {target: {value: '1 First Lane'}})
        expect(screen.getAllByRole('button', {name: 'Remove address'})).toHaveLength(2)

        fireEvent.click(screen.getAllByRole('button', {name: 'Remove address'})[0])
        expect(screen.getAllByRole('button', {name: 'Remove address'})).toHaveLength(1)
        // The first address went; the surviving row is the empty second one.
        expect(screen.getByPlaceholderText('street')).toHaveValue('')
    })

    it('saves the middle name, prefix, suffix, PO box and apartment it is given', async () => {
        renderContacts()
        fireEvent.click(screen.getByRole('button', {name: 'Edit Jane Doe'}))
        fireEvent.change(screen.getByPlaceholderText('Middle name'), {target: {value: 'Marie'}})
        fireEvent.change(screen.getByPlaceholderText('Prefix (e.g. Dr)'), {target: {value: 'Dr'}})
        fireEvent.change(screen.getByPlaceholderText('Suffix (e.g. Jr)'), {target: {value: 'PhD'}})
        fireEvent.click(screen.getByRole('button', {name: 'Add address'}))
        fireEvent.change(screen.getByPlaceholderText('PO box'), {target: {value: 'PO Box 12'}})
        fireEvent.change(screen.getByPlaceholderText('apartment or suite'), {target: {value: 'Flat 3'}})
        fireEvent.click(screen.getByRole('button', {name: 'Save changes'}))
        await waitFor(() => expect(apiSpies.saveContact).toHaveBeenCalled())
        const saved = apiSpies.saveContact.mock.calls[0][0]
        expect(saved).toMatchObject({
            formattedName: 'Jane Marie Doe', middleName: 'Marie', namePrefix: 'Dr', nameSuffix: 'PhD',
            addresses: [{poBox: 'PO Box 12', extendedAddress: 'Flat 3', street: ''}],
        })
    })
})

// The editors are dialogs stacked on the address book, each with its leading field pinned above a
// scrolling body and its actions below it. jsdom lays nothing out, so what is held is the structure the
// pinning rests on. Inline, the editor opened under the whole card grid with Save inside the scroller.
describe('ContactsModal: stacked editors', () => {
    it('opens a contact in its own dialog with the name pinned and Save outside the body', () => {
        renderContacts()
        fireEvent.click(screen.getByRole('button', {name: 'Edit Jane Doe'}))
        const editor = screen.getByRole('dialog', {name: 'Edit contact'})
        const first = screen.getByDisplayValue('Jane')
        expect(editor.contains(first)).toBe(true)
        expect(first.closest('.pinned-form-header')).not.toBeNull()
        expect(first.closest('.modal-body')).toBeNull()
        expect(screen.getByPlaceholderText('Organisation').closest('.modal-body')).not.toBeNull()
        expect(screen.getByRole('button', {name: 'Save changes'}).closest('.modal-body')).toBeNull()
    })

    it('closes only the editor on Escape, leaving the address book open', () => {
        renderContacts()
        fireEvent.click(screen.getByRole('button', {name: 'Edit Jane Doe'}))
        expect(screen.getByRole('dialog', {name: 'Edit contact'})).toBeInTheDocument()
        fireEvent.keyDown(document, {key: 'Escape'})
        expect(screen.queryByRole('dialog', {name: 'Edit contact'})).toBeNull()
        expect(screen.getByRole('dialog', {name: 'Contacts'})).toBeInTheDocument()
    })

    it('opens the group editor with the name pinned and the members in the body', () => {
        renderContacts()
        fireEvent.click(screen.getByRole('button', {name: '+ New group'}))
        expect(screen.getByRole('dialog', {name: 'New group'})).toBeInTheDocument()
        expect(screen.getByPlaceholderText('Group name').closest('.pinned-form-header')).not.toBeNull()
        expect(screen.getByRole('checkbox', {name: 'Jane Doe'}).closest('.modal-body')).not.toBeNull()
        expect(screen.getByRole('button', {name: 'Create group'}).closest('.modal-body')).toBeNull()
    })

    // Like the calendar's nested dialogs, the editors close on Escape but not on a click beside them, so a
    // stray click does not drop what was typed.
    it('keeps the contact and group editors open on a click beside them', () => {
        vi.useFakeTimers()
        try {
            renderContacts()
            fireEvent.click(screen.getByRole('button', {name: 'Edit Jane Doe'}))
            clickBesideDialog('Edit contact')
            expect(screen.getByRole('dialog', {name: 'Edit contact'})).toBeInTheDocument()

            fireEvent.click(screen.getByRole('button', {name: 'Cancel'}))
            fireEvent.click(screen.getByRole('button', {name: '+ New group'}))
            clickBesideDialog('New group')
            expect(screen.getByRole('dialog', {name: 'New group'})).toBeInTheDocument()
        } finally {
            vi.useRealTimers()
        }
    })

    // Closing an editor hands focus back to what opened it, so the keyboard ring resumes where it left off.
    it('returns focus to the pencil that opened the editor once it closes', () => {
        renderContacts()
        const pencil = screen.getByRole('button', {name: 'Edit Jane Doe'})
        pencil.focus()
        fireEvent.click(pencil)
        expect(screen.getByRole('dialog', {name: 'Edit contact'})).toBeInTheDocument()
        fireEvent.keyDown(document, {key: 'Escape'})
        expect(document.activeElement).toBe(pencil)
    })

    it('keeps the address book Close button outside its scrolling body', () => {
        renderContacts()
        // By its text: the corner cross is also named Close.
        expect(screen.getByText('Close', {selector: 'button'}).closest('.modal-body')).toBeNull()
    })
})

describe('ContactsModal: the auto-collect toggle', () => {
    it('is on by default and persists turning it off and on', () => {
        renderContacts()
        const toggle = screen.getByRole('checkbox', {name: 'Add people you email to contacts automatically'})
        expect(toggle).toBeChecked()
        fireEvent.click(toggle)
        expect(window.localStorage.getItem(AUTO_COLLECT_KEY)).toBe('0')
        fireEvent.click(toggle)
        expect(window.localStorage.getItem(AUTO_COLLECT_KEY)).toBe('1')
    })

    it('reads a stored off setting', () => {
        window.localStorage.setItem(AUTO_COLLECT_KEY, '0')
        renderContacts()
        expect(screen.getByRole('checkbox', {name: 'Add people you email to contacts automatically'}))
            .not.toBeChecked()
    })
})

// The mock covers the api in both directions: the afterEach above catches a method reached with no
// spy; this catches the opposite, a spy declared under a name the api does not have, which binds to
// nothing, so every test configuring it would be configuring a stub the code can never call.
describe('the api mock', () => {
    it('declares no spy the real api does not have', async () => {
        const actual = await vi.importActual<typeof import('../api')>('../api')
        expect(spiesNotInApi(actual, apiSpies as unknown as Record<string, unknown>)).toEqual([])
    })
})
