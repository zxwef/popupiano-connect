export function savedPort(role: string): string | undefined {
  try {
    return localStorage.getItem('popuconnect.midi.' + role) ?? undefined;
  } catch {
    return undefined;
  }
}

export function savePort(role: string, id: string): string {
  try {
    localStorage.setItem('popuconnect.midi.' + role, id);
  } catch {
    // The selection still lasts for this session.
  }
  return id;
}

export function selectPort<T extends MIDIPort>(
  select: HTMLSelectElement, ports: T[], id: string | undefined, placeholder: string,
): T | undefined {
  const options = ports.map(port => {
    const name = port.name || port.manufacturer || 'MIDI device';
    const identical = ports.some(other => other !== port && other.name === port.name);
    return new Option(identical ? name + ' · ' + port.id : name, port.id);
  });
  select.replaceChildren(new Option(placeholder, ''), ...options);
  const match = ports.find(port => port.id === id);
  if (id && !match) select.add(new Option('Disconnected — waiting for device', id));
  select.value = id ?? '';
  return match;
}

export function channelSelect(selector: string, omni?: string): HTMLSelectElement {
  const select = document.querySelector<HTMLSelectElement>(selector)!;
  if (omni) select.add(new Option(omni, ''));
  for (let channel = 0; channel < 16; channel++) {
    select.add(new Option('Channel ' + (channel + 1), String(channel)));
  }
  return select;
}
