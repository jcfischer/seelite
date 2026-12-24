/**
 * Talking to a ship and a station on the glass, on the running page
 * (`docs/specs/communications.md`). A default-layout probe (#381 D11): it presses
 * keys by name, as the shipped layout binds them.
 * https://github.com/jcfischer/seelite/issues/1575
 */
import { STANDARD_INDEX, installFakePad } from "./lib/fake-pad.mjs";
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
const SHOTS = process.env.COMMS_SHOTS;

try {
	const page = await browser.newPage({
		viewport: { width: 1440, height: 900 },
	});
	watch(page);
	await page.addInitScript(installFakePad);
	await page.goto(gameUrl(origin, { seed: 42 }), { waitUntil: "load" });
	await bootedGame(page);

	const frames = (n = 3) => page.evaluate((count) => window.__frames(count), n);
	const press = async (key) => {
		await page.keyboard.press(key);
		await frames();
	};
	const pad = async (button) => {
		await page.evaluate((i) => window.__pad.hold(i), STANDARD_INDEX[button]);
		await frames(2);
		await page.evaluate((i) => window.__pad.release(i), STANDARD_INDEX[button]);
		await frames();
	};
	const shot = async (name) => {
		if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
	};
	const read = () =>
		page.evaluate(() => {
			const g = window.__seelite;
			const box = document.querySelector("#seelite-comms");
			const text = (s) =>
				[...box.querySelectorAll(s)].map((e) => e.textContent ?? "");
			const shown = !box.hidden;
			const rect = box.getBoundingClientRect();
			return {
				shown,
				state: shown ? box.dataset.state : null,
				title: shown ? text("strong")[0] : null,
				facts: shown ? (text(".cg-facts")[0] ?? "") : "",
				lines: shown ? text("p") : [],
				rows: shown ? text("[data-comms-row]") : [],
				marked: shown ? (text("[data-marked]")[0] ?? null) : null,
				rect: {
					left: rect.left,
					top: rect.top,
					right: rect.right,
					bottom: rect.bottom,
				},
				note: g.comms.shipNote,
				prompt: g.cruisePrompt(null),
				gameTime: g.world.gameTime,
				throttle: g.throttle,
				clearance: g.dockingStateOf(g.stationsByRange()[0].id).clearance.kind,
				focus: document.activeElement?.tagName ?? null,
				waiting: g.comms.radio.calls.length,
				talking: g.comms.radio.talk?.speaker.party.name ?? null,
			};
		});
	const until = async (ok, tries = 200) => {
		let last = await read();
		for (let i = 0; i < tries && !ok(last); i++) {
			await frames(6);
			last = await read();
		}
		return last;
	};
	const talkTo = async () => {
		await press("o");
		const first = await read();
		if (first.rows.length === 0) await press("o");
		return { first, ...(await read()) };
	};
	const closeAll = async () => {
		for (let i = 0; i < 12 && (await read()).shown; i++) {
			const { rows, state } = await read();
			if (state === "talk")
				for (let at = rows.length - 1; at > 0; at--) await press("p");
			await press("o");
		}
		return read();
	};

	await page.evaluate(async () => {
		const g = window.__seelite;
		const { frameAcross } = await import("/src/vec3.ts");
		g.launch();
		for (let i = 0; i < 4000 && g.dock.phase !== "flying"; i++)
			g.step(g.units.MAX_DT);
		window.__comms = {
			beside(id, km) {
				const body = g.bodyFor(id);
				const away = frameAcross({ x: 0, y: 0, z: 1 });
				g.world.ship.pos = {
					x: body.pos.x + away.x * km,
					y: body.pos.y + away.y * km,
					z: body.pos.z + away.z * km,
				};
				g.world.ship.vel = { ...(body.velocity ?? g.world.ship.vel) };
				g.setAttitude({ x: -away.x, y: -away.y, z: -away.z }, g.shipUp());
				g.targetId = id;
			},
			ships: () =>
				[...g.trafficContacts.keys()].filter((id) => g.hailTarget(id)?.crewed),
			talker() {
				return this.ships().find((id) => {
					const at = g.hailTarget(id);
					return !at.attacked && !at.busy;
				});
			},
		};
		g.targetId = null;
	});
	await frames(10);

	const phase = await page.evaluate(() => window.__seelite.dock.phase);
	check("the ship is flying", phase === "flying", phase);

	await press("o");
	const nobody = await read();
	check(
		"a hail with nothing selected gets the ship's own words, on the glass",
		!nobody.shown && !!nobody.note && nobody.prompt === nobody.note,
		`${nobody.note}`,
	);

	const station = await page.evaluate(() => {
		const g = window.__seelite;
		const id = g.stationsByRange()[0].id;
		window.__comms.beside(id, 40);
		return { id, name: g.nameOfStation(id) };
	});
	const opened = await talkTo();
	check(
		"a selected station answers in words",
		opened.state === "talk" &&
			opened.title.startsWith(station.name) &&
			opened.lines.length === 1 &&
			opened.rows.includes("Request docking"),
		JSON.stringify(opened),
	);
	await shot("cockpit-station-talk");
	const before = await read();
	await page.keyboard.down("Shift");
	await frames(20);
	await page.keyboard.up("Shift");
	const after = await read();
	check(
		"the throttle and the clock keep going while they talk",
		after.shown &&
			after.throttle !== before.throttle &&
			after.gameTime > before.gameTime,
		`throttle ${before.throttle} → ${after.throttle}, clock ${before.gameTime} → ${after.gameTime}`,
	);
	await press("p");
	const walked = await read();
	await press("i");
	const back = await read();
	check(
		"P and I walk the mark, with no console in focus",
		walked.marked !== after.marked && back.marked === after.marked,
		`${after.marked} → ${walked.marked} → ${back.marked}; focus ${back.focus}`,
	);

	const both = await page.evaluate(async () => {
		const g = window.__seelite;
		const { COMMS_LINES } = await import("/src/comms.ts");
		const { id } = g.stationsByRange()[0];
		const fresh = g.dockingStateOf(id);
		const said = [];
		const spoken = g.sayComms.bind(g);
		g.sayComms = (line, ...rest) => {
			said.push(COMMS_LINES[line].text);
			return spoken(line, ...rest);
		};
		const told = () => g.comms.radio.talk.heard.at(-1).text;
		g.comms.choose("topic:request-docking");
		const asked = { state: g.dockingStateOf(id), told: told() };
		g.dockingStates.set(id, fresh);
		for (const type of ["keydown", "keyup"])
			window.dispatchEvent(new KeyboardEvent(type, { key: "c", code: "KeyC" }));
		g.sayComms = spoken;
		return {
			fresh: fresh.clearance.kind,
			said,
			asked,
			keyed: { state: g.dockingStateOf(id), told: told() },
		};
	});
	check(
		"Request docking and C give the same clearance, berth and words",
		both.fresh === "none" &&
			both.asked.state.clearance.kind !== "none" &&
			JSON.stringify(both.asked) === JSON.stringify(both.keyed) &&
			both.said.length === 2 &&
			both.said.every((text) => text === both.asked.told),
		JSON.stringify(both),
	);
	await frames();
	const cleared = await read();
	check(
		"and the station's words are on the glass",
		cleared.lines.at(-1)?.endsWith(both.asked.told) === true,
		JSON.stringify(cleared.lines),
	);
	await shot("cockpit-station-cleared");
	await closeAll();

	const ship = await page.evaluate(async () => {
		const g = window.__seelite;
		for (let i = 0; i < 4000 && !window.__comms.talker(); i++) {
			g.step(g.units.MAX_DT);
			if (i % 50 === 0) g.render(g.units.MAX_DT);
		}
		const id = window.__comms.talker();
		if (!id) return null;
		window.__comms.beside(id, 6);
		return { id, name: g.trafficContacts.get(id).name };
	});
	check(
		"a ship that can talk is in the system",
		ship !== null,
		JSON.stringify(ship),
	);
	await frames();
	const hailed = await talkTo();
	check(
		"a selected ship answers in words",
		hailed.state === "talk" &&
			hailed.title.startsWith(ship.name) &&
			hailed.lines.length === 1,
		JSON.stringify(hailed),
	);
	await shot("cockpit-ship-talk");
	const gone = await closeAll();
	check(
		"End leaves the glass clear",
		!gone.shown && gone.talking === null,
		JSON.stringify(gone),
	);

	const everyone = await page.evaluate(() => {
		const g = window.__seelite;
		return window.__comms.ships().map((id) => {
			const { attacked, busy, distanceKm, refusals, speaker } =
				g.hailTarget(id);
			return {
				id,
				attacked,
				busy,
				distanceKm,
				words: [...speaker.opening, ...Object.values(refusals)],
			};
		});
	});
	check(
		"every crewed ship in the sky has an answer or a refusal",
		everyone.length > 0 &&
			everyone.every(({ words }) => words.every((w) => w.length > 0)),
		`${everyone.length} ships, ${everyone.filter((s) => s.busy).length} busy`,
	);

	const ringFor = async () => {
		await page.evaluate((id) => window.__comms.beside(id, 6), ship.id);
		const rang = await page.evaluate(
			(id) => window.__seelite.ringFrom(id),
			ship.id,
		);
		await frames();
		return { rang, ...(await read()) };
	};
	const call = await ringFor();
	check(
		"a call names the caller, the distance and the wait",
		call.rang &&
			call.state === "call" &&
			call.title.startsWith(ship.name) &&
			/is calling · [\d.]+ km · waits \d+ s/.test(call.facts) &&
			call.rows.length === 2,
		JSON.stringify(call),
	);
	await shot("cockpit-call");
	await press("o");
	const answered = await read();
	check("O answers it", answered.state === "talk", JSON.stringify(answered));

	await page.evaluate(() => {
		const g = window.__seelite;
		window.__hull = g.condition;
		g.condition = {
			...g.condition,
			hull: g.condition.hullMax * 0.2,
			sinceStruckS: 0,
		};
	});
	await frames(4);
	const held = await read();
	check(
		"a warning puts the conversation on hold in one line",
		held.state === "hold" && held.rows.length === 0 && held.lines.length === 0,
		JSON.stringify(held),
	);
	await shot("cockpit-hold");
	await page.evaluate(() => {
		window.__seelite.condition = window.__hull;
	});
	const resumed = await until((r) => r.state === "talk", 120);
	check(
		"and it is still there afterwards",
		resumed.state === "talk" && resumed.talking === answered.talking,
		JSON.stringify(resumed),
	);
	await closeAll();

	await ringFor();
	await pad("down");
	const padMark = await read();
	await pad("a");
	const padIgnored = await until((r) => !r.shown);
	check(
		"the pad marks Ignore and ignores the call",
		padMark.marked === "Ignore" &&
			!padIgnored.shown &&
			padIgnored.waiting === 0,
		JSON.stringify({ padMark, padIgnored }),
	);
	await ringFor();
	await pad("a");
	const padAnswered = await read();
	check(
		"the pad answers a call",
		padAnswered.state === "talk",
		JSON.stringify(padAnswered),
	);
	await closeAll();

	await ringFor();
	await page.click('[data-comms-row="ignore"]');
	const clicked = await until((r) => !r.shown);
	check(
		"a click ignores a call",
		!clicked.shown && clicked.waiting === 0,
		JSON.stringify(clicked),
	);

	await page.mouse.click(1000, 300);
	const locked = await page
		.waitForFunction(() => document.pointerLockElement !== null, null, {
			timeout: 5000,
		})
		.then(
			() => true,
			() => false,
		);
	await ringFor();
	await page.mouse.wheel(0, 100);
	await frames();
	const wheeled = await read();
	await page.mouse.wheel(0, -100);
	await frames();
	const unwheeled = await read();
	await page.mouse.click(1000, 300, { button: "middle" });
	await frames();
	const middled = await read();
	check(
		"with the mouse steering, the wheel walks and the middle button answers",
		locked &&
			wheeled.marked === "Ignore" &&
			unwheeled.marked === "Answer" &&
			middled.state === "talk",
		JSON.stringify({
			locked,
			wheeled: wheeled.marked,
			unwheeled: unwheeled.marked,
			middled: middled.state,
		}),
	);
	await closeAll();
	await page.evaluate(() => document.exitPointerLock());

	const clear = (r, others) =>
		others.every(
			(o) =>
				o.right <= r.left ||
				o.left >= r.right ||
				o.bottom <= r.top ||
				o.top >= r.bottom,
		);
	for (const view of ["cockpit", "chase"]) {
		await page.evaluate((v) => {
			window.__seelite.view = v;
		}, view);
		for (const [name, setUp] of [
			["call", () => ringFor()],
			["talk", () => talkTo()],
		]) {
			await setUp();
			await frames(20);
			const { rect, state } = await read();
			const others = await page.evaluate(() => {
				const seen = [
					...document.querySelectorAll(
						"#live-cockpit .lc-request-cue, #seelite-save-badge",
					),
				]
					.map((e) => e.getBoundingClientRect())
					.filter((r) => r.width > 0);
				return [...seen, ...window.__seelite.takenOnGlass()].map((r) => ({
					left: r.left,
					top: r.top,
					right: r.right,
					bottom: r.bottom,
				}));
			});
			check(
				`${view}: the ${name} covers no other text, and stays in the first third`,
				state === name && clear(rect, others) && rect.right <= 480,
				JSON.stringify({ state, rect, others }),
			);
			await shot(`${view}-open-${name}`);
		}
		await closeAll();
	}

	for (const view of ["cockpit", "chase"]) {
		await page.evaluate((v) => {
			window.__seelite.view = v;
		}, view);
		await ringFor();
		const crowded = await page.evaluate(async (v) => {
			const g = window.__seelite;
			const day = g.firstDay;
			if (v === "chase") g.firstDay = "guided";
			const cue = document.createElement("aside");
			cue.className = "lc-request-cue";
			cue.innerHTML =
				"<small>TRACKING</small><strong>Medicine for the outpost</strong>Deliver 4 t to the refinery";
			if (v === "cockpit") document.querySelector("#live-cockpit").append(cue);
			await window.__frames(3);
			const plain = ({ left, top, right, bottom }) => ({
				left,
				top,
				right,
				bottom,
			});
			const seen = {
				block: plain(
					document.querySelector("#seelite-comms").getBoundingClientRect(),
				),
				others: g.takenOnGlass().map(plain),
				cueDrawn: cue.isConnected,
				controls: g.firstDayControlsShown.length,
			};
			cue.remove();
			g.firstDay = day;
			return seen;
		}, view);
		check(
			`${view}: the block makes room for ${view === "cockpit" ? "the tracked request" : "the first day's controls"}`,
			crowded.others.length > 0 && clear(crowded.block, crowded.others),
			JSON.stringify(crowded),
		);
		await closeAll();
	}

	const struck = await page.evaluate(async (first) => {
		const g = window.__seelite;
		const { hailText } = await import("/src/distress.ts");
		const { COMMS_LINES } = await import("/src/comms.ts");
		const said = [];
		const spoken = g.sayComms.bind(g);
		g.sayComms = (line, ...rest) => {
			said.push(COMMS_LINES[line].text);
			return spoken(line, ...rest);
		};
		const tones = [];
		const notify = g.consoleNotify.bind(g);
		g.consoleNotify = (tone, source) => {
			tones.push([tone, source ?? null]);
			return notify(tone, source);
		};
		g.view = "cockpit";
		window.__comms.beside(first, 6);
		const actor = g.trafficActors.find((a) => a.key === first);
		g.hailTrafficCarrier(actor);
		g.sayComms = spoken;
		g.consoleNotify = notify;
		const store = g.trafficReadout().hails.at(-1);
		return {
			said,
			tones,
			store,
			want: hailText(actor.callsign),
			ceaseFire: COMMS_LINES.ceaseFire.text,
			block: g.comms.block(),
		};
	}, ship.id);
	check(
		"a struck carrier's hail keeps its words and its sound, and rings no call",
		JSON.stringify(struck.store ?? "").includes(struck.want) &&
			struck.said.join() === struck.ceaseFire &&
			JSON.stringify(struck.tones) === '[["message","hail"]]' &&
			struck.block === null,
		JSON.stringify(struck),
	);
} finally {
	await browser.close();
}
exit();
