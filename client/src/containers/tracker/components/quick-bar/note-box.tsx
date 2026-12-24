import { useLayoutEffect, useRef } from "react";

interface NoteBoxProps {
	text: string;
	onChange: (text: string) => void;
	onSave: () => void;
	onBack: () => void;
}

/** The entry's note in the quick bar, with × and OK (Q-13). */
export const NoteBox = ({ text, onChange, onSave, onBack }: NoteBoxProps) => {
	// The focus goes to the end of the text, whatever had it: the user asked to write
	const box = useRef<HTMLTextAreaElement>(null);
	useLayoutEffect(() => {
		box.current?.focus({ preventScroll: true });
		box.current?.setSelectionRange(box.current.value.length, box.current.value.length);
	}, []);
	return (
		<form
			className="quick-bar__form"
			onSubmit={(e) => {
				e.preventDefault();
				onSave();
			}}
		>
			<button
				type="button"
				className="button button--compact"
				aria-label="Discard changes to the note"
				onClick={onBack}
			>
				×
			</button>
			<textarea
				ref={box}
				className="quick-bar__note"
				aria-label="Note"
				rows={3}
				value={text}
				onChange={(e) => onChange(e.target.value)}
			/>
			<button type="submit" className="button button--primary quick-bar__ok">
				OK
			</button>
		</form>
	);
};
