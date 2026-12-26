import { SEPARATOR, effectiveLevel } from "@/data/entry-utils";
import type { Target } from "@/data/protocol-targets";
import type { EntryData } from "@app/shared";
import { Fragment } from "react";
import type { CSSProperties } from "react";

import { getIntensity, shownLines } from "./pill.utils";

interface PillContentProps {
	target: Target;
	entry?: EntryData;
	/** How many lines there is room for (A-20). */
	lineCount: number;
}

/** What a pill shows of its entry: the intensity, the lines and the signs (T-6, T-8, T-13). */
export const PillContent = ({ target, entry, lineCount }: PillContentProps) => {
	const level = entry && effectiveLevel(entry);
	const lines = shownLines(target, entry, lineCount);
	const hasNote = !!entry?.notes;
	const detailsStyles: CSSProperties & Record<`--${string}`, number> = {
		"--count-digits": lines.more > 9 ? 2 : 1,
	};

	return (
		<>
			{/* Intensity marker */}
			{level && (
				<span
					className={`pill__exercise pill__exercise--intensity-${getIntensity(level.intensity)}`}
				/>
			)}

			{lines.shown.length > 0 && (
				<span
					className={`pill__details ${hasNote || lines.more ? "pill__details--signed" : ""}`}
					style={detailsStyles}
					aria-hidden="true"
				>
					<span className="pill__lines">
						{lines.shown.map((line, i) => (
							<span
								key={i}
								className={`pill__line pill__line--${line.kind} pill__line--length-${line.length}`}
								data-line={line.kind}
							>
								{line.text.split(SEPARATOR).map((value, j) => (
									<Fragment key={j}>
										{j > 0 && <span className="pill__separator">{SEPARATOR}</span>}
										{value}
									</Fragment>
								))}
							</span>
						))}
					</span>
				</span>
			)}
			{hasNote && (
				<svg className="pill__note" viewBox="0 0 24 24" aria-hidden="true">
					<path d="M20 2H4c-1.1 0-2 .9-2 2v18l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2z" />
				</svg>
			)}
			{lines.more > 0 && (
				<span className="pill__more" aria-hidden="true">
					+{lines.more}
				</span>
			)}
		</>
	);
};
