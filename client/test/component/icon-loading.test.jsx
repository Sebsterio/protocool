// When the Silhouette icons load (A-32, containers/icon-set.ts): the starter protocol's first, the rest when one is needed or the
// app has started. Every test has its own copy of the modules, with nothing loaded yet; the rest is held until released.
import { act, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

const REST = "@/assets/icons/silhouette-male";
const SQUAT = "./target/silhouette/male/squat.svg";

let rest;
let requested;
beforeEach(() => {
	vi.resetModules();
	rest = Promise.withResolvers();
	requested = vi.fn();
	vi.doMock(REST, async () => {
		requested();
		await rest.promise;
		return { default: { [SQUAT]: "<svg>squat</svg>" } };
	});
	return () => vi.doUnmock(REST);
});

const load = async () => ({
	...(await import("@/assets/icons/target-icons")),
	...(await import("@/containers/icon-set")),
});

const renderIcons = async (keys) => {
	const icons = await load();
	const Icons = () => {
		const set = icons.useIconSet(keys);
		return keys.map((key) => <img key={key} alt={key} src={set.get(key).url} />);
	};
	render(<Icons />);
	return icons;
};
const url = (name) => screen.getByRole("img", { name }).getAttribute("src");

it("A-32: the starter protocol's icons load without the rest", async () => {
	const { LOADING_ICON } = await renderIcons(["chest", "walking"]);
	expect(url("chest")).toBe(LOADING_ICON.url);
	await waitFor(() => expect(url("chest")).not.toBe(LOADING_ICON.url));
	expect(url("walking")).not.toBe(LOADING_ICON.url);
	expect(requested).not.toHaveBeenCalled();
});

it("A-32: another icon loads the rest, and shows the placeholder until it is there", async () => {
	const { LOADING_ICON } = await renderIcons(["chest", "squat"]);
	await waitFor(() => expect(url("chest")).not.toBe(LOADING_ICON.url));
	expect(url("squat")).toBe(LOADING_ICON.url);
	await waitFor(() => expect(requested).toHaveBeenCalledTimes(1));
	await act(async () => rest.resolve());
	await waitFor(() => expect(decodeURIComponent(url("squat"))).toContain("<svg>squat</svg>"));
});

it("A-32: the picker has every icon in its place while they load, and when they can't be loaded", async () => {
	const { LOADING_ICON, UNKNOWN_ICON } = await load();
	const { libraryIconKeys } = await import("@/data/target-library");
	const { IconPicker } = await import("@/containers/protocol-target-menu/components/icon-picker");
	render(<IconPicker icon="chest" savedIcon="chest" setIcon={() => {}} />);
	const names = () => screen.getAllByRole("button").map((button) => button.title);
	const before = names();
	expect(before).toHaveLength(libraryIconKeys().length);
	await waitFor(() => expect(url("Chest")).not.toBe(LOADING_ICON.url));
	expect(url("Squat")).toBe(LOADING_ICON.url);
	expect(names()).toEqual(before);
	await act(async () => rest.reject(new Error("offline")));
	await waitFor(() => expect(url("Squat")).toBe(UNKNOWN_ICON.url));
	expect(names()).toEqual(before);
});
