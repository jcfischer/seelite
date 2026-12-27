import { DERELICT_SALVAGER_S } from "./derelict-slots";
import { PRICE_DISPLAY_STEP_CR } from "./market";
import { lostAtS } from "./incident-attack";
import {
	INCIDENT_MEMORY_LIMIT,
	recordingFact,
	type IncidentMemory,
} from "./incident-memory";
import type { MissingShipmentRow } from "./missing-shipment-state";

const BUYERS = {
	"share-merchant": "merchant",
	"share-authority": "authority",
	"recording-merchant": "merchant",
	"recording-authority": "authority",
} as const;
export const RECORDING_STEPS = [
	"recording-copy",
	"recording-merchant",
	"recording-authority",
	"share-merchant",
	"share-authority",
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

export function recordingOffer(
	row: MissingShipmentRow,
	step: RecordingStep,
	at: number,
): { label: string; receipt?: Receipt } | null {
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
	if (
		known.has(buyer) ||
		m.receipts.length >= INCIDENT_MEMORY_LIMIT ||
		m.promises.some(
			(p) =>
				p.kind === "exclusive" &&
				p.status !== "broken" &&
				p.subject === "recording" &&
				p.beneficiary !== buyer,
		)
	)
		return null;
	const intervals = Math.floor((at - lostAtS(row)) / DERELICT_SALVAGER_S);
	const divisor =
		(buyer === "merchant" ? 1 : 2) * 2 ** intervals * (1 + known.size);
	const steps = 1 / PRICE_DISPLAY_STEP_CR;
	const paidCr =
		Math.floor(Math.round(m.recordingCr! * steps) / divisor) / steps;
	if (step.startsWith("share-") !== (paidCr === 0)) return null;
	return {
		label: paidCr
			? `Sell copy to ${buyer} · ${paidCr.toFixed(1)} Cr`
			: `Share with ${buyer} for free`,
		receipt: { buyer, fact: "recording", atS: at, paidCr, exclusive: false },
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
		recordingCr: row.memory?.recordingCr ?? referenceCr,
		facts: row.memory?.recordingCr === undefined ? [...m.facts, fact] : m.facts,
		copies: [...m.copies, fact.id],
	};
}
