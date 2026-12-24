import { describe, expect, test } from "bun:test";
import { newCommanderRecord, type SaveEnvelope } from "../src/save-envelope";
import {
	memorySaveBackend,
	memorySlotLocks,
	SAVE_COMMIT_TIMEOUT_MS,
	SaveStore,
} from "../src/save-store";
import { StationCommits } from "../src/station-commit";
import { newWorld } from "../src/world-state";

const FEE = 20;

const parked = ({ docked = true, saves = true } = {}) => {
	let live: SaveEnvelope = {
		world: newWorld(47),
		commander: { ...newCommanderRecord("courier"), txSeq: 7 },
	};
	const timers: (() => void)[] = [];
	const backend = memorySaveBackend();
	const store = new SaveStore({
		backend,
		locks: memorySlotLocks(),
		schedule: (fn, ms) => {
			if (ms === SAVE_COMMIT_TIMEOUT_MS) timers.push(fn);
			return () => {};
		},
		current: () => live,
	});
	const commits = new StationCommits({
		saveStore: () => (saves ? store : null),
		docked: () => docked,
	});
	commits.txSeq = 7;
	const adoptedAt: number[] = [];
	const charge = {
		apply: ({ world, commander }: SaveEnvelope): SaveEnvelope => ({
			world,
			commander: {
				...commander,
				state: {
					...commander.state,
					credits: commander.state.credits - FEE,
				},
			},
		}),
		adopt: (committed: SaveEnvelope) => {
			adoptedAt.push(commits.txSeq);
			live = committed;
		},
	};
	return {
		backend,
		store,
		commits,
		charge,
		adoptedAt,
		credits: () => live.commander.state.credits,
		expire: () => {
			for (const fire of timers.splice(0)) fire();
		},
	};
};

describe("a station commit", () => {
	test("moves the transaction number, then adopts, and pends until it settles", async () => {
		const { backend, commits, charge, adoptedAt, credits } = parked();
		const before = credits();
		expect(commits.pending).toBe(false);
		backend.hangNextWrite();
		const saved = commits.run("refinery", charge);
		expect(commits.pending).toBe(true);
		expect(commits.isSaving("refinery")).toBe(true);
		expect(commits.isSaving("handover")).toBe(false);
		await Bun.sleep(0);
		expect(credits()).toBe(before);
		backend.release();
		expect(await saved).toBe("committed");
		expect(credits()).toBe(before - FEE);
		expect(adoptedAt).toEqual([8]);
		expect(commits.txSeq).toBe(8);
		expect(commits.pending).toBe(false);
		expect(commits.isSaving("refinery")).toBe(false);
	});

	test("counts as saving when it opens, before anything is written", async () => {
		const { backend, commits, charge } = parked();
		const opened: unknown[] = [];
		await commits.run("handover", {
			...charge,
			opened: () =>
				opened.push([
					commits.isSaving("handover"),
					backend.writeManyCalls.length,
				]),
		});
		expect(opened).toEqual([[true, 0]]);
		expect(backend.writeManyCalls).toHaveLength(1);
	});

	test.each([
		[true, ["live", "lastDocked"]],
		[false, ["live"]],
	] as const)("made docked %s writes %p", async (docked, kinds) => {
		const { backend, commits, charge } = parked({ docked });
		await commits.run("refinery", charge);
		expect(backend.writeManyCalls.map((call) => call.kinds)).toEqual([kinds]);
	});

	test("that failed leaves the number and nothing pending", async () => {
		const { backend, commits, charge, adoptedAt } = parked();
		backend.failNextWrite();
		expect(await commits.run("refinery", charge)).toBe("failed");
		expect(commits.txSeq).toBe(7);
		expect(adoptedAt).toEqual([]);
		expect(commits.pending).toBe(false);
	});

	test("that threw stops saving and rejects", async () => {
		const { commits, charge } = parked();
		const saved = commits.run("refinery", {
			...charge,
			apply: () => {
				throw new Error("the quote changed");
			},
		});
		await expect(saved).rejects.toThrow("the quote changed");
		expect(commits.isSaving("refinery")).toBe(false);
		expect(commits.pending).toBe(false);
	});

	test("answered uncertain still pends, though nobody is saving, until its write lands", async () => {
		const { backend, store, commits, charge, credits, expire } = parked();
		const before = credits();
		backend.hangNextWrite();
		backend.failNextRead();
		const saved = commits.run("refinery", charge);
		await Bun.sleep(0);
		expire();
		expect(await saved).toBe("uncertain");
		expect(commits.isSaving("refinery")).toBe(false);
		expect(commits.pending).toBe(true);
		backend.release();
		await store.settled();
		expect(commits.pending).toBe(false);
		expect(commits.txSeq).toBe(8);
		expect(credits()).toBe(before - FEE);
	});

	test("behind another one answers stale, and each committer is told apart", async () => {
		const { backend, commits, charge, adoptedAt } = parked();
		backend.hangNextWrite();
		const first = commits.run("refinery", charge);
		const second = commits.run("handover", charge);
		expect(commits.isSaving("refinery")).toBe(true);
		expect(commits.isSaving("handover")).toBe(true);
		await Bun.sleep(0);
		backend.release();
		expect(await Promise.all([first, second])).toEqual(["committed", "stale"]);
		expect(adoptedAt).toEqual([8]);
		expect(commits.pending).toBe(false);
	});

	test("is refused at once in a game that cannot save", () => {
		const { commits, charge } = parked({ saves: false });
		const opened: true[] = [];
		expect(
			commits.run("refinery", { ...charge, opened: () => opened.push(true) }),
		).toBeNull();
		expect(opened).toEqual([]);
		expect(commits.pending).toBe(false);
	});
});
