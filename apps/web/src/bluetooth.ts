import { bluetoothSysExPackets, createBluetoothMidiInput } from './ble-midi';
import { waitForBrowser } from './browser-request';
import { isPopuPiano, type BluetoothLightingOutput } from './lighting';

const midiService = '03b80e5a-ede8-4b33-a751-6ce34ec4c700';
const midiCharacteristic = '7772e5db-3868-4112-a1a9-f2669d106bf3';

export function chooseBluetoothPiano(): Promise<BluetoothDevice> {
  return navigator.bluetooth.requestDevice({
    filters: [{ services: [midiService] }, { namePrefix: 'Popu' }, { namePrefix: 'POPU' }, { namePrefix: 'popu' }],
    optionalServices: [midiService],
  });
}

export interface BluetoothMidiConnection {
  id: string;
  name: string;
  output?: BluetoothLightingOutput;
  disconnect(): void;
}

export async function connectBluetoothPiano(
  device: BluetoothDevice,
  receive: (message: Uint8Array, at: number) => void,
  onDisconnect: (reason?: string) => void,
  signal: AbortSignal,
): Promise<BluetoothMidiConnection> {
  const gatt = device.gatt;
  if (!gatt) throw new Error('This device has no Bluetooth GATT server.');
  const input = createBluetoothMidiInput(receive);
  let characteristic: BluetoothRemoteGATTCharacteristic | undefined;
  const lifetime = new AbortController();
  function notification(event: Event): void {
    const value = characteristic?.value;
    if (!lifetime.signal.aborted && value) input.read(new Uint8Array(value.buffer, value.byteOffset, value.byteLength), event.timeStamp);
  }
  function detach(): void {
    lifetime.abort();
    input.clear();
    characteristic?.removeEventListener('characteristicvaluechanged', notification);
    device.removeEventListener('gattserverdisconnected', disconnected);
  }
  function disconnected(): void {
    detach();
    onDisconnect();
  }
  function disconnect(): void {
    detach();
    gatt?.disconnect();
  }
  signal.throwIfAborted();
  signal.addEventListener('abort', disconnect, { once: true });
  device.addEventListener('gattserverdisconnected', disconnected);
  try {
    const server = await gatt.connect();
    signal.throwIfAborted();
    const service = await server.getPrimaryService(midiService);
    signal.throwIfAborted();
    const io = await service.getCharacteristic(midiCharacteristic);
    signal.throwIfAborted();
    characteristic = io;
    if (io.properties.read) await io.readValue();
    signal.throwIfAborted();
    io.addEventListener('characteristicvaluechanged', notification);
    await io.startNotifications();
    signal.throwIfAborted();
    if (lifetime.signal.aborted || !gatt.connected) throw new Error('The keyboard disconnected during setup.');

    let output: BluetoothLightingOutput | undefined;
    if (isPopuPiano(device.name) && (io.properties.writeWithoutResponse || io.properties.write)) {
      let writes = Promise.resolve();
      let nextFrameAt = 0;
      output = {
        id: 'bluetooth:' + device.id,
        get state() { return !lifetime.signal.aborted && gatt.connected ? 'connected' : 'disconnected'; },
        sendFrames(frames, signal) {
          // A SysEx message owns the characteristic until its final fragment is written.
          const send = writes.then(async () => {
            for (const frame of frames) {
              const delay = nextFrameAt - performance.now();
              if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay));
              if (signal?.aborted) return;
              for (const packet of bluetoothSysExPackets(frame, performance.now())) {
                lifetime.signal.throwIfAborted();
                const write = io.properties.writeWithoutResponse
                  ? io.writeValueWithoutResponse(packet)
                  : io.writeValueWithResponse(packet);
                try {
                  await waitForBrowser(write, { timeout: 5000, signal: lifetime.signal });
                } catch (error) {
                  // A timed-out fragment can still be in flight. Start with a fresh GATT session on retry.
                  if (!lifetime.signal.aborted && error instanceof DOMException && error.name === 'TimeoutError') {
                    disconnect();
                    onDisconnect('Bluetooth stopped responding to lighting commands. The lights may still be on. Reconnect to try again.');
                  }
                  throw error;
                }
              }
              nextFrameAt = performance.now() + 25;
            }
          });
          writes = send.catch(() => {});
          return send;
        },
      };
    }
    return {
      id: 'bluetooth:' + device.id,
      name: device.name || 'MIDI keyboard',
      output,
      disconnect,
    };
  } catch (error) {
    detach();
    if (!signal.aborted && gatt.connected) gatt.disconnect();
    throw error;
  } finally {
    signal.removeEventListener('abort', disconnect);
  }
}
