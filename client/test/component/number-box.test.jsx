// The number box of the entry modal and the target menu, by itself (spec: tracker.md, M-4): what depends on the kind of
// key press.
import { createEvent, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { Input } from "@/components/input";

const Box = ({ onSubmit }) => {
	const [value, setValue] = useState("12");
	return (
		<form
			onSubmit={(e) => {
				e.preventDefault();
				onSubmit?.(value);
			}}
		>
			<Input type="number" aria-label="kg" max={999} value={value} handler={setValue} />
		</form>
	);
};
const box = () => screen.getByRole("spinbutton", { name: "kg" });

describe("Number box", () => {
	it("M-4: Enter submits the form that the box is in", async () => {
		const onSubmit = vi.fn();
		render(<Box onSubmit={onSubmit} />);
		await userEvent.type(box(), "3{Enter}");
		expect(onSubmit).toHaveBeenCalledExactlyOnceWith("123");
	});

	it.each([
		["a letter", "12", "e", true],
		["a second separator", "1.2", ",", true],
		["a first separator", "12", ",", false],
		["a line break, as some browsers send Enter,", "12", "\r", false],
	])("M-4: %s is refused before it is in the box: %s + %j, %s", (_what, text, key, isRefused) => {
		render(<Box />);
		fireEvent.change(box(), { target: { value: text } });
		box().setSelectionRange(text.length, text.length);
		// React makes its onBeforeInput from this one where there is no TextEvent, as in jsdom
		const press = createEvent.keyPress(box(), { key, which: key.charCodeAt(0) });
		fireEvent(box(), press);
		expect(press.defaultPrevented).toBe(isRefused);
	});

	it("M-4: an input method's text stays as it is until it is complete", () => {
		render(<Box />);
		fireEvent.compositionStart(box());
		fireEvent.input(box(), { target: { value: "１２x" }, isComposing: true });
		expect(box()).toHaveValue("１２x");
		fireEvent.compositionEnd(box());
		expect(box()).toHaveValue("12");
	});
});
