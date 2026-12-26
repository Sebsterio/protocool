import { maxValue } from "@/data/entry-utils";
import type { MouseEvent } from "react";

import { Button, Input, Row, Stack, Table } from "@/components";
import type { InputProps, InputTarget } from "@/components/input/input";

import {
	LIMITS,
	METRIC_TYPES,
	getSplicedArray,
	getUpdatedArray,
	getValueFromInput,
	newMetric,
	withType,
} from "../protocol-target-menu.utils";
import type { Metric } from "../protocol-target-menu.utils";

import "./metrics-section.scss";

interface MetricsSectionProps {
	metrics: Metric[];
	setMetrics: (metrics: Metric[]) => void;
}

export const MetricsSection = ({ metrics, setMetrics }: MetricsSectionProps) => {
	// Add a new metric at the end (a target holds at most 3)
	const addMetric = (e: MouseEvent) => {
		e.preventDefault();
		setMetrics([...metrics, newMetric(metrics)]);
	};

	// Remove metrics item with corresponding index
	const removeMetric = (e: MouseEvent<HTMLButtonElement>) => {
		e.preventDefault();
		// currentTarget is the "-" button itself, which carries the data-index (target could be a child element)
		const index = e.currentTarget.dataset.index;
		setMetrics(getSplicedArray(metrics, index));
	};

	// Modify metric prop value if valid
	const updateMetric = (type: string, value: string, target: InputTarget) => {
		const { name, dataset } = target;
		const checked = target instanceof HTMLInputElement && target.checked;
		const { index } = dataset;
		const newValue = getValueFromInput(type, checked, value);
		if (name === "type") {
			const chosen = METRIC_TYPES.find(([type]) => type === newValue)?.[0];
			if (!chosen) return;
			return setMetrics(metrics.map((p, i) => (i === Number(index) ? withType(p, chosen) : p)));
		}
		// Labels are checked for repeats at Save (validateTarget), so a label can grow through another's prefix
		setMetrics(getUpdatedArray(metrics, index, name, newValue));
	};

	// ---------------------- Render -----------------------

	const MetricInput = (
		name: string,
		type: string,
		value: string | number | boolean,
		i: number,
		{ max, options }: Pick<InputProps, "max" | "options"> = {}
	) => (
		<Input
			key={name}
			type={type}
			name={name}
			aria-label={`Metric ${i + 1} ${name}`}
			value={value}
			checked={type === "checkbox" ? !!value : undefined}
			max={max}
			emptyIsZero
			data={["index", i]}
			handler={(text, target) => updateMetric(type, text, target)}
			options={options}
		/>
	);

	const getTableRow = (metric: Metric, i: number) => {
		const { label, type, default: defaultValue } = metric;

		return [
			<Button
				key="remove"
				text="-"
				aria-label={`Remove metric ${i + 1}`}
				handler={removeMetric}
				data={["index", i]}
			/>,
			MetricInput("label", "text", label, i),
			MetricInput("type", "select", type, i, { options: METRIC_TYPES }),
			type === "checkbox"
				? MetricInput("default", "checkbox", defaultValue ?? false, i)
				: MetricInput("default", "number", defaultValue ?? 0, i, { max: maxValue(type) }),
		];
	};

	return (
		<Stack compact>
			<Row center>
				{!!metrics.length && (
					<div className="metrics-table">
						<Table
							emptyCornerCell
							headCells={["Label", "Type", "Default"]}
							bodyRows={metrics.map((metric, i) => getTableRow(metric, i))}
						/>
					</div>
				)}
			</Row>
			<Row>
				<Button text="New metric" handler={addMetric} disabled={metrics.length >= LIMITS.metrics} />
			</Row>
		</Stack>
	);
};

export default MetricsSection;
