import type { TalkPart } from "./comms-control";
import type { Party } from "./conversation";
import type { IncidentMemory } from "./incident-memory";
import { memoryIncidentId } from "./missing-shipment-rows";
import type { MissingShipmentRow } from "./missing-shipment-state";
import { PAGE_WORDS } from "./pilot-lines";

/** Someone an incident's memory holds, and what it remembers of them. */
export interface MetPerson {
	readonly party: Party;
	readonly atS: number;
	readonly parts: readonly TalkPart[];
}

const sentence = (text: string) =>
	`${text.charAt(0).toUpperCase()}${text.slice(1)}.`;

function remembered(memory: IncidentMemory, name: string): TalkPart[] {
	const passage = memory.promises.filter(
		(p) => p.kind === "passage" && p.subject === name,
	);
	const lines = [
		...memory.facts
			.filter((fact) => fact.knower === name)
			.map(({ atS, subject }) => ({ atS, text: sentence(subject) })),
		...passage.map(({ atS, destination, status }) => ({
			atS,
			text: `Passage to ${destination}: ${status}.`,
		})),
	];
	return lines.map(({ atS, text }) => ({
		atS,
		lines: [{ by: "ship", text, atS }],
	}));
}

/** The people `src/incident-memory.ts` holds in one galaxy, by their ship's name (T18, T20). */
export const metPeople = (
	incidents: readonly MissingShipmentRow[],
	shipName: (binding: MissingShipmentRow["binding"]) => string,
): MetPerson[] =>
	incidents.flatMap((row) =>
		(row.memory?.contacts ?? []).map(({ name, atS }) => ({
			party: {
				id: `${memoryIncidentId(row)}/${name}`,
				type: "person" as const,
				name: `${PAGE_WORDS.survivorOf} ${shipName(row.binding)}`,
				does: null,
			},
			atS,
			parts: remembered(row.memory as IncidentMemory, name),
		})),
	);
