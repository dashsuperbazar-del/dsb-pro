import { useState } from 'preact/hooks';
import { useLoad } from '../lib/useLoad';
import {
  listDevices,
  renameDevice,
  revokeDevice,
  getOrCreateDeviceId,
  classifyError,
  errorMessage,
  type Device,
} from '@dsb-pro/adapters';
import { useSession } from '../lib/useSession';
import { PageHead } from '../components/Kit';
import { CrashList } from '../components/CrashList';
import { whenText } from '../lib/dayText';

export function DevicesScreen() {
  const session = useSession({ requireVerified: true });

  if (session.status === 'loading') {
    return <p>Loading…</p>;
  }
  if (session.status !== 'active') {
    return <p>Sign in to view devices.</p>;
  }

  const isOwner = session.membership.role === 'owner';

  return (
    <main>
      <PageHead title="Devices" back="more" />
      <MyDevices userId={session.session.user.id} />
      {isOwner && <AllDevices selfUserId={session.session.user.id} />}
      {(isOwner || session.membership.role === 'manager') && <CrashList />}
    </main>
  );
}

function DeviceRow({
  device,
  isSelf,
  isCurrentBrowser,
  onRenamed,
  onRevoked,
}: {
  device: Device;
  isSelf: boolean;
  isCurrentBrowser: boolean;
  onRenamed: (id: string, label: string) => void;
  onRevoked: (id: string) => void;
}) {
  const [renaming, setRenaming] = useState(false);
  const [newLabel, setNewLabel] = useState(device.label ?? '');
  const [error, setError] = useState<string | null>(null);

  async function save() {
    try {
      await renameDevice(device.id, newLabel);
      onRenamed(device.id, newLabel);
      setRenaming(false);
    } catch (err) {
      setError(errorMessage(classifyError(err), err));
    }
  }

  async function revoke() {
    try {
      await revokeDevice(device.id, { isSelf });
      onRevoked(device.id);
    } catch (err) {
      setError(errorMessage(classifyError(err), err));
    }
  }

  return (
    <li>
      <span>
        <strong>
          {device.label ?? 'Unlabeled device'}
          {isCurrentBrowser && ' (this device)'}
        </strong>
        <small class="muted">Last seen {whenText(device.lastSeen)}</small>
      </span>
      {renaming ? (
        <>
          <label>
            New name
            <input
              value={newLabel}
              onInput={(e) => setNewLabel((e.target as HTMLInputElement).value)}
            />
          </label>
          <button onClick={save}>Save</button>
        </>
      ) : (
        <button onClick={() => setRenaming(true)}>Rename</button>
      )}
      {device.revokedAt ? <span> (revoked)</span> : <button onClick={revoke}>Revoke</button>}
      {error && <p role="alert">{error}</p>}
    </li>
  );
}

function MyDevices({ userId }: { userId: string }) {
  const [devices, setDevices] = useState<Device[] | null>(null);
  const currentDeviceId = getOrCreateDeviceId();

  const lost = useLoad(async () => setDevices(await listDevices({ onlyUserId: userId })), [userId]);

  function onRenamed(id: string, label: string) {
    setDevices((prev) => (prev ? prev.map((d) => (d.id === id ? { ...d, label } : d)) : prev));
  }
  function onRevoked(id: string) {
    setDevices((prev) =>
      prev
        ? prev.map((d) => (d.id === id ? { ...d, revokedAt: new Date().toISOString() } : d))
        : prev,
    );
  }

  return (
    <section aria-label="My devices" data-testid="my-devices">
      <h2>My devices</h2>
      <p>Revoking one of your own other devices also signs you out everywhere else.</p>
      {lost && <p role="alert">{lost}</p>}
      {devices === null ? (
        <p>Loading…</p>
      ) : (
        <ul class="plain-rows">
          {devices.length === 0 && <li>No devices yet.</li>}
          {devices.map((d) => (
            <DeviceRow
              key={d.id}
              device={d}
              isSelf
              isCurrentBrowser={d.deviceId === currentDeviceId}
              onRenamed={onRenamed}
              onRevoked={onRevoked}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function AllDevices({ selfUserId }: { selfUserId: string }) {
  const [devices, setDevices] = useState<Device[] | null>(null);

  const lost = useLoad(
    async () => setDevices((await listDevices({})).filter((d) => d.userId !== selfUserId)),
    [selfUserId],
  );

  function onRenamed(id: string, label: string) {
    setDevices((prev) => (prev ? prev.map((d) => (d.id === id ? { ...d, label } : d)) : prev));
  }
  function onRevoked(id: string) {
    setDevices((prev) =>
      prev
        ? prev.map((d) => (d.id === id ? { ...d, revokedAt: new Date().toISOString() } : d))
        : prev,
    );
  }

  return (
    <section aria-label="All devices">
      <h2>All devices</h2>
      <p>
        Revoke stops that phone from sending and receiving at its next sync. If a phone is lost,
        also remove that person in Team.
      </p>
      {lost && <p role="alert">{lost}</p>}
      {devices === null ? (
        <p>Loading…</p>
      ) : (
        <ul class="plain-rows">
          {devices.length === 0 && <li>No devices yet.</li>}
          {devices.map((d) => (
            <DeviceRow
              key={d.id}
              device={d}
              isSelf={false}
              isCurrentBrowser={false}
              onRenamed={onRenamed}
              onRevoked={onRevoked}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
