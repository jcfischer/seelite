import { expect, test } from "bun:test";
import { Box3, Mesh, type Object3D, Vector3 } from "three";
import { REFIT } from "../src/refit-bay";
import { refitEnvelope } from "./helpers/refit-envelope";
import { activityModel } from "../src/station-crews";
import { useShippedSevenShips } from "./setup/seven-ships-hull";

await useShippedSevenShips();

function rig() {
	const model = activityModel("yard");
	const pose = (time: number, range = 0.3) => {
		model.animate(time, range, range > 1 ? "low" : "high");
		model.root.updateMatrixWorld(true);
	};
	pose(0);
	const part = (name: string) => model.root.getObjectByName(name)!;
	const frame = part("dreadnought-hull-frame");
	const at = (name: string) =>
		frame.worldToLocal(part(name).getWorldPosition(new Vector3()));
	return { pose, at, part, frame };
}

test("one job inspects, carries, catches, seats, releases and welds on the real sockets", () => {
	const { pose, at, part } = rig();
	expect(part("Plating")).toBeUndefined();
	for (const name of ["Builder 12", "Mite 03", "refit-panel"])
		expect(part("yard").getObjectsByProperty("name", name)).toHaveLength(1);
	const panel = part("refit-panel");
	for (let i = 0; i <= 320; i++) {
		const t = i / 10;
		pose(t);
		expect(panel.visible).toBe(true);
		const p = panel.position;
		expect(p.x).toBeGreaterThanOrEqual(REFIT.seat[0]);
		if (t < 8) expect(part("Inspection fan").visible).toBe(true);
		if (t >= 11) expect(part("Inspection fan").visible).toBe(false);
		if (t >= 14) expect(p.z).toBe(REFIT.seat[2]);
		if (t >= 20) expect(p.toArray()).toEqual([...REFIT.seat]);
		for (const [j, socket] of REFIT.pickups.entries()) {
			const gap = at("grip-" + j).distanceTo(new Vector3(...socket).add(p));
			if (t <= 20) expect(gap).toBeLessThan(1e-6);
			if (t >= 23) expect(gap).toBeGreaterThan(5);
		}
		const hoist = at("Hoist shoe");
		if (t >= 14 && t <= 20)
			expect(
				hoist.distanceTo(
					p.clone().add(new Vector3(0, REFIT.panelSize[1] / 2, 0)),
				),
			).toBeLessThan(1e-6);
		if (t >= 23) expect(hoist.y).toBeGreaterThan(32);
		const contact = t >= 24 && t < 29;
		expect(part("Weld arc").visible).toBe(contact);
		if (contact) {
			const tip = at("Seam torch");
			expect(tip.x).toBeCloseTo(REFIT.seam[0][0], 6);
			expect(tip.z).toBeCloseTo(REFIT.seam[0][2], 6);
			expect(tip.y).toBeGreaterThan(13.199);
			expect(tip.y).toBeLessThan(21.001);
			expect(tip.distanceTo(at("Weld arc"))).toBeLessThan(1e-6);
		}
	}
	expect(part("Cooling seam").visible).toBe(false);
	expect(at("Seam torch").x).toBeGreaterThan(55);
});
test("distance and quality changes preserve the job and the repair stays complete under observation", () => {
	const { pose, at, part } = rig();
	for (const t of [1, 13, 17, 21, 26, 31]) {
		pose(t);
		const p = at("refit-panel");
		for (const range of [5, 12, 0.5]) {
			pose(t, range);
			expect(at("refit-panel").distanceTo(p)).toBeLessThan(1e-6);
			expect(part("refit-panel").visible).toBe(true);
		}
	}
	for (let t = 32; t < 124; t++) {
		pose(t);
		expect(part("refit-panel").position.toArray()).toEqual([...REFIT.seat]);
		expect(part("Weld arc").visible).toBe(false);
	}
});

test("the swept rig clears the workers, their tethers, the rotor and the other service craft", () => {
	const { pose, frame, part } = rig();
	const inverse = frame.matrixWorld.clone().invert();
	const box = (root: Object3D) => {
		const bounds = new Box3();
		root.traverseVisible((o) => {
			if (!(o instanceof Mesh) || o.material.transparent) return;
			if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
			bounds.union(
				o.geometry.boundingBox
					.clone()
					.applyMatrix4(inverse.clone().multiply(o.matrixWorld)),
			);
		});
		return bounds;
	};
	expect(box(part("habitat-rotor")).max.z).toBeLessThan(refitEnvelope.min.z);
	const links = frame.getObjectsByProperty("name", "Weld link");
	expect(links).toHaveLength(2);
	const workers = [part("worker-1"), part("worker--1")];
	const prev = workers.map((w) => w.quaternion.clone());
	const anchors = workers.map((w) => w.position.clone());
	const tracked = [
		"Spreader",
		"yard-inspection",
		"Crane bridge",
		"Hoist shoe",
		"Seam torch",
		"refit-panel",
	].map(part);
	const previous = tracked.map((o) => o.position.clone());
	for (let i = 0; i <= 32 * 60; i++) {
		const t = i / 60;
		pose(t);
		const hoist = box(part("Hoist shoe")),
			builder = box(part("Spreader")),
			mite = box(part("yard-inspection")),
			panel = box(part("refit-panel")),
			team = box(part("refit-inspection"));
		for (const [name, reach] of [
			["crew", team],
			["plate", panel],
			["rig", box(part("Refit machinery"))],
		] as const) {
			if (!refitEnvelope.containsBox(reach))
				throw Error(name + " at " + t + " " + JSON.stringify(reach));
		}
		const clear = (a: Box3, b: Box3, what: string) => {
			if (a.intersectsBox(b)) throw Error(what + " at " + t);
		};
		for (const limb of [
			builder,
			mite,
			panel,
			hoist,
			box(part("Crane rails")),
			box(part("Crane bridge")),
		])
			clear(team, limb, "crew");
		for (const neighbour of [
			builder,
			panel,
			hoist,
			box(part("Seam arm")),
			box(part("Crane rails")),
			box(part("Crane bridge")),
		])
			clear(mite, neighbour, "Mite");
		clear(builder, hoist, "Builder and hoist");
		clear(builder, box(part("Seam arm")), "Builder and welder");
		clear(panel, box(part("Crane bridge")), "plate and bridge");
		if (t <= 23)
			clear(panel, box(part("Seam torch")), "parked torch and plate");
		clear(panel, box(part("Crane rails")), "plate and rail");
		clear(team, box(part("Seam torch")), "crew and torch");
		for (const [j, link] of links.entries()) {
			const a = link.position;
			const b =
				j === 0
					? links[1].position
					: part("Seam torch")
							.position.clone()
							.add(new Vector3(2.6, 0, 0));
			if (Math.abs(a.distanceTo(b) - 6.5) > 1e-6) throw Error("link stretched");
			const p = new Vector3();
			for (let step = 0; step <= 32; step++) {
				p.lerpVectors(a, b, step / 32);
				if (team.distanceToPoint(p) < 0.96)
					throw Error("link near tether at " + t);
				if (panel.distanceToPoint(p) < 0.96)
					throw Error("link near plate at " + t);
			}
		}
		for (const [j, o] of tracked.entries()) {
			if (o.position.distanceTo(previous[j]) > 0.27)
				throw Error(o.name + " jumped at " + t);
			previous[j].copy(o.position);
		}
	}
	for (const [j, w] of workers.entries()) {
		expect(w.position.equals(anchors[j])).toBe(true);
		expect(w.quaternion.angleTo(prev[j])).toBeGreaterThan(0.005);
	}
	expect(workers[0].quaternion.angleTo(workers[1].quaternion)).toBeGreaterThan(
		0.005,
	);
});

test("the activity clock staggers work between yards and retains contact on departure and re-entry", () => {
	const model = activityModel("yard");
	const step = (time: number, range: number, seed: number) => {
		model.animate(time + (seed % 997), range, "high", seed);
		return model.root.getObjectByName("refit-panel")!.position.clone();
	};
	const staged = step(12, 10, 0);
	const opening = step(12, 0.1, 0);
	expect(opening.equals(staged)).toBe(true);
	const delivered = step(28, 0.1, 0);
	expect(delivered.x).toBeLessThan(REFIT.approach[0]);
	step(29, 12, 0);
	expect(step(30, 0.1, 0).x).toBeLessThan(delivered.x);
	expect(step(48, 0.1, 0).toArray()).toEqual([...REFIT.seat]);
	expect(step(12, 0.1, 3).x).toBe(REFIT.approach[0]);
	expect(step(28, 0.1, 3).x).toBeLessThan(delivered.x);
});
