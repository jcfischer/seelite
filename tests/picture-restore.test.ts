import { describe, expect, test } from "bun:test";
import { PICTURE_TEXT, PictureRestore } from "../src/picture-restore";

function player(patienceMs?: number) {
	const shown: (string | null)[] = [];
	const ends: ((whole: boolean) => void)[] = [];
	let ready = 0;
	const picture = new PictureRestore(
		{ restore: () => new Promise<boolean>((end) => ends.push(end)) },
		(text) => shown.push(text),
		() => ready++,
		patienceMs,
	);
	return { picture, shown, ends, ready: () => ready };
}

describe("the player while the picture is lost", () => {
	test("the clock is held from the loss until every image is back", async () => {
		const p = player();
		p.picture.lost();
		expect(p.picture.held).toBe(true);
		const done = p.picture.restored();
		expect(p.picture.held).toBe(true);
		p.ends[0](true);
		await done;
		expect(p.picture.held).toBe(false);
		expect(p.shown.at(-1)).toBeNull();
		expect(p.ready()).toBe(1);
	});

	test("a second loss keeps it held until the second restore ends", async () => {
		const p = player();
		p.picture.lost();
		const first = p.picture.restored();
		p.picture.lost();
		p.ends[0](true);
		await first;
		expect(p.picture.held).toBe(true);
		const second = p.picture.restored();
		p.ends[1](true);
		await second;
		expect(p.picture.held).toBe(false);
		expect(p.ready()).toBe(1);
	});

	test("an image that stayed lost is said, and the game goes on", async () => {
		const p = player();
		p.picture.lost();
		const done = p.picture.restored();
		p.ends[0](false);
		await done;
		expect(p.picture.held).toBe(false);
		expect(p.shown.at(-1)).toBe(PICTURE_TEXT.partial);
	});

	test("no new context: the line asks for a reload", async () => {
		const p = player(1);
		p.picture.lost();
		await new Promise((r) => setTimeout(r, 20));
		expect(p.shown.at(-1)).toBe(PICTURE_TEXT.gone);
	});
});
