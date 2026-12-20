package storage

// contactNamePartsSchemaVersion is the schema version schemaV62 brings the database to. The step records
// it itself (see selfVersionedStep), so it is named once here and checked against the step's slot in the
// migrations list by a test.
const contactNamePartsSchemaVersion = 62

// schemaV62 stores the parts of a contact's name and address the model did not hold before: the middle
// name, the honorific prefix and suffix, then each address's PO box and extended address (an apartment
// or suite). Existing rows default to empty, which is what every contact saved before the step held.
var schemaV62 = selfVersionedStep(contactNamePartsSchemaVersion, `
ALTER TABLE contact ADD COLUMN middle_name TEXT NOT NULL DEFAULT '';
ALTER TABLE contact ADD COLUMN name_prefix TEXT NOT NULL DEFAULT '';
ALTER TABLE contact ADD COLUMN name_suffix TEXT NOT NULL DEFAULT '';
ALTER TABLE contact_address ADD COLUMN po_box TEXT NOT NULL DEFAULT '';
ALTER TABLE contact_address ADD COLUMN extended_address TEXT NOT NULL DEFAULT '';
`)
