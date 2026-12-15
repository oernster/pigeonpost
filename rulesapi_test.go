package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"testing"

	"github.com/oernster/pigeonpost/internal/application"
	"github.com/oernster/pigeonpost/internal/domain"
)

// TestPartlyRefusedBackfillCarriesItsCounts pins the reason Refused exists: an error beside a value
// rejects the binding's promise and loses the value, so a run that did some work answers no error and
// carries both what landed and what was refused.
func TestPartlyRefusedBackfillCarriesItsCounts(t *testing.T) {
	t.Parallel()
	counts := application.RuleBackfillCounts{Scanned: 10, Move: 4}
	dto, err := backfillRunResult(counts, errors.New("move 2 messages: server refused"))
	if err != nil {
		t.Fatalf("a partly refused run must not reject; got %v", err)
	}
	if dto.Move != 4 || dto.Scanned != 10 {
		t.Fatalf("counts lost: %+v", dto)
	}
	if dto.Refused != "move 2 messages: server refused" {
		t.Fatalf("refusal not carried: %q", dto.Refused)
	}
}

// TestRefusedBackfillThatChangedNothingStillRejects keeps a run refused outright reading as a failure.
func TestRefusedBackfillThatChangedNothingStillRejects(t *testing.T) {
	t.Parallel()
	dto, err := backfillRunResult(application.RuleBackfillCounts{Scanned: 10}, errors.New("rule not found"))
	if err == nil || err.Error() != "rule not found" {
		t.Fatalf("expected the error to travel, got %v", err)
	}
	if dto.Refused != "" {
		t.Fatalf("a rejected run carries no Refused, got %q", dto.Refused)
	}
}

// TestCleanBackfillReportsNoRefusal covers the run that fully landed and the summary reaching Refused.
func TestCleanBackfillReportsNoRefusal(t *testing.T) {
	t.Parallel()
	dto, err := backfillRunResult(application.RuleBackfillCounts{Scanned: 3, MarkRead: 3}, nil)
	if err != nil || dto.Refused != "" || dto.MarkRead != 3 {
		t.Fatalf("clean run reported wrongly: %+v, %v", dto, err)
	}
	parts := make([]error, maxReportedBackfillFailures+2)
	for i := range parts {
		parts[i] = fmt.Errorf("failure %d", i)
	}
	dto, _ = backfillRunResult(application.RuleBackfillCounts{Flag: 1}, errors.Join(parts...))
	if !strings.HasSuffix(dto.Refused, "and 2 more like this") {
		t.Fatalf("refusal not summarised: %q", dto.Refused)
	}
}

// wireTestRule assembles a rule for the wire tests.
func wireTestRule(t *testing.T, accountIDs []string) domain.Rule {
	t.Helper()
	cond, err := domain.NewRuleCondition(domain.RuleFieldAll, domain.RuleOpContains, "x")
	if err != nil {
		t.Fatalf("condition: %v", err)
	}
	action, err := domain.NewRuleAction(domain.RuleMarkRead, "")
	if err != nil {
		t.Fatalf("action: %v", err)
	}
	rule, err := domain.NewRule(domain.RuleSpec{
		ID: "r1", Name: "Rule", Enabled: true, AccountIDs: accountIDs,
		Conditions: []domain.RuleCondition{cond}, Actions: []domain.RuleAction{action},
	})
	if err != nil {
		t.Fatalf("rule: %v", err)
	}
	return rule
}

// TestRuleDTOSendsArraysNotNull guards the defect that made the rules dialog blank the whole window: a
// nil Go slice encodes as JSON null while the front end's type says string[], so reading the length
// off null threw during render. React has no error boundary above the app, so one unscoped rule took
// PigeonPost down entirely rather than breaking one dialog. Every list on this DTO must therefore
// reach the wire as an array, empty or not; the check is on the encoded bytes because that is
// what the front end actually receives.
func TestRuleDTOSendsArraysNotNull(t *testing.T) {
	encoded, err := json.Marshal(ruleToDTO(wireTestRule(t, nil)))
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	body := string(encoded)
	for _, field := range []string{"accountIds", "conditions", "actions"} {
		if strings.Contains(body, `"`+field+`":null`) {
			t.Errorf("%s reached the wire as null, which the front end reads as a crash: %s", field, body)
		}
	}
	if !strings.Contains(body, `"accountIds":[]`) {
		t.Errorf("an unscoped rule must send an empty array: %s", body)
	}
}

// TestRuleDTOKeepsTheScope pins that a scoped rule still sends the accounts it names.
func TestRuleDTOKeepsTheScope(t *testing.T) {
	dto := ruleToDTO(wireTestRule(t, []string{"a1", "a2"}))
	if len(dto.AccountIDs) != 2 || dto.AccountIDs[0] != "a1" || dto.AccountIDs[1] != "a2" {
		t.Errorf("scope lost on the way to the wire: %v", dto.AccountIDs)
	}
}

// TestRuleBackfillProgressWireShape pins the progress event's JSON, because that DTO is the one on the
// rules surface that Wails does not generate a TypeScript type for: it travels on an event rather than
// as a bound method's return, so nothing type-checks the front end's hand-written interface against it.
// The wire is therefore stated twice; this is what compares the two statements.
func TestRuleBackfillProgressWireShape(t *testing.T) {
	encoded, err := json.Marshal(RuleBackfillProgressDTO{Phase: "scanning", Done: 3, Total: 7})
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	const want = `{"phase":"scanning","done":3,"total":7}`
	if string(encoded) != want {
		t.Errorf("progress wire shape changed:\n got %s\nwant %s", encoded, want)
	}
}

// TestBackfillErrorIsBoundedForTheInterface guards a defect that was reported as "a wall of horrible
// errors": a cancelled backfill produced one failure per message and errors.Join handed all of them to
// a banner meant for a sentence. The cause is fixed (the work no longer runs on a cancellable context),
// but a bad server can still fail every batch, so the interface is protected rather than trusted.
func TestBackfillErrorIsBoundedForTheInterface(t *testing.T) {
	const failures = 200
	parts := make([]error, 0, failures)
	for i := 0; i < failures; i++ {
		parts = append(parts, fmt.Errorf("remove moved message %d from cache", i))
	}

	summarised := summariseBackfillError(errors.Join(parts...))
	lines := strings.Split(summarised.Error(), "\n")
	if len(lines) != maxReportedBackfillFailures+1 {
		t.Fatalf("expected %d lines, got %d", maxReportedBackfillFailures+1, len(lines))
	}
	// The count is the point: four failures and four hundred read very differently to whoever sees it.
	if want := "and 197 more like this"; lines[len(lines)-1] != want {
		t.Errorf("wrong tail: %q, want %q", lines[len(lines)-1], want)
	}
	if lines[0] != "remove moved message 0 from cache" {
		t.Errorf("first failure not shown: %q", lines[0])
	}
}

// TestBackfillErrorPassesASmallOneThrough keeps the summariser from rewriting an error that was already
// readable, since a rewrite would lose the wrapping errors.Is depends on.
func TestBackfillErrorPassesASmallOneThrough(t *testing.T) {
	one := errors.New("one thing went wrong")
	if got := summariseBackfillError(one); got != one {
		t.Errorf("a single error was rewritten: %v", got)
	}
	if summariseBackfillError(nil) != nil {
		t.Error("nil became an error")
	}
}
