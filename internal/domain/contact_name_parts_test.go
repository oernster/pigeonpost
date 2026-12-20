package domain

import "testing"

// The middle name and the honorific prefix and suffix are held trimmed, beside the given and family names.
func TestNewContactKeepsEveryNamePart(t *testing.T) {
	c := mergeContact(t, ContactInput{
		ID: "c1", FormattedName: "Ann Marie Smith", GivenName: " Ann ", MiddleName: "  Marie ",
		FamilyName: "Smith", NamePrefix: " Dr ", NameSuffix: "  PhD ",
	})
	got := []string{c.NamePrefix(), c.GivenName(), c.MiddleName(), c.FamilyName(), c.NameSuffix()}
	want := []string{"Dr", "Ann", "Marie", "Smith", "PhD"}
	for i := range want {
		if got[i] != want[i] {
			t.Errorf("name part %d = %q, want %q", i, got[i], want[i])
		}
	}
}

// A merge fills a missing name part from the incoming contact and never replaces one already held.
func TestMergedWithFillsNamePartsWithoutOverwriting(t *testing.T) {
	stored := mergeContact(t, ContactInput{ID: "s", FormattedName: "Ann Smith", NamePrefix: "Dr"})
	incoming := mergeContact(t, ContactInput{
		ID: "i", FormattedName: "Ann Smith", MiddleName: "Marie", NamePrefix: "Ms", NameSuffix: "PhD",
	})
	merged := stored.MergedWith(incoming)
	if merged.NamePrefix() != "Dr" || merged.MiddleName() != "Marie" || merged.NameSuffix() != "PhD" {
		t.Errorf("merged prefix %q middle %q suffix %q, want Dr Marie PhD",
			merged.NamePrefix(), merged.MiddleName(), merged.NameSuffix())
	}
}

// The PO box and extended address are held trimmed; either alone is enough to form an address.
func TestNewContactAddressKeepsPOBoxAndExtendedAddress(t *testing.T) {
	a, err := NewContactAddress(AddressInput{POBox: " PO Box 12 ", ExtendedAddress: "  Flat 3 "})
	if err != nil {
		t.Fatalf("NewContactAddress: %v", err)
	}
	if a.POBox() != "PO Box 12" || a.ExtendedAddress() != "Flat 3" {
		t.Errorf("PO box %q extended %q, want trimmed", a.POBox(), a.ExtendedAddress())
	}
	if _, err := NewContactAddress(AddressInput{ExtendedAddress: "Flat 3"}); err != nil {
		t.Errorf("extended address alone refused: %v", err)
	}
}

// Two addresses differing only in the flat are different places, so a merge keeps both.
func TestMergedWithKeepsAddressesThatDifferOnlyInExtendedAddress(t *testing.T) {
	flat := func(n string) ContactAddress {
		a, err := NewContactAddress(AddressInput{ExtendedAddress: n, Street: "1 High St", Country: "UK"})
		if err != nil {
			t.Fatalf("address: %v", err)
		}
		return a
	}
	stored := mergeContact(t, ContactInput{ID: "s", FormattedName: "Jo", Addresses: []ContactAddress{flat("Flat 1")}})
	incoming := mergeContact(t, ContactInput{ID: "i", FormattedName: "Jo", Addresses: []ContactAddress{flat("Flat 2")}})
	if got := len(stored.MergedWith(incoming).Addresses()); got != 2 {
		t.Errorf("merged addresses = %d, want 2", got)
	}
}

func TestPersonNameJoinsThePartsPresent(t *testing.T) {
	cases := []struct{ given, middle, family, want string }{
		{"Ann", "Marie", "Smith", "Ann Marie Smith"},
		{" Ann ", "", " Smith", "Ann Smith"},
		{"", "  ", "Smith", "Smith"},
		{"", "", "", ""},
	}
	for _, tc := range cases {
		if got := PersonName(tc.given, tc.middle, tc.family); got != tc.want {
			t.Errorf("PersonName(%q, %q, %q) = %q, want %q", tc.given, tc.middle, tc.family, got, tc.want)
		}
	}
}
