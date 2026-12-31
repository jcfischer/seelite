import type { TalkPart } from "./comms-control";
import type { Party } from "./conversation";
import type { IncidentMemory } from "./incident-memory";
import type { Remembered } from "./people-talk";
import { REMARK_LINES } from "./pilot-lines";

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

const remarked = ({ remarks }: Pick<Remembered, "remarks">): TalkPart[] =>
	remarks.map(({ topic, atS, good }) => ({
		atS,
		lines: [
			{
				by: "ship",
				text: good
					? REMARK_LINES[topic].replace("{good}", good.toLowerCase())
					: REMARK_LINES[topic],
				atS,
			},
		],
	}));

const survivorName = ({ party }: Pick<Remembered, "party">) =>
	party.id.slice(party.id.lastIndexOf("/") + 1);

/** The people a galaxy remembers, for the page: who they are, and what passed
 *  between them and the pilot (T18, T20, T42). */
export const metPeople = (
	people: readonly Pick<Remembered, "party" | "atS" | "remarks" | "row">[],
): MetPerson[] =>
	people.map((person) => ({
		party: person.party,
		atS: person.atS,
		parts: [
			...(person.row?.memory && person.party.does === null
				? remembered(person.row.memory, survivorName(person))
				: []),
			...remarked(person),
		].sort((a, b) => a.atS - b.atS),
	}));
