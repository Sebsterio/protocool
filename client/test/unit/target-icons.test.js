// The target icon sets (client/src/assets/icons/target-icons.ts, client/src/containers/icon-set.ts): a stored icon key is a string the schema accepts
// (lowercase letters, digits and dashes), which a library protocol can set to anything of that form.
import { starterProtocol } from "@/data/starter-protocol.ts";
import { beforeEach, describe, expect, it, vi } from "vitest";

const CONTOUR_KEYS = ["arms", "back", "calves", "cardio", "chest", "core", "glutes", "quads"];
const choice = (iconStyle, targetIcons = "male") => ({ iconStyle, targetIcons });

let icons;
beforeEach(async () => {
	vi.resetModules();
	icons = {
		...(await import("@/assets/icons/target-icons")),
		...(await import("@/containers/icon-set")),
	};
});

describe("target icon sets", () => {
	it("A-32: Contour has the original icons, at once, and a question mark for every other key", () => {
		const set = icons.getIconSet(choice("contour"));
		expect(set.keys.toSorted()).toEqual(CONTOUR_KEYS);
		for (const key of set.keys) expect(set.get(key)).not.toBe(icons.UNKNOWN_ICON);
		expect(set.get("squat")).toBe(icons.UNKNOWN_ICON);
	});

	// "constructor" is the one inherited name the key pattern allows
	it.each(["contour", "silhouette", "anatomic"])(
		"P-26: %s has a question mark for unknown keys",
		async (style) => {
			await icons.loadIconSet(choice(style));
			const set = icons.getIconSet(choice(style));
			expect(set.get("no-such-icon")).toBe(icons.UNKNOWN_ICON);
			expect(set.get("constructor")).toBe(icons.UNKNOWN_ICON);
		}
	);

	it("A-26: female Contour has its own chest, core, back and glutes, and shares the other icons", () => {
		const male = icons.getIconSet(choice("contour"));
		const female = icons.getIconSet(choice("contour", "female"));
		const differing = male.keys.filter((key) => female.get(key).url !== male.get(key).url);
		expect(differing.toSorted()).toEqual(["back", "chest", "core", "glutes"]);
	});

	it("A-32: Silhouette has the same keys for both bodies, with all of Contour's and the default", async () => {
		await Promise.all(["male", "female"].map((b) => icons.loadIconSet(choice("silhouette", b))));
		const male = icons.getIconSet(choice("silhouette"));
		const female = icons.getIconSet(choice("silhouette", "female"));
		expect(male.keys.length).toBeGreaterThan(100);
		expect(female.keys).toEqual(male.keys);
		expect(male.keys).toEqual(expect.arrayContaining([...CONTOUR_KEYS, icons.DEFAULT_ICON_KEY]));
		expect(female.get("chest").url).not.toBe(male.get("chest").url);
		expect(decodeURIComponent(male.get("chest").url)).toMatch(
			/^data:image\/svg\+xml,<svg .*<\/svg>\s*$/s
		);
	});

	it("A-32, A-26: both Anatomic sets load independently, with every Silhouette key", async () => {
		await icons.loadIconSet(choice("silhouette"));
		const original = icons.getIconSet(choice("silhouette"));
		expect(icons.getIconSet(choice("anatomic"))).toBe(icons.LOADING_SET);
		await icons.loadIconSet(choice("anatomic"));
		expect(icons.getIconSet(choice("anatomic", "female"))).toBe(icons.LOADING_SET);
		await icons.loadIconSet(choice("anatomic", "female"));
		const male = icons.getIconSet(choice("anatomic"));
		const female = icons.getIconSet(choice("anatomic", "female"));
		expect(male.keys).toEqual(original.keys);
		expect(female.keys).toEqual(original.keys);
		expect(male.get("cardio").url).toBe(female.get("cardio").url);
		expect(male.get("chest").url).not.toBe(female.get("chest").url);
		expect(male.get("chest").url).not.toBe(original.get("chest").url);
		expect(icons.getIconSet(choice("silhouette"))).toBe(original);
	});

	it("A-32: every icon is the same placeholder until its own file has loaded", async () => {
		const get = (key) => icons.getIconSet(choice("silhouette")).get(key);
		expect(get("chest")).toBe(icons.LOADING_ICON);
		expect(get("squat")).toBe(icons.LOADING_ICON);
		await icons.loadIconSet(choice("silhouette"), false);
		const chest = get("chest").url;
		expect(chest).toMatch(/^data:/);
		expect(chest).not.toBe(icons.LOADING_ICON.url);
		expect(get("squat")).toBe(icons.LOADING_ICON);
		await icons.loadIconSet(choice("silhouette"));
		expect(get("chest").url).toBe(chest);
		expect(get("squat").url).not.toBe(icons.LOADING_ICON.url);
	});

	it.each([
		["silhouette", "male"],
		["silhouette", "female"],
		["anatomic", "male"],
		["anatomic", "female"],
	])(
		"A-32: the first %s %s file has the icons of the starter protocol's targets",
		async (style, body) => {
			await icons.loadIconSet(choice(style, body), false);
			const starter = starterProtocol.targets.map(({ icon }) => icon);
			expect(icons.getIconSet(choice(style, body)).keys.toSorted()).toEqual(starter.toSorted());
			expect(icons.STARTER_KEYS.toSorted()).toEqual(starter.toSorted());
		}
	);

	it("A-17, A-32: once the app has started, a newly chosen body loads whole", async () => {
		icons.preloadIcons();
		await icons.loadIconSet(choice("silhouette", "female"), false);
		expect(icons.getIconSet(choice("silhouette", "female")).keys).toContain("squat");
	});

	describe.each(["silhouette", "anatomic"])("%s", (style) => {
		it("A-32: a question mark stands in for the icons whose file fails to load, until a later try succeeds", async () => {
			vi.doMock(`@/assets/icons/${style}-male`, () => {
				throw new Error("offline");
			});
			await icons.loadIconSet(choice(style));
			const chest = icons.getIconSet(choice(style)).get("chest");
			expect(chest.url).not.toBe(icons.getIconSet(choice("contour")).get("chest").url);
			expect(icons.getIconSet(choice(style)).get("squat")).toBe(icons.UNKNOWN_ICON);
			vi.doUnmock(`@/assets/icons/${style}-male`);
			await icons.loadIconSet(choice(style));
			expect(icons.getIconSet(choice(style)).keys).toContain("squat");
		});

		it("A-32: Contour stands in for a set that fails to load, until a later try succeeds", async () => {
			vi.doMock(`@/assets/icons/${style}-male-starter`, () => {
				throw new Error("offline");
			});
			await icons.loadIconSet(choice(style));
			expect(icons.getIconSet(choice(style))).toBe(icons.getIconSet(choice("contour")));
			vi.doUnmock(`@/assets/icons/${style}-male-starter`);
			await icons.loadIconSet(choice(style));
			expect(icons.getIconSet(choice(style)).keys).toContain("squat");
		});
	});

	it("A-32: a style that fails to load leaves another one as it was", async () => {
		await icons.loadIconSet(choice("silhouette"));
		const silhouette = icons.getIconSet(choice("silhouette"));
		vi.doMock("@/assets/icons/anatomic-male-starter", () => {
			throw new Error("offline");
		});
		await icons.loadIconSet(choice("anatomic"));
		vi.doUnmock("@/assets/icons/anatomic-male-starter");
		expect(icons.getIconSet(choice("anatomic"))).toBe(icons.getIconSet(choice("contour")));
		expect(icons.getIconSet(choice("silhouette"))).toBe(silhouette);
	});
});
