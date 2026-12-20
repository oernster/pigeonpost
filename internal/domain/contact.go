package domain

import "strings"

// ContactInput carries the fields for constructing a Contact. Only ID and FormattedName are required;
// the rest are optional. The five name parts are the vCard N structured value: family, given, additional
// (the middle name), honorific prefix and honorific suffix.
type ContactInput struct {
	ID            string
	UID           string
	FormattedName string
	GivenName     string
	MiddleName    string
	FamilyName    string
	NamePrefix    string
	NameSuffix    string
	Organization  string
	Title         string
	Note          string
	Birthday      string
	Emails        []ContactEmail
	Phones        []ContactPhone
	Addresses     []ContactAddress
	// Passthrough is what an imported card carried that the model does not (a nickname, a website,
	// categories), held as the codec's own serialisation so an export can write it back. It is opaque here.
	Passthrough string
}

// Contact is a single address-book entry. It is immutable once constructed; the slice getters return
// copies so callers cannot reach in and mutate its state. FormattedName maps to the vCard FN, which is
// mandatory, so it must be present; UID carries the vCard UID for a lossless round-trip and may be
// empty on a new contact (the store assigns one on save).
type Contact struct {
	id            string
	uid           string
	formattedName string
	givenName     string
	middleName    string
	familyName    string
	namePrefix    string
	nameSuffix    string
	organization  string
	title         string
	note          string
	birthday      string
	emails        []ContactEmail
	phones        []ContactPhone
	addresses     []ContactAddress
	passthrough   string
}

// NewContact validates and constructs a contact from its input.
func NewContact(in ContactInput) (Contact, error) {
	id := strings.TrimSpace(in.ID)
	if id == "" {
		return Contact{}, ErrEmptyContactID
	}
	name := strings.TrimSpace(in.FormattedName)
	if name == "" {
		return Contact{}, ErrEmptyContactName
	}
	return Contact{
		id:            id,
		uid:           strings.TrimSpace(in.UID),
		formattedName: name,
		givenName:     strings.TrimSpace(in.GivenName),
		middleName:    strings.TrimSpace(in.MiddleName),
		familyName:    strings.TrimSpace(in.FamilyName),
		namePrefix:    strings.TrimSpace(in.NamePrefix),
		nameSuffix:    strings.TrimSpace(in.NameSuffix),
		organization:  strings.TrimSpace(in.Organization),
		title:         strings.TrimSpace(in.Title),
		note:          strings.TrimSpace(in.Note),
		birthday:      strings.TrimSpace(in.Birthday),
		emails:        cloneEmails(in.Emails),
		phones:        clonePhones(in.Phones),
		addresses:     cloneAddresses(in.Addresses),
		passthrough:   in.Passthrough,
	}, nil
}

// PersonName joins the given, middle and family names that are present with single spaces, the display
// name a contact takes when its source names no other. It is empty when all three are.
func PersonName(given, middle, family string) string {
	var present []string
	for _, part := range []string{given, middle, family} {
		if part = strings.TrimSpace(part); part != "" {
			present = append(present, part)
		}
	}
	return strings.Join(present, " ")
}

// Passthrough returns the card detail the model does not hold, as the codec serialised it; empty when
// there is none.
func (c Contact) Passthrough() string { return c.passthrough }

// WithPassthrough returns a copy of the contact carrying the given passthrough, so an edit made in the app,
// which never sees it, can keep what the stored contact held.
func (c Contact) WithPassthrough(passthrough string) Contact {
	c.passthrough = passthrough
	return c
}

// ID returns the local contact identifier.
func (c Contact) ID() string { return c.id }

// UID returns the vCard UID for round-trip, which may be empty.
func (c Contact) UID() string { return c.uid }

// FormattedName returns the display (vCard FN) name.
func (c Contact) FormattedName() string { return c.formattedName }

// GivenName returns the optional given (first) name.
func (c Contact) GivenName() string { return c.givenName }

// MiddleName returns the optional middle name (the vCard N additional names).
func (c Contact) MiddleName() string { return c.middleName }

// FamilyName returns the optional family (last) name.
func (c Contact) FamilyName() string { return c.familyName }

// NamePrefix returns the optional honorific prefix (Dr, Ms).
func (c Contact) NamePrefix() string { return c.namePrefix }

// NameSuffix returns the optional honorific suffix (Jr, PhD).
func (c Contact) NameSuffix() string { return c.nameSuffix }

// Organisation returns the optional organisation.
func (c Contact) Organization() string { return c.organization }

// Title returns the optional job title.
func (c Contact) Title() string { return c.title }

// Note returns the optional free-text note.
func (c Contact) Note() string { return c.note }

// Birthday returns the optional birthday as free text (vCard BDAY), which may be empty.
func (c Contact) Birthday() string { return c.birthday }

// Emails returns a copy of the contact's labelled email addresses.
func (c Contact) Emails() []ContactEmail { return cloneEmails(c.emails) }

// Phones returns a copy of the contact's labelled phone numbers.
func (c Contact) Phones() []ContactPhone { return clonePhones(c.phones) }

// Addresses returns a copy of the contact's labelled postal addresses.
func (c Contact) Addresses() []ContactAddress { return cloneAddresses(c.addresses) }

// PrimaryEmail returns the first email address; the zero EmailAddress when the contact has none.
func (c Contact) PrimaryEmail() EmailAddress {
	if len(c.emails) == 0 {
		return EmailAddress{}
	}
	return c.emails[0].address
}
