import type { MissingShipmentRow } from "./missing-shipment-state";
import type { WorldState } from "./world-state";

export const INCIDENT_MEMORY_LIMIT = 16;
export interface IncidentFact {
	id: string;
	source: string;
	atS: number;
	knower: string;
	subject: string;
}
export interface IncidentPromise {
	id: string;
	kind: "passage" | "exclusive";
	subject: string;
	beneficiary: string;
	destination: string;
	atS: number;
	status: "pending" | "settled" | "broken";
}
export interface IncidentMemory {
	incidentId: string;
	facts: IncidentFact[];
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
export const memoryIncidentId = (
	row: Pick<MissingShipmentRow, "binding">,
): string => {
	const b = row.binding;
	return `${b.galaxy}:${b.key}:${b.instance}:${b.voyage}`;
};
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
export function parseIncidentMemory(
	raw: unknown,
	row: MissingShipmentRow,
	now: number,
): IncidentMemory | undefined {
	if (raw === undefined) return undefined;
	const m = object(raw, [
		"incidentId",
		"facts",
		"copies",
		"contacts",
		"promises",
		"receipts",
	]);
	if (m.incidentId !== memoryIncidentId(row) || row.phase !== "lost")
		return fail();
	const time = (v: unknown): v is number =>
		typeof v === "number" &&
		Number.isFinite(v) &&
		v >= row.binding.lossAtS &&
		v <= now;
	const facts = rows(m.facts);
	for (const rawFact of facts) {
		const f = object(rawFact, ["id", "source", "atS", "knower", "subject"]);
		if (![f.id, f.source, f.knower, f.subject].every(named) || !time(f.atS))
			fail();
	}
	unique(facts.map((f) => f.id));
	const fact = (id: unknown) => facts.find((f) => f.id === id);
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
	unique(promises.map((p) => p.id));
	for (const rawPromise of promises) {
		const p = object(rawPromise, [
			"id",
			"kind",
			"subject",
			"beneficiary",
			"destination",
			"atS",
			"status",
		]);
		if (
			![p.id, p.subject, p.beneficiary, p.destination].every(named) ||
			!time(p.atS) ||
			!["pending", "settled", "broken"].includes(p.status)
		)
			fail();
		if (p.kind === "passage") {
			if (!contacts.some((c) => c.name === p.subject && c.atS <= p.atS)) fail();
		} else if (p.kind === "exclusive") {
			const f = fact(p.subject);
			if (!f || p.atS < f.atS) fail();
		} else fail();
	}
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
		if (
			r.exclusive &&
			(copies.includes(r.fact) ||
				receipts.some((other) => other !== rawReceipt && other.fact === r.fact))
		)
			fail();
		if (
			promises.some(
				(p) =>
					p.kind === "exclusive" &&
					p.subject === r.fact &&
					p.status !== "broken" &&
					p.beneficiary !== r.buyer,
			)
		)
			fail();
	}
	unique(receipts.map((r) => JSON.stringify([r.fact, r.buyer])));
	return structuredClone(m) as IncidentMemory;
}
export function rememberIncident(
	world: WorldState,
	galaxy: number,
	memory: Omit<IncidentMemory, "incidentId">,
): WorldState {
	const row = world.galaxies[galaxy].missingShipment;
	if (!row) return world;
	const parsed = parseIncidentMemory(
		{ ...memory, incidentId: memoryIncidentId(row) },
		row,
		world.gameTime,
	)!;
	const previous = row.memory;
	if (
		previous &&
		(previous.facts.some(
			(f) => !parsed.facts.some((n) => JSON.stringify(n) === JSON.stringify(f)),
		) ||
			previous.contacts.some(
				(c) =>
					!parsed.contacts.some((n) => JSON.stringify(n) === JSON.stringify(c)),
			) ||
			previous.receipts.some(
				(r) =>
					!parsed.receipts.some((n) => JSON.stringify(n) === JSON.stringify(r)),
			) ||
			previous.promises.some(
				(p) =>
					!parsed.promises.some(
						(n) =>
							n.id === p.id &&
							n.kind === p.kind &&
							n.subject === p.subject &&
							n.beneficiary === p.beneficiary &&
							n.destination === p.destination &&
							n.atS === p.atS &&
							(p.status === "pending" || n.status === p.status),
					),
			))
	)
		return fail();
	const galaxies = [...world.galaxies];
	galaxies[galaxy] = {
		...galaxies[galaxy],
		missingShipment: { ...row, memory: parsed },
	};
	return { ...world, galaxies };
}
export function transferIncidentCopy(
	world: WorldState,
	transfer: IncidentMemory["receipts"][number] & { galaxy: number },
): WorldState {
	const { galaxy, ...receipt } = transfer;
	const memory = world.galaxies[galaxy].missingShipment?.memory;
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
	if (
		memory.promises.some(
			(p) =>
				p.kind === "exclusive" &&
				p.subject === receipt.fact &&
				p.status !== "broken" &&
				p.beneficiary !== receipt.buyer,
		)
	)
		return world;
	return rememberIncident(world, galaxy, {
		...memory,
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
			(f) => `${f.knower}: ${f.subject} (${f.source}, observed ${f.atS} s).`,
		),
		...memory.promises
			.filter((p) => p.kind === "passage")
			.map((p) => `Passage for ${p.subject} to ${p.destination}: ${p.status}.`),
	];
}
