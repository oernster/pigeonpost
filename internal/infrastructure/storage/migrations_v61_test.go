package storage

import (
	"context"
	"testing"

	"github.com/oernster/pigeonpost/internal/domain"
)

// preContactPassthroughVersion is the version schemaV61 upgrades FROM, fixed rather than derived from
// schemaVersion so later steps cannot move this test off the step it covers.
const preContactPassthroughVersion = contactPassthroughSchemaVersion - 1

// A contact saved before the upgrade comes through it with no passthrough; the upgraded table then keeps one.
func TestContactPassthroughMigrationKeepsExistingContacts(t *testing.T) {
	if migrations[contactPassthroughSchemaVersion-1] != schemaV61 {
		t.Fatalf("schemaV61 is not in slot %d of the migrations list", contactPassthroughSchemaVersion)
	}
	ctx := context.Background()
	path, db := migrateRawTo(t, preContactPassthroughVersion)
	if _, err := db.ExecContext(ctx,
		`INSERT INTO contact (id, uid, formatted_name, given_name, family_name, organization, title, note, birthday)
		 VALUES ('old', 'uid-old', 'Old Friend', '', '', '', '', '', '');`); err != nil {
		t.Fatalf("insert legacy contact: %v", err)
	}
	if err := db.Close(); err != nil {
		t.Fatalf("close raw db: %v", err)
	}
	store, err := Open(ctx, path)
	if err != nil {
		t.Fatalf("open upgraded store: %v", err)
	}
	t.Cleanup(func() { _ = store.Close() })
	old, err := store.GetContact(ctx, "old")
	if err != nil || old.Passthrough() != "" || old.FormattedName() != "Old Friend" {
		t.Fatalf("legacy contact = %q passthrough %q (%v)", old.FormattedName(), old.Passthrough(), err)
	}
	if err := store.SaveContact(ctx, old.WithPassthrough("kept")); err != nil {
		t.Fatalf("SaveContact after upgrade: %v", err)
	}
	if got, err := store.ContactPassthrough(ctx, "old"); err != nil || got != "kept" {
		t.Errorf("upgraded store passthrough = %q (%v), want kept", got, err)
	}
}

// A saved passthrough comes back on every read path; an id the store has never seen reads as none.
func TestContactPassthroughRoundTrips(t *testing.T) {
	ctx := context.Background()
	store := openTestStore(t)
	c, err := domain.NewContact(domain.ContactInput{ID: "c1", FormattedName: "Jo", Passthrough: `{"NICKNAME":[]}`})
	if err != nil {
		t.Fatalf("contact: %v", err)
	}
	if err := store.SaveContact(ctx, c); err != nil {
		t.Fatalf("SaveContact: %v", err)
	}
	got, err := store.GetContact(ctx, "c1")
	if err != nil || got.Passthrough() != c.Passthrough() {
		t.Fatalf("GetContact passthrough = %q (%v)", got.Passthrough(), err)
	}
	all, err := store.ListContacts(ctx)
	if err != nil || len(all) != 1 || all[0].Passthrough() != c.Passthrough() {
		t.Fatalf("ListContacts lost the passthrough: %v", err)
	}
	if p, err := store.ContactPassthrough(ctx, "c1"); err != nil || p != c.Passthrough() {
		t.Fatalf("ContactPassthrough = %q (%v)", p, err)
	}
	if p, err := store.ContactPassthrough(ctx, "missing"); err != nil || p != "" {
		t.Fatalf("missing contact = %q (%v), want empty and no error", p, err)
	}
}

// A store whose database is closed reports the read as a fault rather than as a contact with none.
func TestContactPassthroughReportsAFault(t *testing.T) {
	store := openTestStore(t)
	if err := store.Close(); err != nil {
		t.Fatalf("close: %v", err)
	}
	if _, err := store.ContactPassthrough(context.Background(), "c1"); err == nil {
		t.Fatal("expected an error from a closed store")
	}
}
