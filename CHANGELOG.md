# Changelog

## Unreleased

- A connection that opens but never answers stops saying Connecting… for good: after 10 s the app closes it and tries again, as it does for a line that drops. Before, only the stuck hint's Try again got out of it; coming back to the app or a new network did nothing.
- A screen layout saved on the phone that comes back damaged no longer breaks layout edits until the next reconnect (renaming a space or adding a tab failed with "cannot read property … of null"). The parts of it that still make sense are used; the rest is dropped.

## v0.3.13

iOS build 48. The phone app and the Companion both changed; an installed Companion updates itself.

- Windows: Add Agent lists the agents installed on the computer instead of only Terminal. The phone asked the computer's shell with POSIX commands, which cmd.exe can't run, and the failure read as no agents; it now asks PowerShell. An agent it starts opens in PowerShell (pwsh when installed, else Windows PowerShell) and stays there when it exits, as Herdr starts it.
- If the computer can't be asked which agents it has, Add Agent says why and offers Try again, instead of showing none.
- Windows: an agent installed with npm shows under its space as that agent, whether npm's .cmd or PowerShell script starts it, instead of as a plain terminal or as node. Checked with pi, opencode and a stand-in for Antigravity's agy on Windows x64 and Arm.
- The progress page, while it has no tasks, says it reads only Claude Code panes for now, how many it's reading, which other agents are running that it doesn't read, and when its last pass failed, with the command to see more.
- Built on TailPocket v0.4.1 (jt-wang/tailpocket@6be3af0). On Android, the page the pairing scanner shows when the camera is denied follows the phone's light or dark theme, so its text is readable (before, dark grey on black), and the status bar icons follow it too.
- Known issue: on iPhone, a swipe back from the left edge now and then still doesn't start and the page stays, as in 0.3.12 (about 1 swipe in 300 in our tests); swipe again.

## v0.3.12

iOS build 47. The phone app and the Companion both changed; an installed Companion updates itself.

- A long Pi conversation in the chat view ends at its newest reply again, on iPhone and Android. Pi's icon was measured at its drawing's size, 800 points, which stretched the chat far below the last turn and to the side: the end of the chat was a large blank that didn't scroll back to the newest turn, and the chat moved sideways.
- On Android, an input box left focused with the keyboard down no longer brings the keyboard back up when you return to the app.
- Renaming a space or a tab starts with its current name in the box; the box opened empty.
- On iPhone, fixed a swipe back from the left edge that now and then slid back to the page you were on, seen on a terminal with its keyboard box focused. The box is now let go once the swipe has begun rather than before; the keyboard still hides as you swipe.
- Windows: the progress page works. The phone asked the computer's shell for a POSIX command line, which cmd.exe can't run, and showed its error in garbled characters; it now asks the Companion, which runs only the progress page's own commands and answers in UTF-8.
- Windows: no console window flashes on the screen each time the Companion runs a program in the background, such as when a phone connects or opens a terminal.
- Windows: the progress page's filing agent installed with npm starts in its pane as its own program rather than through the .cmd script npm wrote for it (Codex as its own exe). An agent installed only as a .cmd the Companion can't follow to its program is shown as not usable, with the reason.
- Known issue: on iPhone, a swipe back from the left edge now and then still doesn't start and the page stays, as in 0.3.11 (about 1 swipe in 300 in our tests); swipe again.

## v0.3.11

iOS build 46. The phone app and the Companion both changed; an installed Companion updates itself.

- An agent with no terminal title shows its conversation's name instead of an empty row: Claude Code, Codex, OpenCode, Cursor, Pi, Oh My Pi and Antigravity CLI read the title they saved for that session. A name you gave the pane still comes first, and an OpenCode that switches sessions shows the new session's title, never the old one's.
- The line under an agent's name says what it is doing when the agent reports that; otherwise its folder and branch, a long path keeping its last two folders.
- Tapping a picture's path in a terminal opens the picture at once when the Companion already found it. Otherwise the sheet opens with a spinner and gives up with a reason and Retry after at most 5 s to find the file, 15 s to read it and 15 s to show it, instead of waiting about a minute and showing nothing.

## v0.3.10

iOS build 45. The phone app and the Companion both changed; an installed Companion updates itself.

- A shared DSH-aligned design: true-black dark mode, neutral light mode, Geist type with real Medium and SemiBold weights, roomier rows with 44 pt (iPhone) and 48 dp (Android) touch targets, and a list beside the conversation on wide windows. Drafts survive resizing; a visible decision card owns the attention color instead of repeating it in the sidebar.
- Only the current Working text gently changes brightness. It stays still when covered, disconnected or backgrounded, and under supported reduced-motion, high-contrast and native low-power settings. Apple floating controls use native glass; Android and web keep opaque surfaces.
- Oh My Pi 19 edits show in the chat view with the file's name and a diff, also when Oh My Pi edits in its hashline mode.
- Antigravity CLI pictures the chat view shows are read up to 12 MiB, as for Oh My Pi; a larger one isn't shown.
- Every input box's cursor and selection use the theme's accent blue. On Android the cursor now shows in dark mode, where the system's dark teal barely did on the black input box, and the selection handles are blue too.
- On the pairing screen, why pairing failed stays in view above the keyboard on iPhone; it was hidden under it.
- An agent's choices (on Home and under its terminal) wrap onto more lines instead of scrolling sideways, so what each one allows or refuses is read whole before it is tapped. The terminal's subtitle keeps the file's name.
- The terminal is pure black in dark mode, like the rest of the app; its sixteen colours are herdr's GRAPHITE as before, and the light terminal is unchanged.
- New space's folder search keeps its title row and search box above the keyboard; on Android the title row scrolled away. On a short screen with very large text they scroll with the folders instead, so the folders keep room above the keyboard, and this follows the screen and text size when they change with the search open.
- On a wide screen's side list, an agent's program name and title both show whole: the title goes under the name when the row is too narrow for both.
- On Android, writing your own answer to an agent's question shows the whole card above the keyboard as it opens, the box, Cancel and Send included, and the chat no longer ends in a blank the size of the keyboard while it is up. The box and what you typed stay open when the agent redraws its screen, and the keyboard goes down with the box.

## v0.3.9

iOS build 44. The phone app and the Companion both changed; an installed Companion updates itself.

- Read Cursor conversations in the phone’s chat view, including tool results, failed commands, edit diffs and images. Enable Cursor chat in Settings; restart a Cursor that was already open after installing its hooks.
- Antigravity CLI (`agy`) panes open in the chat view: each turn with its steps (reads, edits as diffs, commands with their output, searches, sub-agents), `/plan` plans as Markdown, and agy's questions as answer cards.
- Oh My Pi has a chat view. In Settings, turn on Oh My Pi chat, then choose “Type /restart for me” in its pane to show the conversation.
- Built on TailPocket v0.3.6 (jt-wang/tailpocket@e197f3e). When the phone still can't reach the computer, the banner's likeliest cause and the order of Other options follow why TailPocket's last try failed: the computer's address answered but didn't take the phone, so Companion may not be running there; the relay wouldn't carry the connection, so another way to connect; nothing answered, so the network. Anyone on the network can cause these answers, so they only change the order: every option stays, and the phone never unpairs on one.

## v0.3.8

iOS build 43. The phone app and the Companion both changed; an installed Companion updates itself.

- When the phone has not reached the computer for 18 seconds and no more telling reason is known, the banner says “Still can't reach your computer” and the likeliest cause, that the network may be blocking the connection, with Try again and Other options. Other options lists each thing that may be in the way with what to do: a Wi-Fi that needs a sign-in (Open sign-in page), Companion not running on the computer (the command to start it, with Copy), a connection setting that doesn't fit the network (Connection), or new keys on the computer (Pair again: scan only the QR code on your own computer's screen; the current pairing stays until the new one works). The status bar says Not connected · retrying meanwhile. Nothing is unpaired on its own.
- On the computer, `herdr-anywhere rotate-identity` gives this computer new Tailcat keys. It unpairs every phone first, so a phone that is connected is told to pair again, then moves the old identity aside (`tailcat.json.retired-<time>`, never printed) and starts again with a new one. Pair each phone again afterwards.
- The Companion's daily update check counts a day by the clock from GitHub's last answer, which it keeps across restarts, and checks once after the computer wakes from sleep. A check GitHub doesn't answer is tried again after 15 minutes instead of a day later.

## v0.3.7

iOS build 42. The Companion is the same as 0.3.6.

- When the phone is set to connect in a way the computer hasn't turned on, the banner says so in one sentence and has Use Automatic beside Connection; Settings › Connection gives the same reason. Home, Settings and the terminal all say Not connected then, and the terminal offers no Try again, which could not work.
- Home's header says Herdr Anywhere. Dim text (descriptions, times) is darker in light mode and lighter in dark mode, so it reads more easily.
- Android: Settings no longer cuts off the end of a description after the terminal's input box was used (seen as "Your computer asks GitHub once a"). On Android 15 the input box left the system's text layout breaking lines by glyph outlines, while NativeShell had measured the text by its advances.

## v0.3.6

iOS build 41. Update the phone and the computer together.

- Tailcat is now optional. Build on TailPocket v0.3.3 (jt-wang/tailpocket@32c50f3): the Go module from the Go proxy, the phone library from its release (checked by SHA-256). Its v0.3.2 audit found three fail-closed issues, fixed in v0.3.3: a phone keeps its routes when the computer sends none it can use, `setRoutes(null)` also ends Tailcat only, and a bridge call without a route list is refused instead of allowing every route.
- On the computer, `herdr-anywhere start` and `serve` take `--routes`, any of `tailcat`, `lan` and `relay` (for example `start --routes lan` for the local network only, with no Tailcat traffic at all). `start` keeps the routes, `--relay` and `--relay-token-file` for every login. A combination that cannot work (`--routes lan,relay` without `--relay`, `--routes` with `--tailcat-only` or `--no-lan`, `--lan` without Tailcat or `--routes`, `--tailcat` with `--routes` that leave Tailcat out, an unknown or repeated route) stops at once with a message that names the fix. Pairing without Tailcat uses the emoji check, as before.
- On the phone, Settings › Connection (for computers paired through TailPocket) picks Automatic, the default, Local network only, Without Tailcat or Tailcat only. Each choice says what it costs; a pick closes the open connection and it comes back at once on a route the pick allows, and the app tells TailPocket the pick at every launch, before it pairs or connects. When the phone and the computer have no route in common, the banner says so and opens Settings › Connection. A phone that had Settings › Tailcat only on keeps Tailcat alone.

## v0.3.5

iOS build 40. The Companion is the same as 0.3.4.

- Settings has a Language row. It opens a list: Follow system, the default, which names the language it reads in now, and the app's seven languages, each written in its own (English, Español, Русский, 简体中文, 繁體中文, 日本語, 한국어). A pick changes every screen at once, without a restart, and stays after one. The progress page's sorting agent is told at once and writes in the picked language. On Android 13+ and iOS the pick is the same setting as the app's language in the phone's own settings, so changing it either way shows in both.

## v0.3.4

iOS build 39. The Companion is the same as 0.3.3.

- The phone app no longer reconnects every few seconds on some Wi-Fi networks. Since 0.3.2 it rebuilt its connection to the computer each time the phone reported a network change. iOS reports one for any change in the network's details, every 3 to 6 seconds on some Wi-Fi networks, even when the phone stays on the same one. Now the app first checks over the open connection and rebuilds it only when no answer comes, so a real network switch still reconnects.

## v0.3.3

iOS build 38. The phone app is the same as 0.3.2 (37).

- When the Companion that starts at login finds another Companion already running on the computer (one started from a terminal, say), it now leaves it running and stops quietly. Before, launchd or systemd took that for a crash and started it again every 10 seconds for as long as the other one ran, adding a line to `serve.log` each time. Run by hand, `serve --tailcat` still exits with an error when one is already running.

## v0.3.2

iOS build 37.

- Build on TailPocket v0.3.1 (jt-wang/tailpocket@086e368): the Go module from the Go proxy, the phone library from its release (checked by SHA-256). Revoking a phone closes its open connections on every route immediately, shutdown is bounded, and new connections move to better routes without interrupting existing ones.
- When the computer says no to a pairing (`pair`'s y/N or Don't pair in the Add phone dialog), the phone hears it at once and says the computer did not confirm, also over Tailcat. Before, it waited about 70 s.
- Phones on 0.3.1 (36) and computers on 0.3.1 pair and connect with 0.3.2. A phone on 0.3.0 (35) or older still cannot pair with a 0.3.1 or newer Companion: update the phone and the computer together.
- Keep the visible chat turn and its position when switching views, refreshing, or reopening recent cached text offline. Follow new replies only when already reading at the end.
- Return HTTP 304 for unchanged chat pages instead of retransmitting and redrawing the same content.
- Retry recoverable terminal attachment failures in the same pane, retain its last screen while reconnecting, and recover after foreground or network changes. A terminal that has exited stays ended.
- Provide local recording, preview, export and clear in Settings › On-device diagnostics on iOS and Android. New and never-enabled installations start with every category off; turning on recording alone selects nothing. Keep existing choices across upgrades and show categories disabled while recording is off. Diagnostics never upload automatically.
- Keep the publicly contributed Oh My Pi program entry and include its icon's MIT notice.

## v0.3.1

TestFlight candidate (36), Android test APK and test Companion, not a public Release or Latest update.

- Build on the public TailPocket v0.3.0-pre.6 (jt-wang/tailpocket@342ebe5): the Go module from the Go proxy, the phone library from its release (checked by SHA-256).
- Emoji check when a phone pairs: the phone shows four emoji; `herdr-anywhere pair` (y/N) and the Add phone dialog (Pair / Don't pair) show the phone's name and the same four, and the phone pairs only on a yes. A no, no answer within 55 s or a phone that gives up spends the code.
- `pair` shows only `herdr2:` invites. A phone on 0.3.0 (35) or older cannot pair with this Companion: update the phone and the computer together. Phones already paired keep working without a new QR code.
- `serve --tailcat` and `start` reach phones on this computer's own network by default, end-to-end encrypted. `--no-lan` turns that off; `--tailcat-only` keeps phones on Tailcat alone (no local network, no relay). Both are kept for each login.
- Settings › Computer › Tailcat only keeps the phone on Tailcat alone.

## v0.3.0

TestFlight candidate (35) and Android test APK, not a public Release or Latest update.

- Build on TailPocket v0.3.0-pre.3 (jt-wang/tailpocket@81f6f8b): end-to-end encrypted (Noise, protocol 2) routes over the local network and tailpocket-relay besides Tailcat. `pair` shows a `herdr2:` invite carrying every route; Settings shows the route in use.
- Phones paired over Tailcat before 0.3 register their end-to-end key on first connect, with no new QR code.
- `serve --lan` keeps the old plain LAN port only for phones paired by a `#pair=` link before 0.3, and for at most 3 days; home tells such a phone until when and offers Pair again. A phone with an end-to-end key is never served there. `--relay wss://… --relay-token-file FILE` registers with a tailpocket-relay.
- The browser page no longer pairs: it says to pair from the iOS or Android app by scanning the QR code `herdr-anywhere pair` shows.
- Not compatible with earlier 0.3 test builds (TailPocket pre.1/pre.2): update the phone and the computer together.

## v0.2.2

TestFlight candidate (34), not a public Release or Latest update.

- Only offer earlier chat messages after confirming that an older page contains messages. Restoring cached text no longer restores an expired history cursor.
- Show successfully read Claude Code, Codex, OpenCode and Pi records without waiting for terminal activity to agree with the record's completion state. Keep checking unfinished records and blocked agents for late replies.
- Fix reopening an agent or space immediately after swiping back to home: the old route no longer causes that tap to be ignored as already open.
- Open the last successful home snapshot and recent chat text before connecting. Switching between chat and terminal keeps the conversation; recent text remains readable after an offline restart. Cached content belongs to one pairing and is cleared when it is forgotten or revoked. Images, files and TUI screens are not saved for offline viewing.
- Keep unsent queued messages across app restarts. Messages already handed to the computer without confirmation return for review instead of being sent again automatically.
- Reduce idle foreground refreshes to a 30-second fallback and watched background work to 60 seconds. Stop business polling when no background work is being watched; refresh immediately on return. Working chat transcripts still update while visible.
- Pause hidden terminal output using the existing flow-control window, keeping the phone's viewer and terminal width. Notifications and connection health continue independently.
- Add opt-in, local-only diagnostics, off by default. Preview the selected time range and categories before explicitly sharing **Herder Anywhere Diagnostics** through the system share sheet. No automatic upload or chat/terminal/input/credential content is collected.

Known issue: other intermittent first-tap symptoms on home, including after an uncaught script error, remain unconfirmed. The swipe-back navigation fix does not establish that these share its cause or are resolved.

## v0.2.1

- Load earlier messages in long Claude Code, Codex, Pi and OpenCode conversations. Loading history keeps your place and preserves messages already shown if the connection drops.
- Show Connecting immediately while the first connection is being established.
- Includes the 0.2.0 changes below, including compact, collapsed command summaries in the chat view.

## v0.2.0-testflight.2

- Fix a bytecode path-check false positive that blocked TestFlight uploads.

## v0.2.0-testflight.1

- Build and upload the iPhone app through GitHub Actions using repository-managed signing credentials.
- Includes the 0.2.0 candidate changes listed below.

## v0.2.0

- Pinned agents stay in the order you choose. Touch and hold a pinned row, drag it up or down, and let go; at the top of the list it scrolls for you. An agent that starts waiting on you keeps its place.
- In the chat view, Claude Code's questions and permission requests show as a card with their choices, and the choice buttons follow the agent to its next question.
- The chat view keeps what you opened and shows every newer answer, and it stays open when Companion is slow to answer. Messages you send while an agent is working show as queued until it takes them.
- A sub-agent you open stays as its own tab.
- Pictures zoom with a pinch or a double tap from the chat view too, not only from the terminal.
- Oh My Pi's pictures are drawn in the terminal.
- When a new version of Herdr Anywhere is out, the app tells you once, for Companion on your computer and for the Android app; an iPhone app from TestFlight keeps updating through TestFlight. On Android this is a notification. On iPhone the app now asks to send notifications, but iOS can pause it soon after you leave, so they may not arrive yet; the notice shows when you open the app.
- On iPhone, swipe from the left edge to go back. About 1 in 300 quick swipes on the first try at the top bar of Settings or a space does not go back; 0.1.25 did the same.
- A drag from the left edge scrolls OpenCode.
- Menus match the panel they open from, and a new tab's title fits on small phones.
- In Try it, a new agent shows as itself with its task.
- An uncaught script error on iPhone no longer closes the app.
- The progress page (experimental): the filing agent gets its next batch only when its input box is empty, so a suggested command in Claude Code no longer takes the batch's Enter.

Updated the iPhone runtime to address crashes when returning from the background.

Known issue: the system can end the app about half a minute after you switch away, so it starts fresh when you come back.

Known issue: on iPhone, the first tap on a space on home can leave you on home; tapping again can open it.

Android: `Herdr-Anywhere.apk`; an installed 0.1.6 or later can update to it from home. Intel Mac: `herdr-anywhere-macos-amd64`.

## v0.1.25

- A chat view for Claude Code, Codex, Pi and OpenCode. A chat button on the pane shows the conversation over the terminal as a chat: what you said, each step, the reply, and the question the agent is waiting on. Another tap goes back to the terminal. It needs Companion 0.1.25 on your computer.
- Pictures from the terminal zoom with a pinch or a double tap.
- The input box fits its whole hint at any text size. A message herdr-core holds back stays in the box and says why. The keyboard stays up while a message sends, so you can write the next one, and a message the app closed on comes back to the box the next time it opens.
- A quick tap on a busy terminal page, on a picture for example, is a tap, not a touch and hold.
- On a wide screen, the first tap on another tab after a line sent from the input box switches to it.
- A terminal page that is slow to load says "The terminal is still loading…" with Try again, instead of "The terminal didn't load."
- Android notifications keep the words an agent reports just as it finishes, so a finish says what the agent did.

Android: `Herdr-Anywhere.apk`; an installed 0.1.6 or later can update to it from home. Intel Mac: `herdr-anywhere-macos-amd64`.

## v0.1.24

- A picture path that an agent breaks over several rows opens again. In 0.1.23 a long path Claude Code listed beside the file's size could not be tapped; now every row of the path is underlined and a tap on any of them opens the picture. Checked with Claude Code, Codex, OpenCode, Pi and Kimi Code at phone widths.
- A phone you revoke is cut off at once over TailPocket. Before, for up to a second after the revoke it could still open a connection and read Companion's version.

Android: `Herdr-Anywhere.apk`; an installed 0.1.6 or later can update to it from home. Intel Mac: `herdr-anywhere-macos-amd64`.

## v0.1.23

- Tap a picture's path in a terminal to see the picture. When an agent reads or writes a screenshot, its path gets a line under it; a tap opens the picture with its full path. Copy copies the path, and touching and holding the picture copies the picture. It also works in full-screen programs like Codex, and for terminals on another machine. A path to a file that isn't a picture, or to one that doesn't exist, gets no line.

Android: `Herdr-Anywhere.apk`; an installed 0.1.6 or later can update to it from home. Intel Mac: `herdr-anywhere-macos-amd64`.

## v0.1.22

- After a restart the phone finds the computer again: `herdr-anywhere start` now also starts Companion when you log in, and `herdr-anywhere stop` undoes it. `start --lan` and `start --listen <address>` do the same for a phone on your Wi-Fi or VPN. Before, Companion stayed off until you started it again.
- When the phone can't reach the computer, it shows the one command that brings it back for how this phone was paired, and a Pair again button. Phones paired through TailPocket no longer read "the computer answers" when Companion isn't running.
- Intel Mac: Companion now has its own file, `herdr-anywhere-macos-amd64`, and updates itself like the others.
- `herdr-anywhere pair` opens the QR code as a picture when the terminal is too small to show it whole.
- Add phone in Herdr Desktop App is in place after `herdr-anywhere start`, stays current with each update, and speaks the computer's language (English, Español, 日本語, 한국어, Русский, 简体中文, 繁體中文).
- Agents running on an ssh server: home names the machine for a space that is on another computer, and `pair` says how Companion is listening.
- Windows on Arm: updating Companion from the phone no longer fails now and then with "the process cannot access the file".

Android: `Herdr-Anywhere.apk`; an installed 0.1.6 or later can update to it from home. Intel Mac: `herdr-anywhere-macos-amd64`.

## v0.1.19

- In Pi and other programs that move one line per scroll step, a drag moves the text as far as your finger; since 0.1.15 it moved about a third as far. OpenCode scrolls as before.
- Progress page (experimental, Settings › Experimental): each bigger goal is a heading with one row per task under it, the way the agent list reads, and a goal folds away with a tap; the phone remembers which. Tasks finished today stay under their goal with a ✓ instead of a separate "Just done" list. Only a task that needs you gets a second line.
- The sorting agent now reads each agent's answers, not only what you typed, so finished work no longer sits in progress, and tasks that serve the same outcome go under one goal. Type a correction in its pane ("2.1 shipped weeks ago") and it fixes the page. After this update it sorts your open panes once more.
- A quick flick goes as far when the phone is busy for a moment after you lift your finger; a late frame used to carry it further.
- Each release now has `THIRD-PARTY-NOTICES.txt`, the licenses of the code, fonts and icons inside the app and Companion.

Android: `Herdr-Anywhere.apk`; an installed 0.1.6 or later can update to it from home.

## v0.1.18

- With many agents, a tap on home or in a pane reaches its button right away. The app no longer redraws rows that didn't change, and the key row keeps the button under your finger while the list updates. Before, a tap could do nothing for a moment, while scrolling still worked.
- Android: a folded notification shows what the agent asks or did; its space and tab show when you unfold it. Before, the two ran together on one line.

Android: `Herdr-Anywhere.apk`; an installed 0.1.6 or later can update to it from home.

## v0.1.17

- Experimental, off by default: a progress page. Turn it on in Settings › Experimental › Progress page and pick which agent on your computer does the sorting: Claude Code (it runs Haiku), Pi or Kimi Code; Codex from 0.163. That agent works in a pane of its own, on your account: it files what you ask for in each pane under tasks, and when a pane stops it marks the task done, waiting on you, or still going. It writes task names and its questions in your phone's language. A switch at the top of the home page goes between your agents and the progress page in one tap, and the app opens on the one you used last. The progress page lists what needs you, with a button that opens the pane asking, what finished in the last day, and the tasks in progress. Turning it off closes that pane; while it is off, nothing of it runs on the computer or the phone.

## v0.1.16

- The Companion runs on Linux, on x64 and Arm (`herdr-anywhere-linux-amd64`, `herdr-anywhere-linux-arm64`). Install it with the Linux steps in the README, or have your coding agent follow INSTALL.md; in Herdr Desktop App, `ctrl-shift-m` opens Add phone. It updates itself from the phone as on a Mac. It also finds herdr-core when another program named `hc` is installed, as herbstluftwm's is.
- The top of a pane and the "Needs you" rows on home name an agent the way its row on home does: its tab's name or title is the main text, and "Claude Code" is small and grey (at the top of a pane, on the line under the title, before what it is doing). Settings › Show agent names hides it there too. Before, they read only "Claude Code", and a long name pushed the title out on small phones.
- Notifications and alerts name an agent the way its row does: “fix login” needs you, with the tab's name or the agent's title in quotes (each language's own: “” in Simplified Chinese, 「」 in Traditional Chinese and Japanese, ‘’ in Korean, «» in Spanish and Russian). An agent with no name or title is still called by its program, as in "Claude Code needs you".
- On Windows, INSTALL.md's step 3 has its PowerShell line too, so a coding agent there opens Add phone without working out where the Companion was installed.

## v0.1.15

- The computer's side runs on Windows. Install it with the PowerShell steps in the README, or have your coding agent follow INSTALL.md. It updates itself from the phone as on a Mac, and the same file runs on Windows on Arm.
- In a pane you can type straight into the terminal with your phone's keyboard, or keep the input box. Switch with the `>_` button next to the input box and the pen in the key row; a tap on the note that appears keeps your choice for every pane. Attach is in the ⋯ menu.
- Typing into the terminal: Enter with Gboard no longer deletes a character, a picked correction replaces the word instead of adding it again, and the first backspace after a Chinese, Japanese or Korean word deletes it, in the terminal and in the input box.
- Holding ⇧ or ctrl darkens only that key, and the key row stays on one line on small phones and at the largest text size.
- Android: when an agent finishes, its notification now pops up, the same as when an agent needs you. Both play Herdr's own sounds through Android's notification, and the app no longer plays a second sound of its own while in the background. Settings › Alerts says what Android does with each kind and opens its page in Android's settings. A kind you had silenced or turned off stays that way after the update.
- In OpenCode and other programs that use the mouse, a drag moves the text as far as your finger, and a flick keeps going and slows down as it does in a plain terminal, even when your finger ends near the bottom of the screen. Before, the text ran about three times as far as the finger, and scrolling stopped when the finger ended over OpenCode's prompt box.
- A terminal that doesn't load opens again once, then says so and offers Try again. Before, it could stay on Connecting… for good.
- Long-pressing an agent on home opens a menu titled with what its row says first, its tab's name or title, with its space (and "Claude Code", when Show agent names is on) under it. Before, every Claude Code's menu read only "Claude Code".
- The strip between a terminal's last line and the input box now has the terminal's own colour. In OpenCode and other programs that paint their own background, it used to show as a lighter band.

Android: `Herdr-Anywhere.apk`; an installed 0.1.6 or later can update to it from home. Mac: `herdr-anywhere-macos-arm64`. Windows: `herdr-anywhere-windows-amd64.exe`.

## v0.1.14

- Agent rows on home and in the switcher lead with what each agent is about: its tab's name or title is the main text, what it is doing sits under it in a readable grey, and "Claude Code" steps back to a small grey label. Idle agents are a step dimmer. Settings › Show agent names turns the label off; the icon still shows the program.
- Kimi's icon shows on the light theme. Its K was white and disappeared against the light background; it is now dark there, with its blue dot.
- The list that opens from an agent's name at the top of a pane now shows what home shows for each agent: its tab's name or title, its status in words, what it is doing, and its sub-agents. Before, every Claude Code there read only "Claude Code".
- In programs that use the mouse, such as OpenCode, a tap on a button presses it. Before, OpenCode's dialogs (Skip, Update) ignored taps.
- Pinned is the same on the phone and in Herdr. Agents pinned in Herdr show under Pinned at the top of home on the phone. Long-press an agent on the phone to pin or unpin it, and Herdr shows the change too. This needs Herdr 0.1.12 or later on the computer; older versions keep their pins to themselves.

Android: `Herdr-Anywhere.apk`; an installed 0.1.6 or later can update to it from home. Mac: `herdr-anywhere-macos-arm64`.

## v0.1.13

- A phone you remove on the computer while it is connected through TailPocket now goes back to pairing and says the computer no longer knows it. Before, it could keep reconnecting. This is fixed in the computer's program.
- A phone opened from a pairing link while already paired no longer tries that used link again after the computer forgets it.

Android: `Herdr-Anywhere.apk`; an installed 0.1.6 or later can update to it from home. Mac: `herdr-anywhere-macos-arm64`.

## v0.1.12

- A terminal keeps the phone's width when the connection drops and comes back while the app is in the background. Before, the width went to the computer, and what an agent wrote meanwhile stayed narrow in the phone's history.
- A link an agent wrapped onto the next line after Chinese text opens whole, so an X post link opens that post.
- Copying text an agent wrapped at the phone's width gives back its lines as the agent wrote them, without a line break at the end of every row.
- Android: back from allowing the app to install updates, the download starts without another tap. After the update installs, a notification says so and opens the app.

Android: `Herdr-Anywhere.apk`; an installed 0.1.6 or later can update to it from home. Mac: `herdr-anywhere-macos-arm64`.

## v0.1.11

Nothing changes in the app or on the computer. The tests and the secret scan that every pull request runs pass again.

Android: `Herdr-Anywhere.apk`; an installed 0.1.6 or later can update to it from home. Mac: `herdr-anywhere-macos-arm64`.

## v0.1.10

- Type in the terminal, from a pane's menu, brings the keyboard up again after the key row's button put it away.
- Every pull request runs the tests and a secret scan. [CONTRIBUTING.md](CONTRIBUTING.md) says which test goes with which change.

Android: `Herdr-Anywhere.apk`; an installed 0.1.6 or later can update to it from home. Mac: `herdr-anywhere-macos-arm64`.

## v0.1.9

Fixes from using the phone every day.

- A terminal keeps the phone's width after you leave it, until you use it on the computer. Before, leaving handed the width to a narrow split on the computer, and what an agent wrote meanwhile stayed narrow in its history.
- The sheet for switching tabs and starting agents no longer scrolls into a blank area.
- Opening that sheet with the keyboard up puts the keyboard away first, so it no longer covers the sheet.
- OpenCode follows the phone's dark or light theme, and shows on home.
- A finished notification shows what the agent says it did, which Claude Code sends a few seconds after it finishes.
- The key row has a Shift key that applies to the next key, as Ctrl does. Shift then Tab replaces the Shift+Tab key.

Android: `Herdr-Anywhere.apk`; an installed 0.1.6 or later can update to it from home. Mac: `herdr-anywhere-macos-arm64`.

## v0.1.8

Updates are signed.

- Each release carries a list of its files and their SHA-256, signed with a key built into the computer's program. The computer installs a new version, and tells the phone about a new app, only when the signature and the file match.
- The computer reads new versions from the release's download page and no longer uses GitHub's API, which limits each address to 60 requests an hour.

Updating from 0.1.6 or 0.1.7 works as before: those versions don't check the signature yet, and every version from 0.1.8 on does.

Android: `Herdr-Anywhere.apk`; an installed 0.1.6 or 0.1.7 can update to it from home. Mac: `herdr-anywhere-macos-arm64`.

## v0.1.7

The computer asks GitHub about new versions only after you say it may.

- The second time you open the app, it asks whether the computer may check for new versions. Until you say yes, the computer sends nothing to GitHub.
- After a yes it checks once a day, where 0.1.6 checked every 6 hours by itself.
- Settings can turn the daily check on or off, or check right away. Installing new versions by itself still waits for you to turn it on, and turns the check on with it.
- If you turned on automatic updates in 0.1.6, that counts as a yes.

Android: `Herdr-Anywhere.apk`; an installed 0.1.6 can update to it from home. Mac: `herdr-anywhere-macos-arm64`.

## v0.1.6

Full-screen programs scroll, a busy terminal no longer knocks the phone offline, and new versions now reach you by themselves.

**Connection**

- A terminal printing quickly no longer drops the connection. It could do so every couple of seconds, which left buttons doing nothing or saying the computer wasn't connected.
- A new tab tapped while the connection is coming back waits for it and then opens.

**The terminal**

- Swiping scrolls programs that take over the screen, such as Pi, with the same glide as everywhere else.
- The terminal uses every column that fits. A column was being lost on some screens, which cut Pi's `max` to `ma`.
- A terminal on the phone's screen takes the phone's width back after a dropped connection, where it used to stay at the width of a narrower pane on the computer.
- When an agent draws less than the screen holds, the empty rows under its last line give way to the output above it.
- One Esc on screen.
- Going to another screen puts the keyboard away, and a resized dark terminal has no white line at its edge.

**Notifications**

- A notification says what the agent asks or did, in its own words, and then which space and tab it is in.

**Updates**

- Home says when a new version is out, and one tap installs it: the computer first, then the app. On Android the system asks you to confirm, and the app says how large the download is first.
- The computer replaces itself and carries on as the new version, and phones reconnect by themselves. Nothing goes in unless it matches the release's digest and runs as that version.
- Settings can have the computer install new versions by itself. It's off until you turn it on.
- `herdr-anywhere update` does the same from a terminal, and `herdr-anywhere update --check` only says whether there is one.

The computer asks GitHub about new releases every 6 hours. The phone reaches GitHub only to download the app after you tap Download.

This is the last update you install by hand. Android: `Herdr-Anywhere.apk`, which updates an installed 0.1.5, and asks once for permission to install updates. Mac: `herdr-anywhere-macos-arm64`.

## v0.1.5

Herdr Anywhere stays with your agents after you put the phone down, and the terminal now behaves like one on a phone.

**It stays connected**

- On Android the app keeps its connection in the background, with a quiet notification saying so, and an agent's question reaches you as a notification while you're away. Settings can turn this off. The app asks once to post notifications.
- A connection that died without a word no longer sits there showing Connected: the app notices in about 15 seconds and reconnects, through TailPocket too.

**The terminal**

- Scrolling carries on after your finger lifts and slows down.
- Lines with emoji and Chinese stay in their columns.
- The keyboard opening no longer resizes the terminal, which printed a long answer into the scrollback twice.
- Links open wherever they are, even wrapped across rows. Press and drag selects text.
- Two fingers no longer change the text size: it's in Settings.
- Settings and other screens open with the keyboard put away, not half hidden under it.

**Telling agents what to do**

- The composer grows with what you type, for several lines.
- The key row has Enter, and Ctrl turns the keys it can combine into Ctrl+Enter, Ctrl+Tab and Ctrl+arrows.
- Attach photos and files up to 2 GB: their path goes in your message, and the file lands where the terminal runs, on another machine too.

**Agents and panes**

- Add an agent from a space's header or from any space on home.
- Home and each pane show what the agent is doing.
- Split right and Split down work on a phone: it says what a small screen costs, then shows the panes side by side, and a tap picks the one you're typing to.

Android: `Herdr-Anywhere.apk`, which updates an installed 0.1.3. Mac: `herdr-anywhere-macos-arm64`, which attachments need.

## v0.1.4

The README's Try it goes straight to the steps. `INSTALL.md` checks the Mac and Herdr for you.

Build the app for your own iPhone under your own Apple account: `app/ios/README.md`. Try it on the pairing screen opens the app on sample data, with no computer. Settings and the pairing screen link to the privacy page.

No new app or companion: the download links still give the v0.1.3 files.

## v0.1.3

Herdr Anywhere has its own icon: a ram drawn for this app, with a curled horn, the prompt on its face and signal arcs above its head. It replaces the previous icon.

- On Android the icon follows the shape your launcher uses, and the notification icon is the new ram too.
- iOS builds now have an app icon.

Android: `Herdr-Anywhere.apk`, which updates an installed 0.1.2. Mac: `herdr-anywhere-macos-arm64`, unchanged apart from the version it prints.

## v0.1.2

The terminal now carries the symbols agents print, so they no longer depend on the fonts of the phone.

- Claude Code's `⎿` and Pi's spinner no longer show as a box with a question mark. Found on the iOS 26.3 simulator.
- More technical symbols come with the app too: `⎰`–`⎽` and `⏜`–`⏡`.

Android: `Herdr-Anywhere.apk`, which updates an installed 0.1.1. Mac: `herdr-anywhere-macos-arm64`.

## v0.1.1

Using Herdr Anywhere no longer takes a clone or Go. The release holds everything ready to run, under names that stay the same from one version to the next.

- `herdr-anywhere-macos-arm64`: the companion for Apple silicon Macs. The README's Try it installs it with one command.
- `Herdr-Anywhere.apk`: the Android app. It updates an installed 0.1.0.
- `INSTALL.md` now only downloads these files, so a coding agent can set it up without building anything. Building, for an Intel Mac, an iPhone or the browser, has its own section in the README.

## v0.1.0

The first public release. Use the agents running in Herdr on your Mac from your phone.

- See which agents need you, answer them, and open any terminal, from an Android or iOS app or a browser.
- Pair by pressing `cmd-shift-m` in the Herdr desktop app and scanning a QR code. It then connects from any network, end-to-end encrypted, with no account to create.
- Settings › Computer shows whether the connection is direct or through a relay. You can remove a phone from the dialog or with `herdr-anywhere revoke`.
- A sound and a toast when an agent needs you or finishes; system notifications on Android and in the browser while the app is alive.
- In English, 简体中文, 繁體中文, 日本語, 한국어, Español and Русский.

Android: `Herdr-Anywhere-0.1.0.apk` below. iOS: build it with Xcode, simulator tested so far.
