package storage

import (
	"context"
	"testing"

	"github.com/oernster/pigeonpost/internal/domain"
)

// preContactNamePartsVersion is the version schemaV62 upgrades FROM, fixed rather than derived from
// schemaVersion so later steps cannot move this test off the step it covers.
const preContactNamePartsVersion = contactNamePartsSchemaVersion - 1

// A contact and its address saved before the upgrade come through it with the new parts empty; the
// upgraded tables then keep every part a save gives them.
func TestContactNamePartsMigrationKeepsExistingContacts(t *testing.T) {
	if migrations[contactNamePartsSchemaVersion-1] != schemaV62 {
		t.Fatalf("schemaV62 is not in slot %d of the migrations list", contactNamePartsSchemaVersion)
	}
	ctx := context.Background()
	path, db := migrateRawTo(t, preContactNamePartsVersion)
	for _, stmt := range []string{
		`INSERT INTO contact (id, uid, formatted_name, given_name, family_name, organization, title, note, birthday)
		 VALUES ('old', 'uid-old', 'Old Friend', 'Old', 'Friend', '', '', '', '');`,
		`INSERT INTO contact_address (contact_id, position, label, street, locality, region, postal_code, country)
		 VALUES ('old', 0, 'home', '1 High St', 'London', '', '', 'UK');`,
	} {
		if _, err := db.ExecContext(ctx, stmt); err != nil {
			t.Fatalf("insert legacy row: %v", err)
		}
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
	if err != nil {
		t.Fatalf("GetContact after upgrade: %v", err)
	}
	if old.GivenName() != "Old" || old.MiddleName() != "" || old.Addresses()[0].Street() != "1 High St" {
		t.Errorf("legacy contact = given %q middle %q street %q", old.GivenName(), old.MiddleName(),
			old.Addresses()[0].Street())
	}
}

// Every name part and both leading address parts survive a save and a read.
func TestContactNamePartsRoundTrip(t *testing.T) {
	ctx := context.Background()
	store := openTestStore(t)
	addr, err := domain.NewContactAddress(domain.AddressInput{POBox: "PO Box 12", ExtendedAddress: "Flat 3", Street: "1 High St"})
	if err != nil {
		t.Fatalf("address: %v", err)
	}
	c, err := domain.NewContact(domain.ContactInput{
		ID: "c1", FormattedName: "Ann Marie Smith", GivenName: "Ann", MiddleName: "Marie", FamilyName: "Smith",
		NamePrefix: "Dr", NameSuffix: "PhD", Addresses: []domain.ContactAddress{addr},
	})
	if err != nil {
		t.Fatalf("contact: %v", err)
	}
	if err := store.SaveContact(ctx, c); err != nil {
		t.Fatalf("SaveContact: %v", err)
	}
	got, err := store.GetContact(ctx, "c1")
	if err != nil {
		t.Fatalf("GetContact: %v", err)
	}
	if got.MiddleName() != "Marie" || got.NamePrefix() != "Dr" || got.NameSuffix() != "PhD" {
		t.Errorf("name parts = %q %q %q", got.MiddleName(), got.NamePrefix(), got.NameSuffix())
	}
	a := got.Addresses()[0]
	if a.POBox() != "PO Box 12" || a.ExtendedAddress() != "Flat 3" || a.Street() != "1 High St" {
		t.Errorf("address = %q %q %q", a.POBox(), a.ExtendedAddress(), a.Street())
	}
}
