// The on-screen keyboard in Safari on an iPhone simulator. No desktop browser has one. How to run it: test/phone/README.md.
import XCTest

final class KeyboardTests: XCTestCase {
	private let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
	private var keyboard: XCUIElement { safari.keyboards.firstMatch }

	override func setUp() {
		continueAfterFailure = false
		safari.launch()
		safari.open(URL(string: "http://localhost:5055/")!)
	}

	override func tearDown() {
		// What the page looked like to the test, for a failure that the screenshot doesn't explain
		if testRun?.hasSucceeded == false { print(safari.debugDescription) }
	}

	private func element(_ label: String) -> XCUIElement {
		safari.webViews.descendants(matching: .any).matching(NSPredicate(format: "label == %@", label)).firstMatch
	}

	private func tap(_ element: XCUIElement) {
		XCTAssertTrue(element.waitForExistence(timeout: 30), "Not on the page: \(element)")
		element.tap()
		sleep(1) // the quick bar takes no press right after another (Q-6)
	}

	/// A check of the simulator, not of the app: if this fails, its keyboard is off, and the other test means nothing.
	func test1_SimulatorShowsItsKeyboard() {
		tap(safari.webViews.buttons["Log in"].firstMatch)
		tap(safari.webViews.textFields["Email"].firstMatch)
		XCTAssertTrue(keyboard.waitForExistence(timeout: 10), "The simulator doesn't show its keyboard")
	}

	/// M-31: the first tap on a number box shows the step buttons, and the second one opens the keyboard.
	func test2_M31_SecondTapOnANumberBoxOpensTheKeyboard() {
		tap(safari.webViews.buttons["Continue as guest"].firstMatch)
		let today = Date().formatted(.dateTime.day())
		let cells = safari.webViews.buttons.matching(
			NSPredicate(format: "label BEGINSWITH 'chest, ' AND label CONTAINS %@", today))
		XCTAssertTrue(cells.firstMatch.waitForExistence(timeout: 30))
		tap(cells.allElementsBoundByIndex.first { $0.isHittable } ?? cells.firstMatch)
		tap(safari.webViews.buttons["Log/Plan"].firstMatch)

		let reps = element("reps")
		tap(reps)
		XCTAssertTrue(element("+5 reps").waitForExistence(timeout: 10))
		sleep(2)
		XCTAssertFalse(keyboard.exists, "The first tap opened the keyboard")
		tap(reps)
		XCTAssertTrue(keyboard.waitForExistence(timeout: 10), "The second tap didn't open the keyboard")
	}
}
