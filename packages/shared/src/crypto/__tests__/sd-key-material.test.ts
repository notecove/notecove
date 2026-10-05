import { NodeCryptoProvider } from '../node-crypto-provider';
import {
  SdKeyError,
  SdKeyMaterial,
  keyIdFromBytes,
  keyIdToBytes,
  type UnlockResult,
} from '../sd-key-material';
import { isValidBase32Id } from '../../utils/id-generation';
import { MemoryFs, syncDevices } from './helpers/memory-fs';

const crypto = new NodeCryptoProvider();
const SD = '/sd';
const FAST = { memoryKiB: 64, iterations: 1, parallelism: 1, length: 32 };

const hex = (b: Uint8Array): string => Buffer.from(b).toString('hex');
const text = (b: Uint8Array): string => new TextDecoder().decode(b);

function material(fs = new MemoryFs()): { fs: MemoryFs; km: SdKeyMaterial } {
  return { fs, km: new SdKeyMaterial(crypto, fs, SD, { argon2Params: FAST }) };
}

function expectUnlocked(r: UnlockResult): Extract<UnlockResult, { status: 'unlocked' }> {
  if (r.status !== 'unlocked') throw new Error(`expected unlocked, got ${JSON.stringify(r)}`);
  return r;
}

async function slotFiles(fs: MemoryFs): Promise<string[]> {
  return (await fs.listFiles(`${SD}/keys`)).filter((n) => n.endsWith('.slot')).sort();
}

describe('SdKeyMaterial: creation', () => {
  it('writes KEYINFO, one passphrase slot and one recovery slot', async () => {
    const { fs, km } = material();
    const created = await km.create({ passphrase: 'correct horse' });

    expect(created.contentKey).toHaveLength(32);
    expect(created.recoveryKey.length).toBeGreaterThan(20);
    expect(await fs.exists(`${SD}/keys/KEYINFO`)).toBe(true);

    const slots = await km.listSlots();
    expect(slots.map((s) => s.kind).sort()).toEqual(['passphrase', 'recovery']);
    expect(await slotFiles(fs)).toHaveLength(2);

    const info = JSON.parse(text(await fs.readFile(`${SD}/keys/KEYINFO`))) as { keyId: string };
    expect(info.keyId).toBe(created.keyId);
  });

  it('never stores the content key, passphrase or recovery key in the clear', async () => {
    const { fs, km } = material();
    const created = await km.create({ passphrase: 'a-very-distinct-passphrase' });
    for (const data of fs.files.values()) {
      const s = Buffer.from(data);
      expect(s.includes(Buffer.from(created.contentKey))).toBe(false);
      expect(s.includes(hex(created.contentKey))).toBe(false);
      expect(s.includes('a-very-distinct-passphrase')).toBe(false);
      expect(s.includes(created.recoveryKey)).toBe(false);
    }
  });

  it('refuses to overwrite an existing KEYINFO', async () => {
    const { km } = material();
    await km.create({ passphrase: 'one' });
    await expect(km.create({ passphrase: 'two' })).rejects.toMatchObject({
      code: 'already-initialised',
    });
  });

  it('uses 26-character Crockford base32 ids, with paths inside the 256-character limit', async () => {
    const { fs, km } = material();
    const created = await km.create({ passphrase: 'pw' });
    expect(isValidBase32Id(created.keyId)).toBe(true);
    const slots = await km.listSlots();
    for (const s of slots) {
      expect(isValidBase32Id(s.slotId)).toBe(true);
    }
    for (const p of fs.files.keys()) expect(p.length).toBeLessThanOrEqual(256);
    expect(new Set(slots.map((s) => s.slotId)).size).toBe(2);
  });

  it('round-trips keyId through the 16-byte NCE1 header form', () => {
    const bytes = crypto.randomBytes(16);
    const id = keyIdFromBytes(bytes);
    expect(isValidBase32Id(id)).toBe(true);
    expect(hex(keyIdToBytes(id))).toBe(hex(bytes));
    expect(keyIdToBytes(id)).toHaveLength(16);
  });
});

describe('SdKeyMaterial: unlock', () => {
  it('unlocks with the passphrase', async () => {
    const { km } = material();
    const created = await km.create({ passphrase: 'correct horse' });
    const r = expectUnlocked(await km.unlock({ passphrase: 'correct horse' }));
    expect(hex(r.contentKey)).toBe(hex(created.contentKey));
    expect(r.keyId).toBe(created.keyId);
    const slot = (await km.listSlots()).find((s) => s.slotId === r.slotId);
    expect(slot?.kind).toBe('passphrase');
  });

  it('unlocks with the recovery key, ignoring case, spaces and dashes', async () => {
    const { km } = material();
    const created = await km.create({ passphrase: 'pw' });
    const mangled = created.recoveryKey.toLowerCase().replace(/-/g, ' ');
    const r = expectUnlocked(await km.unlock({ recoveryKey: mangled }));
    expect(hex(r.contentKey)).toBe(hex(created.contentKey));
    expect((await km.listSlots()).find((s) => s.slotId === r.slotId)?.kind).toBe('recovery');
  });

  it('reports wrong-secret for a wrong passphrase or recovery key', async () => {
    const { km } = material();
    const created = await km.create({ passphrase: 'right' });
    expect(await km.unlock({ passphrase: 'wrong' })).toEqual({ status: 'wrong-secret' });
    const other = (await material().km.create({ passphrase: 'x' })).recoveryKey;
    expect(other).not.toBe(created.recoveryKey);
    expect(await km.unlock({ recoveryKey: other })).toEqual({ status: 'wrong-secret' });
    expect(await km.unlock({ recoveryKey: 'not a key at all' })).toEqual({
      status: 'wrong-secret',
    });
  });

  it('reports not-synced (retryable) when KEYINFO has not arrived', async () => {
    const { km } = material();
    expect(await km.unlock({ passphrase: 'pw' })).toEqual({
      status: 'not-synced',
      reason: 'no-keyinfo',
    });
  });

  it('reports not-synced when KEYINFO is here but no slot is', async () => {
    const { fs, km } = material();
    await km.create({ passphrase: 'pw' });
    for (const n of await slotFiles(fs)) await fs.deleteFile(`${SD}/keys/${n}`);
    expect(await km.unlock({ passphrase: 'pw' })).toEqual({
      status: 'not-synced',
      reason: 'no-slots',
    });
  });

  it('treats slots for a different keyId as not yet available', async () => {
    const { fs, km } = material();
    await km.create({ passphrase: 'pw' });
    const info = JSON.parse(text(await fs.readFile(`${SD}/keys/KEYINFO`))) as Record<
      string,
      unknown
    >;
    info.keyId = keyIdFromBytes(crypto.randomBytes(16));
    await fs.writeFile(`${SD}/keys/KEYINFO`, new TextEncoder().encode(JSON.stringify(info)));
    expect(await km.unlock({ passphrase: 'pw' })).toEqual({
      status: 'not-synced',
      reason: 'no-slots',
    });
  });

  it('skips a partially synced or garbage slot file and still unlocks via another', async () => {
    const { fs, km } = material();
    const created = await km.create({ passphrase: 'pw' });
    await fs.writeFile(`${SD}/keys/${'0'.repeat(26)}.slot`, new TextEncoder().encode('{"vers'));
    const r = expectUnlocked(await km.unlock({ passphrase: 'pw' }));
    expect(hex(r.contentKey)).toBe(hex(created.contentKey));
    expect((await km.listSlots()).every((s) => s.slotId !== '0'.repeat(26))).toBe(true);
  });

  it('rejects a slot whose wrapped key was tampered with', async () => {
    const { fs, km } = material();
    await km.create({ passphrase: 'pw' });
    for (const n of await slotFiles(fs)) {
      const p = `${SD}/keys/${n}`;
      const j = JSON.parse(text(await fs.readFile(p))) as { wrapped: string };
      j.wrapped = (j.wrapped[0] === 'a' ? 'b' : 'a') + j.wrapped.slice(1);
      await fs.writeFile(p, new TextEncoder().encode(JSON.stringify(j)));
    }
    expect(await km.unlock({ passphrase: 'pw' })).toEqual({ status: 'wrong-secret' });
  });

  it('binds a slot to its slotId: a renamed slot file does not unlock', async () => {
    const { fs, km } = material();
    await km.create({ passphrase: 'pw' });
    const names = await slotFiles(fs);
    for (const [i, n] of names.entries()) {
      await fs.rename(`${SD}/keys/${n}`, `${SD}/keys/${'1'.repeat(25)}${i}.slot`);
    }
    expect(await slotFiles(fs)).toHaveLength(2);
    expect(await km.unlock({ passphrase: 'pw' })).toEqual({ status: 'wrong-secret' });
  });

  it('binds a slot to its kind: relabelling a passphrase slot as recovery does not unlock', async () => {
    const { fs, km } = material();
    await km.create({ passphrase: 'pw' });
    for (const s of await km.listSlots()) {
      if (s.kind !== 'passphrase') continue;
      const p = `${SD}/keys/${s.slotId}.slot`;
      const j = JSON.parse(text(await fs.readFile(p))) as { kind: string };
      j.kind = 'recovery';
      await fs.writeFile(p, new TextEncoder().encode(JSON.stringify(j)));
    }
    expect(await km.unlock({ passphrase: 'pw' })).toEqual({ status: 'wrong-secret' });
  });

  it('does not let a hostile slot force unbounded KDF work', async () => {
    const { fs, km } = material();
    await km.create({ passphrase: 'pw' });
    for (const s of await km.listSlots()) {
      if (s.kind !== 'passphrase') continue;
      const p = `${SD}/keys/${s.slotId}.slot`;
      const j = JSON.parse(text(await fs.readFile(p))) as {
        kdf: { memoryKiB: number; iterations: number };
      };
      j.kdf.memoryKiB = 2 ** 31;
      j.kdf.iterations = 1_000_000;
      await fs.writeFile(p, new TextEncoder().encode(JSON.stringify(j)));
    }
    const started = Date.now();
    expect(await km.unlock({ passphrase: 'pw' })).toEqual({ status: 'wrong-secret' });
    expect(Date.now() - started).toBeLessThan(5000);
  });
});

describe('SdKeyMaterial: adding slots', () => {
  it('a second passphrase slot unlocks alongside the first', async () => {
    const { km } = material();
    const created = await km.create({ passphrase: 'first' });
    await km.addPassphraseSlot(created.contentKey, 'second');
    expect(hex(expectUnlocked(await km.unlock({ passphrase: 'first' })).contentKey)).toBe(
      hex(created.contentKey)
    );
    expect(hex(expectUnlocked(await km.unlock({ passphrase: 'second' })).contentKey)).toBe(
      hex(created.contentKey)
    );
  });

  it('rejects a content key of the wrong length', async () => {
    const { km } = material();
    await km.create({ passphrase: 'pw' });
    await expect(km.addPassphraseSlot(new Uint8Array(5), 'x')).rejects.toBeInstanceOf(SdKeyError);
  });
});

describe('SdKeyMaterial: removal rules', () => {
  async function twoPassphrases(): Promise<{
    fs: MemoryFs;
    km: SdKeyMaterial;
    contentKey: Uint8Array;
    a: string;
    b: string;
    recovery: string;
  }> {
    const { fs, km } = material();
    const created = await km.create({ passphrase: 'one' });
    await km.addPassphraseSlot(created.contentKey, 'two');
    const slots = await km.listSlots();
    const pass = slots.filter((s) => s.kind === 'passphrase').map((s) => s.slotId);
    return {
      fs,
      km,
      contentKey: created.contentKey,
      a: pass[0] as string,
      b: pass[1] as string,
      recovery: (slots.find((s) => s.kind === 'recovery') as { slotId: string }).slotId,
    };
  }

  it('removes only the named slot', async () => {
    const { km, a, b } = await twoPassphrases();
    await km.removeSlot([a]);
    const ids = (await km.listSlots()).map((s) => s.slotId);
    expect(ids).not.toContain(a);
    expect(ids).toContain(b);
  });

  it('refuses to remove the last passphrase slot', async () => {
    const { km, a, b } = await twoPassphrases();
    await km.removeSlot([a]);
    await expect(km.removeSlot([b])).rejects.toMatchObject({ code: 'last-passphrase-slot' });
    expect((await km.listSlots()).map((s) => s.slotId)).toContain(b);
  });

  it('refuses a request that would remove every passphrase slot, deleting nothing', async () => {
    const { km, a, b } = await twoPassphrases();
    await expect(km.removeSlot([a, b])).rejects.toMatchObject({ code: 'last-passphrase-slot' });
    const ids = (await km.listSlots()).map((s) => s.slotId);
    expect(ids).toContain(a);
    expect(ids).toContain(b);
  });

  it('never removes the recovery slot via removeSlot', async () => {
    const { km, recovery } = await twoPassphrases();
    await expect(km.removeSlot([recovery])).rejects.toMatchObject({
      code: 'recovery-slot-protected',
    });
    expect((await km.listSlots()).map((s) => s.slotId)).toContain(recovery);
  });

  it('treats an already-missing slot as success (idempotent)', async () => {
    const { km, a } = await twoPassphrases();
    await km.removeSlot([a]);
    await expect(km.removeSlot([a])).resolves.toBeUndefined();
    await expect(km.removeSlot([keyIdFromBytes(crypto.randomBytes(16))])).resolves.toBeUndefined();
  });

  it('two devices deleting the same slot is safe', async () => {
    const d1 = new MemoryFs();
    const d2 = new MemoryFs();
    const km1 = new SdKeyMaterial(crypto, d1, SD, { argon2Params: FAST });
    const km2 = new SdKeyMaterial(crypto, d2, SD, { argon2Params: FAST });
    const created = await km1.create({ passphrase: 'one' });
    await km1.addPassphraseSlot(created.contentKey, 'two');
    syncDevices(d1, d2);
    const target = (await km1.listSlots()).find((s) => s.kind === 'passphrase')?.slotId as string;
    await km1.removeSlot([target]);
    await km2.removeSlot([target]);
    syncDevices(d1, d2);
    expect((await km1.listSlots()).map((s) => s.slotId)).not.toContain(target);
    expect((await km2.listSlots()).map((s) => s.slotId)).not.toContain(target);
  });
});

describe('SdKeyMaterial: changing the passphrase', () => {
  it('the new passphrase works, the old one does not, and recovery is untouched', async () => {
    const { km } = material();
    const created = await km.create({ passphrase: 'old' });
    const unlocked = expectUnlocked(await km.unlock({ passphrase: 'old' }));
    const before = await km.listSlots();
    const recovery = before.find((s) => s.kind === 'recovery');

    const newSlotId = await km.changePassphrase(unlocked.slotId, unlocked.contentKey, 'new');

    expect(isValidBase32Id(newSlotId)).toBe(true);
    expect(hex(expectUnlocked(await km.unlock({ passphrase: 'new' })).contentKey)).toBe(
      hex(created.contentKey)
    );
    expect(await km.unlock({ passphrase: 'old' })).toEqual({ status: 'wrong-secret' });
    const after = await km.listSlots();
    expect(after.map((s) => s.slotId)).toContain(recovery?.slotId);
    expect(after.map((s) => s.slotId)).not.toContain(unlocked.slotId);
    expect(expectUnlocked(await km.unlock({ recoveryKey: created.recoveryKey })).keyId).toBe(
      created.keyId
    );
  });

  it('writes the new slot before deleting the old one', async () => {
    const { fs, km } = material();
    await km.create({ passphrase: 'old' });
    const unlocked = expectUnlocked(await km.unlock({ passphrase: 'old' }));
    const order: string[] = [];
    const origWrite = fs.writeFile.bind(fs);
    const origDelete = fs.deleteFile.bind(fs);
    fs.writeFile = (p, d): Promise<void> => {
      order.push('write');
      return origWrite(p, d);
    };
    fs.deleteFile = (p): Promise<void> => {
      order.push('delete');
      return origDelete(p);
    };
    await km.changePassphrase(unlocked.slotId, unlocked.contentKey, 'new');
    expect(order).toEqual(['write', 'delete']);
  });

  it('succeeds when the old slot was already removed elsewhere', async () => {
    const { km } = material();
    await km.create({ passphrase: 'old' });
    const unlocked = expectUnlocked(await km.unlock({ passphrase: 'old' }));
    const spare = await km.addPassphraseSlot(unlocked.contentKey, 'spare');
    await km.removeSlot([unlocked.slotId]);
    await km.changePassphrase(unlocked.slotId, unlocked.contentKey, 'new');
    expect(spare).toBeTruthy();
    expectUnlocked(await km.unlock({ passphrase: 'new' }));
    expectUnlocked(await km.unlock({ passphrase: 'spare' }));
  });

  it('refuses to use a recovery slot id as the slot being replaced', async () => {
    const { km } = material();
    const created = await km.create({ passphrase: 'old' });
    const recoveryId = (await km.listSlots()).find((s) => s.kind === 'recovery')?.slotId as string;
    await expect(km.changePassphrase(recoveryId, created.contentKey, 'new')).rejects.toMatchObject({
      code: 'recovery-slot-protected',
    });
  });

  it('concurrent changes on two devices leave two valid passphrase slots, never zero', async () => {
    const d1 = new MemoryFs();
    const d2 = new MemoryFs();
    const km1 = new SdKeyMaterial(crypto, d1, SD, { argon2Params: FAST });
    const km2 = new SdKeyMaterial(crypto, d2, SD, { argon2Params: FAST });
    const created = await km1.create({ passphrase: 'original' });
    syncDevices(d1, d2);

    const u1 = expectUnlocked(await km1.unlock({ passphrase: 'original' }));
    const u2 = expectUnlocked(await km2.unlock({ passphrase: 'original' }));
    expect(u1.slotId).toBe(u2.slotId);

    // Both change before either sees the other's result.
    await km1.changePassphrase(u1.slotId, u1.contentKey, 'from-device-1');
    await km2.changePassphrase(u2.slotId, u2.contentKey, 'from-device-2');
    syncDevices(d1, d2);

    for (const km of [km1, km2]) {
      const slots = await km.listSlots();
      expect(slots.filter((s) => s.kind === 'passphrase')).toHaveLength(2);
      expect(slots.filter((s) => s.kind === 'recovery')).toHaveLength(1);
      expect(hex(expectUnlocked(await km.unlock({ passphrase: 'from-device-1' })).contentKey)).toBe(
        hex(created.contentKey)
      );
      expect(hex(expectUnlocked(await km.unlock({ passphrase: 'from-device-2' })).contentKey)).toBe(
        hex(created.contentKey)
      );
      expect(await km.unlock({ passphrase: 'original' })).toEqual({ status: 'wrong-secret' });
    }
  });
});

describe('SdKeyMaterial: regenerating the recovery key', () => {
  it('the new recovery key works, the old one does not, and passphrase slots are untouched', async () => {
    const { km } = material();
    const created = await km.create({ passphrase: 'pw' });
    const passBefore = (await km.listSlots()).filter((s) => s.kind === 'passphrase');

    const newKey = await km.regenerateRecoveryKey(created.contentKey);

    expect(newKey).not.toBe(created.recoveryKey);
    expect(hex(expectUnlocked(await km.unlock({ recoveryKey: newKey })).contentKey)).toBe(
      hex(created.contentKey)
    );
    expect(await km.unlock({ recoveryKey: created.recoveryKey })).toEqual({
      status: 'wrong-secret',
    });
    const after = await km.listSlots();
    expect(after.filter((s) => s.kind === 'recovery')).toHaveLength(1);
    expect(after.filter((s) => s.kind === 'passphrase').map((s) => s.slotId)).toEqual(
      passBefore.map((s) => s.slotId)
    );
    expectUnlocked(await km.unlock({ passphrase: 'pw' }));
  });
});
