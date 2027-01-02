import { describe, expect, test } from "bun:test";
import { carrierKey } from "../src/carrier-key";
import { changeCash } from "../src/commodity-pools";
import { money } from "../src/exact-amount";
import { FreighterIncident, refineryBacklog } from "../src/freighter-incident";
import { MARKET_PERIOD_MIN } from "../src/market";
import {
	DEFERRED_SAVE_SCHEMA_VERSION,
	newCommanderRecord,
	parseSave,
	SAVE_SCHEMA_VERSION,
	type SaveEnvelope,
	savedClock,
	serializeSave,
} from "../src/save-envelope";
import {
	CommanderCatalog,
	memorySaveBackend,
	memorySlotLocks,
	SAVE_COMMIT_TIMEOUT_MS,
	type SaveCommitOp,
	SaveStore,
} from "../src/save-store";
import { fnv1a } from "../src/rng";
import { sweepSources } from "../src/system-sweep";
import { nextRefineryAt, scheduleRefining } from "../src/refinery-output";
import {
	advanceTo,
	advanceWorldSteps,
	serializeWorld,
	visit,
	type WorldState,
	withRefineryQueue,
} from "../src/world-state";
import { industrialIncident } from "./helpers/freight-voyage";
import { refineryFrameWorld } from "./helpers/refinery-frame-world";
import { gameWith } from "./lib/game-methods";

const PERIOD_S = MARKET_PERIOD_MIN * 60;
const DAYS = 30;
const RUNS_PER_REFINERY = (DAYS * 86400) / PERIOD_S;
const SIZES = [1, 4];
const SLOT = "flush";

function fixture(refineries: number) {
	const built = refineryFrameWorld(refineries);
	const station = Object.entries(
		built.world.galaxies[0].freight!.stations,
	).find(([, row]) => row.refining)![0] as ReturnType<typeof carrierKey>;
	const world = withRefineryQueue(built.world, 0, station, {
		accountedThrough: built.world.gameTime,
		nextJobId: 2,
		jobs: [
			{
				id: 1,
				good: "Silicate ore STD",
				tonnes: 2000,
				product: "Minerals",
				outputGrams: 800000000,
				fee: money.encode(money.fromNumber(5)),
				basis: money.encode(money.fromNumber(8)),
				work: 2000,
				totalWork: 2000,
			},
		],
	});
	return { ...built, world };
}

function game(
	world: WorldState,
	now: number,
	record: ReturnType<typeof fixture>["record"],
	commander = newCommanderRecord("courier", {
		galaxyIndex: record.galaxy,
		systemIndex: record.index,
	}),
) {
	const subject = gameWith(
		[
			"worldAtClock",
			"freightPending",
			"settleFreight",
			"advanceShipmentClock",
			"updateTrafficAuthority",
			"saveEnvelope",
		],
		{ refineryBacklog },
	);
	Object.assign(subject, {
		world: { gameTime: now },
		commerceWorld: world,
		commander,
		leg: {},
		freighterIncident: new FreighterIncident({} as never, {} as never),
		lossFacts: () => ({
			world: subject.commerceWorld,
			now: subject.world.gameTime,
			record,
			lazyFreight: true,
			actors: [],
			shipPos: { x: 0, y: 0, z: 0 },
			engaged: new Set<never>(),
		}),
		commanderRecord: () => {
			const { clockS: _, ...live } = subject.commander;
			return live;
		},
		adoptWorld: (next: WorldState) => {
			subject.commerceWorld = next;
		},
		ensureTrafficActors() {},
		traffic: { advance() {} },
	});
	return subject;
}

type Subject = ReturnType<typeof game>;

function countProduction(onRun?: () => void) {
	const prototype = advanceWorldSteps.prototype as unknown as {
		next?: (...args: unknown[]) => IteratorResult<unknown>;
	};
	const next = Object.getPrototypeOf(advanceWorldSteps.prototype).next;
	let runs = 0;
	prototype.next = function (this: unknown, ...args) {
		const step = next.apply(this, args);
		if (!step.done) {
			runs++;
			onRun?.();
		}
		return step;
	};
	return {
		runs: () => runs,
		stop: () => {
			delete prototype.next;
		},
	};
}

function productionRuns<T>(work: () => T, onRun?: () => void) {
	const counter = countProduction(onRun);
	try {
		return { value: work(), runs: counter.runs() };
	} finally {
		counter.stop();
	}
}

async function productionRunsThrough<T>(work: () => Promise<T>) {
	const counter = countProduction();
	try {
		return { value: await work(), runs: counter.runs() };
	} finally {
		counter.stop();
	}
}

const reload = (envelope: SaveEnvelope) => parseSave(serializeSave(envelope));

function drain(subject: Subject) {
	for (let i = 0; i < 20000; i++)
		if (subject.updateTrafficAuthority()) return subject.commerceWorld;
	throw Error("no progress");
}

const resumed = (save: SaveEnvelope, record: Subject) =>
	game(save.world, savedClock(save), record, save.commander);

describe.each(SIZES)("save flush with %i active refineries", (count) => {
	const { world, record, target } = fixture(count);
	const expected = serializeWorld(advanceTo(world, target));

	test("failing control: settling at the flush replays every elapsed run", () => {
		const subject = game(world, target, record);
		const { runs } = productionRuns(() => subject.worldAtClock());
		expect(runs).toBe(count * RUNS_PER_REFINERY);
	});

	test("a flush before, during and just after a slice performs no runs", () => {
		const subject = game(world, target, record);
		const flush = () => productionRuns(() => subject.saveEnvelope());
		const before = flush();
		expect(before.runs).toBe(0);
		let during: SaveEnvelope | undefined;
		let flushRuns = 0;
		let counted = 0;
		const slice = productionRuns(
			() => subject.updateTrafficAuthority(),
			() => {
				counted++;
				if (during) return;
				const at = counted;
				during = subject.saveEnvelope();
				flushRuns = counted - at;
			},
		);
		expect(slice.value).toBe(false);
		expect(during).toBeDefined();
		expect(flushRuns).toBe(0);
		const after = flush();
		expect(after.runs).toBe(0);
		const bytes = JSON.stringify(serializeSave(before.value));
		expect(JSON.stringify(serializeSave(during!))).toBe(bytes);
		expect(JSON.stringify(serializeSave(after.value))).toBe(bytes);
		expect(before.value.commander.clockS).toBe(target);
		expect(before.value.world).toBe(world);
	});

	test("a short absence settles at the flush, one run per refinery", () => {
		const subject = game(world, world.gameTime + PERIOD_S, record);
		const { value, runs } = productionRuns(() => subject.saveEnvelope());
		expect(runs).toBe(count);
		expect(value.commander.clockS).toBeUndefined();
		expect(value.world.gameTime).toBe(world.gameTime + PERIOD_S);
	});

	test("the reloaded save drains to the uninterrupted world and commander", () => {
		const subject = game(world, target, record);
		subject.updateTrafficAuthority();
		const loaded = reload(subject.saveEnvelope());
		expect(savedClock(loaded)).toBe(target);
		const next = resumed(loaded, record);
		expect(serializeWorld(drain(next))).toEqual(expected);
		const settled = next.saveEnvelope();
		expect(settled.commander.clockS).toBeUndefined();
		expect(serializeSave(settled)).toEqual(
			serializeSave({
				world: advanceTo(world, target),
				commander: subject.commander,
			}),
		);
		expect(drain(next)).toBe(next.commerceWorld);
		expect(serializeWorld(next.commerceWorld)).toEqual(expected);
	});
});

test("a backlog starts when a second run falls due", () => {
	const { world } = fixture(1);
	const second =
		nextRefineryAt(world.galaxies[0].freight) + MARKET_PERIOD_MIN * 60;
	expect(refineryBacklog(world, second - 1)).toBe(false);
	expect(refineryBacklog(world, second)).toBe(true);
});

test("loss history and deliveries survive a deferred flush", () => {
	const incident = industrialIncident();
	const world = structuredClone(incident.world);
	scheduleRefining(
		world.galaxies[0].freight!,
		incident.voyage.to,
		world.gameTime,
	);
	const record = incident.galaxy.systems[0];
	const target = world.gameTime + DAYS * 86400;
	const live = game(world, target, record);
	const uninterrupted = serializeWorld(drain(live));
	const subject = game(world, target, record);
	expect(refineryBacklog(world, target)).toBe(true);
	subject.updateTrafficAuthority();
	const next = resumed(reload(subject.saveEnvelope()), record);
	expect(serializeWorld(drain(next))).toEqual(uninterrupted);
	expect(
		advanceTo(world, target).galaxies[0].missingShipments[0].loss,
	).toBeDefined();
});

test("the counter covers work after the first await", async () => {
	const { world, target } = fixture(1);
	const { runs } = await productionRunsThrough(async () => {
		await Promise.resolve();
		return advanceTo(world, target);
	});
	expect(runs).toBe(RUNS_PER_REFINERY);
});

describe("the store over a backlog", () => {
	const { world, record, target } = fixture(4);
	const expected = serializeWorld(advanceTo(world, target));
	const harness = (now: number) => {
		const subject = game(world, now, record);
		const backend = memorySaveBackend();
		const timers: { fn: () => void; ms: number }[] = [];
		const store = new SaveStore({
			backend,
			locks: memorySlotLocks(),
			slot: SLOT,
			schedule: (fn, ms) => {
				const timer = { fn, ms };
				timers.push(timer);
				return () => {
					const i = timers.indexOf(timer);
					if (i >= 0) timers.splice(i, 1);
				};
			},
			current: () => subject.saveEnvelope(),
		});
		const purchase = (): SaveCommitOp => ({
			txSeq: subject.commander.txSeq,
			apply: (env) => ({
				world: env.world,
				commander: {
					...env.commander,
					state: changeCash(env.commander.state, -40),
				},
			}),
			adopt: (committed) => {
				subject.commander = {
					...subject.commander,
					txSeq: committed.commander.txSeq,
					state: committed.commander.state,
				};
			},
		});
		const record_ = async (kind: "live" | "lastDocked" = "live") =>
			parseSave(await backend.raw(SLOT, kind));
		return { subject, backend, store, timers, purchase, saved: record_ };
	};

	test("a repeated and a failed flush neither forget nor repeat work", async () => {
		const h = harness(target);
		await h.store.flush("quit");
		const first = await h.backend.raw(SLOT, "live");
		await h.store.flush("quit");
		expect(await h.backend.raw(SLOT, "live")).toEqual(first);
		h.subject.updateTrafficAuthority();
		h.backend.failNextWrite();
		await expect(h.store.flush("quit")).rejects.toThrow();
		expect(await h.backend.raw(SLOT, "live")).toEqual(first);
		await h.store.flush("quit");
		expect(await h.backend.raw(SLOT, "live")).toEqual(first);
		expect(serializeWorld(drain(resumed(await h.saved(), record)))).toEqual(
			expected,
		);
	});

	test("a transaction is stale until the replay has finished", async () => {
		const h = harness(target);
		const credits = h.subject.commander.state.credits;
		h.subject.updateTrafficAuthority();
		expect(await h.store.commit(h.purchase())).toBe("stale");
		expect(h.backend.writes).toBe(0);
		expect(h.subject.commander.state.credits).toBe(credits);
		drain(h.subject);
		expect(await h.store.commit(h.purchase())).toBe("committed");
		const saved = await h.saved();
		expect(saved.commander.state.credits).toBe(credits - 40);
		expect(saved.commander.clockS).toBeUndefined();
		expect(serializeWorld(saved.world)).toEqual(expected);
	});

	test("an uncertain purchase lands once across a deferred flush", async () => {
		const h = harness(world.gameTime);
		const credits = h.subject.commander.state.credits;
		h.backend.hangNextWrite();
		h.backend.failNextRead();
		const pending = h.store.commit(h.purchase());
		await new Promise((resolve) => setTimeout(resolve, 0));
		h.timers.find((t) => t.ms === SAVE_COMMIT_TIMEOUT_MS)!.fn();
		expect(await pending).toBe("uncertain");
		h.subject.world.gameTime = target;
		const flushed = h.store.flush("quit");
		h.backend.release();
		await flushed;
		await h.store.flush("quit");
		const saved = await h.saved();
		expect(saved.commander.txSeq).toBe(1);
		expect(saved.commander.state.credits).toBe(credits - 40);
		expect(saved.commander.clockS).toBe(target);
		expect(await h.store.commit(h.purchase())).toBe("stale");
		expect(serializeWorld(drain(resumed(saved, record)))).toEqual(expected);
	});

	test("a death during a backlog keeps the clock and owes the same runs", async () => {
		const h = harness(world.gameTime);
		h.subject.commander = {
			...h.subject.commander,
			dockedAt: carrierKey(record.index, "station-trade"),
		};
		await h.store.flush("undock");
		h.subject.world.gameTime = target;
		h.subject.updateTrafficAuthority();
		const { value: restored, runs } = await productionRunsThrough(() =>
			h.store.revertToLastDocked({ permadeath: false }, "destroyed"),
		);
		const save = restored!;
		expect(runs).toBe(0);
		expect(save.commander.clockS).toBe(target);
		expect(await h.saved()).toEqual(save);
		expect(serializeWorld(drain(resumed(save, record)))).toEqual(
			serializeWorld(advanceTo(save.world, target)),
		);
		expect(save.world.galaxies[0].freight).toEqual(world.galaxies[0].freight);
	});
});

describe("the saved clock", () => {
	const { world, record, target } = fixture(1);
	const reseal = (
		envelope: SaveEnvelope,
		edit: (body: Record<string, any>) => void,
	) => {
		const { integrity: _, ...body } = structuredClone(
			serializeSave(envelope),
		) as Record<string, any>;
		edit(body);
		return { ...body, integrity: fnv1a(JSON.stringify(body)) };
	};
	const plain = (): SaveEnvelope => ({
		world: visit(world, 0, record.index),
		commander: newCommanderRecord("courier", { systemIndex: record.index }),
	});

	test("only a deferred save is written under the newer version", () => {
		expect(serializeSave(plain()).saveSchemaVersion).toBe(SAVE_SCHEMA_VERSION);
		const deferred = plain();
		deferred.commander.clockS = target;
		expect(serializeSave(deferred).saveSchemaVersion).toBe(
			DEFERRED_SAVE_SCHEMA_VERSION,
		);
		const relabelled = reseal(deferred, (body) => {
			body.saveSchemaVersion = SAVE_SCHEMA_VERSION;
		});
		expect(() => parseSave(relabelled)).toThrow("pending clock");
	});

	test("booting a deferred save migrates and writes nothing", async () => {
		const deferred = plain();
		deferred.commander.clockS = target;
		const backend = memorySaveBackend();
		const locks = memorySlotLocks();
		const raw = serializeSave(deferred);
		await backend.writeMany(SLOT, ["live", "lastDocked"], raw);
		const writes = backend.writes;
		const catalog = new CommanderCatalog({ backend, locks });
		expect(await catalog.prepareForBoot(SLOT)).toEqual(raw);
		expect(backend.writes).toBe(writes);
	});

	test("a legacy save loads on its world clock and is left as it was", () => {
		const raw = reseal(plain(), (body) => {
			body.saveSchemaVersion = 25;
		});
		const bytes = JSON.stringify(raw);
		const loaded = parseSave(raw);
		expect(savedClock(loaded)).toBe(world.gameTime);
		expect(loaded.commander.clockS).toBeUndefined();
		expect(JSON.stringify(raw)).toBe(bytes);
		expect(serializeSave(loaded)).toEqual(serializeSave(plain()));
	});

	test("a clock behind the world, or on a legacy save, is refused", () => {
		const behind = { ...plain() };
		behind.commander = { ...behind.commander, clockS: world.gameTime - 1 };
		expect(() => reload(behind)).toThrow("before the world clock");
		const ahead = {
			...plain(),
			commander: { ...plain().commander, clockS: target },
		};
		const legacy = reseal(ahead, (body) => {
			body.saveSchemaVersion = 25;
		});
		expect(() => parseSave(legacy)).toThrow("pending clock");
	});

	test("the world's own clock is accepted and a malformed one is named", () => {
		const level = plain();
		level.commander.clockS = world.gameTime;
		expect(savedClock(reload(level))).toBe(world.gameTime);
		const broken = (commander: unknown) =>
			reseal(plain(), (body) => {
				body.saveSchemaVersion = DEFERRED_SAVE_SCHEMA_VERSION;
				body.commander = commander;
			});
		expect(() => parseSave(broken("nobody"))).toThrow(
			"commander is not an object",
		);
		expect(() => parseSave(broken({ clockS: "soon" }))).toThrow(
			"commander: clockS is not a finite number",
		);
	});

	test("a reading taken after the last settlement needs the saved clock", () => {
		const readings = sweepSources(
			{ ...world, gameTime: target },
			record.galaxy,
			record.index,
		);
		expect(readings.length).toBeGreaterThan(0);
		const swept = plain();
		swept.commander.sweepReadings = readings;
		expect(() => reload(swept)).toThrow("system sweep");
		swept.commander.clockS = target;
		expect(reload(swept).commander.sweepReadings).toHaveLength(readings.length);
	});

	test("the system relay waits for the replayed world", () => {
		const subject = game(world, target, record);
		const heard: WorldState[] = [];
		subject.relayOwed = true;
		subject.observeCurrentSystemRelay = () => heard.push(subject.commerceWorld);
		expect(subject.updateTrafficAuthority()).toBe(false);
		expect(heard).toHaveLength(0);
		drain(subject);
		drain(subject);
		expect(heard).toHaveLength(1);
		expect(heard[0].gameTime).toBe(target);
	});
});
