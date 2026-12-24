import { renderHook, act, waitFor } from '@testing-library/react';
import { useSDContextMenu } from '../useSDContextMenu';

const getLockStates = jest.fn();
const lock = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  (window as any).electronAPI = { sd: { getLockStates, lock, rename: jest.fn() } };
});
afterEach(() => {
  delete (window as any).electronAPI;
});

const open = (result: { current: ReturnType<typeof useSDContextMenu> }, sdId = 'sd1') =>
  act(() => {
    result.current.handleSdContextMenu(
      { preventDefault: jest.fn(), currentTarget: document.createElement('div') } as never,
      sdId,
      'Work'
    );
  });

describe('useSDContextMenu lock support', () => {
  it('is lockable for an unlocked password-mode encrypted SD', async () => {
    getLockStates.mockResolvedValue([
      { sdId: 'sd1', name: 'Work', locked: false, mode: 'password' },
    ]);
    const { result } = renderHook(() => useSDContextMenu({ onRefresh: undefined }));
    open(result);
    await waitFor(() => expect(result.current.sdLockable).toBe(true));
  });

  it.each([
    [[{ sdId: 'sd1', name: 'Work', locked: false, mode: 'passwordless' }]],
    [[{ sdId: 'sd1', name: 'Work', locked: true, mode: 'password' }]],
    [[]],
  ])('is not lockable for %j', async (states) => {
    getLockStates.mockResolvedValue(states);
    const { result } = renderHook(() => useSDContextMenu({ onRefresh: undefined }));
    open(result);
    await waitFor(() => expect(getLockStates).toHaveBeenCalled());
    expect(result.current.sdLockable).toBe(false);
  });

  it('locks the SD and closes the menu', async () => {
    getLockStates.mockResolvedValue([
      { sdId: 'sd1', name: 'Work', locked: false, mode: 'password' },
    ]);
    lock.mockResolvedValue({ status: 'locked' });
    const { result } = renderHook(() => useSDContextMenu({ onRefresh: undefined }));
    open(result);
    await act(async () => result.current.handleSdLockClick());
    expect(lock).toHaveBeenCalledWith('sd1');
    expect(result.current.sdContextMenu).toBeNull();
  });
});

describe('useSDContextMenu lock lookup failures', () => {
  it('hides Lock when the lookup rejects', async () => {
    getLockStates.mockRejectedValue(new Error('boom'));
    const { result } = renderHook(() => useSDContextMenu({ onRefresh: undefined }));
    open(result);
    await waitFor(() => expect(getLockStates).toHaveBeenCalled());
    expect(result.current.sdLockable).toBe(false);
  });

  it('hides Lock when the API is unavailable', () => {
    (window as any).electronAPI = { sd: {} };
    const { result } = renderHook(() => useSDContextMenu({ onRefresh: undefined }));
    expect(() => open(result)).not.toThrow();
    expect(result.current.sdLockable).toBe(false);
  });
});
