import type { FloorTone } from "./cockpit";
import { targetConditionLine, targetConditionWidest } from "./duel-hud";
import type { ConditionPrint } from "./ship-condition";
import {
	type MarkerLabelBounds,
	type MarkerLabelDeclutter,
	type Quat,
	angleOffNose,
	directionTo,
	edgeOf,
	ndcToPx,
	projectDirection,
} from "./hud";
import { CARGO_CONTACT_CSS } from "./raider-wreck";
import type { BodyKind } from "./sim";
import { range } from "./units";
import { type Vec3, length, sub } from "./vec3";

/** §4's grammar, once: the only place a tone becomes a colour. */
export const FLOOR_TONE_FILL: Record<FloorTone, string> = {
	passive: "rgba(150, 205, 240, 0.92)",
	action: "rgba(255, 196, 110, 0.95)",
	confirmed: "rgba(150, 255, 190, 0.95)",
	refused: "rgba(255, 110, 96, 0.97)",
};

/** The font every mark's label is measured and painted in. */
export const MARK_FONT = "11px Menlo, monospace";
const CARGO_CLUSTER_PX = 14;
const EDGE_MARGIN = 0.07;
const SELECTED_RADIUS_PX = 14;
const CONTEXT_RADIUS_PX = 7;
const TARGET_CONDITION_WIDEST = targetConditionWidest();
const TARGET_CONDITION_DX = 20;
const TARGET_CONDITION_DY = 18;
const SELECTED_FILL = "rgba(255, 214, 120, 0.95)";
const CORE_MARK_STROKE = "rgba(120, 190, 235, 0.5)";
const CORE_MARK_RADIUS_PX = 6;
const CORE_MARK_LABEL = "CORE";
const CORE_MARK_LABEL_ID = "#core-bearing";
const CORNERS = [
	[-1, -1],
	[1, -1],
	[-1, 1],
	[1, 1],
] as const;

/** The camera and the canvas a frame of flight glass is laid out against. */
export interface GlassView {
	camPos: Vec3;
	camRot: Quat;
	fovYRad: number;
	aspect: number;
	w: number;
	h: number;
}

/** A point on the glass in overlay pixels; `on` is false outside the canvas. */
export interface GlassPoint {
	x: number;
	y: number;
	on: boolean;
}

/** Where a direction lands on the glass, or `null` behind the camera. */
export function placeOnGlass(view: GlassView, dir: Vec3): GlassPoint | null {
	const m = projectDirection(dir, view.camRot, view.fovYRad, view.aspect);
	return m.behind ? null : { ...ndcToPx(m, view.w, view.h), on: m.onScreen };
}

/** One cargo diamond: a canister, or several that land on the same spot. */
export interface CargoMark {
	x: number;
	y: number;
	label: string;
}

/** The unselected canisters on the glass, clustered, each with its label. */
export function cargoMarks(
	view: GlassView,
	canisters: readonly { id: string; commodity: string; pos: Vec3 }[],
	selectedId: string | null,
): CargoMark[] {
	const marks: { x: number; y: number; goods: string[]; km: number }[] = [];
	for (const canister of canisters) {
		if (canister.id === selectedId) continue;
		const dir = directionTo(view.camPos, canister.pos);
		const at = dir && placeOnGlass(view, dir);
		if (!at?.on) continue;
		const km = length(sub(canister.pos, view.camPos));
		const near = marks.find(
			(m) => Math.hypot(m.x - at.x, m.y - at.y) < CARGO_CLUSTER_PX,
		);
		if (near) {
			near.goods.push(canister.commodity);
			near.km = Math.min(near.km, km);
		} else marks.push({ x: at.x, y: at.y, goods: [canister.commodity], km });
	}
	return marks.map(({ x, y, goods, km }) => ({
		x,
		y,
		label: `CARGO ${goods.length === 1 ? goods[0].toUpperCase() : `×${goods.length}`}  ${range(km)}`,
	}));
}

export function paintCargoMarks(
	ctx: CanvasRenderingContext2D,
	marks: readonly CargoMark[],
) {
	ctx.strokeStyle = CARGO_CONTACT_CSS;
	ctx.fillStyle = CARGO_CONTACT_CSS;
	ctx.lineWidth = 1.5;
	ctx.font = MARK_FONT;
	for (const mark of marks) {
		ctx.beginPath();
		ctx.moveTo(mark.x, mark.y - 6);
		ctx.lineTo(mark.x + 6, mark.y);
		ctx.lineTo(mark.x, mark.y + 6);
		ctx.lineTo(mark.x - 6, mark.y);
		ctx.closePath();
		ctx.stroke();
		ctx.fillText(mark.label, mark.x + 10, mark.y + 4);
	}
}

/** A body the glass can mark. */
export interface GlassBody {
	id: string;
	name: string;
	kind: BodyKind;
	pos: Vec3;
}

/**
 * What the game knows about the selected target that its position does not say:
 * a selected raider's duel tone, the range its label prints in kilometres, and
 * what the beam and the target are doing. A `null` tone is the plain amber.
 */
export interface SelectedTarget {
	body: GlassBody;
	tone: FloorTone | null;
	km: number;
	onTarget: boolean;
	condition: ConditionPrint | null;
	divertCue: string | null;
}

/**
 * The facts one frame of body marks is planned from. `bodies` is in rank order:
 * an earlier body's label wins its room first. The edge arrow is read against the
 * ship's attitude, not the camera's. `core` is the bearing of the cluster's
 * centre, or `null` to leave the mark out. `reserved` is room something else on
 * the glass has taken.
 */
export interface BodyMarksInput {
	bodies: readonly GlassBody[];
	selected: SelectedTarget | null;
	ship: { rotation: Quat; nose: Vec3 };
	core: Vec3 | null;
	reserved: readonly MarkerLabelBounds[];
	gameTime: number;
}

/** Text on the glass, with the point its baseline starts at. */
export interface GlassLabel {
	text: string;
	x: number;
	y: number;
}

export type BodyMark =
	| { kind: "context"; x: number; y: number; label: GlassLabel | null }
	| {
			kind: "selected";
			id: string;
			x: number;
			y: number;
			label: GlassLabel;
			onTarget: boolean;
			condition: (GlassLabel & { tone: FloorTone }) | null;
	  }
	| {
			kind: "edge";
			x: number;
			y: number;
			angleRad: number;
			label: GlassLabel;
	  };
type MarkOf<K extends BodyMark["kind"]> = Extract<BodyMark, { kind: K }>;

/** What the glass says about the bodies in view, ready to paint. */
export interface BodyMarks {
	marks: BodyMark[];
	selectedFill: string;
	core: { x: number; y: number; label: GlassLabel | null } | null;
}

const labelBeside = (
	at: { x: number; y: number },
	radiusPx: number,
	text: string,
): GlassLabel => ({ text, x: at.x + radiusPx + 6, y: at.y + 4 });

const carriesName = (kind: BodyKind) =>
	kind === "station" ||
	kind === "ship" ||
	kind === "relay" ||
	kind === "beacon";

function selectedMark(
	{ body, km, onTarget, condition, divertCue }: SelectedTarget,
	at: GlassPoint,
): MarkOf<"selected"> {
	const text = `${body.name}  ${range(km)}${onTarget ? "  ON TARGET" : ""}${divertCue ? `  ${divertCue}` : ""}`;
	return {
		kind: "selected",
		id: body.id,
		x: at.x,
		y: at.y,
		label: labelBeside(at, SELECTED_RADIUS_PX, text),
		onTarget,
		condition: condition && {
			...targetConditionLine(condition),
			x: at.x + TARGET_CONDITION_DX,
			y: at.y + TARGET_CONDITION_DY,
		},
	};
}

function edgeMark(
	{ w, h }: GlassView,
	ship: BodyMarksInput["ship"],
	name: string,
	dir: Vec3,
): MarkOf<"edge"> {
	const edge = edgeOf(dir, ship.rotation, EDGE_MARGIN);
	const { x, y } = ndcToPx(edge, w, h);
	const offDeg = (angleOffNose(dir, ship.nose) * 180) / Math.PI;
	return {
		kind: "edge",
		x,
		y,
		angleRad: edge.angleRad,
		label: {
			text: `${name}  ${offDeg.toFixed(0)}° off`,
			x: Math.min(w - 120, Math.max(10, x - 48)),
			y: Math.min(h - 10, Math.max(20, y + 22)),
		},
	};
}

/**
 * Decide the body marks and which labels get room: the selected target's first,
 * then the context labels in body order, then the core's. `measure` returns a
 * text's width in `MARK_FONT`, which the canvas must hold when `paintBodyMarks`
 * draws; `labels` carries the hidden labels' cooldowns between frames.
 */
export function bodyMarks(
	view: GlassView,
	input: BodyMarksInput,
	labels: MarkerLabelDeclutter,
	measure: (text: string) => number,
): BodyMarks {
	const { selected, gameTime } = input;
	const occupied: MarkerLabelBounds[] = [];
	const boundsOf = (
		{ x, y, text }: GlassLabel,
		widest = text,
	): MarkerLabelBounds => ({
		left: x - 3,
		top: y - 12,
		right: x + measure(widest) + 3,
		bottom: y + 5,
	});
	const admitted = (id: string, label: GlassLabel): GlassLabel | null => {
		const bounds = boundsOf(label);
		const fits =
			bounds.right <= view.w && bounds.top >= 0 && bounds.bottom <= view.h;
		return fits && labels.claim(id, bounds, occupied, gameTime) ? label : null;
	};

	labels.beginFrame(gameTime);
	occupied.push(...input.reserved);
	const selectedDir = selected && directionTo(view.camPos, selected.body.pos);
	const selectedAt = selectedDir && placeOnGlass(view, selectedDir);
	const target =
		selected && selectedAt?.on ? selectedMark(selected, selectedAt) : null;
	if (target) occupied.push(boundsOf(target.label));
	if (target?.condition)
		occupied.push(boundsOf(target.condition, TARGET_CONDITION_WIDEST));

	const marks: BodyMark[] = [];
	let edgeLabel: MarkerLabelBounds | null = null;
	for (const body of input.bodies) {
		if (body.id === selected?.body.id) {
			if (target) marks.push(target);
			else if (selectedDir) {
				const edge = edgeMark(view, input.ship, body.name, selectedDir);
				marks.push(edge);
				edgeLabel = boundsOf(edge.label, `${body.name}  180° off`);
			}
			continue;
		}
		if (body.kind === "cargo") continue;
		const dir = directionTo(view.camPos, body.pos);
		const at = dir && placeOnGlass(view, dir);
		if (!at?.on) continue;
		const label = carriesName(body.kind)
			? admitted(
					body.id,
					labelBeside(
						at,
						CONTEXT_RADIUS_PX,
						`${body.name}  ${range(length(sub(body.pos, view.camPos)))}`,
					),
				)
			: null;
		marks.push({ kind: "context", x: at.x, y: at.y, label });
	}
	if (edgeLabel) occupied.push(edgeLabel);

	const coreAt = input.core && placeOnGlass(view, input.core);
	const core = coreAt?.on
		? {
				x: coreAt.x,
				y: coreAt.y,
				label: admitted(
					CORE_MARK_LABEL_ID,
					labelBeside(coreAt, CORE_MARK_RADIUS_PX, CORE_MARK_LABEL),
				),
			}
		: null;
	const selectedFill = selected?.tone
		? FLOOR_TONE_FILL[selected.tone]
		: SELECTED_FILL;
	return { marks, selectedFill, core };
}

export function paintBodyMarks(
	ctx: CanvasRenderingContext2D,
	{ marks, selectedFill, core }: BodyMarks,
) {
	for (const mark of marks) {
		if (mark.kind === "context") paintContextMark(ctx, mark);
		else if (mark.kind === "selected")
			paintSelectedMark(ctx, mark, selectedFill);
		else paintEdgeMark(ctx, mark, selectedFill);
	}
	if (core) paintCoreMark(ctx, core);
}

const paintLabel = (
	ctx: CanvasRenderingContext2D,
	{ text, x, y }: GlassLabel,
) => ctx.fillText(text, x, y);

function paintContextMark(
	ctx: CanvasRenderingContext2D,
	{ x, y, label }: MarkOf<"context">,
) {
	const r = CONTEXT_RADIUS_PX;
	ctx.strokeStyle = "rgba(140, 190, 220, 0.4)";
	ctx.lineWidth = 1;
	for (const [sx, sy] of CORNERS) {
		ctx.beginPath();
		ctx.moveTo(x + sx * r, y + sy * r - sy * (r * 0.45));
		ctx.lineTo(x + sx * r, y + sy * r);
		ctx.lineTo(x + sx * r - sx * (r * 0.45), y + sy * r);
		ctx.stroke();
	}
	if (!label) return;
	ctx.fillStyle = "rgba(140, 190, 220, 0.55)";
	paintLabel(ctx, label);
}

function paintSelectedMark(
	ctx: CanvasRenderingContext2D,
	mark: MarkOf<"selected">,
	fill: string,
) {
	const { x, y, condition } = mark;
	ctx.strokeStyle = fill;
	ctx.lineWidth = 1.5;
	ctx.beginPath();
	ctx.arc(x, y, SELECTED_RADIUS_PX, 0, Math.PI * 2);
	ctx.stroke();
	ctx.fillStyle = fill;
	if (mark.onTarget) {
		ctx.beginPath();
		ctx.arc(x, y, 4, 0, Math.PI * 2);
		ctx.fill();
	}
	paintLabel(ctx, mark.label);
	if (!condition) return;
	ctx.fillStyle = FLOOR_TONE_FILL[condition.tone];
	paintLabel(ctx, condition);
	ctx.fillStyle = fill;
}

function paintEdgeMark(
	ctx: CanvasRenderingContext2D,
	mark: MarkOf<"edge">,
	fill: string,
) {
	ctx.save();
	ctx.translate(mark.x, mark.y);
	ctx.rotate(-mark.angleRad);
	ctx.fillStyle = fill;
	ctx.beginPath();
	ctx.moveTo(11, 0);
	ctx.lineTo(-6, 6);
	ctx.lineTo(-6, -6);
	ctx.closePath();
	ctx.fill();
	ctx.restore();
	ctx.fillStyle = "rgba(255, 214, 120, 0.8)";
	paintLabel(ctx, mark.label);
}

function paintCoreMark(
	ctx: CanvasRenderingContext2D,
	{ x, y, label }: NonNullable<BodyMarks["core"]>,
) {
	const r = CORE_MARK_RADIUS_PX;
	ctx.strokeStyle = CORE_MARK_STROKE;
	ctx.fillStyle = CORE_MARK_STROKE;
	ctx.lineWidth = 1;
	ctx.beginPath();
	ctx.arc(x, y, r, Math.PI * 0.7, Math.PI * 1.3);
	ctx.moveTo(
		x + r * Math.cos(-Math.PI * 0.3),
		y + r * Math.sin(-Math.PI * 0.3),
	);
	ctx.arc(x, y, r, -Math.PI * 0.3, Math.PI * 0.3);
	ctx.stroke();
	ctx.beginPath();
	ctx.arc(x, y, 1.5, 0, Math.PI * 2);
	ctx.fill();
	if (label) paintLabel(ctx, label);
}
