// The on-screen keyboard in Safari on an iPhone simulator. No desktop browser has one. How to run it: test/phone/README.md.
import XCTest

final class KeyboardTests: XCTestCase {
	private let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
	private var keyboard: XCUIElement { safari.keyboards.firstMatch }

	override func setUp() {
		continueAfterFailure = false
		safari.terminate()
		safari.open(URL(string: "http://localhost:5055/")!)
		// The simulator can take minutes over the first page, right after it started
		XCTAssertTrue(safari.webViews.buttons.firstMatch.waitForExistence(timeout: 240), "The app didn't load")
	}

	override func tearDown() {
		let screen = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
		screen.name = name
		screen.lifetime = .keepAlways
		add(screen)
		// What the page looked like to the test, for a failure that the screenshot doesn't explain
		if testRun?.hasSucceeded == false { print(safari.debugDescription) }
	}

	private func tap(_ element: XCUIElement) {
		XCTAssertTrue(element.waitForExistence(timeout: 30), "Not on the page: \(element)")
		// Safari's tips for a new user, which take the next tap
		if safari.otherElements["PopoverDismissRegion"].exists { safari.buttons["xmark.circle.fill"].firstMatch.tap() }
		element.tap()
		sleep(1) // the quick bar takes no press right after another (Q-14)
	}

	/// A check of the simulator, not of the app: if this fails, its keyboard is off, and the other test means nothing.
	func test1_SimulatorShowsItsKeyboard() {
		tap(safari.webViews.buttons["Log in"].firstMatch)
		tap(safari.webViews.textFields["Email"].firstMatch)
		XCTAssertTrue(keyboard.waitForExistence(timeout: 10), "The simulator doesn't show its keyboard")
	}

	/// Opens the app as a guest and selects today's cell.
	private func selectToday() {
		// Still a guest after another test
		if safari.webViews.buttons["Continue as guest"].firstMatch.exists {
			tap(safari.webViews.buttons["Continue as guest"].firstMatch)
		}
		let day = DateFormatter()
		day.locale = Locale(identifier: "en_US_POSIX")
		day.dateFormat = "EEE MMM dd yyyy" // as in JavaScript's toDateString
		let name = "chest, \(day.string(from: Date()))"
		tap(safari.webViews.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", name)).firstMatch)
	}

	private func expectKeyboardOnSecondTap() {
		let reps = safari.webViews.sliders["Reps"].firstMatch // what Safari makes of a spinbutton
		tap(reps)
		XCTAssertTrue(safari.webViews.buttons["+5 reps"].firstMatch.waitForExistence(timeout: 10))
		sleep(2)
		XCTAssertFalse(keyboard.exists, "The first tap opened the keyboard")
		tap(reps)
		XCTAssertTrue(keyboard.waitForExistence(timeout: 10), "The second tap didn't open the keyboard")
	}

	/// M-31: the first tap on a number box shows the step buttons, and the second one opens the keyboard.
	func test2_M31_SecondTapOpensTheKeyboardInTheQuickBar() {
		selectToday()
		tap(safari.webViews.buttons["Log/Plan"].firstMatch)
		expectKeyboardOnSecondTap()
	}

	func test3_M31_SecondTapOpensTheKeyboardInTheEntryModal() {
		selectToday()
		tap(safari.webViews.buttons["Edit"].firstMatch)
		tap(safari.webViews.buttons["Add log"].firstMatch)
		expectKeyboardOnSecondTap()
	}
}
