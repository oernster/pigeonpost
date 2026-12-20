// Package vcard converts contacts to and from vCard (RFC 6350), the address-book format Thunderbird and
// single-contact Outlook import and export. It implements the application ContactCodec port and depends
// only on the domain and the go-vcard library.
package vcard

import (
	"bytes"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"io"
	"strings"

	govcard "github.com/emersion/go-vcard"

	"github.com/oernster/pigeonpost/internal/domain"
)

// generatedIDBytes is the length of a random id assigned to a card that carries no UID.
const generatedIDBytes = 16

// Codec is the vCard implementation of the application ContactCodec port.
type Codec struct{}

// New constructs a vCard codec.
func New() Codec { return Codec{} }

// DecodeImport parses one or more vCards into contacts. A card's UID becomes the contact id so a
// re-import updates the same record; a card without a UID is given a generated id (also used as its
// UID) so a later export still round-trips. vCard 2.1 input (bare parameters, quoted-printable values)
// is normalised first. A card that cannot form a contact (neither FN nor N) is skipped and counted
// rather than aborting the file; a file go-vcard cannot parse is still an error.
//
// Each contact also keeps the card's properties the model does not hold, read from the card's own lines
// (see passthrough.go). Those are matched to the decoded cards by position; should the two readings of
// the file ever count a different number of cards, no contact keeps any, since attaching one person's
// detail to another is worse than keeping none.
func (Codec) DecodeImport(data []byte) ([]domain.Contact, int, error) {
	normalised := normaliseLegacy(data)
	dec := govcard.NewDecoder(bytes.NewReader(normalised))
	var cards []govcard.Card
	for {
		card, err := dec.Decode()
		if err == io.EOF {
			break
		}
		if err != nil {
			return nil, 0, fmt.Errorf("vcard: decode: %w", err)
		}
		cards = append(cards, card)
	}
	passthroughs := cardPassthroughs(string(normalised))
	if len(passthroughs) != len(cards) {
		passthroughs = make([]string, len(cards))
	}
	var contacts []domain.Contact
	skipped := 0
	for i, card := range cards {
		contact, err := cardToContact(card, passthroughs[i])
		if err != nil {
			skipped++
			continue
		}
		contacts = append(contacts, contact)
	}
	return contacts, skipped, nil
}

// cardToContact rebuilds a validated domain contact from a parsed card and the passthrough its lines
// carried.
func cardToContact(card govcard.Card, passthrough string) (domain.Contact, error) {
	uid := strings.TrimSpace(card.Value(govcard.FieldUID))
	id := uid
	if id == "" {
		id = generatedID()
		uid = id
	}
	name := card.Name()
	if name == nil {
		name = &govcard.Name{}
	}
	fn := strings.TrimSpace(card.PreferredValue(govcard.FieldFormattedName))
	if fn == "" {
		fn = domain.PersonName(name.GivenName, name.AdditionalName, name.FamilyName)
	}
	return domain.NewContact(domain.ContactInput{
		ID:            id,
		UID:           uid,
		FormattedName: fn,
		GivenName:     name.GivenName,
		MiddleName:    name.AdditionalName,
		FamilyName:    name.FamilyName,
		NamePrefix:    name.HonorificPrefix,
		NameSuffix:    name.HonorificSuffix,
		Organization:  card.Value(govcard.FieldOrganization),
		Title:         card.Value(govcard.FieldTitle),
		Note:          card.Value(govcard.FieldNote),
		Birthday:      strings.TrimSpace(card.Value(govcard.FieldBirthday)),
		Emails:        cardEmails(card),
		Phones:        cardPhones(card),
		Addresses:     cardAddresses(card),
		Passthrough:   passthrough,
	})
}

// cardEmails reads the card's EMAIL fields, skipping any that will not parse rather than failing the
// whole import.
func cardEmails(card govcard.Card) []domain.ContactEmail {
	var emails []domain.ContactEmail
	for _, f := range card[govcard.FieldEmail] {
		email, err := domain.NewContactEmail(firstType(f.Params), strings.TrimSpace(f.Value))
		if err != nil {
			continue
		}
		emails = append(emails, email)
	}
	return emails
}

// cardPhones reads the card's TEL fields, skipping any that will not parse.
func cardPhones(card govcard.Card) []domain.ContactPhone {
	var phones []domain.ContactPhone
	for _, f := range card[govcard.FieldTelephone] {
		phone, err := domain.NewContactPhone(firstType(f.Params), strings.TrimSpace(f.Value))
		if err != nil {
			continue
		}
		phones = append(phones, phone)
	}
	return phones
}

// cardAddresses reads the card's ADR fields, skipping any whose components are all empty (which would
// not form a valid address) rather than failing the whole import.
func cardAddresses(card govcard.Card) []domain.ContactAddress {
	var addresses []domain.ContactAddress
	for _, a := range card.Addresses() {
		address, err := domain.NewContactAddress(domain.AddressInput{
			Label: firstType(a.Params), POBox: a.PostOfficeBox, ExtendedAddress: a.ExtendedAddress,
			Street: a.StreetAddress, Locality: a.Locality, Region: a.Region, PostalCode: a.PostalCode,
			Country: a.Country,
		})
		if err != nil {
			continue
		}
		addresses = append(addresses, address)
	}
	return addresses
}

// nonLabelTypes are TYPE values that describe a field's preference or transport rather than naming it,
// so they never become its label: vCard 2.1 writes EMAIL;PREF;INTERNET and TEL;WORK;VOICE; there the
// label a user would recognise is WORK (or there is none).
var nonLabelTypes = map[string]bool{"pref": true, "internet": true, "voice": true}

// firstType returns the first TYPE parameter that names the field (the label); it is empty when
// there is none.
func firstType(p govcard.Params) string {
	for _, t := range p[govcard.ParamType] {
		if !nonLabelTypes[strings.ToLower(t)] {
			return t
		}
	}
	return ""
}

// Encode writes every contact as a vCard 4.0 record. A contact with no UID uses its id as the UID so
// the export round-trips; each card carries its contact's passthrough lines back out.
func (Codec) Encode(contacts []domain.Contact) ([]byte, error) {
	var out bytes.Buffer
	for _, c := range contacts {
		var one bytes.Buffer
		if err := govcard.NewEncoder(&one).Encode(contactToCard(c)); err != nil {
			return nil, fmt.Errorf("vcard: encode %q: %w", c.ID(), err)
		}
		out.Write(withPassthrough(one.Bytes(), c.Passthrough()))
	}
	return out.Bytes(), nil
}

// contactToCard builds a vCard 4.0 card from a contact.
func contactToCard(c domain.Contact) govcard.Card {
	card := govcard.Card{}
	uid := c.UID()
	if uid == "" {
		uid = c.ID()
	}
	card.SetValue(govcard.FieldUID, uid)
	card.SetValue(govcard.FieldFormattedName, c.FormattedName())
	card.AddName(&govcard.Name{
		FamilyName: c.FamilyName(), GivenName: c.GivenName(), AdditionalName: c.MiddleName(),
		HonorificPrefix: c.NamePrefix(), HonorificSuffix: c.NameSuffix(),
	})
	setIfPresent(card, govcard.FieldOrganization, c.Organization())
	setIfPresent(card, govcard.FieldTitle, c.Title())
	setIfPresent(card, govcard.FieldNote, c.Note())
	setIfPresent(card, govcard.FieldBirthday, c.Birthday())
	for _, e := range c.Emails() {
		card.Add(govcard.FieldEmail, &govcard.Field{Value: e.Address().Address(), Params: typeParam(e.Label())})
	}
	for _, p := range c.Phones() {
		card.Add(govcard.FieldTelephone, &govcard.Field{Value: p.Number(), Params: typeParam(p.Label())})
	}
	for _, a := range c.Addresses() {
		card.AddAddress(&govcard.Address{
			Field:         &govcard.Field{Params: typeParam(a.Label())},
			PostOfficeBox: a.POBox(), ExtendedAddress: a.ExtendedAddress(), StreetAddress: a.Street(),
			Locality: a.Locality(), Region: a.Region(), PostalCode: a.PostalCode(), Country: a.Country(),
		})
	}
	govcard.ToV4(card)
	return card
}

// setIfPresent sets a single-valued field only when the value is non-empty, so absent fields are
// omitted rather than written blank.
func setIfPresent(card govcard.Card, field, value string) {
	if value != "" {
		card.SetValue(field, value)
	}
}

// typeParam builds a TYPE parameter for a label; it is nil when the label is empty.
func typeParam(label string) govcard.Params {
	if label == "" {
		return nil
	}
	return govcard.Params{govcard.ParamType: []string{label}}
}

// generatedID returns a random hex id for a card that carries no UID.
func generatedID() string {
	var b [generatedIDBytes]byte
	if _, err := rand.Read(b[:]); err != nil {
		return "contact"
	}
	return hex.EncodeToString(b[:])
}
