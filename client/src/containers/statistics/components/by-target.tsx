import type { StatisticsData } from "@/data/statistics";
import { useState } from "react";

import { Text } from "@/components";

import { numberMetrics } from "../statistics.utils";

import { HighestChart } from "./highest-chart";
import { VolumeChart } from "./volume-chart";

interface ByTargetProps {
	data: StatisticsData;
	today: string;
}

// The charts of one target, which a menu picks (S-9)
export const ByTarget = ({ data: { protocol, archived, entries }, today }: ByTargetProps) => {
	const [pickedId, setPickedId] = useState<string | null>(null);
	const targets = [...(protocol?.targets ?? []), ...archived.map(({ target }) => target)];
	// The first one again when the picked one is gone, for example deleted on another device
	const target = targets.find(({ id }) => id === pickedId) ?? targets[0];

	return (
		<section className="statistics__section" aria-labelledby="statistics-targets">
			<div className="statistics__bar">
				<h3 id="statistics-targets">By target</h3>
				{target && (
					<label className="statistics__menu">
						Target
						<select value={target.id} onChange={(e) => setPickedId(e.target.value)}>
							{!!protocol?.targets.length && (
								<optgroup label={protocol.name}>
									{protocol.targets.map(({ id, name }) => (
										<option key={id} value={id}>
											{name}
										</option>
									))}
								</optgroup>
							)}
							{archived.length > 0 && (
								<optgroup label="Archived">
									{archived.map(({ target: { id, name }, protocolId, protocolName }) => (
										<option key={id} value={id}>
											{protocolId === protocol?.id ? name : `${name} (${protocolName})`}
										</option>
									))}
								</optgroup>
							)}
						</select>
					</label>
				)}
			</div>
			{!target ? (
				<Text>{protocol ? "This protocol has no targets." : "There is no current protocol."}</Text>
			) : numberMetrics(target).length === 0 ? (
				<Text>This target has no numbers to chart.</Text>
			) : (
				<div className="statistics__row" key={target.id}>
					<VolumeChart target={target} entries={entries} today={today} />
					<HighestChart target={target} entries={entries} today={today} />
				</div>
			)}
		</section>
	);
};
