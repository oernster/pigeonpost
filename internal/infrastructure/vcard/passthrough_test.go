package vcard

import (
	"strings"
	"testing"

	"github.com/oernster/pigeonpost/internal/domain"
)

// thunderbirdCard is the shape of a Thunderbird vCard 4.0 export carrying the properties the model does
// not hold: a nickname, a grouped website, categories and an inline photo.
func thunderbirdCard() []byte {
	return card(
		"BEGIN:VCARD", "VERSION:4.0",
		"PRODID:-//Example Exporter//EN",
		"UID:tb-1",
		"FN:Jo Bloggs",
		"N:Bloggs;Jo;;;",
		"NICKNAME:JB",
		"item1.URL:https://example.com/jo",
		"CATEGORIES:Friends,Climbing",
		"PHOTO:data:image/jpeg;base64,AAAA",
		"X-CUSTOM;TYPE=work:kept as written",
		"REV:20260101T000000Z",
		"EMAIL;TYPE=home:jo@example.com",
		"END:VCARD",
	)
}

// A Thunderbird to PigeonPost to Thunderbird round trip keeps the nickname, the website (with its group),
// the categories and a vendor property; the photo and the exporter's own stamps are left out.
func TestPassthroughSurvivesARoundTrip(t *testing.T) {
	c := decodeOne(t, thunderbirdCard())[0]
	if c.Passthrough() == "" {
		t.Fatal("decoded contact carries no passthrough")
	}
	out, err := New().Encode([]domain.Contact{c})
	if err != nil {
		t.Fatalf("Encode: %v", err)
	}
	text := string(out)
	for _, want := range []string{"NICKNAME:JB", "item1.URL:https://example.com/jo", "CATEGORIES:Friends,Climbing",
		"X-CUSTOM;TYPE=work:kept as written", "EMAIL;TYPE=home:jo@example.com"} {
		if !strings.Contains(text, want) {
			t.Errorf("export lost %q:\n%s", want, text)
		}
	}
	for _, unwanted := range []string{"PHOTO", "PRODID", "REV:"} {
		if strings.Contains(text, unwanted) {
			t.Errorf("export carries %s, which is not kept:\n%s", unwanted, text)
		}
	}
	if strings.Count(text, "FN:") != 1 || strings.Count(text, "EMAIL") != 1 {
		t.Errorf("a modelled property was written twice:\n%s", text)
	}
}

// A card with nothing beyond the model keeps no passthrough.
func TestPassthroughIsEmptyForAModelledCard(t *testing.T) {
	c := decodeOne(t, card("BEGIN:VCARD", "VERSION:4.0", "UID:u", "FN:Jo", "PHOTO:x", "END:VCARD"))[0]
	if c.Passthrough() != "" {
		t.Fatalf("passthrough = %q, want empty", c.Passthrough())
	}
}

// A vCard 2.1 property survives in its modernised form, decoded once rather than carrying an encoding
// parameter that no longer describes its value.
func TestPassthroughKeepsALegacyPropertyDecoded(t *testing.T) {
	c := decodeOne(t, card(
		"BEGIN:VCARD", "VERSION:2.1", "FN:Jo",
		"X-NOTES;ENCODING=QUOTED-PRINTABLE:caf=C3=A9",
		"END:VCARD",
	))[0]
	out, err := New().Encode([]domain.Contact{c})
	if err != nil {
		t.Fatalf("Encode: %v", err)
	}
	if text := string(out); !strings.Contains(text, "X-NOTES:café") || strings.Contains(text, "QUOTED-PRINTABLE") {
		t.Fatalf("legacy property not kept decoded:\n%s", text)
	}
}

// A passthrough that will not parse is left out of the export rather than failing it; one that names a
// modelled or dropped property cannot restate what the model holds.
func TestWithPassthroughIgnoresWhatItMustNotWrite(t *testing.T) {
	broken, err := domain.NewContact(domain.ContactInput{ID: "b", FormattedName: "Jo", Passthrough: "{not json"})
	if err != nil {
		t.Fatalf("contact: %v", err)
	}
	restating, err := domain.NewContact(domain.ContactInput{ID: "r", FormattedName: "Jo",
		Passthrough: "FN:Impostor\nitem2.PHOTO:x\nEND:VCARD\n\nnot a property\nNICKNAME:JB"})
	if err != nil {
		t.Fatalf("contact: %v", err)
	}
	out, err := New().Encode([]domain.Contact{broken, restating})
	if err != nil {
		t.Fatalf("Encode: %v", err)
	}
	text := string(out)
	if strings.Contains(text, "Impostor") || strings.Contains(text, "PHOTO") || strings.Contains(text, "not a property") ||
		!strings.Contains(text, "NICKNAME:JB") || strings.Count(text, "END:VCARD") != 2 {
		t.Fatalf("passthrough wrote what it must not or lost what it should keep:\n%s", text)
	}
}

// Folded lines are kept whole and a card nested inside another lends none of its lines to the outer one.
func TestCardPassthroughsUnfoldsAndSkipsNestedCards(t *testing.T) {
	text := "BEGIN:VCARD\r\nVERSION:4.0\r\nNOTE:x\r\nX-LONG:first\r\n  half\r\n" +
		"BEGIN:VCARD\r\nNICKNAME:inner\r\nEND:VCARD\r\nNICKNAME:outer\r\nEND:VCARD\r\n" +
		"BEGIN:VCARD\r\nFN:Second\r\nEND:VCARD\r\n"
	got := cardPassthroughs(text)
	if len(got) != 2 || got[0] != "X-LONG:first half\nNICKNAME:outer" || got[1] != "" {
		t.Fatalf("cardPassthroughs = %q", got)
	}
}
