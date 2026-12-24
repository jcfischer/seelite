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

const MARK_FONT = "11px Menlo, monospace";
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
	reserved: MarkerLabelBounds | null;
	gameTime: number;
}

export type BodyMark =
	| { kind: "context"; x: number; y: number; label: string | null }
	| {
			kind: "selected";
			id: string;
			x: number;
			y: number;
			label: string;
			onTarget: boolean;
			condition: { text: string; tone: FloorTone; x: number; y: number } | null;
	  }
	| {
			kind: "edge";
			x: number;
			y: number;
			angleRad: number;
			label: string;
			labelX: number;
			labelY: number;
	  };

/** What the glass says about the bodies in view, ready to paint. */
export interface BodyMarks {
	marks: BodyMark[];
	selectedFill: string;
	core: { x: number; y: number; labelled: boolean } | null;
}

/**
 * Decide the body marks and which labels get room: the selected target's first,
 * then the context labels in body order, then the core's. `measure` returns a
 * text's width in the marks' font; `labels` carries the hidden labels' cooldowns
 * between frames.
 */
export function bodyMarks(
	view: GlassView,
	input: BodyMarksInput,
	labels: MarkerLabelDeclutter,
	measure: (text: string) => number,
): BodyMarks {
	const { selected, gameTime } = input;
	const { w, h } = view;
	const selectedFill = selected?.tone
		? FLOOR_TONE_FILL[selected.tone]
		: SELECTED_FILL;
	const boundsOf = (x: number, y: number, text: string): MarkerLabelBounds => ({
		left: x - 3,
		top: y - 12,
		right: x + measure(text) + 3,
		bottom: y + 5,
	});
	const occupied: MarkerLabelBounds[] = [];
	const claim = (id: string, bounds: MarkerLabelBounds) =>
		bounds.right <= w &&
		bounds.top >= 0 &&
		bounds.bottom <= h &&
		labels.claim(id, bounds, occupied, gameTime);

	labels.beginFrame(gameTime);
	if (input.reserved) occupied.push(input.reserved);
	const selectedDir = selected && directionTo(view.camPos, selected.body.pos);
	const selectedAt = selectedDir && placeOnGlass(view, selectedDir);
	const selectedLabel = selected
		? `${selected.body.name}  ${range(selected.km)}${selected.onTarget ? "  ON TARGET" : ""}${
				selected.divertCue ? `  ${selected.divertCue}` : ""
			}`
		: "";
	if (selected && selectedAt?.on) {
		occupied.push(boundsOf(selectedAt.x + 20, selectedAt.y + 4, selectedLabel));
		if (selected.condition)
			occupied.push(
				boundsOf(
					selectedAt.x + TARGET_CONDITION_DX,
					selectedAt.y + TARGET_CONDITION_DY,
					TARGET_CONDITION_WIDEST,
				),
			);
	}

	const marks: BodyMark[] = [];
	let edgeLabel: MarkerLabelBounds | null = null;
	for (const body of input.bodies) {
		const isSelected = body.id === selected?.body.id;
		if (body.kind === "cargo" && !isSelected) continue;
		const dir = directionTo(view.camPos, body.pos);
		if (!dir) continue;
		const at = placeOnGlass(view, dir);
		if (at?.on) {
			const { x, y } = at;
			if (isSelected) {
				marks.push({
					kind: "selected",
					id: body.id,
					x,
					y,
					label: selectedLabel,
					onTarget: selected.onTarget,
					condition: selected.condition && {
						...targetConditionLine(selected.condition),
						x: x + TARGET_CONDITION_DX,
						y: y + TARGET_CONDITION_DY,
					},
				});
				continue;
			}
			let label: string | null = null;
			if (
				body.kind === "station" ||
				body.kind === "ship" ||
				body.kind === "relay"
			) {
				const text = `${body.name}  ${range(length(sub(body.pos, view.camPos)))}`;
				if (claim(body.id, boundsOf(x + CONTEXT_RADIUS_PX + 6, y + 4, text)))
					label = text;
			}
			marks.push({ kind: "context", x, y, label });
			continue;
		}
		if (!isSelected) continue;
		const edge = edgeOf(dir, input.ship.rotation, EDGE_MARGIN);
		const p = ndcToPx(edge, w, h);
		const labelX = Math.min(w - 120, Math.max(10, p.x - 48));
		const labelY = Math.min(h - 10, Math.max(20, p.y + 22));
		marks.push({
			kind: "edge",
			x: p.x,
			y: p.y,
			angleRad: edge.angleRad,
			label: `${body.name}  ${((angleOffNose(dir, input.ship.nose) * 180) / Math.PI).toFixed(0)}° off`,
			labelX,
			labelY,
		});
		edgeLabel = boundsOf(labelX, labelY, `${body.name}  180° off`);
	}
	if (edgeLabel) occupied.push(edgeLabel);

	const coreAt = input.core && placeOnGlass(view, input.core);
	const core = coreAt?.on
		? {
				x: coreAt.x,
				y: coreAt.y,
				labelled: claim(
					CORE_MARK_LABEL_ID,
					boundsOf(
						coreAt.x + CORE_MARK_RADIUS_PX + 6,
						coreAt.y + 4,
						CORE_MARK_LABEL,
					),
				),
			}
		: null;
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

type MarkOf<K extends BodyMark["kind"]> = Extract<BodyMark, { kind: K }>;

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
	if (label === null) return;
	ctx.fillStyle = "rgba(140, 190, 220, 0.55)";
	ctx.fillText(label, x + r + 6, y + 4);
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
	ctx.fillText(mark.label, x + SELECTED_RADIUS_PX + 6, y + 4);
	if (!condition) return;
	ctx.fillStyle = FLOOR_TONE_FILL[condition.tone];
	ctx.fillText(condition.text, condition.x, condition.y);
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
	ctx.fillText(mark.label, mark.labelX, mark.labelY);
}

function paintCoreMark(
	ctx: CanvasRenderingContext2D,
	{ x, y, labelled }: NonNullable<BodyMarks["core"]>,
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
	if (labelled) ctx.fillText(CORE_MARK_LABEL, x + r + 6, y + 4);
}
