import { expect, test } from "bun:test";
import ts from "typescript";
import { raiderInSights } from "../src/duel";
import { onTargetMark, raiderCueTone } from "../src/duel-hud";
import { clampToCone, GIMBAL_CONE_RAD } from "../src/gimbal";
import { RELAY_INTEGRITY, relayInSights } from "../src/pirate-relay";
import { tenderInSights } from "../src/relay-tender";
import { fullCondition } from "../src/ship-condition";
import { trafficInSights } from "../src/traffic-engagement";
import { type Vec3, v3 } from "../src/vec3";
import {
	gameClass,
	gameMethodSource,
	gameMethods,
	mainSource,
} from "./lib/game-methods";

const FORWARD = v3(0, 0, -1);
const AHEAD = v3(0, 0, -1);
const ABEAM = v3(1, 0, -1);
const TRAFFIC_KEY = "7:trade:3";

const STUBBED = {
	weaponAim: () => FORWARD,
	weaponOrigin: () => v3(),
	laserTriggerHeld: () => false,
	play: () => {},
};

function markSource(): string {
	const draw = gameClass?.members.find(
		(m): m is ts.MethodDeclaration =>
			ts.isMethodDeclaration(m) && m.name.getText(mainSource) === "drawMarkers",
	);
	const statements = [...(draw?.body?.statements ?? [])];
	const declares = (name: string) =>
		statements.findIndex(
			(s) =>
				ts.isVariableStatement(s) &&
				s.declarationList.declarations.some(
					(d) => d.name.getText(mainSource) === name,
				),
		);
	const from = declares("raiderSelected");
	const to = declares("onTarget");
	if (from < 0 || to < from) throw new Error("Missing the on-target mark");
	return statements
		.slice(from, to + 1)
		.map((s) => s.getText(mainSource))
		.join("\n");
}

const MARK = markSource();

function reachedMethods(sources: string[]): string[] {
	const members = new Set(
		gameClass?.members
			.filter(ts.isMethodDeclaration)
			.map((m) => m.name.getText(mainSource)),
	);
	const reached = new Set<string>();
	const queue = [...sources];
	for (let text = queue.pop(); text !== undefined; text = queue.pop())
		for (const [, name] of text.matchAll(/this\.([A-Za-z]+)\(/g)) {
			if (!members.has(name) || name in STUBBED || reached.has(name)) continue;
			if (name === "targetBody" || name === "trafficActorByKey") continue;
			reached.add(name);
			queue.push(gameMethodSource(name));
		}
	return [...reached];
}

let gimbalDir: Vec3 | null = null;
let heard: { target: unknown } | null = null;
const BINDINGS = {
	FLOOR_TONE_FILL: {},
	GIMBAL_CONE_RAD,
	HEAT_LOCK: 1,
	RELAY_INTEGRITY,
	WEAPON_SOUND: { arms: {} },
	clampToCone,
	directionTo: (_from: Vec3, to: Vec3) => to,
	onTargetMark,
	raiderCueTone,
	raiderInSights,
	relayInSights,
	stepGimbal: (aim: Vec3, _bore: Vec3, dir: Vec3 | null) => {
		gimbalDir = dir;
		return aim;
	},
	tenderInSights,
	trafficInSights,
	weaponSound: (state: unknown, reading: { target: unknown }) => {
		heard = reading;
		return { state, mix: {}, cues: [] };
	},
};

const READERS = ["selectedTargetCondition", "stepGunGimbal", "stepWeaponSound"];
const prototype = gameMethods(
	[
		...new Set([
			...READERS,
			...reachedMethods([MARK, ...READERS.map(gameMethodSource)]),
		]),
	],
	BINDINGS,
);
const readMark = new Function(
	...Object.keys(BINDINGS),
	`return function (selectedBody) { ${MARK}\nreturn onTarget; }`,
)(...Object.values(BINDINGS));

const relayWith = (over: Record<string, unknown> = {}) => ({
	condition: null,
	hull: RELAY_INTEGRITY,
	tenderCondition: fullCondition("courier"),
	...over,
});

function read(over: Record<string, unknown>, pos: Vec3 | null = AHEAD) {
	const subject = Object.assign(Object.create(prototype), {
		...STUBBED,
		condition: fullCondition("courier"),
		targetId: "selected",
		raiderListed: false,
		raiderContact: { id: "raider" },
		relayListed: false,
		relayContact: { id: "relay" },
		pirateRelay: relayWith(),
		tenderListed: false,
		tenderContact: { id: "tender" },
		trafficContacts: new Map(),
		trafficEngagements: new Map(),
		trafficActorByKey: () => undefined,
		...over,
	});
	const body = pos && { id: subject.targetId, name: "", pos };
	subject.targetBody = () => body;
	gimbalDir = null;
	heard = null;
	subject.stepGunGimbal(0.1);
	subject.stepWeaponSound(0.1, { fired: false, sound: false });
	return {
		pulls: gimbalDir !== null,
		onTarget: readMark.call(subject, body),
		condition: subject.selectedTargetCondition(),
		heard: (heard as { target: unknown } | null)?.target,
	};
}

const NOTHING = { pulls: false, onTarget: false, condition: null, heard: null };
const struck = {
	...fullCondition("courier"),
	fore: 12,
	aft: 34,
	hull: 56,
	sinceStruckS: 1.5,
};
const heardStruck = (id: string) => ({
	id,
	fore: 12,
	aft: 34,
	hull: 56,
	sinceStruckS: 1.5,
});

const raider = (phase: string, condition: unknown = struck) => ({
	targetId: "raider",
	raiderListed: true,
	encounter: { phase, raider: condition ? { condition } : null },
});
const relay = (condition: string) => ({
	targetId: "relay",
	relayListed: true,
	pirateRelay: relayWith({ condition, hull: 40 }),
});
const tender = {
	targetId: "tender",
	tenderListed: true,
	pirateRelay: relayWith({ tenderCondition: struck }),
};
const carrier = (engaged: boolean, actor = true) => ({
	targetId: TRAFFIC_KEY,
	trafficContacts: new Map([[TRAFFIC_KEY, {}]]),
	trafficEngagements: new Map(
		engaged ? [[TRAFFIC_KEY, { condition: struck }]] : [],
	),
	trafficActorByKey: (key: string) =>
		actor && key === TRAFFIC_KEY ? { hullId: "freighter" } : undefined,
});

test("a dueling raider pulls the gimbal, shows its condition and earns the mark", () => {
	const all = {
		pulls: true,
		onTarget: true,
		condition: struck,
		heard: heardStruck("raider"),
	};
	expect(read(raider("duel"))).toEqual(all);
	expect(read(raider("duel"), ABEAM)).toEqual({ ...all, onTarget: false });
});

test("a contesting raider earns no mark and still pulls the gimbal", () => {
	expect(read(raider("contest"))).toEqual({
		pulls: true,
		onTarget: false,
		condition: struck,
		heard: heardStruck("raider"),
	});
});

test("a raider with no fight state pulls the gimbal and shows nothing", () => {
	const bare = { ...NOTHING, pulls: true };
	expect(read(raider("contest", null))).toEqual(bare);
	expect(read({ ...raider("duel"), encounter: null })).toEqual(bare);
	expect(read({ ...raider("duel"), raiderListed: false })).toEqual(NOTHING);
});

test("an operational relay has hull, no shields and no strike clock", () => {
	const all = {
		pulls: true,
		onTarget: true,
		condition: { fore: 0, aft: 0, shieldMax: 0, hull: 40 },
		heard: { id: "relay", fore: 0, aft: 0, hull: 40, sinceStruckS: null },
	};
	const on = read(relay("operational"));
	expect(on).toMatchObject(all);
	expect(on.condition.hullMax).toBe(RELAY_INTEGRITY);
	expect(read(relay("operational"), ABEAM)).toMatchObject({
		...all,
		onTarget: false,
	});
});

test("a relay wreck is selectable and is nothing to shoot at", () => {
	expect(read(relay("destroyed"))).toEqual(NOTHING);
	expect(read(relay("repairing"))).toEqual(NOTHING);
	expect(read({ ...relay("operational"), pirateRelay: relayWith() })).toEqual(
		NOTHING,
	);
	expect(read({ ...relay("operational"), relayListed: false })).toEqual(
		NOTHING,
	);
});

test("the relay's tender reads as a ship", () => {
	const all = {
		pulls: true,
		onTarget: true,
		condition: struck,
		heard: heardStruck("tender"),
	};
	expect(read(tender)).toEqual(all);
	expect(read(tender, ABEAM)).toEqual({ ...all, onTarget: false });
	expect(read({ ...tender, tenderListed: false })).toEqual(NOTHING);
});

test("an ordinary carrier shows a condition only once it is engaged", () => {
	const all = {
		pulls: true,
		onTarget: true,
		condition: struck,
		heard: heardStruck(TRAFFIC_KEY),
	};
	expect(read(carrier(true))).toEqual(all);
	expect(read(carrier(true), ABEAM)).toEqual({ ...all, onTarget: false });
	expect(read(carrier(false))).toEqual({
		...all,
		condition: null,
		heard: null,
	});
});

test("a carrier with no actor pulls the gimbal and earns no mark", () => {
	expect(read(carrier(true, false))).toEqual({
		pulls: true,
		onTarget: false,
		condition: struck,
		heard: heardStruck(TRAFFIC_KEY),
	});
});

test("a target with no body moves nothing and earns no mark", () => {
	for (const kind of [
		raider("duel"),
		relay("operational"),
		tender,
		carrier(true),
	])
		expect(read(kind, null)).toMatchObject({ pulls: false, onTarget: false });
});

test("a station, or no selection, is nothing to shoot at", () => {
	expect(read({ targetId: "station" })).toEqual(NOTHING);
	expect(read({ targetId: null }, null)).toEqual(NOTHING);
});
