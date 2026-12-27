import "./protocol-description.scss";

type Block = { kind: "ul" | "ol" | "p"; paragraph: boolean; lines: string[] };

function blocksOf(text: string) {
	const blocks: Block[] = [];
	let paragraph = false;
	for (const line of text.split(/\r?\n/)) {
		if (!line.trim()) {
			paragraph = true;
			continue;
		}
		const kind = line.startsWith("- ") ? "ul" : /^\d+\. /.test(line) ? "ol" : "p";
		const last = blocks.at(-1);
		if (!paragraph && last?.kind === kind) last.lines.push(line);
		else blocks.push({ kind, paragraph, lines: [line] });
		paragraph = false;
	}
	return blocks;
}

export function ProtocolDescription({ text }: { text: string }) {
	return (
		<div className="description">
			{blocksOf(text).map(({ kind: Tag, paragraph, lines }, index) => {
				const className = paragraph ? "description-paragraph" : undefined;
				if (Tag === "p")
					return (
						<p key={index} className={className}>
							{lines.join("\n")}
						</p>
					);
				return (
					<Tag key={index} className={className}>
						{lines.map((line, i) => {
							const start = line.indexOf(" ");
							const ordered = Tag === "ol";
							return (
								<li key={i} value={ordered ? parseInt(line, 10) : undefined}>
									<span aria-hidden="true">{ordered ? line.slice(0, start) : "•"}</span>
									<span>{line.slice(start + 1)}</span>
								</li>
							);
						})}
					</Tag>
				);
			})}
		</div>
	);
}
