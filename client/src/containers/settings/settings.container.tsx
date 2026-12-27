import {
	CELL_HEIGHTS,
	COLOR_MODES,
	ICON_STYLES,
	TARGET_ICON_SETS,
	THEMES,
	TRACKER_SCALE_MAX,
	TRACKER_SCALE_MIN,
	TRACKER_SCALE_STEP,
	TRACKER_SKINS,
	saveAppearance,
	useAppearance,
} from "@/data/appearance";

import { Picker } from "@/components";

import { MessageSettings } from "./message-settings";
import { PressSettings } from "./press-settings";
import { ResetSettings } from "./reset-settings";

import "./settings.scss";

const themeNames = { sky: "Sky", mint: "Mint", ember: "Ember" };
const modeNames = { system: "System", light: "Light", dark: "Dark" };
const skinNames = { classic: "Classic", vivid: "Vivid" };
const iconStyleNames = { silhouette: "Silhouette", contour: "Contour", anatomic: "Anatomic" };
const iconSetNames = { male: "Male", female: "Female" };

interface AppearanceSliderProps {
	id: string;
	label: string;
	min: number;
	max: number;
	step: number;
	value: number;
	valueText: string;
	onChange: (value: number) => void;
}

const AppearanceSlider = ({
	id,
	label,
	min,
	max,
	step,
	value,
	valueText,
	onChange,
}: AppearanceSliderProps) => (
	<div className="settings-size">
		<label htmlFor={id}>{label}</label>
		<span>{valueText}</span>
		<input
			id={id}
			type="range"
			min={min}
			max={max}
			step={step}
			value={value}
			aria-valuetext={valueText}
			onChange={(event) => onChange(event.currentTarget.valueAsNumber)}
		/>
	</div>
);

export const Settings = () => {
	const { theme, colorMode, trackerSkin, iconStyle, targetIcons, trackerScale, cellHeight } =
		useAppearance();
	return (
		<div className="settings">
			<section className="settings__section" aria-labelledby="settings-appearance">
				<h3 id="settings-appearance">Appearance</h3>
				<AppearanceSlider
					id="tracker-scale"
					label="Tracker scale"
					min={TRACKER_SCALE_MIN}
					max={TRACKER_SCALE_MAX}
					step={TRACKER_SCALE_STEP}
					value={trackerScale}
					valueText={`${trackerScale}%`}
					onChange={(trackerScale) => saveAppearance({ trackerScale })}
				/>
				<AppearanceSlider
					id="cell-height"
					label="Cell height"
					min={CELL_HEIGHTS[0]}
					max={CELL_HEIGHTS[2]}
					step={1}
					value={cellHeight}
					valueText={cellHeight === 1 ? "1 line" : `${cellHeight} lines`}
					onChange={(value) => {
						const lines = CELL_HEIGHTS.find((height) => height === value);
						if (lines !== undefined) saveAppearance({ cellHeight: lines });
					}}
				/>
				<Picker
					legend="Target icons"
					options={TARGET_ICON_SETS}
					value={targetIcons}
					onChange={(targetIcons) => saveAppearance({ targetIcons })}
					label={(id) => iconSetNames[id]}
				/>
				<Picker
					legend="Icon style"
					options={ICON_STYLES}
					value={iconStyle}
					onChange={(iconStyle) => saveAppearance({ iconStyle })}
					label={(id) => iconStyleNames[id]}
					upcoming={["Minimal"]}
				/>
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
				<Picker
					legend="Tracker skin"
					options={TRACKER_SKINS}
					value={trackerSkin}
					onChange={(trackerSkin) => saveAppearance({ trackerSkin })}
					label={(id) => skinNames[id]}
				/>
			</section>
			<div>
				<PressSettings />
				<MessageSettings />
			</div>
			<ResetSettings />
		</div>
	);
};
