import {useCallback, useEffect, useId, useLayoutEffect, useRef, useState} from 'react'
import type {KeyboardEvent as ReactKeyboardEvent} from 'react'
import {createPortal} from 'react-dom'
import {
    TYPEAHEAD_RESET_MS, edgeOption, findByPrefix, pageOption, placeMenu, scrollToShow, shownIndex, stepOption,
} from '../dropdownMenu'
import type {DropdownOption, MenuPlacement} from '../dropdownMenu'

interface DropdownProps {
    value: string
    options: readonly DropdownOption[]
    onChange: (value: string) => void
    // ariaLabel names the control where no surrounding label does.
    ariaLabel?: string
    className?: string
    // placeholder is what the closed control shows while its value matches no option.
    placeholder?: string
}

// Dropdown is the app's one pick-from-a-list control, used everywhere a native select would be. The open list
// is drawn by the page rather than by the web engine: a native select's popup is a separate window the engine
// sizes, which twice came up about two rows tall with nothing on our side able to correct it. Nothing here
// depends on that window. test/nativeSelect.test.ts keeps native selects out.
//
// The list is rendered on the document body at a fixed position, so neither a scrolling dialog body nor a
// dragged dialog's transform can clip or shift it. Focus never leaves the control, which stays a single
// focus-ring stop: the option under the keyboard is named through aria-activedescendant.
export function Dropdown({value, options, onChange, ariaLabel, className, placeholder}: DropdownProps) {
    const [open, setOpen] = useState(false)
    const [cursor, setCursor] = useState(-1)
    // placement is null until the open list has been measured; it stays hidden for that one pass.
    const [placement, setPlacement] = useState<MenuPlacement | null>(null)
    const triggerRef = useRef<HTMLButtonElement | null>(null)
    const listRef = useRef<HTMLUListElement | null>(null)
    const typedRef = useRef({text: '', at: 0})
    const listId = useId()
    const optionId = (index: number) => `${listId}-${index}`

    const shown = shownIndex(options, value, placeholder !== undefined)
    const shownLabel = options[shown]?.label ?? placeholder ?? ''

    const place = useCallback(() => {
        const trigger = triggerRef.current
        const list = listRef.current
        if (!trigger || !list) {
            return
        }
        // scrollHeight is the whole list whatever height it is capped at; the borders sit outside it.
        const borders = list.offsetHeight - list.clientHeight
        setPlacement(placeMenu(
            trigger.getBoundingClientRect(),
            {width: list.offsetWidth, height: list.scrollHeight + borders},
            {width: window.innerWidth, height: window.innerHeight},
        ))
    }, [])

    useLayoutEffect(() => {
        if (open) {
            place()
        }
    }, [open, options.length, place])

    // While open: a press elsewhere or the window losing focus closes the list; the control moving under it
    // (a scroll or a resize) carries the list along.
    useEffect(() => {
        if (!open) {
            return
        }
        const close = () => setOpen(false)
        const onPress = (e: MouseEvent) => {
            const target = e.target as Node
            if (!triggerRef.current?.contains(target) && !listRef.current?.contains(target)) {
                close()
            }
        }
        const onScroll = (e: Event) => {
            if (e.target !== listRef.current) {
                place()
            }
        }
        document.addEventListener('mousedown', onPress, true)
        window.addEventListener('scroll', onScroll, true)
        window.addEventListener('resize', place)
        window.addEventListener('blur', close)
        return () => {
            document.removeEventListener('mousedown', onPress, true)
            window.removeEventListener('scroll', onScroll, true)
            window.removeEventListener('resize', place)
            window.removeEventListener('blur', close)
        }
    }, [open, place])

    // Keep the option under the cursor in view, including the current one when a long list first opens.
    const placed = placement !== null
    useLayoutEffect(() => {
        const list = listRef.current
        const row = list?.children[cursor] as HTMLElement | undefined
        if (open && placed && list && row) {
            list.scrollTop = scrollToShow(row.offsetTop, row.offsetHeight, list.scrollTop, list.clientHeight)
        }
    }, [open, placed, cursor])

    const openList = (at: number) => {
        // Not every engine focuses a button that is clicked; the keyboard works from this focus.
        triggerRef.current?.focus()
        setPlacement(null)
        setCursor(at)
        setOpen(true)
    }

    const choose = (index: number) => {
        const option = options[index]
        if (!option || option.disabled) {
            return
        }
        setOpen(false)
        if (option.value !== value) {
            onChange(option.value)
        }
    }

    // typeahead jumps to the option starting with what has been typed, opening the list if it is closed.
    const typeahead = (key: string) => {
        const now = Date.now()
        const typed = typedRef.current
        const text = now - typed.at > TYPEAHEAD_RESET_MS ? key : typed.text + key
        typedRef.current = {text, at: now}
        const from = open ? cursor : shown
        const match = findByPrefix(options, text, from)
        const next = match >= 0 ? match : from
        if (open) {
            setCursor(next)
        } else {
            openList(next)
        }
    }

    const typingInProgress = () =>
        typedRef.current.text !== '' && Date.now() - typedRef.current.at <= TYPEAHEAD_RESET_MS

    // openKey handles a key while the list is open, reporting whether the list used it.
    const openKey = (key: string): boolean => {
        switch (key) {
            case 'ArrowDown':
                setCursor(stepOption(options, cursor, 1))
                return true
            case 'ArrowUp':
                setCursor(stepOption(options, cursor, -1))
                return true
            case 'PageDown':
                setCursor(pageOption(options, cursor, 1))
                return true
            case 'PageUp':
                setCursor(pageOption(options, cursor, -1))
                return true
            case 'Home':
                setCursor(edgeOption(options, 'first'))
                return true
            case 'End':
                setCursor(edgeOption(options, 'last'))
                return true
            case 'Enter':
                choose(cursor)
                return true
            case 'Escape':
                setOpen(false)
                return true
            default:
                return false
        }
    }

    const onKeyDown = (e: ReactKeyboardEvent<HTMLButtonElement>) => {
        // A used key goes no further: the dialog's own Escape and the message list's arrows stand down.
        const used = () => {
            e.preventDefault()
            e.stopPropagation()
        }
        if (e.ctrlKey || e.metaKey || e.altKey) {
            return
        }
        if (e.key === ' ' && !typingInProgress()) {
            used()
            if (open) {
                choose(cursor)
            } else {
                openList(shown)
            }
            return
        }
        if (e.key.length === 1) {
            used()
            typeahead(e.key)
            return
        }
        if (open) {
            if (openKey(e.key)) {
                used()
            } else if (e.key === 'Tab' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                // These step the focus ring away, so the list must not stay open behind it.
                setOpen(false)
            }
            return
        }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter') {
            used()
            openList(shown)
        }
    }

    return (
        <>
            <button
                type="button"
                role="combobox"
                className={className ? `dropdown ${className}` : 'dropdown'}
                ref={triggerRef}
                aria-label={ariaLabel}
                aria-haspopup="listbox"
                aria-expanded={open}
                aria-controls={open ? listId : undefined}
                aria-activedescendant={open && cursor >= 0 ? optionId(cursor) : undefined}
                onClick={() => (open ? setOpen(false) : openList(shown))}
                onKeyDown={onKeyDown}
            >
                <span className="dropdown-value">{shownLabel}</span>
                <span className="dropdown-caret" aria-hidden="true">{open ? '▴' : '▾'}</span>
            </button>
            {open && createPortal(
                <ul
                    className="dropdown-list"
                    id={listId}
                    role="listbox"
                    aria-label={ariaLabel}
                    ref={listRef}
                    style={{
                        minWidth: triggerRef.current?.offsetWidth,
                        ...(placement ?? {left: 0, top: 0, visibility: 'hidden'}),
                    }}
                    // The press must not take focus off the control. React carries both events to the control's
                    // own ancestors, which have no business with a click in the list.
                    onMouseDown={(e) => {
                        e.preventDefault()
                        e.stopPropagation()
                    }}
                    onClick={(e) => e.stopPropagation()}
                >
                    {options.map((option, index) => (
                        <li
                            key={option.value}
                            id={optionId(index)}
                            role="option"
                            aria-selected={index === shown}
                            aria-disabled={option.disabled || undefined}
                            className={
                                'dropdown-option' +
                                (index === shown ? ' selected' : '') +
                                (index === cursor ? ' cursor' : '')
                            }
                            // Move rather than enter: the list scrolling under a still pointer must not take
                            // the cursor from the keyboard.
                            onMouseMove={() => {
                                if (!option.disabled && index !== cursor) {
                                    setCursor(index)
                                }
                            }}
                            onClick={() => choose(index)}
                        >
                            {option.label}
                        </li>
                    ))}
                </ul>,
                document.body,
            )}
        </>
    )
}
