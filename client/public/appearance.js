// Puts the saved theme, mode and cell size on <html> before the first paint (A-13, ADR 0036). A file of its
// own, because the CSP allows no inline script. It repeats what src/data/appearance.ts does;
// test/unit/data/appearance.test.ts compares them.
(function () {
	const root = document.documentElement;
	let stored;
	try {
		stored = JSON.parse(localStorage.getItem("appearance"));
	} catch {
		// Blocked or not JSON: the defaults
	}
	const { theme, colorMode, cellSize } = stored ?? {};
	root.dataset.theme = ["sky", "mint", "ember"].includes(theme) ? theme : "sky";
	root.dataset.mode = ["system", "light", "dark"].includes(colorMode) ? colorMode : "system";

	const size = [60, 70, 80, 90, 100, 110, 120].includes(cellSize) ? cellSize : 90;
	root.style.setProperty("--cell-size", size + "px");

	// The browser bar's colour. The first frame comes after the stylesheet has loaded
	requestAnimationFrame(() => {
		document
			.querySelector('meta[name="theme-color"]')
			.setAttribute("content", getComputedStyle(root).backgroundColor);
	});
})();
