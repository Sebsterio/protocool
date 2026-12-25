import { act, render } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { DOUBLE_PRESS_MS } from "@/containers/tracker/tracker.utils";
import { useRevealSelected } from "@/containers/tracker/use-reveal-selected";

vi.mock("@/utils/tracker-cell", () => ({ revealTrackerCell: vi.fn() }));
const { revealTrackerCell } = await import("@/utils/tracker-cell");

const Pill = ({ isSelected, lineCount }) => {
	const pill = useRef(null);
	useRevealSelected(pill, isSelected, lineCount);
	return (
		<div className="tracker-table">
			<div className="tracker-column__cell">
				<button type="button" ref={pill} />
			</div>
		</div>
	);
};

beforeEach(() => {
	vi.useFakeTimers();
	revealTrackerCell.mockClear();
});
afterEach(() => {
	vi.useRealTimers();
});

const wait = (ms) => act(() => vi.advanceTimersByTime(ms));

it("T-16: #374: a selected pill still scrolls into view when its entry loads right after", () => {
	const { rerender } = render(<Pill isSelected={false} lineCount={0} />);
	rerender(<Pill isSelected lineCount={0} />);
	wait(DOUBLE_PRESS_MS / 2);
	rerender(<Pill isSelected lineCount={3} />);
	expect(revealTrackerCell).not.toHaveBeenCalled(); // a second press must still find the pill (T-14)
	wait(DOUBLE_PRESS_MS / 2);
	expect(revealTrackerCell).toHaveBeenCalledTimes(1);
});

it("T-16: lines of an entry that loads later don't move the grid, nor does a pill that is no longer selected", () => {
	const { rerender } = render(<Pill isSelected={false} lineCount={0} />);
	rerender(<Pill isSelected lineCount={0} />);
	wait(DOUBLE_PRESS_MS);
	revealTrackerCell.mockClear();
	rerender(<Pill isSelected lineCount={3} />);
	rerender(<Pill isSelected={false} lineCount={3} />);
	rerender(<Pill isSelected lineCount={3} />);
	rerender(<Pill isSelected={false} lineCount={3} />);
	wait(DOUBLE_PRESS_MS);
	expect(revealTrackerCell).not.toHaveBeenCalled();
});

it("T-16: a pill that is drawn again while selected doesn't move the grid, and does once it is selected anew", () => {
	const { rerender } = render(<Pill isSelected lineCount={1} />);
	wait(DOUBLE_PRESS_MS);
	expect(revealTrackerCell).not.toHaveBeenCalled();
	rerender(<Pill isSelected={false} lineCount={1} />);
	rerender(<Pill isSelected lineCount={1} />);
	wait(DOUBLE_PRESS_MS);
	expect(revealTrackerCell).toHaveBeenCalledTimes(1);
});
