import { describe, expect, test } from "bun:test";
import { EJECT_WARNING_HULL } from "../src/death-cost";
import type { DockPhase } from "../src/dock-session";
import {
	EJECT_HOLD_S,
	EJECT_IDLE,
	EJECT_REFUSED_S,
	EJECT_REFUSED_TEXT,
} from "../src/eject";
import {
	EjectControl,
	type EjectHost,
	type EjectRefusedRow,
} from "../src/eject-control";

const fixture = (
	over: Partial<{
		phase: DockPhase;
		opening: boolean;
		headTurned: boolean;
		held: boolean;
		down: boolean;
		pod: boolean;
		permadeath: boolean;
		alive: boolean;
		hull: number;
		hostile: number;
		dead: boolean;
	}> = {},
) => {
	const state = {
		phase: "flying" as DockPhase,
		opening: false,
		headTurned: false,
		held: true,
		down: true,
		pod: true,
		permadeath: false,
		alive: true,
		hull: 100,
		hostile: 0,
		dead: false,
		refused: { text: "", left: 0, phase: null } as EjectRefusedRow,
		refusedDocked: 0,
		warned: 0,
		launched: 0,
		gameTime: 42,
		now: 1234,
		...over,
	};
	const host: EjectHost = {
		refused: () => state.refused,
		setRefused: (row) => {
			state.refused = row;
		},
		phase: () => state.phase,
		openingActive: () => state.opening,
		headTurned: () => state.headTurned,
		held: () => state.held,
		down: () => state.down,
		podFitted: () => state.pod,
		permadeath: () => state.permadeath,
		alive: () => state.alive,
		hull: () => state.hull,
		hostileDamagePerS: () => state.hostile,
		refuseDocked: () => {
			state.refusedDocked++;
		},
		warn: () => {
			state.warned++;
		},
		dead: () => state.dead,
		gameTime: () => state.gameTime,
		now: () => state.now,
		launchPod: () => {
			state.launched++;
		},
	};
	return { control: new EjectControl(host), state };
};

const SPENT = { heldS: 0, spent: true };

describe("the eject hold", () => {
	test("starts idle, focused, with nothing counted or due", () => {
		const { control } = fixture();
		expect(control.hold).toEqual(EJECT_IDLE);
		expect(control.windowFocused).toBe(true);
		expect(control.count).toBe(0);
		expect(control.last).toBeNull();
		expect(control.warningDue).toBe(false);
		expect(control.warningsSaid).toBe(0);
	});

	test("fills while the control is held, and a whole hold ejects once", () => {
		const { control, state } = fixture();
		control.step(0.25);
		expect(control.hold).toEqual({ heldS: 0.25, spent: false });
		expect(state.launched).toBe(0);
		control.step(EJECT_HOLD_S);
		expect(control.hold.spent).toBe(true);
		expect(control.count).toBe(1);
		expect(control.last).toEqual({ gameTime: 42, atMs: 1234 });
		expect(state.launched).toBe(1);
		control.step(1);
		expect(control.count).toBe(1);
	});

	test("does not fill without focus, with the head turned, or let go", () => {
		for (const over of [{ headTurned: true }, { held: false }]) {
			const { control } = fixture(over);
			control.step(EJECT_HOLD_S);
			expect(control.hold).toEqual(EJECT_IDLE);
			expect(control.count).toBe(0);
		}
		const { control } = fixture();
		control.loseFocus();
		control.step(EJECT_HOLD_S);
		expect(control.count).toBe(0);
		control.regainFocus();
		expect(control.windowFocused).toBe(true);
		control.step(EJECT_HOLD_S);
		expect(control.count).toBe(1);
	});

	test("a spent hold stays spent while the control is still down", () => {
		const { control, state } = fixture();
		control.step(EJECT_HOLD_S);
		state.held = false;
		control.step(0.1);
		expect(control.hold).toEqual(SPENT);
		state.down = false;
		control.step(0.1);
		expect(control.hold).toEqual(EJECT_IDLE);
	});

	test("idling keeps only a spent hold that is down", () => {
		const { control, state } = fixture();
		control.step(0.25);
		control.idle();
		expect(control.hold).toEqual(EJECT_IDLE);
		control.hold = { heldS: 0.75, spent: true };
		control.idle();
		expect(control.hold).toEqual(SPENT);
		state.down = false;
		control.idle();
		expect(control.hold).toEqual(EJECT_IDLE);
	});

	test("losing focus idles the hold", () => {
		const { control } = fixture();
		control.step(0.25);
		control.loseFocus();
		expect(control.windowFocused).toBe(false);
		expect(control.hold).toEqual(EJECT_IDLE);
	});

	test("the opening idles the hold and never ejects", () => {
		const { control, state } = fixture({ opening: true });
		control.hold = { heldS: 0.5, spent: true };
		control.step(EJECT_HOLD_S);
		expect(control.hold).toEqual(SPENT);
		expect(state.launched).toBe(0);
		control.hold = { heldS: 0.5, spent: false };
		control.step(EJECT_HOLD_S);
		expect(control.hold).toEqual(EJECT_IDLE);
	});

	test("an eject on a ship already dead does nothing", () => {
		const { control, state } = fixture({ dead: true });
		control.eject();
		expect(control.count).toBe(0);
		expect(control.last).toBeNull();
		expect(state.launched).toBe(0);
	});
});

describe("an eject refused", () => {
	test("docked, it is said on the glass and on the console", () => {
		const { control, state } = fixture({ phase: "docked" });
		control.step(0.1);
		expect(state.refused).toEqual({
			text: EJECT_REFUSED_TEXT.docked,
			left: EJECT_REFUSED_S,
			phase: "docked",
		});
		expect(state.refusedDocked).toBe(1);
		expect(control.hold).toEqual({ heldS: 0, spent: true });
		expect(state.launched).toBe(0);
	});

	test("anywhere else, only on the glass", () => {
		for (const [over, refusal] of [
			[{ phase: "arriving" as DockPhase }, "arriving"],
			[{ pod: false }, "no-pod"],
		] as const) {
			const { control, state } = fixture(over);
			control.step(0.1);
			expect(state.refused.text).toBe(EJECT_REFUSED_TEXT[refusal]);
			expect(state.refused.left).toBe(EJECT_REFUSED_S);
			expect(state.refusedDocked).toBe(0);
			expect(control.count).toBe(0);
			expect(state.launched).toBe(0);
		}
	});

	test("fades while its phase lasts and goes when the phase changes", () => {
		const { control, state } = fixture({ held: false });
		state.refused = { text: "NO", left: 1, phase: "flying" };
		control.step(0.25);
		expect(state.refused).toEqual({ text: "NO", left: 0.75, phase: "flying" });
		control.step(2);
		expect(state.refused).toEqual({ text: "NO", left: 0, phase: "flying" });
		state.refused = { text: "NO", left: 1, phase: "docked" };
		control.step(0.25);
		expect(state.refused).toEqual({ text: "", left: 0, phase: null });
	});
});

describe("the low-hull warning", () => {
	const low = { held: false, hull: EJECT_WARNING_HULL - 1 };

	test("is due below the line and spoken once per crossing", () => {
		const { control, state } = fixture(low);
		control.step(0.1);
		expect(control.warningDue).toBe(true);
		expect(state.warned).toBe(1);
		control.step(0.1);
		expect(state.warned).toBe(1);
		state.hull = 100;
		control.step(0.1);
		expect(control.warningDue).toBe(false);
		state.hull = EJECT_WARNING_HULL - 1;
		control.step(0.1);
		expect(state.warned).toBe(2);
		expect(control.warningsSaid).toBe(2);
	});

	test("is not due during the opening, nor without each of its facts", () => {
		for (const over of [
			{ opening: true },
			{ pod: false },
			{ permadeath: true },
			{ phase: "arriving" as DockPhase },
			{ alive: false },
			{ hull: EJECT_WARNING_HULL },
		]) {
			const { control, state } = fixture({ ...low, ...over });
			control.step(0.1);
			expect(control.warningDue).toBe(false);
			expect(state.warned).toBe(0);
		}
	});

	test("a hostile's damage raises the line", () => {
		const hull = EJECT_WARNING_HULL + 5;
		expect(fixture({ ...low, hull }).control.warningDue).toBe(false);
		const calm = fixture({ ...low, hull });
		calm.control.step(0.1);
		expect(calm.control.warningDue).toBe(false);
		const fired = fixture({ ...low, hull, hostile: 1000 });
		fired.control.step(0.1);
		expect(fired.control.warningDue).toBe(true);
	});
});
