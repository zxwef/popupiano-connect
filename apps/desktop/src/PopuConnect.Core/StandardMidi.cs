namespace PopuConnect.Core;

public sealed class MidiInputMonitor
{
    private readonly HashSet<(int Channel, byte Note)> held = [];
    private readonly HashSet<(int Channel, byte Note)> sustained = [];
    private readonly SortedSet<int> pedalChannels = [];

    public int HeldCount => held.Count;
    public int SustainedCount => sustained.Count;
    public string Sustain => pedalChannels.Count == 0 ? "off" : "on · ch " + string.Join(", ", pedalChannels);

    public string? Observe(byte status, byte number, byte value)
    {
        if (number > 127 || value > 127) return null;
        var channel = (status & 0x0F) + 1;
        var key = (channel, number);
        switch (status & 0xF0)
        {
            case 0x90 when value > 0:
                sustained.Remove(key);
                held.Add(key);
                return $"Ch {channel} · Note On {number} · velocity {value}";
            case 0x80:
            case 0x90:
                if (held.Remove(key) && pedalChannels.Contains(channel)) sustained.Add(key);
                return $"Ch {channel} · Note Off {number} · velocity {value}";
            case 0xB0:
                ControlChange(channel, number, value);
                return $"Ch {channel} · CC{number} · value {value}";
            default:
                return null;
        }
    }

    private void ControlChange(int channel, byte number, byte value)
    {
        switch (number)
        {
            case 64 when value >= 64:
                pedalChannels.Add(channel);
                break;
            case 64:
            case 121: // Reset All Controllers
                pedalChannels.Remove(channel);
                sustained.RemoveWhere(key => key.Channel == channel);
                break;
            case 120: // All Sound Off
                held.RemoveWhere(key => key.Channel == channel);
                sustained.RemoveWhere(key => key.Channel == channel);
                break;
            case 123: // All Notes Off still respects the sustain pedal.
                if (pedalChannels.Contains(channel)) sustained.UnionWith(held.Where(key => key.Channel == channel));
                held.RemoveWhere(key => key.Channel == channel);
                break;
        }
    }
}

public static class MidiTestNote
{
    public static async Task PlayAsync(int channel, Action<byte, byte, byte> send, CancellationToken token)
    {
        if (channel is < 1 or > 16) throw new ArgumentOutOfRangeException(nameof(channel));
        token.ThrowIfCancellationRequested();
        const byte c4 = 60;
        send((byte)(0x90 + channel - 1), c4, 80);
        try { await Task.Delay(400, token); }
        finally { send((byte)(0x80 + channel - 1), c4, 0); }
    }
}
