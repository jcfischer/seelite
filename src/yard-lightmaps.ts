import { fetchBundled } from "./bundle-fetch";
import { decodeBitmap } from "./gpu-sources";
import { HeldTextures } from "./held-textures";
import { SHIPYARD_LIGHTMAP_URLS } from "./model-urls";
import type { ShipyardForm } from "./station-mesh";
import { streamedTexture } from "./texture-stream";

const encoded = new Map<ShipyardForm, Blob>();

/** Fetch a yard's lightmap with its model and keep it as stored, so a jump to
 *  such a yard waits for no download. */
export async function keepEncodedLightmap(form: ShipyardForm): Promise<void> {
	const { pathname } = new URL(SHIPYARD_LIGHTMAP_URLS[form], location.href);
	const response = await fetchBundled(pathname);
	if (!response.ok) throw new Error(`${pathname}: ${response.status}`);
	encoded.set(form, await response.blob());
}

/** The baked work light of the yards that are drawn now:
 *  https://github.com/jcfischer/seelite/issues/1804 */
export const yardLightmaps = new HeldTextures<ShipyardForm>((form, signal) =>
	streamedTexture(
		() => decodeBitmap(encoded.get(form) ?? SHIPYARD_LIGHTMAP_URLS[form]),
		signal,
	),
);
