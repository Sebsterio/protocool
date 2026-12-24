import type { CSSProperties } from "react";

import "./icon.scss";

interface IconProps {
	url: string;
	/** A CSS scale as a number, or a percentage like "80%". */
	size?: string | number;
	name?: string;
	alt?: string;
}

/** For drawing the image as a mask, in a colour (the styles' `--icon-image` and `--icon-size`). */
export const iconMask = ({
	url,
	size,
}: Pick<IconProps, "url" | "size">): CSSProperties & Record<`--${string}`, string | number> => ({
	"--icon-image": `url("${url}")`,
	"--icon-size": size ?? "100%",
});

const getScaleFromSize = (size: string | number) => {
	if (typeof size === "string" && size.includes("%")) return Number(size.match(/\d+/)?.[0]) / 100;
	return size;
};

export const Icon = ({ url, size, name, alt = name ?? "icon" }: IconProps) => {
	const iconStyle: CSSProperties = {};
	if (size) iconStyle.transform = `scale(${getScaleFromSize(size)})`;

	return (
		<span className="icon">
			<img className="icon__img" src={url} alt={alt} style={iconStyle} />
		</span>
	);
};

export default Icon;
