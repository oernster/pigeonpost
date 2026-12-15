package main

import "testing"

// TestIsOpenableURL pins the scheme allowlist OpenExternal applies: the three schemes open whatever
// their case, everything else (a handler a message could otherwise drive) does not.
func TestIsOpenableURL(t *testing.T) {
	t.Parallel()
	cases := []struct {
		url  string
		want bool
	}{
		{"https://example.com/a?b=c", true},
		{"http://example.com", true},
		{"mailto:someone@example.com", true},
		{"HTTPS://example.com", true},
		{"Http://example.com", true},
		{"MAILTO:someone@example.com", true},
		{"javascript:alert(1)", false},
		{"JAVASCRIPT:alert(1)", false},
		{"file:///C:/Windows/System32/calc.exe", false},
		{"data:text/html,hi", false},
		{"cid:part1", false},
		{"tel:+441234567890", false},
		{"ms-settings:", false},
		{"https:/missing-slash", false},
		{"", false},
	}
	for _, c := range cases {
		if got := isOpenableURL(c.url); got != c.want {
			t.Errorf("isOpenableURL(%q) = %v, want %v", c.url, got, c.want)
		}
	}
}
