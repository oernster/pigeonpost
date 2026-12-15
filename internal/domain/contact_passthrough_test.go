package domain

import "testing"

// A contact keeps the passthrough it was built with; WithPassthrough replaces it on a copy only.
func TestContactCarriesItsPassthrough(t *testing.T) {
	c := mergeContact(t, ContactInput{ID: "c1", FormattedName: "Jo", Passthrough: "kept"})
	if c.Passthrough() != "kept" {
		t.Fatalf("Passthrough() = %q, want kept", c.Passthrough())
	}
	edited := c.WithPassthrough("replaced")
	if edited.Passthrough() != "replaced" || c.Passthrough() != "kept" {
		t.Fatalf("WithPassthrough changed the original or missed the copy: %q, %q",
			c.Passthrough(), edited.Passthrough())
	}
}

// A merge keeps the stored passthrough and takes the incoming one only where the stored has none, the
// same rule as every other scalar value.
func TestMergedWithPassthroughReceiverWins(t *testing.T) {
	stored := mergeContact(t, ContactInput{ID: "s", FormattedName: "Jo", Passthrough: "stored"})
	bare := mergeContact(t, ContactInput{ID: "b", FormattedName: "Jo"})
	incoming := mergeContact(t, ContactInput{ID: "i", FormattedName: "Jo", Passthrough: "incoming"})
	if got := stored.MergedWith(incoming).Passthrough(); got != "stored" {
		t.Errorf("stored passthrough overwritten: %q", got)
	}
	if got := bare.MergedWith(incoming).Passthrough(); got != "incoming" {
		t.Errorf("empty passthrough not filled: %q", got)
	}
}
