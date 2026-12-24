import { findShipment, memoryIncidentId } from "./missing-shipment-rows";
import { carrierKey } from "./carrier-key";
import { generateGalaxy } from "./galaxy";
import { planRoute } from "./galaxy-route";
import { type IncidentMemory, rememberIncident } from "./incident-memory";
import { pendingPassage, SHIPMENT_ITEM_TONNES } from "./missing-shipment-hold";
import type { MissingShipmentRow } from "./missing-shipment-state";
import {
	type ShipmentPort,
	shipmentPortRefusal,
	stationAt,
} from "./shipment-port";
import { effectiveCarrier, type WorldState } from "./world-state";

export const PASSAGE_CHOICES = [
	"passage-accept",
	"passage-decline",
	"passage-end",
] as const;
export const PASSAGE_STEPS = [...PASSAGE_CHOICES, "passage-arrive"] as const;
export type PassageStep = (typeof PASSAGE_STEPS)[number];

export const isPassageStep = (step: string): step is PassageStep =>
	(PASSAGE_STEPS as readonly string[]).includes(step);

/** What the ship can do for a passenger. */
export interface PassagePilot {
	freeT: number;
	jumpRangeLy: number;
}

export interface PassageTransfer {
	galaxy: number;
	incidentId: string;
	item: PassageStep;
	port: ShipmentPort;
}

const PROMISE = "passage";
const DECLINED = "passage-declined";

type Berth = Omit<ShipmentPort, "hostile">;

const sameBerth = (a: Berth, b: Berth) =>
	a.galaxy === b.galaxy && a.system === b.system && a.stationId === b.stationId;

const homeOf = ({ binding: b }: MissingShipmentRow): Berth => ({
	galaxy: b.galaxy,
	system: b.system,
	stationId: b.from,
});

const stationName = (world: WorldState, at: Berth) =>
	stationAt(world.seed, at.galaxy, at.system, at.stationId).station!.name;

/** True from the recorded rescue until the pilot accepts or declines. */
export const passageOpen = (row: MissingShipmentRow) =>
	row.rescue !== undefined &&
	!row.memory?.promises.some((p) => p.id === PROMISE) &&
	!row.memory?.facts.some((f) => f.id === DECLINED);

function homeReachable(
	world: WorldState,
	row: MissingShipmentRow,
	port: ShipmentPort,
	at: number,
	jumpRangeLy: number,
): boolean {
	const home = homeOf(row);
	if (port.galaxy !== home.galaxy || sameBerth(port, home)) return false;
	const station = stationAt(
		world.seed,
		home.galaxy,
		home.system,
		home.stationId,
	).station!;
	const key = carrierKey(home.system, station.localCarrierId);
	const env = world.galaxies[home.galaxy];
	if (effectiveCarrier(env, key, at, world).condition === "destroyed")
		return false;
	const { systems } = generateGalaxy(world.seed, home.galaxy);
	return !!planRoute(
		systems,
		systems[port.system],
		systems[home.system],
		jumpRangeLy,
	);
}

/** Why this passage step cannot happen here and now, or null. */
export function passageRefusal(
	world: WorldState,
	{ galaxy, incidentId, item, port }: PassageTransfer,
	at: number,
	pilot?: PassagePilot,
): string | null {
	const row = findShipment(world.galaxies[galaxy], incidentId);
	const offer = item === "passage-accept" || item === "passage-decline";
	if (!row || !(offer ? passageOpen(row) : pendingPassage(row)))
		return offer ? "No passage is on offer." : "No passenger is aboard.";
	const name = row.items.pod.name;
	if (offer && !sameBerth(port, row.rescue!))
		return `${name} is waiting at another dock.`;
	if (item === "passage-end") {
		if (sameBerth(port, row.rescue!)) return `${name} came aboard here.`;
		if (sameBerth(port, homeOf(row))) return `This is ${name}'s home.`;
	}
	if (item === "passage-arrive" && !sameBerth(port, homeOf(row)))
		return `This is not ${name}'s home.`;
	const refusal = shipmentPortRefusal(world, port, at);
	if (refusal || !offer) return refusal;
	if (!pilot || !homeReachable(world, row, port, at, pilot.jumpRangeLy))
		return `${name} has no home you can reach from here.`;
	if (item === "passage-decline") return null;
	if (pilot.freeT < SHIPMENT_ITEM_TONNES.pod)
		return `Hold full: ${name} needs 1 t of free hold.`;
	return null;
}

/** The world after a passage step `passageRefusal` allowed. */
export function passageTaken(
	world: WorldState,
	{ galaxy, incidentId, item, port }: PassageTransfer,
	at: number,
): WorldState {
	const row = findShipment(world.galaxies[galaxy], incidentId)!;
	const memory: Omit<IncidentMemory, "incidentId"> = row.memory ?? {
		facts: [],
		copies: [],
		contacts: [],
		promises: [],
		receipts: [],
	};
	const name = row.items.pod.name;
	const here = stationName(world, port);
	const home = stationName(world, homeOf(row));
	const fact = (id: string, subject: string) => ({
		id,
		source: here,
		atS: at,
		knower: name,
		subject,
	});
	const promised = (status: "settled" | "broken") =>
		memory.promises.map((p) => (p.id === PROMISE ? { ...p, status } : p));
	const next = {
		"passage-accept": () => ({
			facts: [
				...memory.facts,
				fact("passage-request", `asked for passage home to ${home}`),
			],
			contacts: [
				...memory.contacts,
				{ name, fact: "passage-request", atS: at },
			],
			promises: [
				...memory.promises,
				{
					id: PROMISE,
					kind: "passage" as const,
					subject: name,
					beneficiary: name,
					destination: home,
					atS: at,
					status: "pending" as const,
				},
			],
		}),
		"passage-decline": () => ({
			facts: [
				...memory.facts,
				fact(DECLINED, "is staying safe ashore; you declined passage home"),
			],
		}),
		"passage-end": () => ({ promises: promised("broken") }),
		"passage-arrive": () => ({
			facts: [
				...memory.facts,
				fact("introduction", `gave you a personal introduction at ${home}`),
			],
			promises: promised("settled"),
		}),
	}[item]();
	return rememberIncident(world, galaxy, incidentId, { ...memory, ...next });
}

/** The message a saved passage step leaves on the board. */
export function passageMessage(
	world: WorldState,
	{ galaxy, incidentId, item }: PassageTransfer,
): string {
	const row = findShipment(world.galaxies[galaxy], incidentId)!;
	const name = row.items.pod.name;
	return {
		"passage-accept": `${name} is aboard for ${stationName(world, homeOf(row))}.`,
		"passage-decline": `${name} stays safe ashore.`,
		"passage-end": `${name} went ashore here. The passage is over.`,
		"passage-arrive": `${name} is home and has given you a personal introduction.`,
	}[item];
}

/** What the report says about a passage, beyond what memory records. */
export function passageLines(
	world: WorldState,
	row: MissingShipmentRow,
	port: ShipmentPort | null,
	at: number,
	pilot: PassagePilot | undefined,
): string[] {
	const { galaxy } = row.binding;
	const incidentId = memoryIncidentId(row);
	const name = row.items.pod.name;
	if (pendingPassage(row))
		return [
			`${name} is aboard, taking 1 t. Dock at ${stationName(world, homeOf(row))} to take them home.`,
		];
	if (!port || !pilot || !passageOpen(row)) return [];
	const room = { ...pilot, freeT: SHIPMENT_ITEM_TONNES.pod };
	const accept = { galaxy, incidentId, item: "passage-accept" as const, port };
	if (passageRefusal(world, accept, at, room)) return [];
	const offer = `${name} asks for passage home to ${stationName(world, homeOf(row))}, taking 1 t of hold. No fare.`;
	const full = passageRefusal(world, accept, at, pilot);
	return full ? [offer, full] : [offer];
}
