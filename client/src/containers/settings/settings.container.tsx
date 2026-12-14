import { COLOR_MODES, THEMES, saveAppearance, useAppearance } from "@/data/appearance";

import { Picker } from "@/components";

import "./settings.scss";

const themeNames = { sky: "Sky", mint: "Mint", ember: "Ember" };
const modeNames = { system: "System", light: "Light", dark: "Dark" };

export const Settings = () => {
	const { theme, colorMode } = useAppearance();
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
		</>
	);
};
