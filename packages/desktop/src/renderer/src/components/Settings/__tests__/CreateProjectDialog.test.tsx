/**
 * CreateProjectDialog Tests
 *
 * Covers the "Default Folder" picker, which must be the shared folder tree
 * (FolderPickerDialog) rather than a flat dropdown (GH #44).
 */

import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { CreateProjectDialog } from '../CreateProjectDialog';

const folder = (
  id: string,
  name: string,
  parentId: string | null,
  order: number,
  sdId = 'sd-1'
) => ({
  id,
  name,
  parentId,
  sdId,
  order,
  deleted: false,
});

// Deliberately returned out of tree order
const sd1Folders = [
  folder('f-beta', 'Beta', null, 1),
  folder('f-alpha-child', 'Alpha Child', 'f-alpha', 0),
  folder('f-alpha', 'Alpha', null, 0),
];

const mockElectronAPI = {
  sd: {
    list: jest.fn(),
  },
  folder: {
    list: jest.fn(),
  },
  project: {
    create: jest.fn(),
  },
};

beforeAll(() => {
  (global as any).window.electronAPI = mockElectronAPI;
});

beforeEach(() => {
  jest.clearAllMocks();
  mockElectronAPI.sd.list.mockResolvedValue([
    { id: 'sd-1', name: 'SD One' },
    { id: 'sd-2', name: 'SD Two' },
  ]);
  mockElectronAPI.folder.list.mockImplementation((sdId: string) =>
    Promise.resolve(sdId === 'sd-1' ? sd1Folders : [folder('f-other', 'Other', null, 0, 'sd-2')])
  );
  mockElectronAPI.project.create.mockResolvedValue({ id: 'proj-1' });
});

async function renderDialog() {
  render(<CreateProjectDialog open onClose={jest.fn()} onCreated={jest.fn()} />);
  const button = await screen.findByRole('button', { name: /default folder/i });
  await waitFor(() => {
    expect(button).toBeEnabled();
  });
  return button;
}

async function confirmPicker(dialog: HTMLElement) {
  fireEvent.click(within(dialog).getByRole('button', { name: 'Select' }));
  // Wait for the picker's close transition so the main dialog is accessible again
  await waitFor(() => {
    expect(screen.queryByRole('dialog', { name: /default folder/i })).not.toBeInTheDocument();
  });
}

async function fillAndCreate() {
  fireEvent.change(screen.getByLabelText(/Project Name/), { target: { value: 'My Project' } });
  fireEvent.click(screen.getByRole('button', { name: 'Create' }));
}

describe('CreateProjectDialog default folder picker', () => {
  it('shows None until a folder is chosen', async () => {
    const button = await renderDialog();
    expect(button).toHaveTextContent('None');
  });

  it('exposes the current value in the button accessible name', async () => {
    await renderDialog();
    expect(screen.getByRole('button', { name: /default folder.*none/i })).toBeInTheDocument();
  });

  it('opens the folder tree in hierarchy order, not a flat list', async () => {
    const button = await renderDialog();
    fireEvent.click(button);

    const dialog = await screen.findByRole('dialog', { name: /default folder/i });
    await within(dialog).findByText('Alpha');
    const names = ['Alpha', 'Alpha Child', 'Beta'].map((n) => within(dialog).getByText(n));
    // DOM order must be Alpha, Alpha Child, Beta
    expect(
      names[0]!.compareDocumentPosition(names[1]!) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      names[1]!.compareDocumentPosition(names[2]!) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    // No "A / B" flat path labels
    expect(within(dialog).queryByText('Alpha / Alpha Child')).not.toBeInTheDocument();
  });

  it('passes the selected folder as defaultFolderId', async () => {
    const button = await renderDialog();
    fireEvent.click(button);
    const dialog = await screen.findByRole('dialog', { name: /default folder/i });
    fireEvent.click(await within(dialog).findByText('Alpha Child'));
    await confirmPicker(dialog);

    await waitFor(() => {
      expect(button).toHaveTextContent('Alpha Child');
    });
    await fillAndCreate();

    await waitFor(() => {
      expect(mockElectronAPI.project.create).toHaveBeenCalledWith(
        expect.objectContaining({ sdId: 'sd-1', defaultFolderId: 'f-alpha-child' })
      );
    });
  });

  it('clears the default folder when All Notes is chosen', async () => {
    const button = await renderDialog();
    fireEvent.click(button);
    let dialog = await screen.findByRole('dialog', { name: /default folder/i });
    fireEvent.click(await within(dialog).findByText('Beta'));
    await confirmPicker(dialog);
    await waitFor(() => {
      expect(button).toHaveTextContent('Beta');
    });

    fireEvent.click(button);
    dialog = await screen.findByRole('dialog', { name: /default folder/i });
    fireEvent.click(await within(dialog).findByText(/All Notes/));
    await confirmPicker(dialog);
    await waitFor(() => {
      expect(button).toHaveTextContent('None');
    });
    await fillAndCreate();

    await waitFor(() => {
      expect(mockElectronAPI.project.create).toHaveBeenCalledWith(
        expect.objectContaining({ defaultFolderId: null })
      );
    });
  });

  it('resets the selection when the storage directory changes', async () => {
    const button = await renderDialog();
    fireEvent.click(button);
    const dialog = await screen.findByRole('dialog', { name: /default folder/i });
    fireEvent.click(await within(dialog).findByText('Beta'));
    await confirmPicker(dialog);
    await waitFor(() => {
      expect(button).toHaveTextContent('Beta');
    });

    fireEvent.mouseDown(screen.getByRole('combobox', { name: /storage directory/i }));
    fireEvent.click(await screen.findByRole('option', { name: 'SD Two' }));

    await waitFor(() => {
      expect(button).toHaveTextContent('None');
    });
  });
});
