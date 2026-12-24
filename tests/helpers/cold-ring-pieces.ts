import { strict as assert } from "node:assert";
import { parentPort, Worker } from "node:worker_threads";
import { ringHeightfield } from "../../src/ring-ice";
import { prebuildRingPieces, ringPieces } from "../../src/ring-pieces";
import type { RockPieces } from "../../src/rock-pieces";

async function checkCache() {
	const first = { shapeSeed: 1 };
	const h = ringHeightfield(first);
	h.res = 1;
	h.r = new Float32Array(6).fill(0.65);
	assert.throws(() => ringPieces(first), /Rock pieces for ring ice 1: face/);
	h.res = 10;
	h.r = new Float32Array(6 * 10 * 10).fill(0.65);
	const early = ringPieces(first);
	assert.equal(early.res, 10);
	const queued: number[] = [];
	const replies = new Map<number, RockPieces>();
	let raced: RockPieces | undefined;
	await prebuildRingPieces(async (k, field) => {
		queued.push(k);
		assert.equal(field, ringHeightfield({ shapeSeed: k }));
		if (k === 3) {
			field.res = 10;
			field.r = new Float32Array(6 * 10 * 10).fill(0.65);
			raced = ringPieces({ shapeSeed: k });
		}
		const reply = { res: field.res } as RockPieces;
		replies.set(k, reply);
		return reply;
	});
	assert.equal(ringPieces(first), early);
	assert.equal(ringPieces({ shapeSeed: 3 }), raced);
	for (const k of [0, 2, 4])
		assert.equal(ringPieces({ shapeSeed: k }), replies.get(k));
	await prebuildRingPieces(async () => {
		throw new Error("rebuilt a warm family");
	});
	return queued;
}

if (parentPort) {
	const port = parentPort;
	void checkCache().then(
		(ids) => port.postMessage(ids),
		(error) => {
			throw error;
		},
	);
}
export function coldRingCache() {
	return new Promise<number[]>((resolve, reject) => {
		const worker = new Worker(new URL(import.meta.url));
		worker.once("message", resolve);
		worker.once("error", reject);
		worker.once("exit", (code) =>
			reject(new Error("ring worker exited without a report: " + code)),
		);
	});
}
