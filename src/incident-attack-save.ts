import { generateGalaxy } from "./galaxy";
import {
	bodyIds,
	clockDueS,
	hasKeys,
	INCIDENT_ATTACK_S,
	isAttackScene,
	isClock,
} from "./incident-attack";
import { freedArrivalS } from "./incident-attack-place";
import { advanceIncident } from "./incident-time";
import type { MissingShipmentRow } from "./missing-shipment-state";
import { raiderSlots } from "./raider-slots";
import { generateContents } from "./system";

const ATTACK_FIELDS = ["slot", "instance", "scene", "endedAtS", "arrivesAtS"];

const fail = (): never => {
	throw new Error("missing shipment: inconsistent attack");
};

const isEmpty = (raw: unknown) => JSON.stringify(raw) === "{}";

/** Refuses an attack on a saved row that no fight could have left. `once` runs
 *  a check that depends on its key alone. */
export function parseAttack(
	seed: number,
	r: Record<string, any>,
	now: number,
	once: (key: string, check: () => void) => void,
): void {
	const b = r.binding as MissingShipmentRow["binding"];
	if (r.cause !== undefined || b.enRoute !== true) fail();
	if (now < b.lossAtS) {
		if (r.phase !== "scheduled" || !isEmpty(r.attack) || r.clock) fail();
		return;
	}
	const a = r.attack;
	if (!hasKeys(a, [], ATTACK_FIELDS)) fail();
	const { galaxy, system } = b;
	const { slot, instance, scene } = a;
	once(
		JSON.stringify([seed, galaxy, system, { slot, instance, scene }]),
		() => {
			const record = generateGalaxy(seed, galaxy).systems[system];
			if (
				!raiderSlots(system, record.government).some((s) => s.key === slot) ||
				!Number.isSafeInteger(instance) ||
				instance < 0 ||
				(scene !== undefined &&
					!isAttackScene(scene, bodyIds(generateContents(record))))
			)
				fail();
		},
	);
	const over = r.phase === "lost" || r.phase === "freed";
	const ended =
		typeof a.endedAtS === "number" &&
		a.endedAtS >= b.lossAtS &&
		a.endedAtS <= now;
	if (over !== ended) fail();
	if ((r.phase === "freed") !== (a.arrivesAtS !== undefined)) fail();
	if (r.phase === "lost") {
		if (r.clock !== undefined) fail();
		return;
	}
	if (r.claim !== undefined || r.observations.length) fail();
	const row = r as MissingShipmentRow;
	if (r.phase === "attacked") {
		if (
			!isClock(r.clock, b.lossAtS, INCIDENT_ATTACK_S, now) ||
			clockDueS(r.clock) <= now ||
			(r.clock.local && !a.scene) ||
			!isEmpty(r.timeline)
		)
			fail();
		return;
	}
	if (r.phase !== "freed" || !a.scene || r.clock !== undefined) fail();
	once(JSON.stringify([seed, b, a]), () => {
		if (freedArrivalS(seed, row) !== a.arrivesAtS) fail();
	});
	const settled = { ...row, resolvedAtS: undefined, timeline: {} };
	const { timeline, resolvedAtS } = advanceIncident(settled, now);
	if (
		r.resolvedAtS !== resolvedAtS ||
		JSON.stringify(r.timeline) !== JSON.stringify(timeline)
	)
		fail();
}
