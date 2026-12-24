import {
	CELL_HEIGHTS,
	COLOR_MODES,
	THEMES,
	TRACKER_SCALE_MAX,
	TRACKER_SCALE_MIN,
	TRACKER_SCALE_STEP,
	saveAppearance,
	useAppearance,
} from "@/data/appearance";

import { Picker } from "@/components";

import { PressSettings } from "./press-settings";

import "./settings.scss";

const themeNames = { sky: "Sky", mint: "Mint", ember: "Ember" };
const modeNames = { system: "System", light: "Light", dark: "Dark" };

export const Settings = () => {
	const { theme, colorMode, trackerScale, cellHeight } = useAppearance();
	const scaleText = trackerScale + "%";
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
				<label htmlFor="tracker-scale">Tracker scale</label>
				<span>{scaleText}</span>
				<input
					id="tracker-scale"
					type="range"
					min={TRACKER_SCALE_MIN}
					max={TRACKER_SCALE_MAX}
					step={TRACKER_SCALE_STEP}
					value={trackerScale}
					aria-valuetext={scaleText}
					onChange={(event) => saveAppearance({ trackerScale: event.currentTarget.valueAsNumber })}
				/>
			</div>
			<Picker
				legend="Cell height"
				options={CELL_HEIGHTS}
				value={cellHeight}
				onChange={(cellHeight) => saveAppearance({ cellHeight })}
				label={(lines) => (lines === 1 ? "1 line" : `${lines} lines`)}
			/>
			<PressSettings />
		</>
	);
};
