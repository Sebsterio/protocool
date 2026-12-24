import type { ProtocolData } from "@app/shared";

import { Separator } from "@/components";

import "./protocol-sources.scss";

// The library protocols that a protocol was imported from, the original first (P-14). Shown by the editor and the preview;
// nothing for a protocol of the user's own
export const ProtocolSources = ({ sources }: { sources: ProtocolData["sources"] }) =>
	sources.length > 0 && (
		<>
			<Separator text="Imported from" />
			<ol className="protocol-sources" aria-label="Imported from">
				{sources.map(({ id, name, author }) => (
					<li key={id}>
						{name}, by {author}
					</li>
				))}
			</ol>
		</>
	);
