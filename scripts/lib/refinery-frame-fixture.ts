import { advanceTo, serializeWorld } from "../../src/world-state";
import { refineryFrameWorld } from "../../tests/helpers/refinery-frame-world";

const { world, record, target } = refineryFrameWorld(Number(process.argv[2]));
console.log(
	JSON.stringify({
		seed: world.seed,
		system: record.index,
		station: record.index + ":station-refinery",
		target,
		start: serializeWorld(world),
		expected: serializeWorld(advanceTo(world, target)),
	}),
);
