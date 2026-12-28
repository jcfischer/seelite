import { expect, test } from "bun:test";
import { generateGalaxy } from "../src/galaxy";
import { buildHaulerPlans } from "../src/inter-system-traffic";
import { selectMissingShipment } from "../src/missing-shipment";
import { generateContents } from "../src/system";
import { freightStockNow, newWorld } from "../src/world-state";

const galaxy = generateGalaxy(47, 0);
const record = galaxy.systems[2];
const roster = buildHaulerPlans(galaxy, record.index, (i) =>
	generateContents(galaxy.systems[i]),
)
	.filter((p) => p.vocation === "local")
	.map((p) => ({ actor: p.actor, instance: 0 }));
const search = { galaxy: 0, record, roster, searchStartAtS: 0 };
const freight = freightStockNow(newWorld(47), record);

test("a selection takes the planned line only when given a snapshot", () => {
	const seeded = selectMissingShipment(search)!;
	expect(seeded.planned).toBeUndefined();
	expect("planned" in seeded).toBe(false);
	const planned = selectMissingShipment({ ...search, freight })!;
	expect(planned).toMatchObject({ planned: true, good: "Machinery" });
	expect(planned.tonnes).toBeGreaterThan(0);
});

test("a snapshot with nothing to load selects no shipment", () => {
	const ports = Object.fromEntries(
		Object.entries(freight.ports).map(([key, port]) => [
			key,
			{ ...port, shut: true as const },
		]),
	);
	expect(
		selectMissingShipment({ ...search, freight: { ...freight, ports } }),
	).toBeNull();
});
