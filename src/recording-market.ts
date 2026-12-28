import { DERELICT_SALVAGER_S } from "./derelict-slots";
import { PRICE_DISPLAY_STEP_CR } from "./market";
import { lostAtS } from "./incident-attack";
import {
	INCIDENT_MEMORY_LIMIT,
	recordingFact,
	type IncidentMemory,
	type IncidentPromise,
} from "./incident-memory";
import type { MissingShipmentRow } from "./missing-shipment-state";
import { bindsAt, EXCLUSIVE_WINDOW_S } from "./recording-promise";

const EXCLUSIVE_BID_FACTOR = 2;
const EXCLUSIVE_PROMISE = "recording-exclusive";

const BUYERS = {
	"share-merchant": "merchant",
	"share-authority": "authority",
	"recording-merchant": "merchant",
	"recording-authority": "authority",
	"recording-exclusive": "merchant",
	"recording-breach": "authority",
} as const;
export const RECORDING_STEPS = [
	"recording-copy",
	"recording-merchant",
	"recording-exclusive",
	"recording-authority",
	"share-merchant",
	"share-authority",
	"recording-breach",
	"recording-destroy",
] as const;
export type RecordingStep = (typeof RECORDING_STEPS)[number];
export const isRecordingStep = (step: string): step is RecordingStep =>
	(RECORDING_STEPS as readonly string[]).includes(step);
type Receipt = IncidentMemory["receipts"][number];

export function hasRecording(row: MissingShipmentRow) {
	return (
		row.memory?.recordingCr !== undefined &&
		row.memory.copies.includes("recording")
	);
}

function recipients(row: MissingShipmentRow, m: IncidentMemory) {
	const known = new Set(
		m.receipts.filter((r) => r.fact === "recording").map((r) => r.buyer),
	);
	if (row.items.recorder.state === "handed-over") known.add("merchant");
	const fact = m.facts.find((f) => f.id === "recording")!;
	for (const f of m.facts)
		if (
			f.subject === fact.subject &&
			f.atS === fact.atS &&
			f.knower !== "Pilot"
		)
			known.add(f.knower);
	return known;
}

/** What a buyer offers for a recording. `promises` are the incident's once it is
 *  taken; `confirm` is what the pilot is asked, and told, before they can. */
export interface RecordingOffer {
	label: string;
	receipt?: Receipt;
	promises?: IncidentPromise[];
	confirm?: { ask: string; terms: (station: string) => string[] };
}

const HOURS = EXCLUSIVE_WINDOW_S / 3600;
const money = (cr: number) => `${cr.toFixed(1)} Cr`;

function exclusiveOffer(
	row: MissingShipmentRow,
	receipt: Receipt,
	known: ReadonlySet<string>,
): RecordingOffer | null {
	const { promises } = row.memory!;
	const ordinary = receipt.paidCr;
	if (
		ordinary === 0 ||
		known.size > 0 ||
		promises.length >= INCIDENT_MEMORY_LIMIT ||
		promises.some(
			(p) =>
				p.id === EXCLUSIVE_PROMISE ||
				(p.kind === "exclusive" && p.subject === receipt.fact),
		)
	)
		return null;
	const paidCr = EXCLUSIVE_BID_FACTOR * ordinary;
	return {
		label: `Confirm exclusive sale to merchant · ${money(paidCr)}`,
		receipt: { ...receipt, paidCr },
		promises: [
			...promises,
			{
				id: EXCLUSIVE_PROMISE,
				kind: "exclusive",
				subject: receipt.fact,
				beneficiary: receipt.buyer,
				destination: row.binding.to,
				atS: receipt.atS,
				status: "pending",
			},
		],
		confirm: {
			ask: `Ask merchant for exclusive terms · ${money(paidCr)}`,
			terms: (station) => [
				`Ordinary sale: ${money(ordinary)}. Exclusive sale: ${money(paidCr)}.`,
				`Exclusive means only the merchant at ${station} for ${HOURS} h: you may not sell or share it with anyone else. You keep your copy.`,
			],
		},
	};
}

function breachOffer(
	{ memory }: MissingShipmentRow,
	receipt: Receipt,
): RecordingOffer {
	const { buyer, atS, paidCr } = receipt;
	const act = paidCr
		? `sell copy to ${buyer} · ${money(paidCr)}`
		: `share with ${buyer} for free`;
	return {
		label: `Confirm: ${act}`,
		receipt,
		promises: memory!.promises.map((p) =>
			p.subject === receipt.fact && bindsAt(p, atS)
				? { ...p, status: "broken", breach: { buyer, atS } }
				: p,
		),
		confirm: {
			ask: `Break exclusive promise: ${act}`,
			terms: (station) => [
				`This breaks your promise to the merchant at ${station}.`,
				`The ${buyer} records your ship as the source. If that record reaches the merchant, they give you no private tips for ${HOURS} h.`,
			],
		},
	};
}

export function recordingOffer(
	row: MissingShipmentRow,
	step: RecordingStep,
	at: number,
): RecordingOffer | null {
	const m = row.memory;
	if (step === "recording-copy") {
		if (row.items.recorder.state !== "held" || hasRecording(row)) return null;
		if (
			m &&
			m.recordingCr === undefined &&
			(m.facts.length >= INCIDENT_MEMORY_LIMIT ||
				m.facts.some((f) => f.id === "recording"))
		)
			return null;
		if (m?.receipts.some((r) => r.fact === "recording" && r.exclusive))
			return null;
		return { label: "Copy flight recording" };
	}
	if (!m || !hasRecording(row)) return null;
	if (step === "recording-destroy") return { label: "Destroy local copy" };
	const buyer = BUYERS[step];
	const known = recipients(row, m);
	const promisedElsewhere = m.promises.some(
		(p) =>
			p.subject === "recording" && p.beneficiary !== buyer && bindsAt(p, at),
	);
	if (
		known.has(buyer) ||
		m.receipts.length >= INCIDENT_MEMORY_LIMIT ||
		promisedElsewhere !== (step === "recording-breach")
	)
		return null;
	const intervals = Math.floor((at - lostAtS(row)) / DERELICT_SALVAGER_S);
	const divisor =
		(buyer === "merchant" ? 1 : 2) * 2 ** intervals * (1 + known.size);
	const steps = 1 / PRICE_DISPLAY_STEP_CR;
	const paidCr =
		Math.floor(Math.round(m.recordingCr! * steps) / divisor) / steps;
	const receipt = {
		buyer,
		fact: "recording",
		atS: at,
		paidCr,
		exclusive: false,
	};
	if (step === "recording-exclusive")
		return exclusiveOffer(row, receipt, known);
	if (step === "recording-breach") return breachOffer(row, receipt);
	if (step.startsWith("share-") !== (paidCr === 0)) return null;
	return {
		label: paidCr
			? `Sell copy to ${buyer} · ${money(paidCr)}`
			: `Share with ${buyer} for free`,
		receipt,
	};
}

export function recordingLines(row: MissingShipmentRow): string[] {
	const m = row.memory;
	if (!m || m.recordingCr === undefined) return [];
	return [
		hasRecording(row)
			? "Local copy aboard. Identification damaged."
			: "Local copy destroyed.",
		...m.receipts
			.filter((r) => r.fact === "recording")
			.map(
				(r) =>
					`${r.buyer === "merchant" ? "Merchant" : "Authority"} received the recording at ${Math.round(r.atS)} s · ${r.paidCr.toFixed(1)} Cr.`,
			),
	];
}

export function localRecording(
	row: MissingShipmentRow,
	referenceCr: number,
): Omit<IncidentMemory, "incidentId"> {
	const m = row.memory ?? {
		facts: [],
		copies: [],
		contacts: [],
		promises: [],
		receipts: [],
	};
	const fact = recordingFact(row);
	return {
		...m,
		recordingCr: referenceCr,
		facts: row.memory?.recordingCr === undefined ? [...m.facts, fact] : m.facts,
		copies: [...m.copies, fact.id],
	};
}
