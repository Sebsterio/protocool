import {
	CELL_SIZE_MAX,
	CELL_SIZE_MIN,
	CELL_SIZE_STEP,
	COLOR_MODES,
	THEMES,
	saveAppearance,
	useAppearance,
} from "@/data/appearance";

import { Picker } from "@/components";

import "./settings.scss";

const themeNames = { sky: "Sky", mint: "Mint", ember: "Ember" };
const modeNames = { system: "System", light: "Light", dark: "Dark" };

export const Settings = () => {
	const { theme, colorMode, cellSize } = useAppearance();
	const sizeText = cellSize + " px";
	return (
		<>
			<Picker
				legend="Theme"
				options={THEMES}
				value={theme}
				onChange={(theme) => saveAppearance({ theme })}
				label={(id) => (
					<>
						{themeNames[id]}
						<span className="settings-swatch" data-theme={id} aria-hidden="true" />
					</>
				)}
			/>
			<Picker
				legend="Mode"
				options={COLOR_MODES}
				value={colorMode}
				onChange={(colorMode) => saveAppearance({ colorMode })}
				label={(id) => modeNames[id]}
			/>
			<div className="settings-size">
				<label htmlFor="cell-size">Cell size</label>
				<span>{sizeText}</span>
				<input
					id="cell-size"
					type="range"
					min={CELL_SIZE_MIN}
					max={CELL_SIZE_MAX}
					step={CELL_SIZE_STEP}
					value={cellSize}
					aria-valuetext={sizeText}
					onChange={(event) => saveAppearance({ cellSize: event.currentTarget.valueAsNumber })}
				/>
			</div>
		</>
	);
};
