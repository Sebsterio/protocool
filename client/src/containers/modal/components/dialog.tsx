import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { AriaAttributes, ReactNode, RefObject } from "react";
import { createPortal } from "react-dom";
import { useLocation } from "react-router";

import { focusFirst, focusTrail } from "@/utils/focus";

import { openDialog } from "./dialog-stack";

interface DialogProps extends Pick<
	AriaAttributes,
	"aria-label" | "aria-labelledby" | "aria-describedby"
> {
	role?: "dialog" | "alertdialog";
	/** Escape, a click outside, the browser's Back (A-22), and a navigation to another page. */
	onClose: () => void;
	/** A write is under way: the dialog can't be closed until it has committed or failed. */
	isPending: boolean;
	/** What has the focus first; by default, the dialog itself. */
	initialFocus?: RefObject<HTMLElement | null>;
	/** Where the focus goes when the dialog closes; by default, where it was when the dialog opened. */
	opener?: Element | null;
	children: ReactNode;
}

/**
 * The shell of every dialog: the card over the page, which is inert meanwhile (A-8). It sits in `<body>`, outside the page
 * and the dialog below it, because nothing inside an inert element can be used.
 */
export const Dialog = ({
	role = "dialog",
	onClose,
	isPending,
	initialFocus,
	opener,
	children,
	...aria
}: DialogProps) => {
	const overlay = useRef<HTMLDivElement>(null);
	const card = useRef<HTMLDivElement>(null);

	// Another page, which only a longer jump in the history can lead to while a dialog is open (A-22). A page that stays the
	// same across it, such as two visits in a row, would keep its dialog
	const { key } = useLocation();
	const seen = useRef(key);
	useLayoutEffect(() => {
		if (seen.current === key) return;
		seen.current = key;
		onClose();
	}, [key, onClose]);

	const escape = useRef(() => {});
	useLayoutEffect(() => {
		escape.current = isPending ? () => {} : onClose;
	});

	// Read during the first render: the inert page loses the focus. If the opener is gone when the dialog closes (the row
	// that held it was deleted), its nearest focusable ancestor takes the focus
	const [trail] = useState(() => focusTrail(opener ?? document.activeElement));
	useLayoutEffect(() => {
		if (!overlay.current || !card.current) return;
		const close = openDialog({
			overlay: overlay.current,
			card: card.current,
			onEscape: () => escape.current(),
		});
		focusFirst([initialFocus?.current, card.current].filter((e) => !!e));
		return close;
	}, [initialFocus]);
	// Not a layout effect: the opener may be in a fieldset that is enabled again by the same render
	useEffect(
		() => () => {
			// Only when nothing else took it meanwhile, such as a dialog that replaces this one
			if (document.activeElement === document.body) focusFirst(trail);
		},
		[trail]
	);

	return createPortal(
		<div className="modal" ref={overlay}>
			<div
				className="modal__bg"
				// The press leaves the focus where it is, so that a dialog that stays open keeps it (A-23)
				onMouseDown={(e) => e.preventDefault()}
				onClick={isPending ? undefined : onClose}
			></div>
			<div className="modal__card" role={role} aria-modal="true" tabIndex={-1} ref={card} {...aria}>
				{children}
			</div>
		</div>,
		document.body
	);
};
