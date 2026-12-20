package csv

import (
	"testing"

	"github.com/oernster/pigeonpost/internal/domain"
)

// A file whose only title column is "Title" uses it for the role, so it names no honorific.
func TestTitleAloneIsTheJobTitleNotAnHonorific(t *testing.T) {
	got, _, err := New().DecodeImport(lines("First Name,Last Name,Title", "Jo,Bloggs,Engineer"))
	if err != nil || len(got) != 1 {
		t.Fatalf("Decode = %d contacts (%v)", len(got), err)
	}
	if got[0].Title() != "Engineer" || got[0].NamePrefix() != "" {
		t.Errorf("title %q prefix %q, want Engineer and no prefix", got[0].Title(), got[0].NamePrefix())
	}
}

// An export carries the honorific, middle name and suffix in Outlook's columns and reads them back.
func TestNamePartsSurviveAnExportAndReimport(t *testing.T) {
	c, err := domain.NewContact(domain.ContactInput{
		ID: "c1", FormattedName: "Ann Marie Smith", GivenName: "Ann", MiddleName: "Marie", FamilyName: "Smith",
		NamePrefix: "Dr", NameSuffix: "PhD", Title: "Surgeon",
	})
	if err != nil {
		t.Fatalf("contact: %v", err)
	}
	data, err := New().Encode([]domain.Contact{c})
	if err != nil {
		t.Fatalf("Encode: %v", err)
	}
	got, _, err := New().DecodeImport(data)
	if err != nil || len(got) != 1 {
		t.Fatalf("Decode = %d contacts (%v)", len(got), err)
	}
	back := got[0]
	if back.NamePrefix() != "Dr" || back.MiddleName() != "Marie" || back.NameSuffix() != "PhD" || back.Title() != "Surgeon" {
		t.Errorf("prefix %q middle %q suffix %q title %q", back.NamePrefix(), back.MiddleName(), back.NameSuffix(), back.Title())
	}
}
