import type { Target } from "@/data/protocol-targets";

import { Heading, Row, Snippet, Stack, Table } from "@/components";

export const TargetPreview = ({ target }: { target: Target }) => {
	const { levels, metrics, name } = target;

	return (
		<Snippet>
			<Stack>
				<Heading small text={name} />

				<Row center>
					<Table
						headCells={["Label", "Type", "Default"]}
						bodyRows={metrics.map((metric) => {
							const { label, type, default: defaultValue } = metric;
							return [
								label,
								type.replace("-", " "),
								defaultValue === undefined ? "" : String(defaultValue),
							];
						})}
					/>
				</Row>

				<Row center>
					<Table
						headCells={["Label", "Intensity", "Recovery"]}
						bodyRows={levels.map((level) => {
							const { label, intensity, recovery } = level;
							return [label, intensity, recovery];
						})}
					/>
				</Row>
			</Stack>
		</Snippet>
	);
};
