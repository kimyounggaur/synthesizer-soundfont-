import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MidiManager, type MidiCallbacks, type MidiDeviceInfo } from '../audio/MidiManager';
import { useSynthStore } from '../store/synthStore';

interface MidiPanelProps {
  onNoteOn: (note: number, velocity: number) => void;
  onNoteOff: (note: number) => void;
  resetVersion: number;
}

type MidiConnectionStatus = 'idle' | 'requesting' | 'connected' | 'unsupported' | 'error';

function hasMidiSupport(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.requestMIDIAccess === 'function';
}

function hasWebBluetoothSupport(): boolean {
  return typeof navigator !== 'undefined' && typeof (navigator as Navigator & { bluetooth?: unknown }).bluetooth !== 'undefined';
}

function isMidiSecureContext(): boolean {
  return typeof window === 'undefined' || window.isSecureContext;
}

function noteName(note: number): string {
  const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  return `${names[note % 12]}${Math.floor(note / 12) - 1}`;
}

function deviceLabel(device: MidiDeviceInfo): string {
  const maker = device.manufacturer && device.manufacturer !== 'Unknown' ? `${device.manufacturer} ` : '';
  return `${maker}${device.name}`;
}

function looksWirelessMidiDevice(device: MidiDeviceInfo): boolean {
  const label = `${device.name} ${device.manufacturer}`.toLowerCase();
  return label.includes('bluetooth') || label.includes('ble') || label.includes('wireless') || label.includes('bt midi');
}

export function MidiPanel({ onNoteOn, onNoteOff, resetVersion }: MidiPanelProps) {
  const managerRef = useRef<MidiManager | null>(null);
  const heldNotesRef = useRef(new Set<number>());
  const sustainedNotesRef = useRef(new Set<number>());
  const sustainRef = useRef(false);
  const connectedDeviceIds = useRef(new Set<string>());
  const setPitchBend = useSynthStore((state) => state.setPitchBend);
  const setModWheel = useSynthStore((state) => state.setModWheel);
  const [devices, setDevices] = useState<MidiDeviceInfo[]>([]);
  const [status, setStatus] = useState<MidiConnectionStatus>(() => {
    if (!hasMidiSupport() || !isMidiSecureContext()) {
      return 'unsupported';
    }
    return 'idle';
  });
  const [message, setMessage] = useState(() => {
    if (!isMidiSecureContext()) {
      return 'HTTPS REQUIRED';
    }
    if (!hasMidiSupport()) {
      return 'WEB MIDI UNAVAILABLE';
    }
    return 'USB / BT MIDI READY';
  });
  const [lastEvent, setLastEvent] = useState('NO INPUT');

  const manager = useMemo(() => {
    const instance = new MidiManager();
    managerRef.current = instance;
    return instance;
  }, []);

  const releaseAllMidiNotes = useCallback(() => {
    const notes = new Set([...heldNotesRef.current, ...sustainedNotesRef.current]);
    notes.forEach((note) => onNoteOff(note));
    heldNotesRef.current.clear();
    sustainedNotesRef.current.clear();
    sustainRef.current = false;
    setPitchBend(0);
    setModWheel(0);
  }, [onNoteOff, setModWheel, setPitchBend]);

  useEffect(() => {
    releaseAllMidiNotes();
  }, [releaseAllMidiNotes, resetVersion]);

  const callbacks = useMemo<MidiCallbacks>(
    () => ({
      noteOn: (note, velocity) => {
        heldNotesRef.current.add(note);
        sustainedNotesRef.current.delete(note);
        setLastEvent(`NOTE ${noteName(note)}  VEL ${Math.round(velocity * 127)}`);
        onNoteOn(note, velocity);
      },
      noteOff: (note) => {
        heldNotesRef.current.delete(note);
        setLastEvent(`OFF ${noteName(note)}`);
        if (sustainRef.current) {
          sustainedNotesRef.current.add(note);
          return;
        }
        onNoteOff(note);
      },
      pitchBend: (value) => {
        setPitchBend(value);
        setLastEvent(`BEND ${Math.round(value * 100)}%`);
      },
      modWheel: (value) => {
        setModWheel(value);
        setLastEvent(`MOD ${Math.round(value * 100)}%`);
      },
      sustain: (enabled) => {
        sustainRef.current = enabled;
        setLastEvent(enabled ? 'SUSTAIN ON' : 'SUSTAIN OFF');
        if (enabled) {
          return;
        }

        sustainedNotesRef.current.forEach((note) => {
          if (!heldNotesRef.current.has(note)) {
            onNoteOff(note);
          }
        });
        sustainedNotesRef.current.clear();
      },
    }),
    [onNoteOff, onNoteOn, setModWheel, setPitchBend],
  );

  const connectMidi = useCallback(async () => {
    if (!isMidiSecureContext()) {
      setStatus('unsupported');
      setMessage('HTTPS REQUIRED');
      return;
    }

    if (!manager.supported) {
      setStatus('unsupported');
      setMessage('WEB MIDI UNAVAILABLE');
      return;
    }

    try {
      setStatus('requesting');
      setMessage('PERMISSION REQUEST');
      manager.setDeviceChangeHandler((nextDevices) => {
        const nextIds = new Set(nextDevices.filter((device) => device.state === 'connected').map((device) => device.id));
        if ([...connectedDeviceIds.current].some((id) => !nextIds.has(id))) releaseAllMidiNotes();
        connectedDeviceIds.current = nextIds;
        setDevices(nextDevices);
        setMessage(nextDevices.length > 0 ? 'DEVICE CHANGE' : 'PAIR THEN REFRESH');
      });
      const nextDevices = await manager.requestAccess(callbacks);
      connectedDeviceIds.current = new Set(nextDevices.filter((device) => device.state === 'connected').map((device) => device.id));
      setDevices(nextDevices);
      setStatus('connected');
      setMessage(nextDevices.length > 0 ? 'CONNECTED' : 'PAIR THEN REFRESH');
    } catch (error) {
      setStatus('error');
      setMessage(error instanceof Error ? error.message.toUpperCase() : 'MIDI CONNECT FAILED');
    }
  }, [callbacks, manager, releaseAllMidiNotes]);

  const refreshMidiDevices = useCallback(async () => {
    if (status === 'connected') {
      const nextDevices = manager.getInputs();
      setDevices(nextDevices);
      setMessage(nextDevices.length > 0 ? 'REFRESHED' : 'PAIR THEN REFRESH');
      return;
    }

    await connectMidi();
  }, [connectMidi, manager, status]);

  const disconnectMidi = useCallback(() => {
    manager.disconnect();
    releaseAllMidiNotes();
    connectedDeviceIds.current.clear();
    setDevices([]);
    setStatus(hasMidiSupport() && isMidiSecureContext() ? 'idle' : 'unsupported');
    setMessage(hasMidiSupport() && isMidiSecureContext() ? 'DISCONNECTED' : 'WEB MIDI UNAVAILABLE');
    setLastEvent('NO INPUT');
  }, [manager, releaseAllMidiNotes]);

  useEffect(() => {
    return () => {
      managerRef.current?.disconnect();
      releaseAllMidiNotes();
    };
  }, [releaseAllMidiNotes]);

  const connected = status === 'connected';
  const deviceCountLabel = devices.length === 1 ? '1 INPUT' : `${devices.length} INPUTS`;
  const wirelessDevices = devices.filter(looksWirelessMidiDevice);
  const wirelessLabel = wirelessDevices.length > 0 ? `${wirelessDevices.length} BT MIDI` : hasWebBluetoothSupport() ? 'OS PAIR FIRST' : 'WEB MIDI PATH';

  return (
    <section className="midi-panel" aria-label="USB and Bluetooth MIDI keyboard connection">
      <div className="midi-panel-header">
        <div>
          <span>USB / Bluetooth MIDI</span>
          <strong>Master Keyboard</strong>
        </div>
        <div className={`midi-status-pill midi-status-${status}`}>
          <span />
          {status === 'requesting' ? 'Waiting' : connected ? 'Online' : status === 'idle' ? 'Standby' : 'Offline'}
        </div>
      </div>

      <div className="midi-panel-readout">
        <div>
          <span>Status</span>
          <strong>{message}</strong>
        </div>
        <div>
          <span>Last MIDI</span>
          <strong>{lastEvent}</strong>
        </div>
        <div>
          <span>Detected</span>
          <strong>{deviceCountLabel}</strong>
        </div>
      </div>

      <div className="midi-wireless-guide" aria-label="Bluetooth MIDI setup">
        <div>
          <span>Bluetooth MIDI</span>
          <strong>{wirelessLabel}</strong>
        </div>
        <p>Pair the keyboard in the OS Bluetooth/MIDI settings, then press Connect or Refresh. The browser receives it as a normal MIDI input.</p>
      </div>

      <div className="midi-device-list" aria-label="Detected MIDI input devices">
        {devices.length > 0 ? (
          devices.map((device) => (
            <div key={device.id} className={device.state === 'connected' ? 'midi-device is-connected' : 'midi-device'}>
              <span className="workstation-led-dot is-small" />
              <span>{deviceLabel(device)}</span>
              <em>{looksWirelessMidiDevice(device) ? 'BT' : device.state}</em>
            </div>
          ))
        ) : (
          <div className="midi-device">
            <span className="workstation-led-dot is-small" />
            <span>No MIDI input</span>
            <em>{status}</em>
          </div>
        )}
      </div>

      <div className="midi-panel-actions">
        <button type="button" className="performance-button" onClick={connectMidi} disabled={connected || status === 'requesting' || status === 'unsupported'}>
          CONNECT
        </button>
        <button type="button" className="performance-button" onClick={refreshMidiDevices} disabled={status === 'requesting' || status === 'unsupported'}>
          REFRESH
        </button>
        <button type="button" className="performance-button" onClick={disconnectMidi} disabled={!connected && devices.length === 0}>
          DISCONNECT
        </button>
      </div>
    </section>
  );
}
