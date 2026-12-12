using PopuConnect.Core;
using Xunit;

namespace PopuConnect.Tests;

public sealed class StandardMidiTests
{
    [Theory]
    [InlineData(0, 0)]
    [InlineData(63, 0)]
    [InlineData(64, 1)]
    [InlineData(127, 1)]
    public void PedalUsesCc64Threshold(byte value, int expected)
    {
        var monitor = new MidiInputMonitor();
        Assert.Contains("velocity 75", monitor.Observe(0x90, 60, 75));
        Assert.Contains("CC64", monitor.Observe(0xB0, 64, value));
        Assert.Contains("Note Off", monitor.Observe(0x90, 60, 0));
        Assert.Equal(0, monitor.HeldCount);
        Assert.Equal(expected, monitor.SustainedCount);
        monitor.Observe(0xB0, 64, 0);
        Assert.Equal(0, monitor.SustainedCount);
        Assert.Equal("off", monitor.Sustain);
    }

    [Fact]
    public void SustainDoesNotReleaseHeldNotesOrAffectOtherChannels()
    {
        var monitor = new MidiInputMonitor();
        monitor.Observe(0xBF, 64, 127);
        monitor.Observe(0x9F, 60, 80);
        monitor.Observe(0x9F, 64, 80);
        monitor.Observe(0x90, 60, 80);
        monitor.Observe(0x80, 60, 0);
        monitor.Observe(0x8F, 60, 0);
        monitor.Observe(0x8F, 64, 0);
        Assert.Equal(2, monitor.SustainedCount);
        monitor.Observe(0x9F, 60, 70);
        Assert.Equal(1, monitor.SustainedCount);
        monitor.Observe(0xBF, 64, 63);
        Assert.Equal(0, monitor.SustainedCount);
        Assert.Equal(1, monitor.HeldCount);
        monitor.Observe(0x8F, 60, 0);
        Assert.Equal(0, monitor.HeldCount);
    }

    [Fact]
    public void ResetAndAllNotesOffAreChannelScoped()
    {
        var monitor = new MidiInputMonitor();
        Assert.Null(monitor.Observe(0xF0, 64, 127));
        Assert.Null(monitor.Observe(0x90, 255, 127));
        monitor.Observe(0xB0, 64, 127);
        monitor.Observe(0x90, 55, 80);
        monitor.Observe(0x91, 55, 80);
        monitor.Observe(0xB0, 123, 0);
        Assert.Equal(1, monitor.SustainedCount);
        Assert.Equal(1, monitor.HeldCount);
        monitor.Observe(0xB0, 121, 0);
        Assert.Equal(0, monitor.SustainedCount);
        Assert.Equal("off", monitor.Sustain);
        monitor.Observe(0xB1, 120, 0);
        Assert.Equal(0, monitor.HeldCount);
    }

    [Fact]
    public async Task TestNoteAlwaysSendsNoteOffOnTheSameChannelWhenCanceled()
    {
        using var cancel = new CancellationTokenSource();
        var sent = new List<byte[]>();
        var test = MidiTestNote.PlayAsync(16, (status, note, velocity) => sent.Add([status, note, velocity]), cancel.Token);
        cancel.Cancel();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => test);
        Assert.Collection(sent,
            on => Assert.Equal(new byte[] { 0x9F, 60, 80 }, on),
            off => Assert.Equal(new byte[] { 0x8F, 60, 0 }, off));
        sent.Clear();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() =>
            MidiTestNote.PlayAsync(1, (status, note, velocity) => sent.Add([status, note, velocity]), cancel.Token));
        Assert.Empty(sent);
    }
}
