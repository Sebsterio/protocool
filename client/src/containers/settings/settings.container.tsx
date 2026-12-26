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

export const Settings = () => {
	const { theme, colorMode, trackerSkin, iconStyle, targetIcons, trackerScale, cellHeight } =
		useAppearance();
	const scaleText = trackerScale + "%";
	return (
		<div className="settings">
			<section className="settings__section" aria-labelledby="settings-appearance">
				<h3 id="settings-appearance">Appearance</h3>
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
				<Picker
					legend="Icon style"
					options={ICON_STYLES}
					value={iconStyle}
					onChange={(iconStyle) => saveAppearance({ iconStyle })}
					label={(id) => iconStyleNames[id]}
					upcoming={["Minimal"]}
				/>
				<Picker
					legend="Target icons"
					options={TARGET_ICON_SETS}
					value={targetIcons}
					onChange={(targetIcons) => saveAppearance({ targetIcons })}
					label={(id) => iconSetNames[id]}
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
						onChange={(event) =>
							saveAppearance({ trackerScale: event.currentTarget.valueAsNumber })
						}
					/>
				</div>
				<Picker
					legend="Cell height"
					options={CELL_HEIGHTS}
					value={cellHeight}
					onChange={(cellHeight) => saveAppearance({ cellHeight })}
					label={(lines) => (lines === 1 ? "1 line" : `${lines} lines`)}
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
