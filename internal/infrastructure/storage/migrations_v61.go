package storage

// contactPassthroughSchemaVersion is the schema version schemaV61 brings the database to. The step records
// it itself (see selfVersionedStep), so it is named once here and checked against the step's slot in the
// migrations list by a test.
const contactPassthroughSchemaVersion = 61

// schemaV61 stores each contact's passthrough: what an imported card carried that the model does not hold
// (a nickname, a website, categories), as the vCard codec serialised it, so an export writes it back.
// Existing rows default to empty, which is what every contact imported before the step kept.
var schemaV61 = selfVersionedStep(contactPassthroughSchemaVersion, `
ALTER TABLE contact ADD COLUMN vcard_passthrough TEXT NOT NULL DEFAULT '';
`)
