import type {RefObject} from 'react'
import type {Folder, Message, Tag} from '../api'
import {Dropdown} from './Dropdown'
import {TagColourMenu} from './TagColourMenu'

interface ReaderToolbarProps {
    message: Message
    // outbox switches the toolbar to a single Cancel send action for a queued message.
    outbox: boolean
    onBack?: () => void
    // backButtonRef is owned by the reader (shared with its focus sink) and attached to the Back button here.
    backButtonRef: RefObject<HTMLButtonElement>
    // isDraft marks a message held in the Drafts mailbox: it replaces reply, reply all and forward with a
    // single Edit draft action, since answering or forwarding your own unsent message is never the intent.
    isDraft: boolean
    onEditDraft: (message: Message) => void
    onReply: (message: Message) => void
    onReplyAll: (message: Message) => void
    onForward: (message: Message) => void
    onToggleRead: (message: Message) => void
    onDelete: (message: Message) => void
    onCancelSend: (message: Message) => void
    folders: Folder[]
    canMoveCopy: boolean
    onMove: (message: Message, destFolderId: string) => void
    onCopy: (message: Message, destFolderId: string) => void
    messageTags: Tag[]
    onToggleTag: (tagId: string, assigned: boolean) => void
}

// ReaderToolbar is the row of actions above a message: reply, reply all, forward (Edit draft instead, for
// a message still in the Drafts mailbox), the read toggle and delete, plus, when the account supports
// them, the move and copy destinations and the colour-tag control. A queued
// outbox message shows only Cancel send. The optional Back button (full-width reader) carries the reader's
// shared focus ref.
export function ReaderToolbar({
    message, outbox, onBack, backButtonRef, isDraft, onEditDraft, onReply, onReplyAll, onForward, onToggleRead,
    onDelete, onCancelSend, folders, canMoveCopy, onMove, onCopy, messageTags, onToggleTag,
}: ReaderToolbarProps) {
    // destinations are the folders a move or copy can name: every one but the message's own.
    const destinations = folders.filter((f) => f.id !== message.folderId).map((f) => ({value: f.id, label: f.name}))
    return (
        <div className="reader-toolbar">
            {onBack && <button ref={backButtonRef} className="btn" onClick={onBack}>&#8592; Back</button>}
            {outbox ? (
                <button className="btn danger-outline" onClick={() => onCancelSend(message)}>
                    Cancel send
                </button>
            ) : (
                <>
                    {isDraft ? (
                        <button className="btn primary" onClick={() => onEditDraft(message)}>Edit draft</button>
                    ) : (
                        <>
                            <button className="btn" onClick={() => onReply(message)}>Reply</button>
                            {((message.to?.length || 0) + (message.cc?.length || 0)) > 0 && (
                                <button className="btn" onClick={() => onReplyAll(message)}>Reply all</button>
                            )}
                            <button className="btn" onClick={() => onForward(message)}>Forward</button>
                        </>
                    )}
                    <button className="btn" onClick={() => onToggleRead(message)}>
                        {message.read ? 'Mark as unread' : 'Mark as read'}
                    </button>
                    <button className="btn danger-outline" onClick={() => onDelete(message)}>Delete</button>
                    {canMoveCopy && destinations.length > 0 && (
                        <>
                            <Dropdown className="move-select" ariaLabel="Move to folder" placeholder="Move to…"
                                      value="" options={destinations}
                                      onChange={(id) => onMove(message, id)}/>
                            <Dropdown className="move-select" ariaLabel="Copy to folder" placeholder="Copy to…"
                                      value="" options={destinations}
                                      onChange={(id) => onCopy(message, id)}/>
                        </>
                    )}
                    <TagColourMenu
                        messageId={message.id}
                        messageTags={messageTags}
                        onToggleTag={onToggleTag}
                    />
                </>
            )}
        </div>
    )
}
