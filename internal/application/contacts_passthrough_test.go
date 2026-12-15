package application

import (
	"context"
	"errors"
	"testing"
)

// An edit made in the app keeps the passthrough the stored contact carried, since the form never sees it.
func TestSaveContactKeepsTheStoredPassthrough(t *testing.T) {
	store := &fakeContactStore{passthrough: map[string]string{"c1": "nickname and url"}}
	svc := NewContactService(store, func() string { return "generated" })
	if err := svc.SaveContact(context.Background(), ContactInput{ID: "c1", FormattedName: "Jo"}); err != nil {
		t.Fatalf("SaveContact: %v", err)
	}
	if got := store.savedC[0].Passthrough(); got != "nickname and url" {
		t.Fatalf("passthrough after edit = %q, want the stored one", got)
	}
}

// A new contact has nothing stored to keep and does not ask the store for it.
func TestSaveContactNewContactHasNoPassthrough(t *testing.T) {
	store := &fakeContactStore{passErr: errBoom}
	svc := NewContactService(store, func() string { return "generated" })
	if err := svc.SaveContact(context.Background(), ContactInput{FormattedName: "Jo"}); err != nil {
		t.Fatalf("SaveContact of a new contact consulted the passthrough: %v", err)
	}
	if got := store.savedC[0].Passthrough(); got != "" {
		t.Fatalf("new contact passthrough = %q, want empty", got)
	}
}

// A store that cannot read the passthrough stops the save rather than saving the contact without it.
func TestSaveContactStopsWhenThePassthroughCannotBeRead(t *testing.T) {
	store := &fakeContactStore{passErr: errBoom}
	svc := NewContactService(store, func() string { return "generated" })
	err := svc.SaveContact(context.Background(), ContactInput{ID: "c1", FormattedName: "Jo"})
	if !errors.Is(err, errBoom) {
		t.Fatalf("err = %v, want errBoom", err)
	}
	if len(store.savedC) != 0 {
		t.Fatalf("contact saved despite the read failure")
	}
}
