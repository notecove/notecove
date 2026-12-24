import { render, screen, act, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { SdLockBanner } from '../SdLockBanner';

const mockGetLockStates = jest.fn();
const mockOnChanged = jest.fn();
const mockUnlock = jest.fn();
let changed: (d: { sdId: string; state: 'locked' | 'unlocked' }) => void;

const state = (over = {}) => ({
  sdId: 'sd1',
  name: 'Work',
  locked: true,
  mode: 'password',
  ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
  mockGetLockStates.mockResolvedValue([]);
  mockOnChanged.mockImplementation((cb) => {
    changed = cb;
    return jest.fn();
  });
  (window as any).electronAPI = {
    sd: { getLockStates: mockGetLockStates, onLockStateChanged: mockOnChanged, unlock: mockUnlock },
  };
});
afterEach(() => {
  delete (window as any).electronAPI;
});

describe('SdLockBanner', () => {
  it('renders nothing when no storage space is locked', async () => {
    mockGetLockStates.mockResolvedValue([state({ locked: false })]);
    const { container } = render(<SdLockBanner />);
    await waitFor(() => expect(mockGetLockStates).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it('prompts for the local password of a locked password-mode SD at startup', async () => {
    mockGetLockStates.mockResolvedValue([state()]);
    render(<SdLockBanner />);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByLabelText(/local password/i)).toBeInTheDocument();
  });

  it('unlocks with the local password and closes the dialog', async () => {
    mockGetLockStates.mockResolvedValue([state()]);
    mockUnlock.mockResolvedValue({ status: 'unlocked', mode: 'password' });
    render(<SdLockBanner />);
    fireEvent.change(await screen.findByLabelText(/local password/i), { target: { value: 'pw' } });
    fireEvent.click(screen.getByRole('button', { name: /^unlock$/i }));
    await waitFor(() => expect(mockUnlock).toHaveBeenCalledWith('sd1', { localPassword: 'pw' }));
    await act(async () => changed({ sdId: 'sd1', state: 'unlocked' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('shows an error and clears the field on a wrong password', async () => {
    mockGetLockStates.mockResolvedValue([state()]);
    mockUnlock.mockResolvedValue({ status: 'wrong-secret' });
    render(<SdLockBanner />);
    const field = await screen.findByLabelText(/local password/i);
    fireEvent.change(field, { target: { value: 'bad' } });
    fireEvent.click(screen.getByRole('button', { name: /^unlock$/i }));
    expect(await screen.findByText(/incorrect/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/local password/i)).toHaveValue('');
  });

  it('asks for the passphrase or recovery key when there is no cached key', async () => {
    mockGetLockStates.mockResolvedValue([state({ mode: null })]);
    mockUnlock.mockResolvedValue({ status: 'unlocked', mode: 'passwordless' });
    render(<SdLockBanner />);
    fireEvent.change(await screen.findByLabelText(/passphrase/i), { target: { value: 'pp' } });
    fireEvent.click(screen.getByRole('button', { name: /^unlock$/i }));
    await waitFor(() => expect(mockUnlock).toHaveBeenCalledWith('sd1', { passphrase: 'pp' }));
  });

  describe('new local password', () => {
    const reachNewPasswordField = async () => {
      mockGetLockStates.mockResolvedValue([state({ mode: null })]);
      mockUnlock.mockResolvedValueOnce({ status: 'local-password-required' });
      render(<SdLockBanner />);
      fireEvent.change(await screen.findByLabelText(/passphrase/i), { target: { value: 'pp' } });
      fireEvent.click(screen.getByRole('button', { name: /^unlock$/i }));
      return screen.findByLabelText(/new local password/i);
    };

    it('shows the minimum length and keeps Unlock disabled while it is too short', async () => {
      const field = await reachNewPasswordField();
      expect(screen.getByText(/at least 8 characters/i)).toBeInTheDocument();
      fireEvent.change(field, { target: { value: 'short' } });
      expect(screen.getByRole('button', { name: /^unlock$/i })).toBeDisabled();
      fireEvent.keyDown(field, { key: 'Enter' });
      expect(mockUnlock).toHaveBeenCalledTimes(1);
    });

    it('submits once the new local password is long enough', async () => {
      const field = await reachNewPasswordField();
      mockUnlock.mockResolvedValueOnce({ status: 'unlocked', mode: 'password' });
      fireEvent.change(field, { target: { value: 'long enough' } });
      fireEvent.click(screen.getByRole('button', { name: /^unlock$/i }));
      await waitFor(() =>
        expect(mockUnlock).toHaveBeenLastCalledWith(
          'sd1',
          { passphrase: 'pp' },
          { mode: 'password', localPassword: 'long enough' }
        )
      );
    });
  });

  it('can switch to a recovery key', async () => {
    mockGetLockStates.mockResolvedValue([state({ mode: null })]);
    mockUnlock.mockResolvedValue({ status: 'unlocked', mode: 'passwordless' });
    render(<SdLockBanner />);
    await screen.findByLabelText(/passphrase/i);
    fireEvent.click(screen.getByRole('button', { name: /use recovery key/i }));
    fireEvent.change(screen.getByLabelText(/recovery key/i), { target: { value: 'RK' } });
    fireEvent.click(screen.getByRole('button', { name: /^unlock$/i }));
    await waitFor(() => expect(mockUnlock).toHaveBeenCalledWith('sd1', { recoveryKey: 'RK' }));
  });

  it('explains when the key has not synced yet', async () => {
    mockGetLockStates.mockResolvedValue([state({ mode: null })]);
    mockUnlock.mockResolvedValue({ status: 'not-synced' });
    render(<SdLockBanner />);
    fireEvent.change(await screen.findByLabelText(/passphrase/i), { target: { value: 'pp' } });
    fireEvent.click(screen.getByRole('button', { name: /^unlock$/i }));
    expect(await screen.findByText(/hasn.t synced/i)).toBeInTheDocument();
  });

  it('keeps a banner with Unlock after the dialog is dismissed, and reopens it', async () => {
    mockGetLockStates.mockResolvedValue([state()]);
    render(<SdLockBanner />);
    await screen.findByRole('dialog');
    fireEvent.click(screen.getByRole('button', { name: /later/i }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByText(/Work/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /unlock…/i }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it('adds a banner when an SD becomes locked later, without a startup prompt', async () => {
    mockGetLockStates.mockResolvedValue([state({ locked: false })]);
    render(<SdLockBanner />);
    await waitFor(() => expect(mockOnChanged).toHaveBeenCalled());
    await act(async () => changed({ sdId: 'sd1', state: 'locked' }));
    expect(await screen.findByText(/Work/)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('submits on Enter', async () => {
    mockGetLockStates.mockResolvedValue([state()]);
    mockUnlock.mockResolvedValue({ status: 'wrong-secret' });
    render(<SdLockBanner />);
    const field = await screen.findByLabelText(/local password/i);
    fireEvent.change(field, { target: { value: 'pw' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await waitFor(() => expect(mockUnlock).toHaveBeenCalledWith('sd1', { localPassword: 'pw' }));
  });

  it('closes and removes the banner on success even if no lock-state event arrives', async () => {
    mockGetLockStates.mockResolvedValue([state()]);
    mockUnlock.mockResolvedValue({ status: 'unlocked', mode: 'password' });
    const { container } = render(<SdLockBanner />);
    fireEvent.change(await screen.findByLabelText(/local password/i), { target: { value: 'pw' } });
    fireEvent.click(screen.getByRole('button', { name: /^unlock$/i }));
    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });

  it('does not show an SD that was reported unlocked while the first load was in flight', async () => {
    let resolveLoad: (v: unknown) => void = () => {};
    mockGetLockStates.mockReturnValue(new Promise((r) => (resolveLoad = r)));
    const { container } = render(<SdLockBanner />);
    await waitFor(() => expect(mockOnChanged).toHaveBeenCalled());
    await act(async () => changed({ sdId: 'sd1', state: 'unlocked' }));
    await act(async () => resolveLoad([state()]));
    expect(container).toBeEmptyDOMElement();
  });
});
