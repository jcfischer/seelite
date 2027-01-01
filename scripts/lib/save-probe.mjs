import { guardedOrigin, launchChromium, tally } from "../probe-guard.mjs";

export const SEED = 42;

export async function openSaveProbe(firstSection) {
	const ORIGIN =
		process.env.PROBE_ORIGIN ?? process.argv[2] ?? "http://localhost:5173";
	await guardedOrigin(ORIGIN);
	const browser = await launchChromium();
	let sectionName = firstSection;
	let sectionStarted = performance.now();
	const section = (name) => {
		console.log(
			`  section: ${sectionName}: ${((performance.now() - sectionStarted) / 1000).toFixed(3)} s`,
		);
		sectionName = name;
		sectionStarted = performance.now();
	};
	return { ORIGIN, browser, ...tally(), section };
}
