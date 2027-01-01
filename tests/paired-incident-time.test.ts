import { expect, test } from "bun:test";
import { pairedIncidentTime } from "../scripts/lib/paired-incident-time.mjs";
import { INCIDENT_ATTACK_S } from "../src/incident-attack";

test("paired incident runs share a future clock despite different boot frame fractions", () => {
	const away = 4 * INCIDENT_ATTACK_S;
	const first = pairedIncidentTime(450.191, away);
	const second = pairedIncidentTime(450.2229, away);
	expect(first).toBe(second);
	expect(first - away).toBeGreaterThan(450.2229);
	expect(pairedIncidentTime(first, away)).toBe(first + away);
});
