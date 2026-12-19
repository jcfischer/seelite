import { describe, expect, test } from "bun:test";
import {
	DEATH_FRAME_KEY,
	DEATH_FRAME_MIN_MS,
	deathFrame,
	deathFrameRemainingMs,
	leaveDeathFrame,
	takeDeathFrame,
} from "../src/death-frame";
import type { MarkStore } from "../src/boot-piece";

const memory = (): MarkStore => {
	const items = new Map<string, string>();
	return {
		getItem: (key) => items.get(key) ?? null,
		setItem: (key, value) => void items.set(key, value),
		removeItem: (key) => void items.delete(key),
	};
};

describe("the death frame (node #1412)", () => {
	test("a restored destruction carries its cause and beacon through reload", () => {
		expect(
			deathFrame("destroyed", "restored", "Shot down by Nightjar."),
		).toEqual({
			lines: ["Shot down by Nightjar.", "Your beacon is transmitting."],
			action: "reload",
		});
	});

	test("a restored eject has its own cause", () => {
		expect(deathFrame("eject", "restored").lines).toEqual([
			"You ejected.",
			"Your beacon is transmitting.",
		]);
	});

	test("permadeath waits with no answer; an unsaved boot waits with only the cause", () => {
		expect(deathFrame("destroyed", "permadeath", "Flew into Sol.")).toEqual({
			lines: ["Flew into Sol.", "No one answers your beacon."],
			action: "wait",
		});
		expect(deathFrame("destroyed", "unsaved", "Flew into Sol.")).toStrictEqual({
			lines: ["Flew into Sol."],
			action: "wait",
		});
	});

	test("a destruction with no recorded cause still says what happened", () => {
		expect(deathFrame("destroyed", "unsaved").lines).toStrictEqual([
			"Your ship was destroyed.",
		]);
	});

	test("a carry holding only the cause is shown", () => {
		const store = memory();
		const carried = { lines: ["You ejected."], startedAt: 1 };
		leaveDeathFrame(store, carried);
		expect(takeDeathFrame(store)).toStrictEqual(carried);
	});

	test("restore failure states the error without rescue fiction", () => {
		expect(deathFrame("eject", { fault: "Storage is full." })).toEqual({
			lines: ["You ejected.", "Storage is full."],
			action: "wait",
		});
	});

	test("the text and original display time are taken once, even across a later manual reload", () => {
		const store = memory();
		const carried = {
			lines: deathFrame("eject", "restored").lines,
			startedAt: 500,
		};
		leaveDeathFrame(store, carried);
		expect(takeDeathFrame(store)).toEqual(carried);
		expect(takeDeathFrame(store)).toBeNull();
	});

	test("only the remainder of two seconds is owed after reload", () => {
		expect(DEATH_FRAME_MIN_MS).toBe(2000);
		expect(deathFrameRemainingMs(1000, 1750)).toBe(1250);
		expect(deathFrameRemainingMs(1000, 3000)).toBe(0);
		expect(deathFrameRemainingMs(1000, 4500)).toBe(0);
		expect(deathFrameRemainingMs(2000, 1000)).toBe(DEATH_FRAME_MIN_MS);
	});
	test("a carry prepared during the outside shot preserves that its reading has not started", () => {
		const store = memory();
		const frame = {
			lines: ["Your beacon is transmitting."],
			startedAt: 1,
			unseen: true as const,
		};
		leaveDeathFrame(store, frame);
		expect(takeDeathFrame(store)).toEqual(frame);
	});

	test("missing or refusing session storage cannot prevent restoring or reloading", () => {
		const carried = {
			lines: ["You ejected.", "Your beacon is transmitting."],
			startedAt: 1,
		};
		const refusing: MarkStore = {
			getItem: () => {
				throw Error("denied");
			},
			setItem: () => {
				throw Error("denied");
			},
			removeItem: () => {
				throw Error("denied");
			},
		};
		for (const store of [null, refusing]) {
			expect(() => leaveDeathFrame(store, carried)).not.toThrow();
			expect(takeDeathFrame(store)).toBeNull();
		}
		const store = memory();
		leaveDeathFrame(store, carried);
		expect(
			takeDeathFrame({ ...store, removeItem: refusing.removeItem }),
		).toBeNull();
	});

	test("malformed carry is discarded, never shown", () => {
		for (const invalid of [
			"{",
			"null",
			"{}",
			'{"lines":[1],"startedAt":1}',
			'{"lines":[],"startedAt":1}',
			'{"lines":["x"],"startedAt":"1"}',
			'{"lines":["x"],"startedAt":1e999}',
			'{"lines":["x"]}',
			'{"lines":"x","startedAt":1}',
			'{"lines":["x",1],"startedAt":1}',
			'{"lines":["x","y","z"],"startedAt":1}',
			"",
		]) {
			const store = memory();
			store.setItem(DEATH_FRAME_KEY, invalid);
			expect(takeDeathFrame(store)).toBeNull();
			expect(store.getItem(DEATH_FRAME_KEY)).toBeNull();
		}
	});
});
