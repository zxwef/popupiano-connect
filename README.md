# PopuConnect

Tools for MIDI keyboards and controllers, with dedicated PopuPiano lighting and Bluetooth support.

| Directory | Purpose |
| --- | --- |
| [apps/desktop](apps/desktop/README.md) | C# / WinForms application for USB and Bluetooth MIDI, lighting, diagnostics, and battery checks. |
| [apps/web](apps/web/README.md) | Sampled piano, sustain, MIDI output, MusicXML practice and direct Bluetooth. Static build for GitHub Pages. |
| [docs/protocols](docs/protocols/README.md) | Verified SysEx commands and lighting behavior. |
| [docs/research](docs/research/README.md) | Reference documentation and third-party sources. |
| [MIDI setup and hardware checklist](docs/midi.md) | Connect keyboards and pedals, configure ranges and channels, and set up Yamaha PSR-S650. |
| [tests/fixtures](tests/fixtures/README.md) | Shared MIDI test data. |

## Build

```powershell
dotnet build -c Release
dotnet test -c Release --no-build
git submodule update --init apps/web/vendor/tonejs-audio
npm.cmd --prefix apps/web ci
npm.cmd --prefix apps/web run test
npm.cmd --prefix apps/web run build
```

The Web build goes to `apps/web/dist`. See the Desktop instructions for publishing the EXE and running the UI smoke test. [Build and verification](apps/desktop/README.md#build-and-verification)
