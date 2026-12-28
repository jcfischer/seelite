import { lostAtS, stoppedAtS } from "./incident-attack";
import {
	findShipment,
	memoryIncidentId,
	withShipment,
} from "./missing-shipment-rows";
import type { MissingShipmentRow } from "./missing-shipment-state";
import { bindsAt, exclusiveUntilS } from "./recording-promise";
import type { WorldState } from "./world-state";

export const INCIDENT_MEMORY_LIMIT = 16;
export interface IncidentFact {
	id: string;
	source: string;
	atS: number;
	knower: string;
	subject: string;
}
export const recordingFact = (row: MissingShipmentRow): IncidentFact => ({
	id: "recording",
	source: "Flight recorder",
	subject: row.cause === "accident" ? "collision" : "incoming fire",
	atS: lostAtS(row),
	knower: "Pilot",
});
export interface IncidentPromise {
	id: string;
	kind: "passage" | "exclusive";
	subject: string;
	beneficiary: string;
	destination: string;
	atS: number;
	untilS?: number;
	status: "pending" | "settled" | "broken";
	breach?: PromiseBreach;
}
/** The transfer that broke an exclusive promise, and how word of it reached
 *  the buyer who was promised: `via` is the station it was carried through. */
export interface PromiseBreach {
	buyer: string;
	atS: number;
	via?: { system: number; stationId: string; atS: number };
	heardAtS?: number;
}
export interface IncidentMemory {
	incidentId: string;
	facts: IncidentFact[];
	recordingCr?: number;
	copies: string[];
	contacts: { name: string; fact: string; atS: number }[];
	promises: IncidentPromise[];
	receipts: {
		fact: string;
		buyer: string;
		atS: number;
		paidCr: number;
		exclusive: boolean;
	}[];
}
const fail = (): never => {
	throw new Error("incident memory: inconsistent record");
};
function object(raw: unknown, keys: string[]): Record<string, any> {
	if (
		!raw ||
		typeof raw !== "object" ||
		Array.isArray(raw) ||
		Object.keys(raw).some((k) => !keys.includes(k))
	)
		return fail();
	return raw as Record<string, any>;
}
const named = (v: unknown): v is string =>
	typeof v === "string" && v.trim().length > 0 && v.length <= 128;
function rows(raw: unknown): any[] {
	if (!Array.isArray(raw) || raw.length > INCIDENT_MEMORY_LIMIT) return fail();
	return raw;
}
function unique(values: unknown[]) {
	if (new Set(values).size !== values.length) fail();
}
/** Whether a promise in force at `at` keeps `fact` from `buyer`. */
export const blocksBuyer = (
	promises: IncidentPromise[],
	fact: string,
	buyer: string,
	at: number,
) =>
	promises.some(
		(p) => p.subject === fact && p.beneficiary !== buyer && bindsAt(p, at),
	);
const kept = <T>(previous: T[], next: T[]) =>
	previous.every((p) =>
		next.some((n) => JSON.stringify(n) === JSON.stringify(p)),
	);
const keptBreach = (p: IncidentPromise, n: IncidentPromise) =>
	p.status === "pending" ||
	(p.breach
		? kept(Object.entries(p.breach), Object.entries(n.breach ?? {}))
		: !n.breach);
const keptPromises = (previous: IncidentPromise[], next: IncidentPromise[]) =>
	previous.every((p) =>
		next.some(
			(n) =>
				n.id === p.id &&
				n.kind === p.kind &&
				n.subject === p.subject &&
				n.beneficiary === p.beneficiary &&
				n.destination === p.destination &&
				n.atS === p.atS &&
				n.untilS === p.untilS &&
				(p.status === "pending" || n.status === p.status) &&
				keptBreach(p, n),
		),
	);
function checkBreach(
	p: IncidentPromise,
	receipts: IncidentMemory["receipts"],
	time: (v: unknown) => v is number,
) {
	const b = object(p.breach, ["buyer", "atS", "via", "heardAtS"]);
	if (
		p.kind !== "exclusive" ||
		b.buyer === p.beneficiary ||
		b.atS < p.atS ||
		b.atS >= exclusiveUntilS(p) ||
		!receipts.some(
			(r) => r.fact === p.subject && r.buyer === b.buyer && r.atS === b.atS,
		)
	)
		fail();
	if (b.via === undefined) {
		if (b.heardAtS !== undefined) fail();
		return;
	}
	const via = object(b.via, ["system", "stationId", "atS"]);
	if (
		!Number.isInteger(via.system) ||
		via.system < 0 ||
		via.system > 255 ||
		!named(via.stationId) ||
		!time(via.atS) ||
		via.atS < b.atS ||
		(b.heardAtS !== undefined && (!time(b.heardAtS) || b.heardAtS < via.atS))
	)
		fail();
}
export function parseIncidentMemory(
	raw: unknown,
	row: MissingShipmentRow,
	now: number,
): IncidentMemory | undefined {
	if (raw === undefined) return undefined;
	const m = object(raw, [
		"incidentId",
		"facts",
		"recordingCr",
		"copies",
		"contacts",
		"promises",
		"receipts",
	]);
	if (m.incidentId !== memoryIncidentId(row) || row.phase !== "lost")
		return fail();
	const from = stoppedAtS(row);
	const time = (v: unknown): v is number =>
		typeof v === "number" && v >= from && v <= now;
	const facts = rows(m.facts);
	for (const rawFact of facts) {
		const f = object(rawFact, ["id", "source", "atS", "knower", "subject"]);
		if (![f.id, f.source, f.knower, f.subject].every(named) || !time(f.atS))
			fail();
	}
	unique(facts.map((f) => f.id));
	const fact = (id: unknown) => facts.find((f) => f.id === id);
	if (m.recordingCr !== undefined) {
		const expected = recordingFact(row);
		const observed = fact(expected.id);
		if (
			!Number.isFinite(m.recordingCr) ||
			!Number.isSafeInteger(m.recordingCr * 10) ||
			m.recordingCr <= 0 ||
			row.items.recorder.state === "wreck" ||
			!observed ||
			observed.source !== expected.source ||
			observed.knower !== expected.knower ||
			observed.subject !== expected.subject ||
			observed.atS !== expected.atS
		)
			fail();
	}
	const copies = rows(m.copies);
	unique(copies);
	if (!copies.every((id) => named(id) && fact(id))) fail();
	const contacts = rows(m.contacts);
	for (const rawContact of contacts) {
		const c = object(rawContact, ["name", "fact", "atS"]);
		const f = fact(c.fact);
		if (!named(c.name) || !f || !time(c.atS) || c.atS < f.atS) fail();
	}
	unique(contacts.map((c) => c.name));
	const promises = rows(m.promises);
	for (const rawPromise of promises) {
		const p = object(rawPromise, [
			"id",
			"kind",
			"subject",
			"beneficiary",
			"destination",
			"atS",
			"untilS",
			"status",
			"breach",
		]);
		if (
			![p.id, p.subject, p.beneficiary, p.destination].every(named) ||
			!time(p.atS) ||
			!["pending", "settled", "broken"].includes(p.status)
		)
			fail();
		if (p.kind === "passage") {
			if (
				p.untilS !== undefined ||
				!contacts.some((c) => c.name === p.subject && c.atS <= p.atS)
			)
				fail();
		} else if (p.kind === "exclusive") {
			const f = fact(p.subject);
			const until = exclusiveUntilS(p as IncidentPromise);
			if (!f || p.atS < f.atS || !Number.isFinite(until) || until <= p.atS)
				fail();
		} else fail();
	}
	unique(promises.map((p) => p.id));
	unique(
		promises
			.filter((p) => p.status === "pending")
			.map((p) => JSON.stringify([p.kind, p.subject])),
	);
	const receipts = rows(m.receipts);
	for (const rawReceipt of receipts) {
		const r = object(rawReceipt, [
			"fact",
			"buyer",
			"atS",
			"paidCr",
			"exclusive",
		]);
		const f = fact(r.fact);
		if (
			!f ||
			!named(r.buyer) ||
			!time(r.atS) ||
			r.atS < f.atS ||
			!Number.isFinite(r.paidCr) ||
			r.paidCr < 0 ||
			typeof r.exclusive !== "boolean"
		)
			fail();
	}
	for (const r of receipts) {
		if (
			r.exclusive &&
			(copies.includes(r.fact) ||
				receipts.some((other) => other !== r && other.fact === r.fact))
		)
			fail();
		if (blocksBuyer(promises, r.fact, r.buyer, r.atS)) fail();
	}
	for (const p of promises)
		if (p.breach !== undefined) checkBreach(p, receipts, time);
	unique(receipts.map((r) => JSON.stringify([r.fact, r.buyer])));
	return structuredClone(m) as IncidentMemory;
}
export function rememberIncident(
	world: WorldState,
	galaxy: number,
	incidentId: string,
	memory: Omit<IncidentMemory, "incidentId">,
): WorldState {
	const row = findShipment(world.galaxies[galaxy], incidentId);
	if (!row) return world;
	const parsed = parseIncidentMemory(
		{ ...memory, incidentId },
		row,
		world.gameTime,
	)!;
	const previous = row.memory;
	if (
		previous &&
		((previous.recordingCr !== undefined &&
			parsed.recordingCr !== previous.recordingCr) ||
			!kept(previous.facts, parsed.facts) ||
			!kept(previous.contacts, parsed.contacts) ||
			!kept(previous.receipts, parsed.receipts) ||
			!keptPromises(previous.promises, parsed.promises))
	)
		return fail();
	return withShipment(world, galaxy, { ...row, memory: parsed });
}
export function transferIncidentCopy(
	world: WorldState,
	transfer: IncidentMemory["receipts"][number] & {
		galaxy: number;
		incidentId: string;
	},
	promised?: IncidentPromise[],
): WorldState {
	const { galaxy, incidentId, ...receipt } = transfer;
	const memory = findShipment(world.galaxies[galaxy], incidentId)?.memory;
	if (
		!memory ||
		!memory.copies.includes(receipt.fact) ||
		memory.receipts.some(
			(r) =>
				r.fact === receipt.fact &&
				(r.buyer === receipt.buyer || r.exclusive || receipt.exclusive),
		)
	)
		return world;
	const promises = promised ?? memory.promises;
	if (blocksBuyer(promises, receipt.fact, receipt.buyer, receipt.atS))
		return world;
	return rememberIncident(world, galaxy, incidentId, {
		...memory,
		promises,
		copies: memory.copies.filter(
			(id) => !receipt.exclusive || id !== receipt.fact,
		),
		receipts: [...memory.receipts, receipt],
	});
}
export function incidentMemoryLines(row: MissingShipmentRow): string[] {
	const memory = row.memory;
	if (!memory) return [];
	return [
		...memory.facts.map(
			(f) =>
				`${f.knower}: ${f.subject} (${f.source}, observed ${Math.round(f.atS)} s).`,
		),
		...memory.promises
			.filter((p) => p.kind === "passage")
			.map((p) => `Passage for ${p.subject} to ${p.destination}: ${p.status}.`),
	];
}
