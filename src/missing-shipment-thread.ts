import type { MissingShipment, MissingShipmentInput } from "./missing-shipment";

/** One selection in a module Worker. `found` is null when the Worker cannot
 *  start or fails; `close` abandons the selection. */
export function missingShipmentThread(input: MissingShipmentInput): {
	found: Promise<MissingShipment | null>;
	close: () => void;
} {
	let worker: Worker;
	try {
		worker = new Worker(
			new URL("./missing-shipment.worker.ts", import.meta.url),
			{ type: "module" },
		);
	} catch (error) {
		console.warn("missing shipment worker did not start", error);
		return { found: Promise.resolve(null), close: () => {} };
	}
	const found = new Promise<MissingShipment | null>((resolve) => {
		worker.onmessage = (e: MessageEvent<MissingShipment | null>) => {
			worker.terminate();
			resolve(e.data);
		};
		worker.onerror = (e) => {
			console.warn(`missing shipment worker: ${e.message}`);
			worker.terminate();
			resolve(null);
		};
		worker.postMessage(input);
	});
	return { found, close: () => worker.terminate() };
}
