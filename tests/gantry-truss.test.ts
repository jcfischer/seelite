import {
	GANTRY_APERTURE_M,
	gantryCollisionMembers,
} from "../src/gantry-members";
import {
	proxyContains,
	shipyardProxyBoxes,
	stationProxy,
} from "../src/station-proxy";
import { STATION_GEOMETRY } from "../src/station";
import { expect, test } from "bun:test";
import * as T from "three";
import { SHIPPED_SHIPYARD_FILES } from "../scripts/lib/shipped-shipyards";
import { decodeShippedGlb } from "../scripts/lib/shipped-glb";
import {
	applyShipyardLightmap,
	createShipyardBuilder,
	SHIPYARD_FORMS,
} from "../src/shipyard-flight";

for (const form of SHIPYARD_FORMS)
	test(
		"crane truss scope, open spans and metric UVs on yard " + form,
		async () => {
			const template = await decodeShippedGlb(SHIPPED_SHIPYARD_FILES[form]);
			applyShipyardLightmap(template, new T.Texture());
			const yard = createShipyardBuilder(form, template)(7, 0);
			try {
				const group = yard.root.getObjectByName("gantry-truss");
				if (form !== "a") {
					expect(group).toBeUndefined();
					return;
				}
				expect(group).toBeDefined();
				const marker = template.getObjectByName("aperture-plane")!;
				expect(marker.getWorldPosition(new T.Vector3()).z).toBeCloseTo(
					GANTRY_APERTURE_M,
				);
				expect(yard.spinner.getObjectByName("gantry-truss")).toBeUndefined();
				expect(group!.children).toHaveLength(4);
				let triangles = 0,
					stretch = 0;
				const box = new T.Box3();
				let inner = Infinity;
				for (const member of group!.children) {
					const mesh = member as T.Mesh<
						T.BufferGeometry,
						T.MeshStandardMaterial
					>;
					expect(mesh.material.lightMap).toBeNull();
					const g = mesh.geometry;
					const position = g.getAttribute("position"),
						uv = g.getAttribute("uv");
					const idx = g.index!;
					triangles += idx.count / 3;
					const p = new T.Vector3(),
						q = new T.Vector3(),
						a = new T.Vector2(),
						b = new T.Vector2();
					for (let i = 0; i < idx.count; i++) {
						const u = idx.getX(i),
							v = idx.getX(i % 3 === 2 ? i - 2 : i + 1);
						p.fromBufferAttribute(position, u);
						q.fromBufferAttribute(position, v);
						a.set(uv.getX(u), uv.getY(u));
						b.set(uv.getX(v), uv.getY(v));
						box.expandByPoint(p);
						inner = Math.min(inner, Math.abs(p.x));
						stretch = Math.max(
							stretch,
							Math.abs(p.distanceTo(q) - 14.5 * a.distanceTo(b)),
						);
					}
				}
				expect(inner).toBeGreaterThan(260);
				expect(triangles).toBe(5760);
				expect(stretch).toBeLessThan(0.001);
				expect(box.min.z).toBeLessThanOrEqual(-430);
				expect(box.max.z).toBeGreaterThanOrEqual(340);
			} finally {
				yard.dispose();
			}
		},
	);

test("Gantry midspan braces are solid but their apertures remain open", () => {
	const offset =
		GANTRY_APERTURE_M - STATION_GEOMETRY.shipyard.aperturePlaneKm * 1000;
	const yard = stationProxy("shipyard", "a", 0, 0)!.static;
	for (const side of [-1, 1]) {
		for (const [a, b] of [
			[-430, -40],
			[-40, 340],
		]) {
			for (let i = 0; i < 6; i++) {
				const center = (a + ((i + 0.5) * (b - a)) / 6 - offset) / 1000;
				for (const offset of [-13, 13]) {
					const x = (side * 290 + offset) / 1000;
					expect(proxyContains(yard, x, 0.1665, center, 0)).toBe(true);
					expect(proxyContains(yard, x, 0.1835, center, 0)).toBe(false);
				}
			}
		}
	}
});

test("only the Gantry yard collides with the crane truss", () => {
	const gantry = shipyardProxyBoxes("a").yard;
	const truss = gantry.slice(-gantryCollisionMembers().length);
	const key = (b: (typeof gantry)[number]) => JSON.stringify(b);
	const trussKeys = new Set(truss.map(key));
	expect(trussKeys.size).toBeGreaterThan(0);
	for (const form of ["b", "c"] as const) {
		const yard = shipyardProxyBoxes(form).yard;
		expect(yard.filter((b) => trussKeys.has(key(b)))).toHaveLength(0);
	}
});
