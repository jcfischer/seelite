import {
	type ApertureFrame,
	type EntryPose,
	slotBasis,
} from "../../src/docking";
import { scale } from "../../src/vec3";

/** A pose on the aperture plane that passes every check of a crossing. */
export const squareCrossing = (
	frame: ApertureFrame,
	overrides: Partial<EntryPose> = {},
): EntryPose => ({
	rel: scale(frame.axis, frame.planeKm),
	vRel: scale(frame.axis, -0.05),
	nose: scale(frame.axis, -1),
	up: slotBasis(frame).up,
	...overrides,
});
