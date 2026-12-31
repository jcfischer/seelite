import { publicUrl } from "./game-url.mjs";

export async function seedLiveSave(page, origin, { berth, blob }) {
	await page.goto(publicUrl(origin, "credits"), { waitUntil: "load" });
	await page.evaluate(
		async ({ berth, blob }) => {
			const { indexedDbSaveBackend, DEFAULT_SLOT } = await import(
				"/src/save-store.ts"
			);
			await indexedDbSaveBackend().write(berth ?? DEFAULT_SLOT, "live", blob);
		},
		{ berth, blob },
	);
}
