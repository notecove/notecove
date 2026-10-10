import { PlaintextMoveNotConfirmedError } from '../cross-sd-move-guard';
import {
  migrateWithPlaintextConfirmation,
  MoveCancelledError,
  resetPlaintextConfirmationsForTests,
} from '../plaintext-move-confirmation';

const input = { sourceSdId: 's', targetSdId: 't' };
const refuse = () => new PlaintextMoveNotConfirmedError('/s', '/t');

beforeEach(() => resetPlaintextConfirmationsForTests());

describe('migrateWithPlaintextConfirmation', () => {
  it('does not prompt when the move needs no confirmation', async () => {
    const migrate = jest.fn().mockResolvedValue(undefined);
    const ask = jest.fn();
    await migrateWithPlaintextConfirmation(migrate, input, ask);
    expect(ask).not.toHaveBeenCalled();
    expect(migrate).toHaveBeenCalledTimes(1);
    expect(migrate).toHaveBeenCalledWith({ ...input, confirmPlaintext: false });
  });

  it('prompts, then retries with confirmation when accepted', async () => {
    const migrate = jest.fn().mockRejectedValueOnce(refuse()).mockResolvedValue(undefined);
    const ask = jest.fn().mockResolvedValue(true);
    await migrateWithPlaintextConfirmation(migrate, input, ask);
    expect(ask).toHaveBeenCalledWith('s', 't');
    expect(migrate).toHaveBeenLastCalledWith({ ...input, confirmPlaintext: true });
  });

  it('throws MoveCancelledError and does not retry when declined', async () => {
    const migrate = jest.fn().mockRejectedValue(refuse());
    const ask = jest.fn().mockResolvedValue(false);
    await expect(migrateWithPlaintextConfirmation(migrate, input, ask)).rejects.toThrow(
      MoveCancelledError
    );
    expect(migrate).toHaveBeenCalledTimes(1);
  });

  it('asks once for a batch between the same two SDs', async () => {
    const migrate = jest
      .fn()
      .mockRejectedValueOnce(refuse())
      .mockResolvedValueOnce(undefined)
      .mockResolvedValue(undefined);
    const ask = jest.fn().mockResolvedValue(true);
    await migrateWithPlaintextConfirmation(migrate, input, ask);
    await migrateWithPlaintextConfirmation(migrate, input, ask);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(migrate).toHaveBeenLastCalledWith({ ...input, confirmPlaintext: true });
  });

  it('does not remember a decline', async () => {
    const migrate = jest.fn().mockRejectedValue(refuse());
    const ask = jest.fn().mockResolvedValue(false);
    await expect(migrateWithPlaintextConfirmation(migrate, input, ask)).rejects.toThrow();
    await expect(migrateWithPlaintextConfirmation(migrate, input, ask)).rejects.toThrow();
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('propagates other errors untouched', async () => {
    const migrate = jest.fn().mockRejectedValue(new Error('disk full'));
    const ask = jest.fn();
    await expect(migrateWithPlaintextConfirmation(migrate, input, ask)).rejects.toThrow(
      'disk full'
    );
    expect(ask).not.toHaveBeenCalled();
  });
});
