import { useLayoutEffect, useRef, useState } from "react";

import { ProtocolDescription } from "@/containers/protocol-description";

export function CardDescription({ text, name }: { text: string; name: string }) {
	const line = useRef<HTMLDivElement>(null);
	const [expanded, setExpanded] = useState(false);
	const [clipped, setClipped] = useState(false);
	const first = text.split(/\r?\n/, 1)[0];
	useLayoutEffect(() => {
		const node = line.current;
		if (!node) return;
		const measure = () => setClipped(node.scrollWidth > node.clientWidth);
		measure();
		if (typeof ResizeObserver === "undefined") return;
		const observer = new ResizeObserver(measure);
		observer.observe(node);
		return () => observer.disconnect();
	}, [first]);
	const more = clipped || text.trimEnd().includes("\n");
	const open = expanded && more;
	return (
		<div className="card-description">
			<div ref={line} className="card-description-line" aria-hidden={open}>
				{first}
			</div>
			{open && <ProtocolDescription text={text} />}
			{more && (
				<button
					type="button"
					className="button button--plain"
					aria-expanded={open}
					aria-label={`Show ${open ? "less" : "more"} about ${name}`}
					onClick={() => setExpanded(!open)}
				>
					Show {open ? "less" : "more"}
				</button>
			)}
		</div>
	);
}
