import { useLayoutEffect, useRef } from "react";
import type { KeyboardEvent } from "react";

import { Button } from "@/components";

interface NoteBoxProps {
	text: string;
	onChange: (text: string) => void;
	onSave: () => void;
	onBack: () => void;
}

/** The entry's note in the quick bar, with × and a tick (Q-13). */
export const NoteBox = ({ text, onChange, onSave, onBack }: NoteBoxProps) => {
	// The focus goes to the end of the text, whatever had it: the user asked to write
	const box = useRef<HTMLTextAreaElement>(null);
	useLayoutEffect(() => {
		box.current?.focus({ preventScroll: true });
		box.current?.setSelectionRange(box.current.value.length, box.current.value.length);
	}, []);
	// The Enter that opened the box can still be held down, and would write empty lines
	const isKeyHeld = useRef(true);
	const dropHeldKey = (e: KeyboardEvent) => {
		if (!e.repeat) isKeyHeld.current = false;
		else if (isKeyHeld.current) e.preventDefault();
	};
	return (
		<form
			className="quick-bar__form"
			onSubmit={(e) => {
				e.preventDefault();
				onSave();
			}}
		>
			<Button
				type="button"
				compact
				glyph="cross"
				aria-label="Discard changes to the note"
				handler={onBack}
			/>
			<textarea
				ref={box}
				className="quick-bar__note"
				aria-label="Note"
				rows={3}
				value={text}
				onKeyDown={dropHeldKey}
				onKeyUp={(e) => {
					if (e.key === "Enter") isKeyHeld.current = false;
				}}
				onChange={(e) => onChange(e.target.value)}
			/>
			<Button primary compact glyph="check" aria-label="Save note" />
		</form>
	);
};
