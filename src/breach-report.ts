import { type IncidentPromise, rememberIncident } from "./incident-memory";
import type { Berth, Notice } from "./incident-reports";
import { memoryIncidentId } from "./missing-shipment-rows";
import type { MissingShipmentRow } from "./missing-shipment-state";
import {
	distrustedAt,
	exclusiveUntilS,
	forgivenAtS,
} from "./recording-promise";
import { stationAt } from "./shipment-port";
import { STATION_LAWFUL } from "./station";
import { advanceTo, type GalaxyEnvelope, type WorldState } from "./world-state";

type Place = Pick<Berth, "system" | "stationId">;
type Incidents = Pick<GalaxyEnvelope, "missingShipments">;

const madeAt = ({ binding }: MissingShipmentRow, here: Place) =>
	binding.system === here.system && binding.to === here.stationId;

const promisesOf = (env: Incidents) =>
	env.missingShipments.flatMap((row) =>
		(row.memory?.promises ?? []).map((promise) => ({ row, promise })),
	);

/** Until when the merchant at `here` gives this pilot no private tips, or null
 *  while they trust the pilot. */
export function tipsWithheldUntilS(
	env: Incidents,
	here: Place,
	at: number,
): number | null {
	const until = promisesOf(env)
		.filter(
			({ row, promise }) => madeAt(row, here) && distrustedAt(promise, at),
		)
		.map(({ promise }) => forgivenAtS(promise)!);
	return until.length ? Math.max(...until) : null;
}

function carried(
	row: MissingShipmentRow,
	promise: IncidentPromise,
	{ system, stationId }: Place,
	atS: number,
): IncidentPromise {
	const { breach } = promise;
	if (!breach || breach.heardAtS !== undefined) return promise;
	const home = madeAt(row, { system, stationId });
	if (home === !breach.via) return promise;
	return {
		...promise,
		breach: home
			? { ...breach, heardAtS: atS }
			: { ...breach, via: { system, stationId, atS } },
	};
}

/**
 * The authority's record of a resale travels as station reports do: the pilot's
 * ship takes it to the next lawful station, and brings the news from there back
 * to the merchant who was promised exclusivity. Until then the merchant knows
 * nothing.
 */
export function relayBreaches(
	world: WorldState,
	{ galaxy, ...here }: Berth,
	at: number,
): WorldState {
	let next = world;
	for (const row of world.galaxies[galaxy].missingShipments) {
		if (!row.memory?.promises.some((p) => p.breach)) continue;
		const { station } = stationAt(
			world.seed,
			galaxy,
			here.system,
			here.stationId,
		);
		if (!station || !STATION_LAWFUL[station.type]) return world;
		const promises = row.memory.promises.map((p) => carried(row, p, here, at));
		if (promises.every((p, i) => p === row.memory!.promises[i])) continue;
		next = rememberIncident(
			advanceTo(next, at),
			galaxy,
			memoryIncidentId(row),
			{ ...row.memory, promises },
		);
	}
	return next;
}

const nameAt = (
	world: WorldState,
	galaxy: number,
	{ system, stationId }: Place,
) =>
	stationAt(world.seed, galaxy, system, stationId).station?.name ??
	"another station";

const buyerNames: Record<string, string> = { authority: "the authority" };

/** What the Journal says of a recording's exclusive promise. */
export function promiseLines(
	world: WorldState,
	row: MissingShipmentRow,
): string[] {
	const { galaxy, system, to } = row.binding;
	const merchant = `the merchant at ${nameAt(world, galaxy, { system, stationId: to })}`;
	return (row.memory?.promises ?? []).flatMap((promise) => {
		const { breach } = promise;
		if (promise.kind !== "exclusive") return [];
		if (!breach)
			return promise.status === "broken"
				? []
				: [
						`Exclusive to ${merchant} until ${Math.round(exclusiveUntilS(promise))} s.`,
					];
		const broken = `Exclusive promise to ${merchant} broken at ${Math.round(breach.atS)} s: ${buyerNames[breach.buyer] ?? breach.buyer} has the recording.`;
		if (breach.heardAtS === undefined) return [broken];
		return [
			broken,
			`Merchant heard of it at ${Math.round(breach.heardAtS)} s, from the authority's record your ship carried by way of ${nameAt(world, galaxy, breach.via!)}. No private tips until ${Math.round(forgivenAtS(promise)!)} s.`,
		];
	});
}

export function breachNotices(
	world: WorldState,
	{ galaxy, ...here }: Berth,
	at: number,
): Notice[] {
	return promisesOf(world.galaxies[galaxy]).flatMap(({ row, promise }) => {
		const { breach } = promise;
		if (!breach?.via) return [];
		const { system, to } = row.binding;
		const refinery = nameAt(world, galaxy, { system, stationId: to });
		if (madeAt(row, here))
			return distrustedAt(promise, at)
				? [
						{
							text: `You broke our exclusive deal on a flight recording. No private tips for you until ${Math.round(forgivenAtS(promise)!)} s.`,
							source: `${refinery} merchant`,
							atS: breach.heardAtS!,
						},
					]
				: [];
		return breach.via.system === here.system &&
			breach.via.stationId === here.stationId &&
			(breach.heardAtS === undefined || distrustedAt(promise, at))
			? [
					{
						text: "Your ship supplied a flight recording to the authority.",
						source: `${refinery} authority, carried here by your ship`,
						atS: breach.atS,
					},
				]
			: [];
	});
}
