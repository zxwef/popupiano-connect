# MIDI setup and hardware checks

## Web

Use HTTPS or localhost in a browser with Web MIDI. Click **Connect MIDI** and allow ordinary MIDI access. Select the input and output below the keyboard. An input alone is enough for practice. An output alone can play the virtual keyboard. The browser remembers selections by port ID, including an explicit **No MIDI input** or **No MIDI output**. After a reload, click **Connect MIDI** again. While connected, the same port can be unplugged and plugged back in. If the OS creates a new ID, select it again.

**Settings → MIDI & sound** controls the sound source, channels, separate pedal, Space shortcut and calibration.

| Source | What you hear |
| --- | --- |
| Browser Audio (default) | The sampled piano plays incoming notes, on-screen keys, computer keys, previews, recordings and scores. |
| MIDI Output | The selected output receives virtual keys, virtual sustain, previews, recordings and score playback on the send channel. Select an output before playing. |
| Silent | The app produces no sound. The keyboard, played staff, practice and timing still work. An instrument with local sound can play through its own speakers. |

There is no automatic forwarding from the MIDI input to the output. The instrument may play its own keys locally. Use **Silent** to avoid hearing it twice. The metronome uses browser audio and is disabled in Silent. A performance recording contains key timings and velocities. Pedal messages and MusicXML pedal markings are outside the recording and playback format.

**Input channel** defaults to **All channels (Omni)**. Select one channel if a keyboard also sends accompaniment or multiple parts. Channel numbers in Settings are 1–16. The send channel defaults to 1.

### Key range

Use the minus and plus buttons beside **Keyboard** to transpose practice targets, hints, score playback and chord or scale previews by up to three octaves. Click the octave number to reset. At +1, a written C2 calls for C3. The original notation, incoming MIDI pitches and physical key range stay unchanged. The browser remembers the setting per device and range.

Standard MIDI ports do not report the physical key count. **Settings → Key range** changes the displayed keys, computer octaves, chord and scale layout, and playable practice positions. MIDI input outside the display can still sound. The on-screen keys scroll horizontally when necessary.

| Keys | Notes | MIDI numbers |
| --- | --- | --- |
| 25 | C3–C5 | 48–72 |
| 29 · PopuPiano | C3–E5 | 48–76 |
| 32 | F2–C5 | 41–72 |
| 37 | C3–C6 | 48–84 |
| 49 | C2–C6 | 36–84 |
| 53 · PopuPiano + ExtraPiano (default) | C1–E5 | 24–76 |
| 61 · PSR-S650 starting point | C2–C7 | 36–96 |
| 76 | E1–G7 | 28–103 |
| 88 | A0–C8 | 21–108 |

Choose **Custom range** to set both endpoints within MIDI 0–127. Alternatively, select a MIDI input, click **Calibrate with MIDI**, then play the lowest and highest keys in that order. These attacks set the range without playing or advancing practice. The range is saved locally for this input, or for the output when there is no input. Device settings take precedence over a score's range. With no device selected, each score keeps its own range and the empty workspace keeps the general default.

### Pedal

Hold **Sustain** at any time. With no score open, you can also hold **Space** with focus on the page. With a score open, **Space** plays or pauses the score. Release to lift the pedal. The Space shortcut can be disabled. It leaves forms, buttons, dialogs and editable text alone. The button changes color when a pedal is down. Released notes sustained by the pedal have a green mark. Physically held notes and expected practice keys have separate indicators. A sustained note never counts as a new attack.

MIDI CC64 values 64–127 press the pedal and 0–63 release it. A keyboard's own pedal acts on its MIDI channel. For a second controller, keep the keyboard selected as **MIDI input**, select **Separate pedal input**, and set **Apply pedal to** to all keyboard channels or a specific channel. CC64 from any channel of this controller is accepted independently of the keyboard's input filter. Notes from the pedal device are ignored. Physical controllers affect incoming keyboard notes locally. The virtual pedal applies to live notes and sends CC64 in MIDI Output mode.

Loss of focus, page exit and port changes release live voices and reset pedals. If a cable is physically disconnected, the browser cannot deliver pending Note Off messages over it. Use the instrument's own reset if necessary.

### PopuPiano

For system MIDI, select a recognized PopuPiano output and click **Enable PopuPiano lights** to request SysEx access separately. Refusing this permission leaves ordinary MIDI available. Use **Learning hints** for practice lighting or **Show chords and scales** for manual lighting. Only the known main and ExtraPiano addresses are used. A generic output, a 53-key range or permission alone never enables lighting. Web MIDI relies on the port name, so avoid renaming unrelated MIDI ports to PopuPiano.

For direct Bluetooth, use **Connect Bluetooth** and choose the keyboard. This connection takes over the main system route until **Disconnect Bluetooth**. A separate system pedal can be selected by connecting Web MIDI first. For external MIDI sound, use the system MIDI ports. The [manufacturer's PopuPiano page](https://www.partykeys.com/products/popupiano-smart-keyboard) describes PartyStudio with PartyPedal. CC64 forwarding over USB or BLE still needs a device test.

## Yamaha PSR-S650

1. Turn the computer on and the keyboard off. Close other MIDI applications. Connect a USB A–B data cable up to 3 m to **USB TO HOST**. Turn the keyboard on.
2. Start with the operating system's standard MIDI support. Yamaha specifies no additional driver for normal operation. If communication fails or is unstable, check the exact OS and model against the [Yamaha downloads](https://download.yamaha.com/) before installing any Yamaha Standard USB-MIDI driver. The [PSR-S650 manual, page 63](https://data.yamaha.com/download/files/2091187#page=63) lists older operating systems. Compatibility with a particular current Windows installation requires a local test. PopuConnect installs no drivers.
3. In Web, click **Connect MIDI** and select the Yamaha input. If the port name identifies the PSR-S650, the initial range is 61 keys. For a generic port name, choose **61 keys** manually. Check the extremes and calibrate if the keyboard transmits different pitches.
4. Start with **All channels (Omni)** and **Silent** for the instrument's own sound. Try **Browser Audio** to check incoming velocity and CC64. For external playback, also select the Yamaha output, choose **MIDI Output** and set a channel the instrument receives.

## Desktop

Open **MIDI ports…** to list Windows MIDI inputs and outputs, including OS-exposed Bluetooth MIDI. Select an input and press **Monitor** to see events, velocity, held and sustained counts, and pedal channels. Select an output, set the channel and press **Play C4** for a short test note. The monitor uses one input. These selections last until the dialog closes. Reopen monitoring after disconnecting an input. Use the main window for PopuPiano connection automation and lighting.

## Hardware checklist

Use mocks for automated tests. Run each check below on physical equipment and record the OS, browser, device names, channels and outcome. Close the Desktop monitor before using Web if a driver allows only one client.

- [ ] **PopuPiano USB**. Test both ends of the 29-key layout, velocity and Note Off. Decline lighting once, then authorize it, apply a pattern and turn the lights off.
- [ ] **PopuPiano Bluetooth**. Test the direct picker, note input, supported lighting, disconnect and return to system ports. Check existing Desktop reconnect behavior.
- [ ] **ExtraPiano**. Choose 53 keys, play around B2/C3 and both outer keys. Confirm the two physical modules light and clear independently.
- [ ] **Yamaha USB TO HOST**. Record whether the OS driver works. Check the endpoints, calibration, velocity, channel selection, silent local playing and external playback. Confirm lighting is unavailable.
- [ ] **Yamaha pedal**. Check CC64 values and channel in Desktop. In Web Browser Audio, release a chord under pedal, re-strike a note, then lift the pedal while holding a different note. Only the held note should remain.
- [ ] **Virtual sustain**. Hold Space or the on-screen button, play and release keys, then release the pedal. Switch windows while sustaining. Verify focus loss and disabling the shortcut.
- [ ] **MusicXML**. Practice on 29, 53, 61 and 88 keys. Check out-of-range guidance, playback, and repeated pitches in adjacent chords. Only fresh attacks should advance practice.
- [ ] **Separate pedal**. Use a second input with a different transmit channel. Route to one channel, then all channels. Disconnect and reconnect each device. Confirm no feedback or stuck notes.

When PartyStudio and PartyPedal are available, record whether the first-generation keyboard actually emits CC64 on USB and direct Bluetooth before claiming accessory support.
