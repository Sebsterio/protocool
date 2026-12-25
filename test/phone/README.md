# Phone tests

Safari on an iPhone simulator and Chrome on an Android emulator, for what no desktop browser has: the on-screen keyboard,
and a background tab that the phone suspends. They run on GitHub's machines (`.github/workflows/phone.yml`), not in `CI`,
because they are slow.

| Test | Phone | Fails without |
|---|---|---|
| M-31: the second tap on a number box opens the keyboard, the first doesn't | iPhone, Android | #467 (iPhone) |
| #466: a suspended background tab lets a new version upgrade the database | Android | #465 |

## Running them
- Before a release, and after a change to taps, focus, the keyboard or the local database: on GitHub, **Actions → Phone → Run
  workflow**, or `gh workflow run phone.yml --ref <branch>`.
- To test another version of the app with today's tests, give `app` a branch, a tag or a full commit SHA:
  `gh workflow run phone.yml -f app=<sha>`.
- A pull request that changes these tests runs them by itself.

## Reading a failure
- The run's artifacts have screenshots. The iPhone's log also has the page as the test saw it.
- `test1_SimulatorShowsItsKeyboard` checks the simulator, not the app. If it fails, the other iPhone test means nothing.
- Safari and Chrome show a new user tips and questions that cover the page. The tests avoid the ones known today; a new
  phone version can bring others.

## What they can't show
A simulator isn't a phone. Try a change to taps or the keyboard on a real iPhone too. The Android test tells Chrome to
suspend the tab, where a phone does that by itself. Its Chrome is the one in the emulator's image (133 on Android 16), not
today's. Whether Safari suspends a tab in the simulator is untested.
