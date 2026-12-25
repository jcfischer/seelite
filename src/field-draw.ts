import {
	RING_FADE_START_KM,
	RING_FADE_END_KM,
	RingStream,
	ringCapacity,
	ringRockAt,
} from "./ring-field";
import { RingHorizon } from "./ring-horizon";
import type { SystemRecord } from "./galaxy";
import { add, sub, v3 } from "./vec3";
/**
 * An asteroid field's drawn form (node #968): two `BatchedMesh`es and one
 * `Points` draw, the scheme #950 D3 measured on the GPU lane.
 *
 * - **Points** hold every rock below level 2 (and every rock while no mesh
 *   shapes are installed), one draw, 1.5 px.
 * - **Near batch** holds level 0 and casts into the shadow map on quality high
 *   only. **Far batch** holds levels 1–2 and never casts.
 *
 * The root is placed against the camera's own star-centric position each frame
 * (`update`), turned by the plan's inertial frame, and every rock is placed in
 * that frame at the current clock: drift from `rockLocal`, spin from
 * `rockSpinAngle` about `spinAxis`. Three's batching carries each instance's
 * rotation into the surface normal (`beginnormal_vertex` multiplies by
 * `batchingMatrix`); `tests/field-draw.test.ts` binds that chunk, because the
 * station rock's `ROCK_SURFACE` does not and a spinning rock would keep fixed
 * shading under it (#950 D8).
 *
 * Construction is cheap and holds no shapes. `install` adds the shapes in
 * slices the caller yields between, and only then do the batches join the
 * scene; until it resolves the field is points alone.
 */
import * as THREE from "three";
import { RingModel, loadRingGeometry } from "./ring-model";
import { iceFamily } from "./ring-ice";
import {
	type FieldPlan,
	type Rock,
	rockSpinAngle,
	rotateByQuat,
} from "./asteroid-field";
import {
	type FieldLevel,
	POINT_LEVEL,
	type QualitySide,
	conjugateQuat,
	fieldCameraLocal,
	fieldOffsetFromCamera,
	rockArchetype,
	selectFieldLevels,
	spinQuat,
} from "./field-lod";
import type { RockShapes } from "./asteroid-model";
import { NEAR_FAR_KM } from "./units";
import type { Vec3 } from "./vec3";

/** The field is not drawn at all past this distance from its centre: the near
 *  camera's far plane, less the field's own reach. A field further off is
 *  sub-pixel, and the far layers do not carry it. */
export const FIELD_DRAW_KM = NEAR_FAR_KM - 100;

/** What `update` needs from the frame. */
export interface FieldFrame {
	gameTime: number;
	/** The camera, star-centric km. */
	camera: Vec3;
	pxPerRadian: number;
	forward?: Vec3;
	quality: QualitySide;
	/** The shadow gate's answer; level 0 casts only when this and `high`. */
	shadows: boolean;
}

interface Batch {
	mesh: THREE.BatchedMesh;
	/** `geometry[archetype][slot]` — the id `addGeometry` returned. */
	geometry: number[][];
	/** One instance per rock, hidden until placed. */
	instance: number[];
}

/** Which draw a rock is in right now: 0 near batch, 1 far batch, −1 neither. */
type Where = -1 | 0 | 1;

export class FieldDraw {
	readonly root = new THREE.Group();
	readonly levels: Int8Array;
	private readonly pos: Float32Array;
	private readonly pointPos: Float32Array;
	private readonly pointGeometry = new THREE.BufferGeometry();
	private readonly pointMaterial = new THREE.PointsMaterial({
		color: 0x8a7e6c,
		size: 1.5,
		sizeAttenuation: false,
	});
	private readonly points: THREE.Points;
	private readonly where: Int8Array;
	private readonly ice?: RingModel;
	private readonly stream?: RingStream;
	private readonly horizon?: RingHorizon;
	private origin = v3();
	private renderRocks: readonly Rock[];
	private near?: Batch;
	private far?: Batch;
	private disposed = false;
	/** Level counts as of the last `update`, L0/L1/L2/point. */
	readonly perLevel: [number, number, number, number] = [0, 0, 0, 0];
	/** Which shapes the batches hold: `none` while points are all there is. */
	shapes: "none" | "authored" | "standin" = "none";

	private readonly matrix = new THREE.Matrix4();
	private readonly q = new THREE.Quaternion();
	private readonly p = new THREE.Vector3();
	private readonly s = new THREE.Vector3();
	private readonly spin = { x: 0, y: 0, z: 0, w: 1 };

	constructor(
		readonly plan: FieldPlan,
		public rocks: readonly Rock[],
		private readonly ringRecord?: SystemRecord,
	) {
		this.renderRocks = rocks;
		if (ringRecord) {
			this.stream = new RingStream(ringRecord, plan);
			this.horizon = new RingHorizon(plan);
			this.root.add(this.horizon.points);
			this.pointMaterial.transparent = true;
			this.pointMaterial.onBeforeCompile = (shader) => {
				shader.vertexShader =
					"varying float iceAlpha;\n" +
					shader.vertexShader.replace(
						"#include <project_vertex>",
						`#include <project_vertex>\n iceAlpha=1.-smoothstep(${RING_FADE_START_KM.toFixed(1)},${RING_FADE_END_KM.toFixed(1)},length(mvPosition.xyz));`,
					);
				shader.fragmentShader =
					"varying float iceAlpha;\n" +
					shader.fragmentShader.replace(
						"#include <opaque_fragment>",
						"diffuseColor.a*=iceAlpha;\n#include <opaque_fragment>",
					);
			};
		}
		if (plan.kind === "ring-ice") {
			this.ice = new RingModel();
			this.pointMaterial.color.setHex(0xb6d6ed);
		}
		this.root.name = `asteroid-field:${plan.id}`;
		const capacity = this.stream ? ringCapacity : rocks.length;
		this.levels = new Int8Array(capacity).fill(POINT_LEVEL);
		this.pos = new Float32Array(capacity * 3);
		this.pointPos = new Float32Array(capacity * 3);
		this.where = new Int8Array(capacity).fill(-1);
		this.pointGeometry.setAttribute(
			"position",
			new THREE.BufferAttribute(this.pointPos, 3),
		);
		this.points = new THREE.Points(this.pointGeometry, this.pointMaterial);
		this.points.name = "asteroid-points";
		this.points.frustumCulled = false;
		this.root.add(this.points);
		this.root.visible = false;
	}

	/** Both batches are in the scene and their rocks are drawn. */
	get meshesInstalled(): boolean {
		return this.near !== undefined && this.far !== undefined;
	}
	get batches(): readonly THREE.BatchedMesh[] {
		return this.near && this.far ? [this.near.mesh, this.far.mesh] : [];
	}

	/**
	 * Build the two batches from `shapes`, one step per yield, and join them to
	 * the root only when every step has run. `live` is checked after each
	 * yield: a jump that disposed this field ends the work and frees what it
	 * had made. `warm` gets each finished batch before it is shown, so the
	 * caller can compile its program and upload its buffers off a visible frame.
	 */
	async install(
		shapes: RockShapes,
		kind: "authored" | "standin",
		yieldSlice: () => Promise<void>,
		live: () => boolean,
		warm: (mesh: THREE.BatchedMesh) => Promise<void>,
	): Promise<boolean> {
		if (this.meshesInstalled || this.disposed) return this.meshesInstalled;
		const bank = this.ice
			? await loadRingGeometry(yieldSlice, live)
			: shapes.levels;
		if (!bank || !live() || this.disposed) return false;
		const made: THREE.BatchedMesh[] = [];
		const build = async (
			slots: readonly number[],
			detail: "near" | "far",
		): Promise<Batch | undefined> => {
			let vertices = 0;
			let indices = 0;
			for (const levels of bank)
				for (const slot of slots) {
					vertices += levels[slot].getAttribute("position").count;
					indices += levels[slot].index?.count ?? 0;
				}
			const mesh = new THREE.BatchedMesh(
				this.levels.length,
				vertices,
				indices,
				this.ice?.material(detail === "near") ?? shapes.material,
			);
			made.push(mesh);
			mesh.frustumCulled = false;
			mesh.perObjectFrustumCulled = true;
			mesh.sortObjects = false;
			mesh.castShadow = false;
			mesh.visible = false;
			const geometry: number[][] = [];
			for (const levels of bank) {
				geometry.push(slots.map((slot) => mesh.addGeometry(levels[slot])));
				await yieldSlice();
				if (!live()) return undefined;
			}
			const instance = Array.from({ length: this.levels.length }, () => {
				const id = mesh.addInstance(geometry[0][0]);
				mesh.setVisibleAt(id, false);
				return id;
			});
			return { mesh, geometry, instance };
		};
		let near: Batch | undefined;
		let far: Batch | undefined;
		try {
			near = await build([0], "near");
			far = near && (await build([1, 2], "far"));
			// Each batch is compiled and its buffers uploaded while hidden.
			for (const batch of [near, far])
				if (batch && live()) await warm(batch.mesh);
		} catch (error) {
			for (const mesh of made) mesh.dispose();
			throw error;
		}
		if (!near || !far || !live() || this.disposed) {
			for (const mesh of made) mesh.dispose();
			return false;
		}
		this.near = near;
		this.far = far;
		this.shapes = kind;
		for (const batch of [near, far]) {
			batch.mesh.visible = true;
			this.root.add(batch.mesh);
		}
		return true;
	}

	rockAt(slot: number) {
		if (this.ringRecord) return ringRockAt(this.ringRecord, this.plan, slot);
	}

	private streamIce(local: Vec3) {
		if (!this.stream) return;
		const rocks = Math.abs(local.y) > 45 ? [] : this.stream.at(local);
		if (rocks === this.rocks) return;
		for (let i = rocks.length; i < this.rocks.length; i++) {
			if (this.where[i] === 0)
				this.near!.mesh.setVisibleAt(this.near!.instance[i], false);
			if (this.where[i] === 1)
				this.far!.mesh.setVisibleAt(this.far!.instance[i], false);
			this.where[i] = -1;
		}
		this.rocks = rocks;
		this.levels.fill(POINT_LEVEL);
		this.origin = v3(Math.round(local.x), 0, Math.round(local.z));
		this.renderRocks = rocks.map((rock) => ({
			...rock,
			anchor: sub(rock.anchor, this.origin),
		}));
	}

	/** Place the field for this frame; see the module docstring. */
	update(frame: FieldFrame): void {
		if (this.disposed) return;
		const local = fieldCameraLocal(this.plan, frame.gameTime, frame.camera);
		this.streamIce(local);
		const shift = rotateByQuat(this.plan.rotation, this.origin);
		const offset = add(
			fieldOffsetFromCamera(this.plan, frame.gameTime, frame.camera),
			shift,
		);
		if (Math.hypot(offset.x, offset.y, offset.z) > FIELD_DRAW_KM) {
			this.root.visible = false;
			return;
		}
		this.root.visible = true;
		if (this.ice) {
			const sunlight = this.ice.update(
				this.plan,
				frame.gameTime,
				add(this.plan.offsetKm!, shift),
			);
			this.horizon?.update(local, this.origin, frame.pxPerRadian, sunlight);
			this.pointMaterial.color
				.setHex(0xb6d6ed)
				.multiplyScalar(0.15 + 0.85 * sunlight);
		}
		this.root.position.set(offset.x, offset.y, offset.z);
		const r = this.plan.rotation;
		this.root.quaternion.set(r.x, r.y, r.z, r.w);
		this.root.updateMatrixWorld(true);

		const meshes = this.meshesInstalled;
		const np = selectFieldLevels(
			this.renderRocks,
			frame.gameTime,
			sub(local, this.origin),
			frame.pxPerRadian,
			frame.quality,
			this.levels,
			this.pos,
			this.pointPos,
			meshes,
			frame.forward &&
				rotateByQuat(conjugateQuat(this.plan.rotation), frame.forward),
		);
		const perLevel = this.perLevel;
		perLevel.fill(0);
		if (this.near && this.far) {
			this.near.mesh.castShadow = frame.shadows && frame.quality === "high";
			for (let i = 0; i < this.rocks.length; i++) {
				const level = this.levels[i] as FieldLevel;
				perLevel[level]++;
				const want: Where = level === POINT_LEVEL ? -1 : level === 0 ? 0 : 1;
				const was = this.where[i];
				if (was !== want && was !== -1) {
					const old = was === 0 ? this.near : this.far;
					old.mesh.setVisibleAt(old.instance[i], false);
				}
				this.where[i] = want;
				if (want === -1) continue;
				const rock = this.rocks[i];
				const batch = want === 0 ? this.near : this.far;
				this.p.set(this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2]);
				const sq = spinQuat(
					rock,
					rockSpinAngle(rock, frame.gameTime),
					this.spin,
				);
				this.q.set(sq.x, sq.y, sq.z, sq.w);
				this.s.setScalar(rock.radiusKm);
				this.matrix.compose(this.p, this.q, this.s);
				const id = batch.instance[i];
				batch.mesh.setGeometryIdAt(
					id,
					batch.geometry[this.ice ? iceFamily(rock) : rockArchetype(rock)][
						want === 0 ? 0 : level - 1
					],
				);
				batch.mesh.setMatrixAt(id, this.matrix);
				if (was !== want) batch.mesh.setVisibleAt(id, true);
			}
		} else {
			perLevel[POINT_LEVEL] = this.rocks.length;
		}
		this.pointGeometry.setDrawRange(0, np);
		(
			this.pointGeometry.getAttribute("position") as THREE.BufferAttribute
		).needsUpdate = true;
		this.points.visible = np > 0;
	}

	/** Release the batches and points. Shared shapes and material are not
	 *  touched: their geometry was copied into the batch buffers. */
	dispose(): void {
		this.disposed = true;
		this.root.removeFromParent();
		this.near?.mesh.dispose();
		this.far?.mesh.dispose();
		this.near = this.far = undefined;
		this.pointGeometry.dispose();
		this.pointMaterial.dispose();
		this.ice?.dispose();
		this.horizon?.dispose();
		this.root.clear();
	}
}
