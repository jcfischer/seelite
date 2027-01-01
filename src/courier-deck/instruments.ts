import { cruiseSpeed, type CruiseParams } from "../cruise";
import { C_KMS, AU_KM } from "../units";
import type { CommandId } from "../commands";
import type { HullId } from "../hull";
type Loft = (rings: number[][], id: number) => void;
function drawing(shape: (loft: Loft) => void, yaw: number, system: number) {
	const faces: [number, string][] = [];
	function project([x, y, z]: number[]) {
		const u = x * Math.cos(yaw) + z * Math.sin(yaw),
			v = z * Math.cos(yaw) - x * Math.sin(yaw);
		return [330 + u * 1.25, 175 + v * 0.51 - y * 1.12, v + y * 0.4];
	}
	function loft(rings: number[][], id: number) {
		const pts = rings.map(([z, x, w, b, t]) =>
			[
				[x - w, b, z],
				[x + w, b, z],
				[x + w * 0.84, t, z],
				[x - w * 0.84, t, z],
			].map(project),
		);
		function face(c: number[][], k: number) {
			const colors =
				id === system
					? ["#483719", "#8b6424", "#74511c", "#4b3b20", "#916022"]
					: ["#09221d", "#19493a", "#24634e", "#10382f", "#122f26"];
			faces.push([
				c.reduce((a, p) => a + p[2] / c.length, 0),
				`<polygon points="${c.map((p) => p.slice(0, 2).join(",")).join(" ")}" fill="${colors[k]}" stroke="${id === system ? "#ffcc6a" : "#abf6d2"}" stroke-width="1.4" stroke-linejoin="round"/>`,
			]);
		}
		face(pts[0], 0);
		for (let n = 1; n < pts.length; n++)
			for (let j = 0; j < 4; j++) {
				const k = (j + 1) % 4;
				face([pts[n - 1][j], pts[n - 1][k], pts[n][k], pts[n][j]], j);
			}
		face(pts[pts.length - 1], 4);
	}
	shape(loft);
	const body = faces
		.sort((a, b) => a[0] - b[0])
		.map((f) => f[1])
		.join("");
	return body;
}
function courier(loft: Loft) {
	loft(
		[
			[-130, 0, 72, -22, 26],
			[-28, 0, 78, -23, 24],
		],
		3,
	);
	loft(
		[
			[-28, 0, 78, -23, 24],
			[57, 0, 55, -16, 14],
			[210, 0, 3, -12, -9],
		],
		-1,
	);
	loft(
		[
			[10, 0, 33, 20, 30],
			[57, 0, 27, 13, 29],
			[117, 0, 15, 4, 5],
		],
		2,
	);
	for (const d of [-1, 1]) {
		loft(
			[
				[-102, d * 90, 28, -11, 5],
				[-15, d * 90, 28, -10, 4],
			],
			2,
		);
		loft(
			[
				[-151, 154 * d, 31, -18, 25],
				[-123, 154 * d, 42, -29, 36],
				[1, 154 * d, 42, -29, 35],
			],
			0,
		);
		loft(
			[
				[1, 154 * d, 42, -29, 35],
				[54, 154 * d, 40, -24, 26],
			],
			d === -1 ? 1 : 0,
		);
	}
}
function neutral(loft: Loft) {
	const box = (z: number[], x: number, w: number, b: number, t: number) =>
		z.map((at) => [at, x, w, b, t]);
	loft(box([-70, 80], 0, 54, -22, 26), 3);
	loft(
		[
			[80, 0, 40, -14, 20],
			[165, 0, 18, -8, 8],
		],
		2,
	);
	for (const d of [-1, 1]) {
		loft(box([-150, -70], d * 30, 24, -16, 20), 0);
		loft(box([20, 115], d * 72, 10, -10, 6), 1);
	}
}
const SHAPES: Partial<Record<HullId, (loft: Loft) => void>> = { courier };
export function schematic(hull: HullId, yaw: number, system: number) {
	return drawing(SHAPES[hull] ?? neutral, yaw, system);
}
export const dials = [
	["exponent", "Curve exponent"],
	["vMax", "Speed limit"],
	["dropRadius", "Drop radius"],
	["dropSpeed", "Drop speed"],
	["vicinity", "Vicinity"],
	["approachLead", "Approach lead"],
] as const;
export function dialValues(p: CruiseParams) {
	return [
		String(p.exponent),
		+(p.vMaxKms / C_KMS).toFixed(3) + " c",
		p.dropRadiusKm + " km",
		p.dropSpeedKms + " km/s",
		p.vicinityKm + " km",
		p.approachLeadS + " s",
	];
}
export function curve(p: CruiseParams) {
	return Array.from({ length: 101 }, (_, i) => {
		const distance = p.dropRadiusKm * (AU_KM / p.dropRadiusKm) ** (i / 100);
		return [i * 4, 178 - (160 * cruiseSpeed(distance, p)) / p.vMaxKms].join(
			",",
		);
	}).join(" ");
}
export function action(id: CommandId, label: string) {
	return '<button data-command="' + id + '">' + label + "</button>";
}
export function instrumentPage(title: string, hull: HullId) {
	const ship = hull[0].toUpperCase() + hull.slice(1);
	if (title === "Systems")
		return (
			`<section><small>${ship} · component view</small><svg viewBox="0 0 660 350" aria-label="${ship} schematic"></svg><div class="selectors">` +
			["Drive", "Weapons", "Flight", "Hull"]
				.map((n, i) => '<button data-part="' + i + '">' + n + "</button>")
				.join("") +
			'</div><p data-part-value></p><button data-turn>Rotate ↻</button></section><section class="status-log"><small>Systems / Live status</small><p id="ship-condition"></p><div id="ship-status"></div></section>'
		);
	if (title === "Tuning")
		return (
			"<section><small>Drive calibration</small><p>Changes apply in flight</p>" +
			action("tune.reset", "Restore defaults") +
			"</section><section>" +
			dials
				.map(
					([id, name]) =>
						'<div class="dial">' +
						name +
						action(("tune." + id + "Down") as CommandId, "−") +
						"<output></output>" +
						action(("tune." + id + "Up") as CommandId, "+") +
						"</div>",
				)
				.join("") +
			"</section>"
		);
	return (
		'<section><small>Cruise profile · log distance</small><svg viewBox="-12 -8 424 220" aria-label="Cruise speed from drop radius to one AU"><path d="M0 0V178H400 M0 98H400 M0 18H400" stroke="#46756b" fill="none"/><polyline stroke="#86e6ff" fill="none" stroke-width="3"/><g fill="#b7f3dc" font-size="14"><text y="201">Drop</text><text x="355" y="201">1 AU</text></g></svg>' +
		action("fly.cruise", "Cruise") +
		" " +
		action("fly.jump", "Jump") +
		" <button data-map>Plot course</button></section><section>" +
		[
			"Mode",
			"Charge",
			"Fuel",
			"Course",
			"Limit",
			"Drop radius",
			"Approach lead",
		]
			.map((n) => '<div class="dial">' + n + "<output></output></div>")
			.join("") +
		"</section>"
	);
}
