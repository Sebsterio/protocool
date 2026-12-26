// The target editor's metric ids at Save (#180, decided on #200): a type change gives the metric a new id (P-27), so the
// values stored under the old type count as a removed metric's (M-21).
import { describe, expect, it } from "vitest";

import {
	changedFields,
	renewRetypedIds,
	withType,
} from "@/containers/protocol-target-menu/protocol-target-menu.utils";

const kg = { id: "m-kg", label: "kg", type: "number", default: 20 };
const reps = { id: "m-reps", label: "reps", type: "number", default: 10 };

describe("renewRetypedIds", () => {
	it("P-27: a metric whose type changed gets a new id; the rest of it is kept", () => {
		const [renewed, other] = renewRetypedIds([kg, reps], [withType(kg, "checkbox"), reps]);
		expect(renewed.id).not.toBe(kg.id);
		expect(renewed).toMatchObject({ label: "kg", type: "checkbox", default: false });
		expect(other).toBe(reps);
	});

	it("P-27: a metric switched to another type and back before Save keeps its id", () => {
		const back = withType(withType(kg, "checkbox"), "number");
		expect(renewRetypedIds([kg], [back])[0].id).toBe(kg.id);
	});

	it("P-27: a change between number and large number keeps the id, and the default within the new limit", () => {
		const large = withType(kg, "large-number");
		expect(large).toEqual({ ...kg, type: "large-number" });
		expect(renewRetypedIds([kg], [large])[0].id).toBe(kg.id);
		expect(renewRetypedIds([large], [kg])[0].id).toBe(kg.id);
		expect(withType({ ...large, default: 5000 }, "number")).toMatchObject({ default: 1 });
		expect(renewRetypedIds([large], [withType(large, "checkbox")])[0].id).not.toBe(kg.id);
	});

	it("P-27: an edit other than the type keeps the id, and a new metric is left as it is", () => {
		const added = { id: "m-new", label: "sets", type: "number", default: 1 };
		const result = renewRetypedIds([kg], [{ ...kg, label: "lbs", default: 40 }, added]);
		expect(result.map((m) => m.id)).toEqual([kg.id, "m-new"]);
	});
});

describe("changedFields", () => {
	const level = { id: "l-hard", label: "Hard", intensity: 3, recovery: 2 };
	const before = { id: "t", name: "arms", icon: "arms", levels: [level], metrics: [kg] };
	const untouched = { ...before, description: "" };

	it("#213: an untouched draft changes nothing, also after an edit was undone", () => {
		const metrics = [withType(withType(kg, "checkbox"), "number")];
		expect(changedFields({ ...before, metrics }, { ...untouched, metrics: [...metrics] })).toEqual(
			{}
		);
		expect(changedFields(before, { ...untouched, name: "arms " })).toEqual({});
		const spaced = { levels: [{ ...level, label: "Hard " }], metrics: [{ ...kg, label: " kg" }] };
		expect(changedFields(before, { ...untouched, ...spaced })).toEqual({});
	});

	it.each([
		{ name: "biceps" },
		{ description: "Curls" },
		{ icon: "back" },
		{ levels: [{ ...level, recovery: 1 }] },
		{ metrics: [kg, reps] },
	])("#213: names only the edited field: %o", (edit) => {
		expect(changedFields(before, { ...untouched, ...edit })).toEqual(edit);
	});

	it("#213: an emptied description is a change", () => {
		const described = { ...before, description: "Curls" };
		expect(changedFields(described, untouched)).toEqual({ description: "" });
	});
});
