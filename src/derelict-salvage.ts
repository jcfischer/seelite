import { entrustedTonnesAboard } from "./requests";
import {
	accountOf,
	withAccount,
	recover,
	parseShare,
	encodeShare,
	displayAmount,
	nativeGrams,
} from "./commodity-pools";
/** Owned wreck recovery: one row and hold change through the shared scoop gate. */
import { scoopAttempt, type ScoopGear } from "./raider-wreck";
import { SCOOP_REFUSAL_TEXT } from "./cargo-notice";
import {
	type CommanderState,
	commanderHold,
	recoverWreckCargo,
} from "./station-commerce";
import { type DerelictRow, PLAYER_SALVAGE } from "./world-state";
import type { Vec3 } from "./vec3";

export function scoopWreckContainer({
	row,
	index,
	commander,
	entrustedT,
	container,
	ship,
	gear,
	bankE,
	at,
	entrusted = false,
}: {
	row: DerelictRow;
	index: number;
	commander: CommanderState;
	entrustedT: number;
	container: { pos: Vec3; vel: Vec3 };
	ship: { pos: Vec3; vel: Vec3 };
	gear: ScoopGear;
	bankE: number;
	at: number;
	/** A named job item stays separate from every owned-cargo path. */
	entrusted?: boolean;
}) {
	const hold = commanderHold(commander, entrustedT);
	const freeT = hold.capacityT - hold.usedT;
	const unchanged = (refusal: string | null = null) => ({
		row,
		commander,
		tonnes: 0,
		freeT,
		refusal,
	});
	const item = row.containers[index];
	if (row.salvaged || !item || item.left <= 0) return unchanged();
	const attempt = scoopAttempt(container, ship, gear, bankE);
	if (attempt === "out") return unchanged();
	if (attempt !== "take") return unchanged(SCOOP_REFUSAL_TEXT[attempt]);
	if ((entrusted || item.kind === "fitting") && freeT < item.left)
		return unchanged(
			`Hold full: ${freeT} t free; ${item.left} t ${item.id} must be recovered whole.`,
		);
	let recovery: { tonnes: number; commander: CommanderState };
	if (entrusted) recovery = { tonnes: item.left, commander };
	else if (item.kind === "good")
		recovery = recoverWreckCargo(commander, item.id, item.left, entrustedT);
	else
		recovery = {
			tonnes: item.left,
			commander: {
				...commander,
				recoveredFittings: [
					...(commander.recoveredFittings ?? []),
					{ id: item.id, tonnes: item.left, ...item.fitting },
				],
			},
		};

	const took = recovery.tonnes;
	if (took <= 0)
		return unchanged(
			"Hold full: " + freeT + " t free; " + item.id + " left in space.",
		);
	const ownRecovery =
		item.ownedShare && !entrusted
			? recover(
					accountOf(commander),
					item.id,
					parseShare(item.ownedShare, item.id),
					took,
				)
			: null;
	const containers = row.containers.map((c, i) =>
		i === index
			? {
					...c,
					left: ownRecovery
						? displayAmount(
								ownRecovery.remaining.totalMass,
								"mass",
								nativeGrams(item.id),
							)
						: c.left - took,
					...(ownRecovery
						? { ownedShare: encodeShare(ownRecovery.remaining) }
						: {}),
				}
			: { ...c },
	);
	return {
		row: {
			...row,
			containers,
			...(containers.every((c) => c.left === 0)
				? { salvaged: { at, cause: PLAYER_SALVAGE } }
				: {}),
		},
		commander: ownRecovery
			? withAccount(commander, ownRecovery.account)
			: recovery.commander,
		tonnes: took,
		freeT,
		refusal: null,
	};
}

/** The incident owns custody; the production scoop gate owns physical admission. */
export function scoopShipmentItem(
	holdings: import("./holdings").Holdings,
	world: import("./world-state").WorldState,
	event: Extract<import("./holdings").HoldEvent, { kind: "wreck-scoop" }>,
) {
	const row = world.galaxies[event.galaxyIndex].missingShipment;
	if (event.key !== `${row?.binding.system}:missing-freighter`) return null;
	const unchanged = (refusal: string | null = null) => ({
		holdings,
		world,
		signals: refusal
			? {
					wreckScoop: {
						commodity: "Wreck item",
						tonnes: 0,
						leftT: 1,
						freeT: 0,
						refusal,
					},
				}
			: {},
	});
	const keys = ["pod", "cargo", "recorder"] as const;
	const key = keys[event.containerIndex];
	if (
		// Stryker disable next-line OptionalChaining: the incident key guard above already excludes an absent row. https://github.com/jcfischer/seelite/issues/1436
		!row?.loss ||
		row.binding.instance !== event.instanceOrdinal ||
		row.identifiedAtS === undefined ||
		event.at < row.binding.lossAtS ||
		!key ||
		row.items[key].state !== "wreck"
	)
		return unchanged();
	const attempt = scoopAttempt(
		event.container,
		event.ship,
		event.gear,
		event.bankE,
	);
	// Stryker disable next-line ConditionalExpression,StringLiteral: skipping this return reaches unchanged(undefined), whose default is the same quiet result; the branch narrows the refusal key. https://github.com/jcfischer/seelite/issues/1436
	if (attempt === "out") return unchanged();
	if (attempt !== "take") return unchanged(SCOOP_REFUSAL_TEXT[attempt]);
	const tonnes = key === "recorder" ? 0 : 1;
	const hold = commanderHold(
		holdings.commander,
		entrustedTonnesAboard(holdings.requests, world),
	);
	const freeT = hold.capacityT - hold.usedT;
	const labels = {
		pod: `Sealed survivor pod — ${row.items.pod.name}`,
		cargo: `Claimed ${row.binding.good}`,
		recorder: "Flight recorder",
	};
	const label = labels[key];
	if (freeT < tonnes)
		return unchanged(
			`Hold full: ${freeT} t free; ${tonnes} t ${label} must be recovered whole.`,
		);
	const galaxies = [...world.galaxies];
	galaxies[event.galaxyIndex] = {
		...galaxies[event.galaxyIndex],
		missingShipment: {
			...row,
			items: { ...row.items, [key]: { ...row.items[key], state: "held" } },
		},
	};
	return {
		holdings,
		world: { ...world, galaxies },
		signals: {
			wreckScoop: {
				commodity: label,
				tonnes,
				data: key === "recorder",
				leftT: 0,
				freeT,
				refusal: null,
			},
		},
	};
}
