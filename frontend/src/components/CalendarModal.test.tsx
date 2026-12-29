// Characterisation test for the calendar at its stable outer interface (events, accountId, accountEmail,
// accountName, initialEventId, onChanged, onClose). It renders the real modal with its real child dialogs
// (the event form, the scope chooser, the confirm dialogs, the calendars manager, the recurrence editor and
// the time grid) and drives each flow, asserting the DOM plus which api call fired. The interface it pins
// does not move as the modal is decomposed in Phase 2 (the instance loading to useEventInstances, the
// calendars to useCalendars plus CalendarsManager, the open-from-reminder orchestration to
// useOpenFromReminder and the event dialog to EventFormModal), so this suite staying green is the proof each
// extraction preserved behaviour. ../api is stubbed (the one Wails seam); tz and calendarModel are real pure
// modules and run as-is.
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {cleanup, fireEvent, render, screen, waitFor, within} from '@testing-library/react'
import type {ComponentProps} from 'react'
import {CalendarModal} from './CalendarModal'
import {pickOption} from '../test/dropdown'
import {EventScope} from '../api'
import type {Calendar, CalendarEvent, CalendarEventInstance} from '../api'
import {spiesNotInApi, unstubbedNames} from '../test/apiMock'
import {UNKNOWN_REPLY_LABEL} from '../calendarModel'
import {monthCells, weekDays} from '../calendarModel'
import {browserZone} from '../tz'

const apiSpies = vi.hoisted(() => ({
    listCalendars: vi.fn(),
    listEventInstances: vi.fn(),
    saveCalendar: vi.fn(),
    deleteCalendar: vi.fn(),
    saveEvent: vi.fn(),
    saveEventScoped: vi.fn(),
    deleteEvent: vi.fn(),
    deleteEventScoped: vi.fn(),
    sendMeetingRequest: vi.fn(),
    sendMeetingCancel: vi.fn(),
    importEventsFromFile: vi.fn(),
    exportEventsToFile: vi.fn(),
    openExternal: vi.fn(),
    listCalDAVAccounts: vi.fn(),
    addCalDAVAccount: vi.fn(),
    removeCalDAVAccount: vi.fn(),
    syncCalDAV: vi.fn(),
}))

// The mock provides EventScope with the real integer values (a runtime enum the modal and the ScopeChooser
// both read) and swaps the api object for spies.
// The mock is built from the real api rather than hand-listed here, so a method reached with no spy
// fails the test by name instead of throwing a TypeError into the nearest catch and passing. The
// afterEach below reports any that were reached. See src/test/apiMock.ts.
const unstubbedCalls = vi.hoisted(() => new Set<string>())
vi.mock('../api', async () => {
    const actual = await vi.importActual<typeof import('../api')>('../api')
    const {buildApiStubs} = await import('../test/apiMock')
    return {...actual, api: buildApiStubs(actual, apiSpies as unknown as Record<string, unknown>, unstubbedCalls)}
})

type CalendarProps = ComponentProps<typeof CalendarModal>

// NOON_TODAY is an instant at noon today, kept well clear of midnight so it lands on today's cell in the
// month grid whatever the runner's timezone.
const NOON_TODAY = (() => {
    const now = new Date()
    return new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0, 0).toISOString()
})()

function makeEvent(overrides: Partial<CalendarEvent> = {}): CalendarEvent {
    return {
        id: 'evt-1', uid: 'uid-1', calendarId: '', summary: 'Standup', description: '', location: '',
        category: '',
        start: NOON_TODAY, end: '', allDay: false, recurrence: '', timeZone: '', reminders: [], extra: '',
        organizer: {address: '', commonName: ''}, attendees: [],
        ...overrides,
    } as CalendarEvent
}

function makeInstance(event: CalendarEvent, overrides: Partial<CalendarEventInstance> = {}): CalendarEventInstance {
    return {event, start: event.start, end: event.end, recurrenceId: '', ...overrides} as CalendarEventInstance
}

function makeCalendar(id: string, name: string, colour = '#3b82f6'): Calendar {
    return {id, name, colour} as Calendar
}

function renderCalendar(overrides: Partial<CalendarProps> = {}) {
    const onChanged = vi.fn()
    const onClose = vi.fn()
    const props: CalendarProps = {
        events: [], accountId: 'acc1', accountEmail: 'me@x.com', accountName: 'Me',
        onChanged, onClose,
        ...overrides,
    }
    const view = render(<CalendarModal {...props}/>)
    return {...view, onChanged, onClose}
}

beforeEach(() => {
    apiSpies.listCalendars.mockReset().mockResolvedValue([])
    apiSpies.listEventInstances.mockReset().mockResolvedValue([])
    apiSpies.saveCalendar.mockReset().mockResolvedValue(undefined)
    apiSpies.deleteCalendar.mockReset().mockResolvedValue(undefined)
    apiSpies.saveEvent.mockReset().mockResolvedValue('evt-new')
    apiSpies.saveEventScoped.mockReset().mockResolvedValue(undefined)
    apiSpies.deleteEvent.mockReset().mockResolvedValue(undefined)
    apiSpies.deleteEventScoped.mockReset().mockResolvedValue(undefined)
    apiSpies.sendMeetingRequest.mockReset().mockResolvedValue(undefined)
    apiSpies.sendMeetingCancel.mockReset().mockResolvedValue(undefined)
    apiSpies.importEventsFromFile.mockReset().mockResolvedValue(0)
    apiSpies.exportEventsToFile.mockReset().mockResolvedValue(true)
    apiSpies.openExternal.mockReset().mockResolvedValue(undefined)
    apiSpies.listCalDAVAccounts.mockReset().mockResolvedValue([])
    apiSpies.addCalDAVAccount.mockReset().mockResolvedValue(undefined)
    apiSpies.removeCalDAVAccount.mockReset().mockResolvedValue(undefined)
    apiSpies.syncCalDAV.mockReset().mockResolvedValue(undefined)
})

afterEach(() => {
    cleanup()
    // Unmounting can reach the api too, so this is read after cleanup rather than before it.
    expect(unstubbedNames(unstubbedCalls), 'api methods reached with no stub: declare them in apiSpies')
        .toEqual([])
})

describe('CalendarModal: basics', () => {
    it('renders the calendar and loads calendars and instances on mount', async () => {
        renderCalendar()
        expect(screen.getByRole('dialog', {name: 'Calendar'})).toBeInTheDocument()
        expect(screen.getByRole('button', {name: 'New event'})).toBeInTheDocument()
        await waitFor(() => expect(apiSpies.listCalendars).toHaveBeenCalled())
        expect(apiSpies.listEventInstances).toHaveBeenCalled()
    })

    it('renders a loaded event in the month grid', async () => {
        apiSpies.listEventInstances.mockResolvedValue([makeInstance(makeEvent({summary: 'Standup'}))])
        renderCalendar()
        expect(await screen.findByRole('button', {name: /Standup/})).toBeInTheDocument()
    })
})

describe('CalendarModal: navigation and refetch', () => {
    it('refetches instances when the view moves', async () => {
        renderCalendar()
        await waitFor(() => expect(apiSpies.listEventInstances).toHaveBeenCalled())
        const before = apiSpies.listEventInstances.mock.calls.length
        fireEvent.click(screen.getByRole('button', {name: 'Next'}))
        await waitFor(() => expect(apiSpies.listEventInstances.mock.calls.length).toBeGreaterThan(before))
    })

    it('switches to the week time grid and refetches', async () => {
        renderCalendar()
        await waitFor(() => expect(apiSpies.listEventInstances).toHaveBeenCalled())
        const before = apiSpies.listEventInstances.mock.calls.length
        fireEvent.click(screen.getByRole('button', {name: 'Week'}))
        await waitFor(() => expect(apiSpies.listEventInstances.mock.calls.length).toBeGreaterThan(before))
        expect(screen.getByRole('button', {name: 'Week'})).toHaveAttribute('aria-pressed', 'true')
    })
})

describe('CalendarModal: event form', () => {
    it('opens the new event form from the toolbar', async () => {
        renderCalendar()
        fireEvent.click(screen.getByRole('button', {name: 'New event'}))
        expect(await screen.findByRole('dialog', {name: 'New event'})).toBeInTheDocument()
        expect(screen.getByPlaceholderText('Event title')).toBeInTheDocument()
    })

    // jsdom lays nothing out, so what is held is the structure the pinning rests on: the title sits in the
    // pinned header and the action row outside the scrolling body, with the rest of the form inside it.
    // The action row once sat inside the body, so Save scrolled away with the form.
    it('pins the title above the scrolling body and the actions below it', async () => {
        renderCalendar()
        fireEvent.click(screen.getByRole('button', {name: 'New event'}))
        const title = await screen.findByPlaceholderText('Event title')
        expect(title.closest('.pinned-form-header')).not.toBeNull()
        expect(title.closest('.modal-body')).toBeNull()
        expect(screen.getByRole('button', {name: 'Add event'}).closest('.modal-body')).toBeNull()
        expect(screen.getByPlaceholderText('Location').closest('.modal-body')).not.toBeNull()
    })

    // Escape closes one dialog layer at a time: the event form over the calendar, never the calendar under
    // it, which would drop the edit and the whole calendar with it.
    it('closes only the event form on Escape', async () => {
        const {onClose} = renderCalendar()
        fireEvent.click(screen.getByRole('button', {name: 'New event'}))
        expect(await screen.findByRole('dialog', {name: 'New event'})).toBeInTheDocument()
        fireEvent.keyDown(document, {key: 'Escape'})
        expect(screen.queryByRole('dialog', {name: 'New event'})).toBeNull()
        expect(onClose).not.toHaveBeenCalled()
    })

    it('creates an event, saves it and refetches', async () => {
        const {onChanged} = renderCalendar()
        fireEvent.click(screen.getByRole('button', {name: 'New event'}))
        fireEvent.change(await screen.findByPlaceholderText('Event title'), {target: {value: 'Lunch'}})
        fireEvent.click(screen.getByRole('button', {name: 'Add event'}))
        await waitFor(() => expect(apiSpies.saveEvent).toHaveBeenCalledWith(expect.objectContaining({summary: 'Lunch'})))
        expect(onChanged).toHaveBeenCalled()
        await waitFor(() => expect(apiSpies.listEventInstances.mock.calls.length).toBeGreaterThan(1))
        expect(screen.queryByRole('dialog', {name: 'New event'})).toBeNull()
    })

    it('opens an existing one-off event for editing', async () => {
        apiSpies.listEventInstances.mockResolvedValue([makeInstance(makeEvent({id: 'e1', summary: 'Standup'}))])
        renderCalendar()
        fireEvent.click(await screen.findByRole('button', {name: /Standup/}))
        expect(screen.getByRole('dialog', {name: 'Edit event'})).toBeInTheDocument()
        expect(screen.getByDisplayValue('Standup')).toBeInTheDocument()
        expect(screen.getByRole('button', {name: 'Delete'})).toBeInTheDocument()
    })
})

describe('CalendarModal: delete', () => {
    it('deletes a one-off event after confirming', async () => {
        apiSpies.listEventInstances.mockResolvedValue([makeInstance(makeEvent({id: 'e1', summary: 'Standup'}))])
        const {onChanged} = renderCalendar()
        fireEvent.click(await screen.findByRole('button', {name: /Standup/}))
        fireEvent.click(screen.getByRole('button', {name: 'Delete'}))
        const confirm = screen.getByRole('alertdialog', {name: 'Delete event'})
        fireEvent.click(within(confirm).getByRole('button', {name: 'Delete'}))
        await waitFor(() => expect(apiSpies.deleteEvent).toHaveBeenCalledWith('e1'))
        expect(onChanged).toHaveBeenCalled()
    })
})

describe('CalendarModal: recurring events', () => {
    it('asks the scope when editing a recurring occurrence', async () => {
        const ev = makeEvent({id: 'r1', summary: 'Weekly sync', recurrence: 'FREQ=WEEKLY'})
        apiSpies.listEventInstances.mockResolvedValue([makeInstance(ev, {recurrenceId: NOON_TODAY})])
        renderCalendar()
        fireEvent.click(await screen.findByRole('button', {name: /Weekly sync/}))
        const scope = screen.getByRole('alertdialog', {name: 'Edit recurring event'})
        fireEvent.click(within(scope).getByRole('button', {name: 'All events'}))
        expect(screen.getByRole('dialog', {name: 'Edit event'})).toBeInTheDocument()
    })

    it('deletes a recurring series at a chosen scope', async () => {
        const ev = makeEvent({id: 'r1', summary: 'Weekly sync', recurrence: 'FREQ=WEEKLY'})
        apiSpies.listEventInstances.mockResolvedValue([makeInstance(ev, {recurrenceId: NOON_TODAY})])
        renderCalendar()
        fireEvent.click(await screen.findByRole('button', {name: /Weekly sync/}))
        fireEvent.click(within(screen.getByRole('alertdialog', {name: 'Edit recurring event'}))
            .getByRole('button', {name: 'All events'}))
        fireEvent.click(screen.getByRole('button', {name: 'Delete'}))
        const del = screen.getByRole('alertdialog', {name: 'Delete recurring event'})
        fireEvent.click(within(del).getByRole('button', {name: 'This event'}))
        await waitFor(() => expect(apiSpies.deleteEventScoped).toHaveBeenCalled())
        expect(apiSpies.deleteEventScoped).toHaveBeenCalledWith(EventScope.This, 'r1', expect.any(String))
    })
})

describe('CalendarModal: meetings', () => {
    it('creates a meeting and sends the invitation', async () => {
        renderCalendar({accountId: 'acc1', accountEmail: 'me@x.com', accountName: 'Me'})
        fireEvent.click(screen.getByRole('button', {name: 'New event'}))
        fireEvent.change(await screen.findByPlaceholderText('Event title'), {target: {value: 'Planning'}})
        fireEvent.change(screen.getByPlaceholderText('Attendee email'), {target: {value: 'a@b.com'}})
        fireEvent.click(screen.getByRole('button', {name: /Add attendee/}))
        fireEvent.click(await screen.findByRole('button', {name: 'Send invitation'}))
        await waitFor(() => expect(apiSpies.saveEvent).toHaveBeenCalledWith(expect.objectContaining({summary: 'Planning'})))
        await waitFor(() => expect(apiSpies.sendMeetingRequest).toHaveBeenCalledWith('acc1', 'evt-new'))
        expect(await screen.findByText(/Invitation sent to 1 attendee/)).toBeInTheDocument()
    })

    it('saves a reminder-only change to a meeting without emailing the attendees', async () => {
        const meeting = makeEvent({
            id: 'm1', summary: 'Review',
            attendees: [{address: 'a@b.com', commonName: '', role: 'REQ-PARTICIPANT', status: 'NEEDS-ACTION', rsvp: true}],
            organizer: {address: 'me@x.com', commonName: 'Me'},
        })
        apiSpies.listEventInstances.mockResolvedValue([makeInstance(meeting)])
        renderCalendar({accountId: 'acc1'})
        fireEvent.click(await screen.findByRole('button', {name: /Review/}))
        fireEvent.click(screen.getByRole('button', {name: '+ Add reminder'}))
        fireEvent.click(screen.getByRole('button', {name: 'Save changes'}))
        await waitFor(() => expect(apiSpies.saveEvent).toHaveBeenCalledWith(expect.objectContaining({id: 'm1'})))
        expect(apiSpies.sendMeetingRequest).not.toHaveBeenCalled()
        await waitFor(() => expect(screen.queryByRole('dialog', {name: 'Edit event'})).toBeNull())
        expect(await screen.findByText(/The attendees were not emailed/)).toBeInTheDocument()
    })

    it('sends an update when a change the attendees can see is saved', async () => {
        const meeting = makeEvent({
            id: 'm1', summary: 'Review',
            attendees: [{address: 'a@b.com', commonName: '', role: 'REQ-PARTICIPANT', status: 'NEEDS-ACTION', rsvp: true}],
            organizer: {address: 'me@x.com', commonName: 'Me'},
        })
        apiSpies.listEventInstances.mockResolvedValue([makeInstance(meeting)])
        renderCalendar({accountId: 'acc1'})
        fireEvent.click(await screen.findByRole('button', {name: /Review/}))
        fireEvent.change(screen.getByDisplayValue('Review'), {target: {value: 'Review v2'}})
        fireEvent.click(screen.getByRole('button', {name: 'Save and send update'}))
        await waitFor(() => expect(apiSpies.saveEvent).toHaveBeenCalledWith(expect.objectContaining({summary: 'Review v2'})))
        await waitFor(() => expect(apiSpies.sendMeetingRequest).toHaveBeenCalledWith('acc1', 'evt-new'))
    })

    it('cancels an existing meeting after confirming', async () => {
        const meeting = makeEvent({
            id: 'm1', summary: 'Review',
            attendees: [{address: 'a@b.com', commonName: '', role: 'REQ-PARTICIPANT', status: 'NEEDS-ACTION', rsvp: true}],
            organizer: {address: 'me@x.com', commonName: 'Me'},
        })
        apiSpies.listEventInstances.mockResolvedValue([makeInstance(meeting)])
        const {onChanged} = renderCalendar({accountId: 'acc1'})
        fireEvent.click(await screen.findByRole('button', {name: /Review/}))
        fireEvent.click(screen.getByRole('button', {name: 'Cancel meeting'}))
        const confirm = screen.getByRole('alertdialog', {name: 'Cancel meeting'})
        fireEvent.click(within(confirm).getByRole('button', {name: 'Send cancellation'}))
        await waitFor(() => expect(apiSpies.sendMeetingCancel).toHaveBeenCalledWith('acc1', 'm1'))
        await waitFor(() => expect(apiSpies.deleteEvent).toHaveBeenCalledWith('m1'))
        expect(onChanged).toHaveBeenCalled()
    })
})

describe('CalendarModal: import and export', () => {
    it('imports events from a file', async () => {
        apiSpies.importEventsFromFile.mockResolvedValue(3)
        const {onChanged} = renderCalendar()
        fireEvent.click(screen.getByRole('button', {name: /Import/}))
        expect(await screen.findByText(/Imported 3 events/)).toBeInTheDocument()
        expect(onChanged).toHaveBeenCalled()
    })

    it('exports events to a file', async () => {
        apiSpies.exportEventsToFile.mockResolvedValue(true)
        renderCalendar({events: [makeEvent({id: 'e1'})]})
        fireEvent.click(screen.getByRole('button', {name: 'Export ICS'}))
        expect(await screen.findByText(/Exported 1 event/)).toBeInTheDocument()
    })
})

describe('CalendarModal: calendars manager', () => {
    it('lists calendars in the manager', async () => {
        apiSpies.listCalendars.mockResolvedValue([makeCalendar('c1', 'Work'), makeCalendar('c2', 'Home')])
        renderCalendar()
        await waitFor(() => expect(apiSpies.listCalendars).toHaveBeenCalled())
        fireEvent.click(screen.getByRole('button', {name: 'Calendars'}))
        const mgr = await screen.findByRole('dialog', {name: 'Calendars'})
        expect(within(mgr).getByText('Work')).toBeInTheDocument()
        expect(within(mgr).getByText('Home')).toBeInTheDocument()
    })

    it('adds a new calendar', async () => {
        renderCalendar()
        fireEvent.click(screen.getByRole('button', {name: 'Calendars'}))
        fireEvent.click(await screen.findByRole('button', {name: /New calendar/}))
        fireEvent.change(screen.getByPlaceholderText('Calendar name'), {target: {value: 'Personal'}})
        fireEvent.click(screen.getByRole('button', {name: 'Add calendar'}))
        await waitFor(() => expect(apiSpies.saveCalendar).toHaveBeenCalledWith(expect.objectContaining({name: 'Personal'})))
    })

    it('deletes a calendar after confirming', async () => {
        apiSpies.listCalendars.mockResolvedValue([makeCalendar('c1', 'Work')])
        const {onChanged} = renderCalendar()
        await waitFor(() => expect(apiSpies.listCalendars).toHaveBeenCalled())
        fireEvent.click(screen.getByRole('button', {name: 'Calendars'}))
        fireEvent.click(await screen.findByRole('button', {name: 'Work'}))
        fireEvent.click(screen.getByRole('button', {name: 'Delete'}))
        const confirm = screen.getByRole('alertdialog', {name: 'Delete calendar'})
        fireEvent.click(within(confirm).getByRole('button', {name: 'Delete'}))
        await waitFor(() => expect(apiSpies.deleteCalendar).toHaveBeenCalledWith('c1'))
        expect(onChanged).toHaveBeenCalled()
    })
})

describe('CalendarModal: remote calendars', () => {
    const acct = {id: 'cal1', displayName: 'Fastmail', baseUrl: 'https://caldav.fastmail.com', username: 'me@example.com'}

    async function openManager() {
        fireEvent.click(screen.getByRole('button', {name: 'Remote calendars'}))
        return screen.findByRole('dialog', {name: 'Remote calendars'})
    }

    it('lists the configured remote accounts', async () => {
        apiSpies.listCalDAVAccounts.mockResolvedValue([acct])
        renderCalendar()
        await waitFor(() => expect(apiSpies.listCalDAVAccounts).toHaveBeenCalled())
        const mgr = await openManager()
        expect(within(mgr).getByText('Fastmail')).toBeInTheDocument()
        expect(within(mgr).getByText(/caldav\.fastmail\.com/)).toBeInTheDocument()
    })

    it('syncs an account, reports success and refreshes the calendar', async () => {
        apiSpies.listCalDAVAccounts.mockResolvedValue([acct])
        const {onChanged} = renderCalendar()
        const mgr = await openManager()
        fireEvent.click(await within(mgr).findByRole('button', {name: 'Sync'}))
        await within(mgr).findByText('Synced Fastmail.')
        expect(apiSpies.syncCalDAV).toHaveBeenCalledWith('cal1')
        expect(onChanged).toHaveBeenCalled()
    })

    it('surfaces a sync failure as an error banner', async () => {
        apiSpies.listCalDAVAccounts.mockResolvedValue([acct])
        apiSpies.syncCalDAV.mockRejectedValue(new Error('server down'))
        renderCalendar()
        const mgr = await openManager()
        fireEvent.click(await within(mgr).findByRole('button', {name: 'Sync'}))
        await within(mgr).findByText(/server down/)
        expect(apiSpies.syncCalDAV).toHaveBeenCalledWith('cal1')
    })

    it('adds an account with trimmed fields and reloads the list', async () => {
        renderCalendar()
        await waitFor(() => expect(apiSpies.listCalDAVAccounts).toHaveBeenCalledTimes(1))
        const mgr = await openManager()
        fireEvent.click(within(mgr).getByRole('button', {name: 'Add account'}))
        // The add form is its own dialog stacked on the manager.
        const form = screen.getByRole('dialog', {name: 'Add remote calendar'})
        fireEvent.change(within(form).getByPlaceholderText('Fastmail calendar'), {target: {value: '  Work  '}})
        fireEvent.change(within(form).getByPlaceholderText('https://caldav.fastmail.com'), {target: {value: '  https://d.example.com  '}})
        fireEvent.change(within(form).getByPlaceholderText('you@example.com'), {target: {value: '  u@example.com  '}})
        fireEvent.change(form.querySelector('input[type="password"]')!, {target: {value: 'secret'}})
        fireEvent.click(within(form).getByRole('button', {name: 'Add account'}))
        await waitFor(() =>
            expect(apiSpies.addCalDAVAccount).toHaveBeenCalledWith('Work', 'https://d.example.com', 'u@example.com', 'secret'))
        await waitFor(() => expect(apiSpies.listCalDAVAccounts).toHaveBeenCalledTimes(2))
    })

    // As with the event form: Escape closes the manager layer, never the calendar under it.
    it('closes only the manager on Escape', async () => {
        const {onClose} = renderCalendar()
        await openManager()
        fireEvent.keyDown(document, {key: 'Escape'})
        expect(screen.queryByRole('dialog', {name: 'Remote calendars'})).toBeNull()
        expect(onClose).not.toHaveBeenCalled()
    })

    // Closing the add form hands focus back to the Add account button that opened it.
    it('returns focus to Add account once the add form closes', async () => {
        renderCalendar()
        const mgr = await openManager()
        const add = within(mgr).getByRole('button', {name: 'Add account'})
        add.focus()
        fireEvent.click(add)
        expect(screen.getByRole('dialog', {name: 'Add remote calendar'})).toBeInTheDocument()
        fireEvent.keyDown(document, {key: 'Escape'})
        expect(document.activeElement).toBe(add)
    })

    // Three layers deep, Escape still peels one: the add form goes, the manager and the calendar stay.
    it('closes only the add form on Escape, leaving the manager open', async () => {
        const {onClose} = renderCalendar()
        const mgr = await openManager()
        fireEvent.click(within(mgr).getByRole('button', {name: 'Add account'}))
        expect(screen.getByRole('dialog', {name: 'Add remote calendar'})).toBeInTheDocument()
        fireEvent.keyDown(document, {key: 'Escape'})
        expect(screen.queryByRole('dialog', {name: 'Add remote calendar'})).toBeNull()
        expect(screen.getByRole('dialog', {name: 'Remote calendars'})).toBeInTheDocument()
        expect(onClose).not.toHaveBeenCalled()
    })

    it('removes an account after confirming', async () => {
        apiSpies.listCalDAVAccounts.mockResolvedValue([acct])
        renderCalendar()
        const mgr = await openManager()
        fireEvent.click(await within(mgr).findByRole('button', {name: 'Remove'}))
        const confirm = screen.getByRole('alertdialog', {name: 'Remove remote calendar'})
        fireEvent.click(within(confirm).getByRole('button', {name: 'Remove'}))
        await waitFor(() => expect(apiSpies.removeCalDAVAccount).toHaveBeenCalledWith('cal1'))
    })
})

describe('CalendarModal: open from reminder', () => {
    it('opens the event dialog when launched from a reminder', async () => {
        const ev = makeEvent({id: 'rem1', summary: 'Dentist'})
        apiSpies.listEventInstances.mockResolvedValue([makeInstance(ev)])
        renderCalendar({events: [ev], initialEventId: 'rem1'})
        expect(await screen.findByRole('dialog', {name: 'Edit event'})).toBeInTheDocument()
        expect(screen.getByDisplayValue('Dentist')).toBeInTheDocument()
    })
})

describe('CalendarModal: error handling', () => {
    it('surfaces an instance load error in the banner', async () => {
        apiSpies.listEventInstances.mockRejectedValue('load failed')
        renderCalendar()
        expect(await screen.findByText('load failed')).toBeInTheDocument()
    })
})

// The mock covers the api in both directions: the afterEach above catches a method reached with no
// spy; this catches the opposite, a spy declared under a name the api does not have, which binds to
// nothing, so every test configuring it would be configuring a stub the code can never call.
// The event form's own editing and the paths the meeting tests above do not reach: the attendee and
// reminder lists, a meeting saved with no account, a resend, a failed save and a cancellation whose
// removal fails.
describe('CalendarModal: the event form, beyond the main flows', () => {
    const MEETING = () => makeEvent({
        id: 'm1', summary: 'Review',
        attendees: [{address: 'a@b.com', commonName: '', role: 'REQ-PARTICIPANT', status: 'NEEDS-ACTION', rsvp: true}],
        organizer: {address: 'me@x.com', commonName: 'Me'},
    })

    async function openNewEvent(props: Partial<CalendarProps> = {}) {
        renderCalendar(props)
        fireEvent.click(screen.getByRole('button', {name: 'New event'}))
        fireEvent.change(await screen.findByPlaceholderText('Event title'), {target: {value: 'Planning'}})
    }
    const draft = (value: string) => fireEvent.change(screen.getByPlaceholderText('Attendee email'), {target: {value}})
    const attendees = () => Array.from(document.querySelectorAll('.attendee-email')).map((e) => e.textContent)

    it('adds an attendee by button or Enter, refusing a malformed or repeated address', async () => {
        await openNewEvent()
        draft('not-an-address')
        expect(screen.getByRole('button', {name: /Add attendee/})).toBeDisabled()
        draft('a@b.com')
        fireEvent.click(screen.getByRole('button', {name: /Add attendee/}))
        draft('c@d.com')
        fireEvent.keyDown(screen.getByPlaceholderText('Attendee email'), {key: 'Enter'})
        draft('A@B.com')
        fireEvent.click(screen.getByRole('button', {name: /Add attendee/}))
        expect(attendees()).toEqual(['a@b.com', 'c@d.com'])
        expect(screen.getByPlaceholderText<HTMLInputElement>('Attendee email').value).toBe('')
        expect(screen.getByText('Organiser: Me (me@x.com)')).toBeInTheDocument()
        fireEvent.click(screen.getAllByRole('button', {name: 'Remove attendee'})[0])
        expect(attendees()).toEqual(['c@d.com'])
    })

    it('saves a new meeting with the account as its organiser and the attendee as a required invitee', async () => {
        await openNewEvent({accountId: 'acc1'})
        draft('a@b.com')
        fireEvent.click(screen.getByRole('button', {name: /Add attendee/}))
        fireEvent.click(screen.getByRole('button', {name: 'Send invitation'}))
        await waitFor(() => expect(apiSpies.saveEvent).toHaveBeenCalledWith(expect.objectContaining({
            organizer: {address: 'me@x.com', commonName: 'Me'},
            attendees: [{address: 'a@b.com', commonName: '', role: 'REQ-PARTICIPANT', status: 'NEEDS-ACTION', rsvp: true}],
        })))
    })

    it('saves the reminders as edited: added, changed and removed', async () => {
        await openNewEvent()
        fireEvent.click(screen.getByRole('button', {name: '+ Add reminder'}))
        fireEvent.click(screen.getByRole('button', {name: '+ Add reminder'}))
        pickOption(screen.getAllByRole('combobox', {name: 'Reminder'})[1], '5 minutes before')
        fireEvent.click(screen.getAllByRole('button', {name: 'Remove reminder'})[0])
        fireEvent.click(screen.getByRole('button', {name: 'Add event'}))
        await waitFor(() => expect(apiSpies.saveEvent).toHaveBeenCalledWith(expect.objectContaining({reminders: [5]})))
    })

    it('keeps a meeting saved with no account open and says the invitation needs one', async () => {
        await openNewEvent({accountId: ''})
        draft('a@b.com')
        fireEvent.click(screen.getByRole('button', {name: /Add attendee/}))
        fireEvent.click(screen.getByRole('button', {name: 'Add event'}))
        await waitFor(() => expect(apiSpies.saveEvent).toHaveBeenCalled())
        // The banners are shared, so the calendar under the form shows the same words; the form's are the ones read.
        expect(await within(screen.getByRole('dialog', {name: 'Edit event'})).findByText(/Meeting saved. Select an account/))
            .toBeInTheDocument()
        expect(apiSpies.sendMeetingRequest).not.toHaveBeenCalled()
        expect(screen.getByRole('dialog', {name: 'Edit event'})).toBeInTheDocument()
    })

    it('resends the invitation for a saved meeting', async () => {
        apiSpies.listEventInstances.mockResolvedValue([makeInstance(MEETING())])
        renderCalendar({accountId: 'acc1'})
        fireEvent.click(await screen.findByRole('button', {name: /Review/}))
        fireEvent.click(screen.getByRole('button', {name: 'Resend invitation'}))
        await waitFor(() => expect(apiSpies.sendMeetingRequest).toHaveBeenCalledWith('acc1', 'm1'))
        expect(await within(screen.getByRole('dialog', {name: 'Edit event'})).findByText('Invitation sent to 1 attendee.'))
            .toBeInTheDocument()
    })

    // An attendee's copy of someone else's meeting: editing it must never email the other attendees, since
    // the message would invite them from the wrong person. Resend and cancel are the organiser's alone.
    it('never emails the attendees of a meeting the account does not organise', async () => {
        const theirs = makeEvent({
            id: 'm2', summary: 'Their sync',
            attendees: [
                {address: 'me@x.com', commonName: '', role: 'REQ-PARTICIPANT', status: 'ACCEPTED', rsvp: true},
                {address: 'a@b.com', commonName: '', role: 'REQ-PARTICIPANT', status: 'NEEDS-ACTION', rsvp: true},
            ],
            organizer: {address: 'chair@other.com', commonName: 'Chair'},
        })
        apiSpies.listEventInstances.mockResolvedValue([makeInstance(theirs)])
        renderCalendar({accountId: 'acc1'})
        fireEvent.click(await screen.findByRole('button', {name: /Their sync/}))
        const form = screen.getByRole('dialog', {name: 'Edit event'})
        expect(within(form).queryByRole('button', {name: 'Resend invitation'})).toBeNull()
        expect(within(form).queryByRole('button', {name: 'Cancel meeting'})).toBeNull()
        expect(within(form).getByText(UNKNOWN_REPLY_LABEL)).toBeInTheDocument()
        expect(within(form).getByText('Accepted')).toBeInTheDocument()

        fireEvent.change(within(form).getByPlaceholderText('Event title'), {target: {value: 'Their sync, renamed'}})
        fireEvent.click(within(form).getByRole('button', {name: 'Save changes'}))
        await waitFor(() => expect(apiSpies.saveEvent).toHaveBeenCalled())
        expect(await screen.findAllByText(/Only the organiser emails the attendees/)).not.toHaveLength(0)
        expect(apiSpies.sendMeetingRequest).not.toHaveBeenCalled()
    })

    it('shows a failed save in the banner and keeps the form open', async () => {
        apiSpies.saveEvent.mockRejectedValue('disk full')
        await openNewEvent()
        fireEvent.click(screen.getByRole('button', {name: 'Add event'}))
        expect(await within(screen.getByRole('dialog', {name: 'New event'})).findByText(/disk full/)).toBeInTheDocument()
        expect(screen.getByRole('dialog', {name: 'New event'})).toBeInTheDocument()
    })

    it('marks a meeting cancelled once the cancellation is sent, even when removing it then fails', async () => {
        apiSpies.deleteEvent.mockRejectedValue('locked')
        apiSpies.listEventInstances.mockResolvedValue([makeInstance(MEETING())])
        renderCalendar({accountId: 'acc1'})
        fireEvent.click(await screen.findByRole('button', {name: /Review/}))
        fireEvent.click(screen.getByRole('button', {name: 'Cancel meeting'}))
        fireEvent.click(within(screen.getByRole('alertdialog', {name: 'Cancel meeting'}))
            .getByRole('button', {name: 'Send cancellation'}))
        expect(await within(screen.getByRole('dialog', {name: 'Edit event'})).findByText(/locked/)).toBeInTheDocument()
        expect(screen.getByRole('button', {name: 'Meeting cancelled'})).toBeDisabled()
        expect(screen.getByRole('button', {name: 'Resend invitation'})).toBeDisabled()
    })
})

// What a new or edited event opens with; how the header reads as the view moves. The clock is held on
// Wednesday 23 September 2026 so the dates are fixed; a form's opening values are read off the request a
// save sends without touching a field, which is the modal's own outer interface.
describe('CalendarModal: form values and the header, on a fixed day', () => {
    const NOW = new Date(2026, 8, 23, 10, 30)
    const at = (day: number, hour: number) => new Date(2026, 8, day, hour, 0, 0, 0).toISOString()

    beforeEach(() => {
        vi.useFakeTimers({toFake: ['Date']})
        vi.setSystemTime(NOW)
        apiSpies.listCalendars.mockResolvedValue([makeCalendar('c1', 'Home'), makeCalendar('c2', 'Work')])
    })
    afterEach(() => vi.useRealTimers())

    const header = () => document.querySelector('.cal-month')?.textContent

    // saveUntouched saves the open form as it opened, giving a new event the title a save requires.
    async function saveUntouched(button: string) {
        const title = await screen.findByPlaceholderText<HTMLInputElement>('Event title')
        if (title.value === '') {
            fireEvent.change(title, {target: {value: 'T'}})
        }
        fireEvent.click(await screen.findByRole('button', {name: button}))
        await waitFor(() => expect(apiSpies.saveEvent.mock.calls.length + apiSpies.saveEventScoped.mock.calls.length)
            .toBe(1))
    }

    it('opens a new event from the toolbar at 09:00 to 10:00 today in the first calendar and this zone', async () => {
        renderCalendar()
        await waitFor(() => expect(apiSpies.listCalendars).toHaveBeenCalled())
        fireEvent.click(screen.getByRole('button', {name: 'New event'}))
        await saveUntouched('Add event')
        expect(apiSpies.saveEvent).toHaveBeenCalledWith(expect.objectContaining({
            id: '', calendarId: 'c1', allDay: false, start: at(23, 9), end: at(23, 10), timeZone: browserZone(),
            reminders: [], recurrence: '', attendees: [],
        }))
    })

    it('opens a new event on a clicked day of the month at 09:00 to 10:00', async () => {
        const {container} = renderCalendar()
        await waitFor(() => expect(apiSpies.listCalendars).toHaveBeenCalled())
        const fifteenth = monthCells(NOW).findIndex((d) => d.getMonth() === 8 && d.getDate() === 15)
        fireEvent.click(container.querySelectorAll('.cal-cell')[fifteenth])
        await saveUntouched('Add event')
        expect(apiSpies.saveEvent).toHaveBeenCalledWith(expect.objectContaining({start: at(15, 9), end: at(15, 10)}))
    })

    it('opens a new event one hour long at the clicked time in the week grid', async () => {
        const {container} = renderCalendar()
        await waitFor(() => expect(apiSpies.listCalendars).toHaveBeenCalled())
        fireEvent.click(screen.getByRole('button', {name: 'Week'}))
        const monday = weekDays(NOW).findIndex((d) => d.getDay() === 1)
        const click = new MouseEvent('click', {bubbles: true})
        // The grid reads the click's height in the column: 44 pixels an hour, so 14 hours down is 14:00.
        Object.defineProperty(click, 'offsetY', {value: 14 * 44})
        fireEvent(container.querySelectorAll('.tg-daycol')[monday], click)
        await saveUntouched('Add event')
        expect(apiSpies.saveEvent).toHaveBeenCalledWith(expect.objectContaining({start: at(21, 14), end: at(21, 15)}))
    })

    it('opens an all-events edit of a recurring occurrence at the series master times', async () => {
        const master = makeEvent({id: 'r1', summary: 'Weekly sync', recurrence: 'FREQ=WEEKLY', start: at(23, 12), end: at(23, 13)})
        apiSpies.listEventInstances.mockResolvedValue([
            makeInstance(master, {start: at(30, 12), end: at(30, 13), recurrenceId: at(30, 12)}),
        ])
        renderCalendar()
        fireEvent.click(await screen.findByRole('button', {name: /Weekly sync/}))
        fireEvent.click(within(screen.getByRole('alertdialog', {name: 'Edit recurring event'}))
            .getByRole('button', {name: 'All events'}))
        await saveUntouched('Save changes')
        expect(apiSpies.saveEventScoped).toHaveBeenCalledWith(
            expect.objectContaining({id: 'r1', calendarId: '', start: at(23, 12), end: at(23, 13)}),
            EventScope.All, at(30, 12),
        )
    })

    it('names the month, the week and the day and moves each by its own unit', async () => {
        renderCalendar()
        await waitFor(() => expect(apiSpies.listCalendars).toHaveBeenCalled())
        const step = (name: string) => fireEvent.click(screen.getByRole('button', {name}))
        expect(header()).toBe('September 2026')
        step('Week')
        expect(header()).toBe('20 Sep to 26 Sep 2026')
        step('Next')
        expect(header()).toBe('27 Sep to 3 Oct 2026')
        step('Previous')
        step('Day')
        expect(header()).toBe('Wednesday, 23 September 2026')
        step('Next')
        expect(header()).toBe('Thursday, 24 September 2026')
        step('Month')
        step('Next')
        expect(header()).toBe('October 2026')
        step('Previous')
        step('Previous')
        expect(header()).toBe('August 2026')
        // A month step lands on the 1st, so the week view then shows the week holding 1 August.
        step('Week')
        expect(header()).toBe('26 Jul to 1 Aug 2026')
    })

    it('opens the day view from a day number in the month', async () => {
        renderCalendar()
        await waitFor(() => expect(apiSpies.listCalendars).toHaveBeenCalled())
        fireEvent.click(screen.getAllByTitle('Open day view').find((b) => b.textContent === '15')!)
        expect(header()).toBe('Tuesday, 15 September 2026')
        expect(screen.getByRole('button', {name: 'Day'})).toHaveAttribute('aria-pressed', 'true')
    })
})

describe('the api mock', () => {
    it('declares no spy the real api does not have', async () => {
        const actual = await vi.importActual<typeof import('../api')>('../api')
        expect(spiesNotInApi(actual, apiSpies as unknown as Record<string, unknown>)).toEqual([])
    })
})
