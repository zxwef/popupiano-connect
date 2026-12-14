# PopuConnect Web

A static application built with Vanilla TypeScript, Vite, and BEM CSS. Play the virtual keyboard through Web Audio or an external MIDI instrument. You can also use the computer keys `A W S E D F T G Y H U J K` in the selected octave. To explore chords, inversions, and scales, turn on **Show chords and scales** in **Settings**. The browser remembers your choice.

The PopuMusic developer site is a reference for workflows. [PopuPiano developer site](https://developer.popumusic.com/) · [PopuPiano protocols](../../docs/protocols/README.md)

## Run and test

From `apps/web`, use Node.js 22.12 or later and run the following in PowerShell.

```powershell
git submodule update --init vendor/tonejs-audio
npm.cmd ci
npm.cmd run test
npm.cmd run dev
```

Tests cover MIDI messages, channels, sustain, keyboard ranges, intervals, inversions, palettes, SysEx ordering and shared lights-off fixtures. The browser suite uses mock MIDI devices.

## Connect a MIDI device

Use HTTPS or localhost in a browser with Web MIDI. Click **Connect MIDI** and choose the input and output independently. To control PopuPiano lights, select the matching output and click **Enable PopuPiano lights**. Only this extra action requests Web MIDI SysEx permission.

In **Settings → MIDI & sound**, choose Browser Audio, MIDI Output or Silent. Set channels and an optional second input for a sustain pedal. Hold **Space** without a score open or use the **Sustain** button to sustain live notes. Select a key range or calibrate by pressing the two outer keys. See [MIDI setup and hardware checks](../../docs/midi.md) for details, including the Yamaha PSR-S650 USB connection.

For a direct wireless connection, turn on the keyboard and Bluetooth on the computer. Open the site in Chrome or Edge on Windows, select **Connect Bluetooth**, and choose PopuPiano in the browser picker. The app reads notes from both keyboard modules through the standard BLE MIDI service. A writable device named PopuPiano also accepts lighting commands. If another app holds the keyboard, close that connection and try again. **Disconnect Bluetooth** returns to the previously selected system MIDI ports. After a wireless dropout, select **Connect Bluetooth** again. [Web Bluetooth](https://developer.chrome.com/docs/capabilities/bluetooth)

Keys and previews use 23 locally hosted Salamander Grand Piano recordings from the pinned Tone.js audio submodule. Each recording loads on first use. While it loads, a live key sounds immediately using a nearby cached recording or a synthesized tone. A held key blends into the recording at the elapsed playback position. [Recording credits and license](public/audio/piano/ATTRIBUTION.txt)

**Light up notes** applies a chord or scale across the selected key range. In the 53-key layout, the main piano and ExtraPiano each receive their own palette and key assignments. **Individual note colors** sets a color for each pitch class across octaves. **Turn off lights** clears both modules. **SysEx commands** shows the frames for the current layout. [53-key LED protocol](https://github.com/Goggs77/partykeys-protocol/blob/96e53e197a78b265e7748ede4c589e049f007cd3/docs/led-protocol.md)

## Preview the production build

```powershell
npm.cmd run build
npm.cmd run preview
```

## MusicXML and practice

Click **Load MusicXML** and choose or drop a local partwise `.musicxml`, `.xml`, or `.mxl` file. The score appears above the piano on the same page. Click a position on a staff or press **←** and **→** to move between successive note groups. Use **Ctrl+←** and **Ctrl+→** for the adjacent bar, **↑** and **↓** for the start of the adjacent system (a rendered line of music), and **Space** to play or pause. These shortcuts also work in **Full score preview**. Settings, text fields and selectors keep their keyboard controls. **Bar** jumps to a measure. **Full score preview** opens the entire score in a scrollable dialog. **Settings** offers zoom and a permanent **Full score** view. The default view shows the current line.

Plain XML files use UTF-8 and can be up to 5 MiB. MXL archives can be up to 1 MiB. The browser stops unpacking the score or container manifest if its entry exceeds 5 MiB. The browser stores the latest successfully opened file on this device and opens it again after a reload. It remembers each file's position, part, staff, key range, view, zoom, and learning hints. **Remove score** clears the file that opens automatically. Your settings are available when you choose that file again.

Open **Settings** to select a part and staff and start practice. The virtual piano, computer keyboard, and selected MIDI input all work in practice. Play chord tones in any order. Rests and tie continuations pass automatically. Practice details, repeat, and pause are in **Settings**.

Enable **Settings → Practice → Check rhythm** to compare attacks with the score tempo at the selected playback speed. The first correct note sets the start time. Each subsequent position shows how early or late you played, with a 100 ms tolerance. For a chord, timing uses the first correct tone. Rests and tempo changes are included. Pausing, moving the cursor or changing the staff resets the clock. Timing feedback leaves pitch-based advancement available throughout the exercise.

Enable **Show played notes on a staff** in **Settings** to see the notes currently held on the virtual piano, computer keyboard, or MIDI input. The live staff sits above the keyboard and also works without a score.

The default **With ExtraPiano (53 keys)** range covers C1–B2 on the extension and C3–E5 on the main module. Enable **Learning hints** in **Settings** to show the score cursor and highlight the expected notes on the virtual keyboard and connected piano during practice. Switching **Key range** to 29 keys clears active ExtraPiano lights.

Use **Play score** in the score toolbar to listen from the current position. Press the same button to pause or resume. All pitched parts play together on the sampled piano. Playback follows the written bars once, including rests, ties and tempo changes. The default tempo is 120 quarter notes per minute when the file has no tempo marking. Written repeats and navigation signs are played in page order. Grace notes, cue notes, microtones and unpitched percussion are skipped.

Under **Settings → Playback**, change **Playback speed** to slow down or speed up without changing pitch. Enable **Loop bars** and select the first and last bars to repeat, inclusive. The app remembers these choices for each score. Selecting a bar or a note position pauses playback there. Starting practice also pauses playback.

Practice follows written score order. For a part with a constant MusicXML transposition, it expects the sounding pitches. Export parts with staff-specific or changing transposition or octave doubling in concert pitch to practice them. Practice skips cue and grace notes. Expand ornaments in the score if you want to practice their individual notes. Positions with microtonal or unpitched notes can be skipped. Timewise MusicXML should be exported in partwise format.

Open **Settings → Metronome** to choose 30–300 BPM and 1–12 beats per bar. The first beat is accented. Close Settings to play along. Use the toolbar button to stop the click. The browser remembers the tempo and meter.

Open **Settings → Performance recording** and select **Record performance**. Play the on-screen piano, computer keys or a connected MIDI keyboard, then select **Stop recording** in the toolbar. In Settings, use **Play recording** to listen or **Download MIDI** to export the timing, pitches and velocities. The latest nonempty take is kept in this browser when storage is available.

During practice, **Settings → Practice** shows note accuracy for the current session. The result counts correct notes, wrong attacks and remaining playable pitches in a position you explicitly skip. Rests and unplayable positions are excluded. Pausing preserves the result. Restarting practice or switching the part, staff or key range starts a new assessment.

## Test in a browser

```powershell
npx.cmd playwright install chromium
npm.cmd run test:browser
```

Set `POPUCONNECT_TEST_BROWSER_CHANNEL` to `msedge` if Microsoft Edge is already installed. The browser tests exercise the production build under `/PopuConnect/`, including local loading, SVG and cursor movement, practice input, and a mock MIDI device. For a manual check, try a longer score exported from your notation editor and navigate between systems at mobile and desktop widths.

Direct Bluetooth connection has been confirmed on the user's PopuPiano. Color assignments on their 24-key magnetic extension still need a hardware check. Select the 53-key layout, light a scale with two individual note colors, and check both ends of the extension. Start practice with **Learning hints** and a bass note below C3, then use **Turn off lights** to check that both modules go dark. The browser suite exercises these commands with simulated ports.

## Deploy to GitHub Pages

In the GitHub repository, open **Settings → Pages** and set **Build and deployment → Source** to **GitHub Actions**. To publish, open **Actions → Deploy PopuConnect Web → Run workflow** and select the branch to publish. If the `github-pages` environment restricts deployment branches, add the branch under **Settings → Environments → github-pages** first. The deployment updates the existing Pages site. [GitHub Pages source configuration](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site#publishing-with-a-custom-github-actions-workflow)

Run the Web tests locally before publishing. The workflow installs dependencies, builds the site, and publishes `apps/web/dist`. Vite uses relative URLs so the site works under the repository path. The deployment URL appears in the workflow's `github-pages` environment. [Deployment workflow](../../.github/workflows/deploy-pages.yml)
