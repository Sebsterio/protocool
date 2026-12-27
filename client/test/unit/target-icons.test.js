// The target icon sets (client/src/assets/icons/target-icons.ts, client/src/containers/icon-set.ts): a stored icon key is a string the schema accepts
// (lowercase letters, digits and dashes), which a library protocol can set to anything of that form.
import { starterProtocol } from "@/data/starter-protocol.ts";
import { beforeEach, describe, expect, it, vi } from "vitest";

const STARTER_KEYS = starterProtocol.targets.map(({ icon }) => icon).sort();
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
	it("A-32: Contour loads its starters alone and reserves the other places", async () => {
		expect(icons.getIconSet(choice("contour"))).toBe(icons.LOADING_SET);
		await icons.loadIconSet(choice("contour"), false);
		const set = icons.getIconSet(choice("contour"));
		expect(set.keys.toSorted()).toEqual(STARTER_KEYS);
		for (const key of set.keys) expect(set.get(key)).not.toBe(icons.UNKNOWN_ICON);
		expect(set.get("squat")).toBe(icons.LOADING_ICON);
		expect(set.isPartial).toBe(true);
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

	it("A-32, A-26: both Contour sets cover Silhouette, sharing only the drawings without a person", async () => {
		await icons.loadIconSet(choice("silhouette"));
		const original = icons.getIconSet(choice("silhouette"));
		await icons.loadIconSet(choice("contour"));
		const male = icons.getIconSet(choice("contour"));
		expect(male.keys).toEqual(original.keys);
		expect(icons.getIconSet(choice("contour", "female"))).toBe(icons.LOADING_SET);
		await icons.loadIconSet(choice("contour", "female"));
		const female = icons.getIconSet(choice("contour", "female"));
		expect(female.keys).toEqual(male.keys);
		expect(icons.getIconSet(choice("contour"))).toBe(male);
		expect(male.keys.filter((key) => male.get(key).url === female.get(key).url).sort()).toEqual([
			"basketball",
			"boxing-and-martial-arts",
			"cardio",
			"circuit-training",
			"football",
			"golf",
			"hiit",
			"padel",
			"rest-day",
			"skating",
			"tennis",
			"volleyball",
			"zone-2",
		]);
		for (const set of [male, female]) {
			expect(set.isPartial).toBeFalsy();
			for (const key of set.keys) {
				expect(decodeURIComponent(set.get(key).url)).toMatch(
					/^data:image\/svg\+xml,<svg .*<\/svg>\s*$/s
				);
				expect(set.get(key).url).not.toBe(original.get(key).url);
			}
		}
	});

	it("A-32: Contour keeps its starter icons after a failed second file and retries it", async () => {
		const female = choice("contour", "female");
		await icons.loadIconSet(female, false);
		const chest = icons.getIconSet(female).get("chest").url;
		vi.doMock("@/assets/icons/contour-female", () => {
			throw new Error("offline");
		});
		await icons.loadIconSet(female);
		expect(icons.getIconSet(female).get("squat")).toBe(icons.UNKNOWN_ICON);
		expect(icons.getIconSet(female).get("chest").url).toBe(chest);
		vi.doUnmock("@/assets/icons/contour-female");
		await icons.loadIconSet(female);
		expect(icons.getIconSet(female).keys).toContain("squat");
	});

	it("A-32: even if the chosen starter and the Contour remainder both fail, the fallback is usable", async () => {
		vi.doMock("@/assets/icons/silhouette-male-starter", () => {
			throw new Error("offline");
		});
		vi.doMock("@/assets/icons/contour-male", () => {
			throw new Error("offline");
		});
		await icons.loadIconSet(choice("silhouette"));
		const set = icons.getIconSet(choice("silhouette"));
		expect(set.keys).toEqual(STARTER_KEYS);
		expect(set.get("shoulders").url).toBe(icons.getIconSet(choice("contour")).get("shoulders").url);
		expect(set.get("squat")).toBe(icons.UNKNOWN_ICON);
		vi.doUnmock("@/assets/icons/silhouette-male-starter");
		vi.doUnmock("@/assets/icons/contour-male");
	});

	it("A-32: a slow second file can't hold up the fallback for the selected body", async () => {
		const { promise, resolve } = Promise.withResolvers();
		vi.doMock("@/assets/icons/anatomic-female-starter", () => {
			throw new Error("offline");
		});
		vi.doMock("@/assets/icons/anatomic-female", () => promise);
		try {
			const female = choice("anatomic", "female");
			await icons.loadIconSet(female);
			const set = icons.getIconSet(female);
			expect(set).toBe(icons.getIconSet(choice("contour", "female")));
			expect(set.keys).toContain("squat");
			expect(icons.getIconSet(choice("contour", "male"))).toBe(icons.LOADING_SET);
		} finally {
			resolve({ default: {} });
			await vi.dynamicImportSettled();
			vi.doUnmock("@/assets/icons/anatomic-female-starter");
			vi.doUnmock("@/assets/icons/anatomic-female");
		}
	});

	it("A-32: a failed Contour starter stops at a question mark and can recover", async () => {
		const choiceOfIcons = choice("contour");
		vi.doMock("@/assets/icons/contour-male-starter", () => {
			throw new Error("offline");
		});
		await icons.loadIconSet(choiceOfIcons);
		const partial = icons.getIconSet(choiceOfIcons);
		expect(partial.get("chest")).toBe(icons.UNKNOWN_ICON);
		expect(partial.keys).toContain("squat");
		vi.doUnmock("@/assets/icons/contour-male-starter");
		await icons.loadIconSet(choiceOfIcons);
		expect(icons.getIconSet(choiceOfIcons).keys).toContain("chest");
	});

	it("A-17: preload keeps Contour starters for both bodies without loading either remainder", async () => {
		icons.preloadIcons();
		await vi.dynamicImportSettled();
		for (const body of ["male", "female"])
			expect(icons.getIconSet(choice("contour", body)).keys).toEqual(STARTER_KEYS);
	});

	it("A-32: Silhouette has the same keys for both bodies, with the starter keys and the default", async () => {
		await Promise.all(["male", "female"].map((b) => icons.loadIconSet(choice("silhouette", b))));
		const male = icons.getIconSet(choice("silhouette"));
		const female = icons.getIconSet(choice("silhouette", "female"));
		expect(male.keys.length).toBeGreaterThan(100);
		expect(female.keys).toEqual(male.keys);
		expect(male.keys).toEqual(expect.arrayContaining([...STARTER_KEYS, icons.DEFAULT_ICON_KEY]));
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
		["contour", "male"],
		["contour", "female"],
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
			await icons.loadIconSet(choice("contour"), false);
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
			expect(icons.getIconSet(choice(style)).keys).toContain("squat");
			vi.doUnmock(`@/assets/icons/${style}-male-starter`);
			await icons.loadIconSet(choice(style));
			expect(icons.getIconSet(choice(style)).keys).toContain("squat");
			expect(icons.getIconSet(choice(style))).not.toBe(icons.getIconSet(choice("contour")));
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
