/**
 * A raider in cruise asks for cargo on the Courier's right screen, and each
 * reply does what it says, on the running page (`docs/specs/communications.md`
 * T37). Pictures go to `DEMAND_SHOTS`. A default-layout probe (#381 D11): it
 * presses keys by name, as the shipped layout binds them.
 * https://github.com/jcfischer/seelite/issues/1577
 */
import { courierDeckDrawn } from "./lib/courier-deck-probe.mjs";
import { installCruiseLeg } from "./lib/cruise-page.mjs";
import { installFakePad } from "./lib/fake-pad.mjs";
import { gameUrl } from "./lib/game-url.mjs";
import {
	bootedGame,
	guardedOrigin,
	launchChromium,
	tally,
} from "./probe-guard.mjs";

const origin = await guardedOrigin(
	process.env.PROBE_ORIGIN ?? process.argv[2] ?? "http://localhost:5173",
);
const { check, watch, exit } = tally();
const browser = await launchChromium();
const SHOTS = process.env.DEMAND_SHOTS;

try {
	const page = await browser.newPage({
		viewport: { width: 1440, height: 900 },
	});
	watch(page);
	await page.addInitScript(installFakePad);
	await page.goto(gameUrl(origin, { seed: 42 }), { waitUntil: "load" });
	await bootedGame(page);
	await courierDeckDrawn(page);
	await page.evaluate(installCruiseLeg);
	const lines = await page.evaluate(async () => {
		const { DEMAND_ANSWERS, PILOT_VOICES } = await import(
			"/src/pilot-lines.ts"
		);
		const { RAIDER_DEMAND_WAIT_S } = await import("/src/conversation.ts");
		return {
			...DEMAND_ANSWERS,
			demand: PILOT_VOICES.demand.opening,
			waitS: RAIDER_DEMAND_WAIT_S,
		};
	});

	const frames = (n = 6) => page.evaluate((count) => window.__frames(count), n);
	const shot = async (name) => {
		if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
	};
	const press = async (key) => {
		await page.keyboard.press(key);
		await frames();
	};
	const read = () =>
		page.evaluate(async () => {
			const g = window.__seelite;
			g.mfd.last = 0;
			await window.__frames(2);
			const face = document.querySelector("#radio");
			const shown = !face.hidden && face.checkVisibility();
			const said = (s) =>
				shown
					? [...face.querySelectorAll(s)].map((e) => e.textContent ?? "")
					: [];
			const inside = [...face.querySelectorAll("p, .say")].every(
				(e) => e.scrollWidth <= e.clientWidth + 1,
			);
			return {
				phase: g.encounter?.phase ?? null,
				waitLeftS: g.encounter?.waitLeftS ?? null,
				regime: g.regime,
				state: shown ? face.dataset.state : null,
				name: said(".name")[0] ?? null,
				line: said("p")[0] ?? null,
				held: said(".held")[0] ?? null,
				rows: said("[data-comms-row] .say"),
				marked: said("[data-marked] .say")[0] ?? null,
				replies: g.comms.screen()?.rows.map((row) => row.say) ?? [],
				inside,
				cargo: g.commander.cargo,
				standing: g.legalStanding(),
				status: JSON.stringify(g.legalStatus()),
			};
		});
	const until = async (ok, tries = 400) => {
		let last = await read();
		for (let i = 0; i < tries && !ok(last); i++) {
			await frames(4);
			last = await read();
		}
		return last;
	};
	const cruiseWith = (cargo, near) =>
		page.evaluate(
			async ({ cargo, near }) => {
				const g = window.__seelite;
				const { DISTRESS_RANGE_KM } = await import("/src/distress.ts");
				const { STATION_LAWFUL } = await import("/src/station.ts");
				const { regime } = window.__cruiseLeg();
				g.commander = { ...g.commander, cargo, accounting: undefined };
				g.trafficContacts.clear();
				const station = g
					.earshotStations()
					.find(({ type }) => STATION_LAWFUL[type]);
				const away = DISTRESS_RANGE_KM * (near ? 0.9 : 40);
				g.world.ship.pos = { ...station.pos, y: station.pos.y + away };
				g.forceRaider("ahead", 0.2, 6, true);
				return regime;
			},
			{ cargo, near },
		);
	const asked = async (cargo, near = false) => {
		const regime = await cruiseWith(cargo, near);
		return { ...(await until((r) => r.phase === "demand")), from: regime };
	};
	const say = async (words) => {
		for (let i = 0; i < 6 && (await read()).marked !== words; i++)
			await press("p");
		const { marked } = await read();
		if (marked === words) await press("o");
		return marked === words;
	};

	const first = await asked({ Food: 6, Machinery: 9 });
	await shot("demand");
	const [refuse, give, bluff, end] = first.replies;
	check(
		"a raider in cruise asks at once, with its replies beside it and inside the screen",
		first.phase === "demand" &&
			first.regime === "cruise" &&
			first.line === lines.demand &&
			first.replies.length === 4 &&
			give === "Take the 9 t of machinery." &&
			end === "End the call" &&
			first.marked === refuse &&
			first.inside,
		JSON.stringify(first),
	);
	for (const words of [give, bluff, end]) {
		await press("p");
		const at = await read();
		check(
			`the reply "${words}" can be marked and fits`,
			at.marked === words && at.inside,
			JSON.stringify(at),
		);
	}
	await shot("demand-last-replies");

	await say(refuse);
	const refused = await read();
	await shot("refused");
	check(
		"refused, it answers and tries for its lock, and the cargo stays",
		refused.line === lines.refused &&
			refused.phase === "contest" &&
			refused.cargo.Machinery === 9,
		JSON.stringify(refused),
	);
	const fought = await until((r) => r.phase === "duel");
	check(
		"the contest runs on to the interdiction of today",
		fought.phase === "duel" && fought.regime === "normal",
		JSON.stringify(fought),
	);

	const rich = await asked({ Food: 6, Machinery: 9 });
	const could = await say(give);
	const given = await read();
	await shot("given");
	check(
		"given the largest lot, it says so and goes, and nothing else is missing",
		rich.phase === "demand" &&
			could &&
			given.line === lines.given &&
			given.phase === null &&
			given.cargo.Machinery === undefined &&
			given.cargo.Food === 6,
		JSON.stringify(given),
	);
	await page.waitForTimeout(1000 * 5);
	const after = await read();
	check(
		"the pilot is still in cruise, with no raider and the same record as before",
		after.phase === null &&
			after.regime === "cruise" &&
			after.standing === first.standing &&
			after.status === first.status,
		JSON.stringify({ after, before: first.status }),
	);

	const poor = await asked({ Food: 4 });
	await shot("nothing-to-give");
	check(
		"a pilot with no lot worth taking is not offered to give one",
		poor.phase === "demand" &&
			poor.replies.length === 3 &&
			!poor.replies.some((words) => words.startsWith("Take the")),
		JSON.stringify(poor),
	);
	await say(bluff);
	const caught = await read();
	await shot("bluff-fails");
	check(
		"a bluff with nobody near fails, and the contest starts",
		caught.line === lines.caught && caught.phase === "contest",
		JSON.stringify(caught),
	);

	const heard = await asked({ Food: 6 }, true);
	await say(bluff);
	const believed = await read();
	await shot("bluff-works");
	check(
		"a bluff works where a lawful station could hear, and the raider goes",
		heard.phase === "demand" &&
			believed.line === lines.believed &&
			believed.phase === null &&
			believed.cargo.Food === 6,
		JSON.stringify({ heard, believed }),
	);

	await asked({ Food: 6 });
	await page.evaluate(() => window.__seelite.comms.warningSounded());
	const held = await until((r) => r.state === "hold", 20);
	await frames(60);
	const later = await read();
	await shot("held-by-a-warning");
	check(
		"a warning puts the demand on hold and stops the count",
		held.state === "hold" &&
			later.state === "hold" &&
			later.phase === "demand" &&
			later.waitLeftS === held.waitLeftS,
		JSON.stringify({ held, later }),
	);
	const back = await until((r) => r.state === "talk");
	await press("v");
	const aside = await page.evaluate(() => window.__seelite.view);
	const chase = await read();
	await frames(60);
	const unseen = await read();
	await shot("chase-view");
	check(
		"the demand comes back after the warning, and its count goes on in chase view",
		back.line === lines.demand &&
			back.replies.length === 4 &&
			aside === "chase" &&
			unseen.waitLeftS < chase.waitLeftS,
		JSON.stringify({ back, aside, chase, unseen }),
	);
	await press("v");
	const silent = await until((r) => r.phase !== "demand", 1000);
	await shot("silence");
	check(
		`${lines.waitS} seconds without an answer are a refusal`,
		silent.phase === "contest" &&
			silent.waitLeftS <= 0 &&
			silent.line === lines.silent,
		JSON.stringify(silent),
	);

	await until((r) => r.phase === "duel");
	await cruiseWith({ Food: 6 }, false);
	await press("v");
	const looked = await until((r) => r.phase !== "inbound");
	check(
		"a raider makes no demand on a pilot who cannot see the right screen",
		looked.phase === "contest" && looked.replies.length === 0,
		JSON.stringify(looked),
	);
	await press("v");
} finally {
	await browser.close();
}
exit();
