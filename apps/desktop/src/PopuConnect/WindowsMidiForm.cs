using PopuConnect.Core;
using Windows.Devices.Enumeration;
using Windows.Devices.Midi;
using Windows.Storage.Streams;

namespace PopuConnect;

internal sealed class WindowsMidiForm : Form
{
    private readonly ComboBox inputs = PortList("MIDI input");
    private readonly ComboBox outputs = PortList("MIDI output");
    private readonly Button monitor = new() { Text = "Monitor", AutoSize = true };
    private readonly Button play = new() { Text = "Play C4", AutoSize = true };
    private readonly Button refresh = new() { Text = "Refresh", AutoSize = true };
    private readonly NumericUpDown channel = new() { Minimum = 1, Maximum = 16, Value = 1, Width = 60, AccessibleName = "Output channel" };
    private readonly Label lastEvent = new() { Text = "Select an input to monitor notes and control changes.", AutoSize = true };
    private readonly Label state = new() { AutoSize = true };
    private readonly Label status = new() { Text = "Looking for Windows MIDI ports…", AutoSize = true, MaximumSize = new(550, 0) };
    private readonly System.Windows.Forms.Timer timer = new() { Interval = 2000 };
    private MidiInputMonitor notes = new();
    private MidiInPort? input;
    private CancellationTokenSource? operation;
    private bool closing;

    public WindowsMidiForm()
    {
        Text = "Windows MIDI ports";
        Font = new("Segoe UI", 10);
        StartPosition = FormStartPosition.CenterParent;
        AutoScaleMode = AutoScaleMode.Dpi;
        AutoSize = true;
        AutoSizeMode = AutoSizeMode.GrowAndShrink;
        FormBorderStyle = FormBorderStyle.FixedDialog;
        MinimizeBox = MaximizeBox = false;
        var panel = new TableLayoutPanel { ColumnCount = 1, AutoSize = true, Padding = new(12) };
        var inputRow = new FlowLayoutPanel { AutoSize = true };
        inputRow.Controls.AddRange([inputs, monitor]);
        var outputRow = new FlowLayoutPanel { AutoSize = true };
        outputRow.Controls.AddRange([new Label { Text = "Channel", AutoSize = true }, channel, play]);
        var close = new Button { Text = "Close", DialogResult = DialogResult.Cancel, AutoSize = true };
        var actions = new FlowLayoutPanel { AutoSize = true };
        actions.Controls.AddRange([refresh, close]);
        panel.Controls.Add(new Label { Text = "MIDI input", AutoSize = true });
        panel.Controls.Add(inputRow);
        panel.Controls.Add(lastEvent);
        panel.Controls.Add(state);
        panel.Controls.Add(new Label { Text = "MIDI output · test note only", AutoSize = true, Margin = new(3, 16, 3, 3) });
        panel.Controls.Add(outputs);
        panel.Controls.Add(outputRow);
        panel.Controls.Add(status);
        panel.Controls.Add(actions);
        Controls.Add(panel);
        CancelButton = close;

        inputs.SelectedIndexChanged += (_, _) => UpdateButtons();
        outputs.SelectedIndexChanged += (_, _) => UpdateButtons();
        monitor.Click += async (_, _) => await RunAsync(ToggleInputAsync);
        play.Click += async (_, _) => await RunAsync(PlayNoteAsync);
        refresh.Click += async (_, _) => await RunAsync(RefreshPortsAsync);
        Shown += async (_, _) =>
        {
            await RunAsync(RefreshPortsAsync);
            if (!closing) timer.Start();
        };
        timer.Tick += async (_, _) =>
        {
            if (operation != null || inputs.DroppedDown || outputs.DroppedDown) return;
            // Keep the controls focused and usable while polling for hotplug changes.
            timer.Stop();
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(10));
            try { await RefreshPortsAsync(timeout.Token); }
            catch (Exception e) { if (!closing) status.Text = "Windows MIDI: " + e.Message; }
            finally { if (!closing) timer.Start(); }
        };
        FormClosing += (_, e) =>
        {
            closing = true;
            timer.Stop();
            if (operation == null) return;
            e.Cancel = true;
            operation.Cancel(); // Wait for Note Off before disposing the port.
        };
        FormClosed += (_, _) => { timer.Dispose(); StopInput(); };
        UpdateButtons();
        UpdateState();
    }

    private static ComboBox PortList(string name)
    {
        var list = new ComboBox { AccessibleName = name, DropDownStyle = ComboBoxStyle.DropDownList, Width = 440, DropDownWidth = 950, FormattingEnabled = true };
        list.Format += (_, e) =>
        {
            if (e.ListItem is DeviceInformation port) e.Value = $"{port.Name} · {port.Id}";
        };
        // Keep the exact choice across unplug/replug. Never substitute a different port.
        list.SelectionChangeCommitted += (_, _) => list.Tag = (list.SelectedItem as DeviceInformation)?.Id;
        return list;
    }

    private void UpdateButtons()
    {
        inputs.Enabled = operation == null && input == null;
        monitor.Enabled = operation == null && (input != null || inputs.SelectedIndex >= 0);
        monitor.Text = input == null ? "Monitor" : "Stop";
        outputs.Enabled = channel.Enabled = refresh.Enabled = operation == null;
        play.Enabled = operation == null && outputs.SelectedIndex >= 0;
    }

    private async Task RunAsync(Func<CancellationToken, Task> action)
    {
        if (operation != null || closing) return;
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(10));
        operation = timeout;
        UpdateButtons();
        try { await action(timeout.Token); }
        catch (OperationCanceledException) { status.Text = "Windows MIDI operation canceled or timed out."; }
        catch (Exception e) { status.Text = "Windows MIDI: " + e.Message; }
        finally
        {
            operation = null;
            if (closing) BeginInvoke(Close);
            else UpdateButtons();
        }
    }

    private async Task RefreshPortsAsync(CancellationToken token)
    {
        var errors = new List<string>();
        async Task ReadPortsAsync(ComboBox list, string selector)
        {
            try
            {
                var ports = await DeviceInformation.FindAllAsync(selector).AsTask(token);
                if (!closing && !list.DroppedDown && (operation == null || operation.Token == token))
                    UpdateList(list, ports);
            }
            catch (Exception e) when (e is not OperationCanceledException)
            {
                errors.Add($"{list.AccessibleName}: {e.Message}");
            }
        }
        await ReadPortsAsync(inputs, MidiInPort.GetDeviceSelector());
        await ReadPortsAsync(outputs, MidiOutPort.GetDeviceSelector());
        if (closing || (operation != null && operation.Token != token)) return;
        if (input != null && inputs.SelectedIndex == -1) StopInput();
        UpdateButtons();
        status.Text = errors.Count > 0 ? string.Join(Environment.NewLine, errors) :
            $"{inputs.Items.Count} inputs · {outputs.Items.Count} outputs. Input is never forwarded.";
    }

    private static void UpdateList(ComboBox list, IEnumerable<DeviceInformation> found)
    {
        var ports = found.Where(p => p.IsEnabled).OrderBy(p => p.Name).ThenBy(p => p.Id).ToArray();
        var existing = list.Items.Cast<DeviceInformation>();
        if (existing.Select(p => (p.Id, p.Name)).SequenceEqual(ports.Select(p => (p.Id, p.Name)))) return;
        list.Items.Clear();
        list.Items.AddRange(ports);
        list.SelectedItem = ports.FirstOrDefault(p => p.Id == list.Tag as string);
    }

    private async Task ToggleInputAsync(CancellationToken token)
    {
        if (input != null) { StopInput(); return; }
        if (inputs.SelectedItem is not DeviceInformation port) return;
        var opened = await MidiInPort.FromIdAsync(port.Id).AsTask(token)
            ?? throw new InvalidOperationException("The selected input could not be opened. Check port access.");
        try { opened.MessageReceived += MessageReceived; }
        catch { opened.Dispose(); throw; }
        input = opened;
        lastEvent.Text = "Listening for notes and controls…";
    }

    private void StopInput()
    {
        if (input == null) return;
        var port = input;
        input = null;
        try { port.MessageReceived -= MessageReceived; }
        catch (Exception e) { status.Text = e.Message; }
        try { port.Dispose(); }
        catch (Exception e) { status.Text = e.Message; }
        notes = new();
        lastEvent.Text = "Monitoring stopped.";
        UpdateState();
    }

    private void MessageReceived(MidiInPort sender, MidiMessageReceivedEventArgs args)
    {
        var message = args.Message;
        if (message.Type is not (MidiMessageType.NoteOn or MidiMessageType.NoteOff or MidiMessageType.ControlChange)) return;
        using var data = DataReader.FromBuffer(message.RawData);
        if (data.UnconsumedBufferLength != 3) return;
        var statusByte = data.ReadByte();
        var number = data.ReadByte();
        var value = data.ReadByte();
        try
        {
            BeginInvoke(() =>
            {
                if (closing || sender != input) return;
                lastEvent.Text = notes.Observe(statusByte, number, value);
                UpdateState();
            });
        }
        catch (InvalidOperationException) when (!IsHandleCreated) { }
    }

    private void UpdateState() =>
        state.Text = $"Held: {notes.HeldCount} · Sustained: {notes.SustainedCount} · Sustain: {notes.Sustain}";

    private async Task PlayNoteAsync(CancellationToken token)
    {
        if (outputs.SelectedItem is not DeviceInformation port) return;
        using IMidiOutPort output = (MidiSynthesizer.IsSynthesizer(port)
            ? await MidiSynthesizer.CreateAsync(port).AsTask(token)
            : await MidiOutPort.FromIdAsync(port.Id).AsTask(token))
            ?? throw new InvalidOperationException("The selected output could not be opened. Check port access.");
        await MidiTestNote.PlayAsync((int)channel.Value, (statusByte, note, velocity) =>
        {
            using var writer = new DataWriter();
            writer.WriteBytes([statusByte, note, velocity]);
            output.SendBuffer(writer.DetachBuffer());
        }, token);
        status.Text = "Sent C4 Note On and Note Off.";
    }
}
