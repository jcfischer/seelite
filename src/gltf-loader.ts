import type * as THREE from "three";
import {
	GLTFLoader,
	type GLTFLoaderPlugin,
	type GLTFParser,
} from "three/addons/loaders/GLTFLoader.js";
import { decodeBitmap, type GpuSources, gpuSources } from "./gpu-sources";

/** Keeps the images a model embeds; one it names by hash is `shared-image.ts`'s. */
export const keptImagesPlugin =
	(sources: GpuSources = gpuSources) =>
	(parser: GLTFParser): GLTFLoaderPlugin => ({
		name: "SEELITE_kept_images",
		async afterRoot() {
			const { sourceCache } = parser as unknown as {
				sourceCache: Record<number, Promise<THREE.Texture>>;
			};
			for (const [index, loading] of Object.entries(sourceCache)) {
				const image = parser.json.images[Number(index)];
				if (image.bufferView === undefined) continue;
				const [texture, bytes] = await Promise.all([
					loading.catch(() => null),
					parser.getDependency("bufferView", image.bufferView),
				]);
				if (!texture) continue;
				const encoded = new Blob([bytes], { type: image.mimeType });
				sources.keepImage(texture.source, () => decodeBitmap(encoded));
			}
		},
	});

/**
 * The one way the game reads a model: three's `GLTFLoader`, with every image
 * the file carries kept encoded, so `gpu-sources.ts` can decode it again after
 * the graphics process is lost (node #1793).
 */
export const gltfLoader = (): GLTFLoader =>
	new GLTFLoader().register(keptImagesPlugin());
