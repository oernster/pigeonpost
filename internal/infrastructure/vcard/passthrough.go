package vcard

import (
	"strings"

	govcard "github.com/emersion/go-vcard"
)

// The passthrough is held as the card's own property lines rather than as go-vcard fields. go-vcard
// unescapes a value on decode, turning both a list separator (",") and an escaped literal comma ("\,")
// into a plain comma, so a value it has decoded can no longer say whether CATEGORIES:Friends,Climbing
// named two categories or one. Keeping the line as written keeps that, along with every parameter and
// group, exactly as the source wrote them.

// modelledFields are the properties the contact model reads and writes itself. They never enter the
// passthrough and a passthrough line naming one is never written, so an edit made in PigeonPost cannot be
// contradicted by a stale copy of the same property written back beside it. BEGIN and END frame a card
// and are never a property of one.
var modelledFields = map[string]bool{
	"BEGIN":                    true,
	"END":                      true,
	govcard.FieldVersion:       true,
	govcard.FieldUID:           true,
	govcard.FieldFormattedName: true,
	govcard.FieldName:          true,
	govcard.FieldOrganization:  true,
	govcard.FieldTitle:         true,
	govcard.FieldNote:          true,
	govcard.FieldBirthday:      true,
	govcard.FieldEmail:         true,
	govcard.FieldTelephone:     true,
	govcard.FieldAddress:       true,
}

// droppedFields are the properties neither modelled nor kept. PHOTO, LOGO and SOUND are usually inline
// base64 media, large enough to dwarf the rest of the address book. The app has nowhere to show them, so
// they are deliberately not stored. PRODID and REV describe the program that wrote the card and when, which stop being true the moment
// PigeonPost writes it instead.
var droppedFields = map[string]bool{
	govcard.FieldPhoto:     true,
	govcard.FieldLogo:      true,
	govcard.FieldSound:     true,
	govcard.FieldProductID: true,
	govcard.FieldRevision:  true,
}

const (
	// lineBreak separates the lines of a stored passthrough; foldMarks are the characters that open a
	// folded continuation line (RFC 6350 section 3.2).
	lineBreak = "\n"
	foldMarks = " \t"
	// cardEnd closes a card in the encoder's output; the passthrough is written just before it.
	cardEnd = "END:VCARD"
	// lineEnd is the line ending the encoder writes and the passthrough lines are written with.
	lineEnd = "\r\n"
	// groupMark separates a property's optional group from its name (item1.URL).
	groupMark = "."
	// nameEnds are the characters that end a property's name: a parameter or the value follows.
	nameEnds = ";:"
	// vcardWord is the value BEGIN and END carry around a card.
	vcardWord = "VCARD"
)

// unfoldLines splits vCard text into logical lines, joining each folded continuation to the line before
// it and dropping blank lines.
func unfoldLines(text string) []string {
	var lines []string
	for _, raw := range strings.Split(text, lineBreak) {
		line := strings.TrimSuffix(raw, "\r")
		if line != "" && strings.ContainsAny(line[:1], foldMarks) && len(lines) > 0 {
			lines[len(lines)-1] += line[1:]
			continue
		}
		if strings.TrimSpace(line) != "" {
			lines = append(lines, line)
		}
	}
	return lines
}

// propertyName returns a line's property name in upper case, without its group; empty for a line with no
// value separator, which is not a property at all.
func propertyName(line string) string {
	end := strings.IndexAny(line, nameEnds)
	if end < 0 || !strings.Contains(line, ":") {
		return ""
	}
	name := line[:end]
	if dot := strings.LastIndex(name, groupMark); dot >= 0 {
		name = name[dot+1:]
	}
	return strings.ToUpper(strings.TrimSpace(name))
}

// isCardFrame reports whether a line is the BEGIN or END (named by word) of a vCard.
func isCardFrame(line, word string) bool {
	name, value, ok := strings.Cut(line, ":")
	return ok && strings.EqualFold(strings.TrimSpace(name), word) && strings.EqualFold(strings.TrimSpace(value), vcardWord)
}

// keptLine reports whether a property line belongs in a passthrough.
func keptLine(line string) bool {
	name := propertyName(line)
	return name != "" && !modelledFields[name] && !droppedFields[name]
}

// cardPassthroughs returns, for each top-level card in the text in file order, the property lines the
// model neither holds nor drops, joined into one stored passthrough (empty when there are none). A card
// nested inside another is not a card of the file and its lines belong to neither.
func cardPassthroughs(text string) []string {
	var out []string
	var kept []string
	depth := 0
	for _, line := range unfoldLines(text) {
		switch {
		case isCardFrame(line, "BEGIN"):
			depth++
			if depth == 1 {
				kept = nil
			}
		case isCardFrame(line, "END"):
			if depth == 1 {
				out = append(out, strings.Join(kept, lineBreak))
			}
			if depth > 0 {
				depth--
			}
		case depth == 1 && keptLine(line):
			kept = append(kept, line)
		}
	}
	return out
}

// withPassthrough writes a contact's passthrough lines into its encoded card, just before the card's END.
// A line naming a modelled or dropped property is left out, so what the model holds is the only statement
// of it; a card the encoder wrote without an END is returned as it was.
func withPassthrough(encoded []byte, passthrough string) []byte {
	var lines []string
	for _, line := range strings.Split(passthrough, lineBreak) {
		if keptLine(line) {
			lines = append(lines, line+lineEnd)
		}
	}
	text := string(encoded)
	end := strings.LastIndex(text, cardEnd)
	if len(lines) == 0 || end < 0 {
		return encoded
	}
	return []byte(text[:end] + strings.Join(lines, "") + text[end:])
}
