# Incident memory checkpoint — node #1439

The optional memory on a missing-shipment incident records observations with source, observation time, knower and subject. Its incident identity includes galaxy, carrier, replacement generation and voyage. Contacts reference those observations; onward passage and exclusivity promises and buyer receipts occupy separate collections from the pilot's local copies. Removing a copy preserves independent witness knowledge.

The existing world serializer and commander envelope carry this field without a schema change. Legacy absence remains absent. The existing death reconciliation retains world knowledge and obligations while restoring physical item custody. Durable transfer tests use SaveStore's existing checkpoint commit, retry and txSeq refusal. The transfer function records the receipt; it does not set prices or change the wallet. Future deal handlers must adopt it through the same commit interface.

Default: Reuse the existing sparse singleton incident per galaxy, because it already retains the active case or latest closed case without an event log.
Default: Bound each memory collection to 16 entries and names to 128 characters, because the existing incident observation bound is 16 and rejecting overflow preserves referenced facts and unresolved obligations.
Default: Keep observations, contacts, receipts and promises until their incident is replaced, because deleting referenced facts would lose independent knowledge or unresolved obligations.
Default: Passage destinations are descriptive strings, because this checkpoint stores an existing obligation without adding travel simulation or a destination matching rule.
Default: Show remembered observations and passage status in existing Requests handoff reports, because this reuses the cockpit's established presentation.

Validation refuses unknown fields, missing references, invalid or future times, duplicate facts or receipts, conflicting pending promises, an exclusive sale with another receipt or retained local copy, and changes that erase facts, contacts or receipts or reopen a settled promise. Existing item-custody validation remains in force. No migration or global truth projection is added. Guided and free starts are unchanged. This is persistence infrastructure rather than a major new playable mechanic under the changelog definition.

Verification uses the reproducible seed 47, system 2 voyage in `tests/helpers/shipment-incident.ts`, plus a legacy commander without memory. `tests/incident-memory.test.ts` exercises the real envelope, visible handoff report, galaxy switch, death, failed write and retry, duplicate transfer refusal, shared and exclusive transfers, malformed saves, bounds and uncertain-write checkpoint-model trace. The save-restore model summary now compares memory as well as physical items.

The existing `save` browser contract is extended through its normal launcher. It binds a generated voyage on the probe's own seed, writes partial recovery, witness knowledge and a pending onward-passage promise into IndexedDB, reloads the game, and compares the complete incident and Requests report projection. The pre-feature commander is the contrasting control. This is functional evidence; visual judgement remains with the principal.
