package vcard

import (
	"strings"
	"testing"
)

// A card naming every part of N and ADR keeps them all on import and writes them all back on export.
func TestNameAndAddressPartsRoundTrip(t *testing.T) {
	card := "BEGIN:VCARD\r\nVERSION:4.0\r\nUID:ann\r\nFN:Dr Ann Marie Smith PhD\r\n" +
		"N:Smith;Ann;Marie;Dr;PhD\r\n" +
		"ADR;TYPE=home:PO Box 12;Flat 3;1 High St;London;Greater London;E1 1AA;UK\r\nEND:VCARD\r\n"
	contacts, skipped, err := New().DecodeImport([]byte(card))
	if err != nil || skipped != 0 || len(contacts) != 1 {
		t.Fatalf("DecodeImport = %d contacts, %d skipped (%v)", len(contacts), skipped, err)
	}
	c := contacts[0]
	gotName := []string{c.FamilyName(), c.GivenName(), c.MiddleName(), c.NamePrefix(), c.NameSuffix()}
	for i, want := range []string{"Smith", "Ann", "Marie", "Dr", "PhD"} {
		if gotName[i] != want {
			t.Errorf("name part %d = %q, want %q", i, gotName[i], want)
		}
	}
	a := c.Addresses()[0]
	if a.POBox() != "PO Box 12" || a.ExtendedAddress() != "Flat 3" || a.Street() != "1 High St" {
		t.Errorf("address = %q %q %q", a.POBox(), a.ExtendedAddress(), a.Street())
	}

	out, err := New().Encode(contacts)
	if err != nil {
		t.Fatalf("Encode: %v", err)
	}
	for _, want := range []string{
		"N:Smith;Ann;Marie;Dr;PhD",
		"ADR;TYPE=home:PO Box 12;Flat 3;1 High St;London;Greater London;E1 1AA;UK",
	} {
		if !strings.Contains(string(out), want) {
			t.Errorf("export lacks %q:\n%s", want, out)
		}
	}
}

// A card with no FN takes its display name from the given, middle and family names.
func TestMissingFormattedNameIncludesTheMiddleName(t *testing.T) {
	card := "BEGIN:VCARD\r\nVERSION:3.0\r\nN:Smith;Ann;Marie;;\r\nEND:VCARD\r\n"
	contacts, _, err := New().DecodeImport([]byte(card))
	if err != nil || len(contacts) != 1 {
		t.Fatalf("DecodeImport = %d contacts (%v)", len(contacts), err)
	}
	if got := contacts[0].FormattedName(); got != "Ann Marie Smith" {
		t.Errorf("formatted name = %q, want Ann Marie Smith", got)
	}
}
