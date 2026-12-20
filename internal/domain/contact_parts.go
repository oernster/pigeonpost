package domain

import "strings"

// ContactEmail is one labelled email address on a contact (home, work and so on). The label is
// optional free text, mirroring the vCard EMAIL TYPE parameter.
type ContactEmail struct {
	label   string
	address EmailAddress
}

// NewContactEmail validates and constructs a labelled email. The address must be a valid email; the
// label is optional.
func NewContactEmail(label, address string) (ContactEmail, error) {
	addr, err := NewEmailAddress("", address)
	if err != nil {
		return ContactEmail{}, err
	}
	return ContactEmail{label: strings.TrimSpace(label), address: addr}, nil
}

// Label returns the optional label, which may be empty.
func (e ContactEmail) Label() string { return e.label }

// Address returns the validated email address.
func (e ContactEmail) Address() EmailAddress { return e.address }

// ContactPhone is one labelled phone number on a contact. Numbers are kept as free text because phone
// formats vary too widely to validate usefully; only a non-empty value is required.
type ContactPhone struct {
	label  string
	number string
}

// NewContactPhone validates and constructs a labelled phone number. The number must be non-empty; the
// label is optional.
func NewContactPhone(label, number string) (ContactPhone, error) {
	number = strings.TrimSpace(number)
	if number == "" {
		return ContactPhone{}, ErrEmptyPhoneNumber
	}
	return ContactPhone{label: strings.TrimSpace(label), number: number}, nil
}

// Label returns the optional label, which may be empty.
func (p ContactPhone) Label() string { return p.label }

// Number returns the phone number.
func (p ContactPhone) Number() string { return p.number }

// AddressInput carries the parts of a postal address. The seven components are the vCard ADR structured
// value in its own order (PO box, extended address, street, locality, region, postal code, country);
// the label mirrors the ADR TYPE parameter.
type AddressInput struct {
	Label           string
	POBox           string
	ExtendedAddress string
	Street          string
	Locality        string
	Region          string
	PostalCode      string
	Country         string
}

// ContactAddress is one labelled postal address on a contact. Each component is optional on its own;
// only the address as a whole must carry something.
type ContactAddress struct {
	label           string
	poBox           string
	extendedAddress string
	street          string
	locality        string
	region          string
	postalCode      string
	country         string
}

// NewContactAddress validates and constructs a labelled postal address. Every component is trimmed; the
// label is optional. An address whose components are all empty after trimming is rejected with
// ErrEmptyAddress so an empty row is never stored.
func NewContactAddress(in AddressInput) (ContactAddress, error) {
	a := ContactAddress{
		label:           strings.TrimSpace(in.Label),
		poBox:           strings.TrimSpace(in.POBox),
		extendedAddress: strings.TrimSpace(in.ExtendedAddress),
		street:          strings.TrimSpace(in.Street),
		locality:        strings.TrimSpace(in.Locality),
		region:          strings.TrimSpace(in.Region),
		postalCode:      strings.TrimSpace(in.PostalCode),
		country:         strings.TrimSpace(in.Country),
	}
	for _, part := range a.components() {
		if part != "" {
			return a, nil
		}
	}
	return ContactAddress{}, ErrEmptyAddress
}

// components returns the address's structured parts in vCard ADR order, the label excluded.
func (a ContactAddress) components() []string {
	return []string{a.poBox, a.extendedAddress, a.street, a.locality, a.region, a.postalCode, a.country}
}

// Label returns the optional label, which may be empty.
func (a ContactAddress) Label() string { return a.label }

// POBox returns the optional post-office-box component.
func (a ContactAddress) POBox() string { return a.poBox }

// ExtendedAddress returns the optional extended-address component (an apartment or suite).
func (a ContactAddress) ExtendedAddress() string { return a.extendedAddress }

// Street returns the optional street component.
func (a ContactAddress) Street() string { return a.street }

// Locality returns the optional locality (city) component.
func (a ContactAddress) Locality() string { return a.locality }

// Region returns the optional region (state or province) component.
func (a ContactAddress) Region() string { return a.region }

// PostalCode returns the optional postal-code component.
func (a ContactAddress) PostalCode() string { return a.postalCode }

// Country returns the optional country component.
func (a ContactAddress) Country() string { return a.country }

// cloneEmails returns an independent copy of the emails (nil when there are none), so a Contact never
// shares its backing array with a caller.
func cloneEmails(in []ContactEmail) []ContactEmail {
	if len(in) == 0 {
		return nil
	}
	out := make([]ContactEmail, len(in))
	copy(out, in)
	return out
}

// clonePhones returns an independent copy of the phones; nil when there are none.
func clonePhones(in []ContactPhone) []ContactPhone {
	if len(in) == 0 {
		return nil
	}
	out := make([]ContactPhone, len(in))
	copy(out, in)
	return out
}

// cloneAddresses returns an independent copy of the addresses; nil when there are none.
func cloneAddresses(in []ContactAddress) []ContactAddress {
	if len(in) == 0 {
		return nil
	}
	out := make([]ContactAddress, len(in))
	copy(out, in)
	return out
}
