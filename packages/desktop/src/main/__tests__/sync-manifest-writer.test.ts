/**
 * Unit tests for SyncManifestWriter
 */

import { promises as fs } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { writeSyncManifest } from '../sync-manifest-writer';

describe('writeSyncManifest', () => {
  let testDir: string;
  let mockListTasks: jest.Mock;
  let mockListProjects: jest.Mock;
  let mockGetSmartFoldersBySd: jest.Mock;
  let mockDatabase: any;

  beforeEach(async () => {
    testDir = await fs.mkdtemp(join(tmpdir(), 'desktop-manifest-test-'));

    mockListTasks = jest.fn().mockResolvedValue([]);
    mockListProjects = jest.fn().mockResolvedValue([]);
    mockGetSmartFoldersBySd = jest.fn().mockResolvedValue([]);

    mockDatabase = {
      getNotesBySd: jest.fn().mockResolvedValue([]),
      getFoldersBySd: jest.fn().mockResolvedValue([]),
      getTaskRepository: jest.fn().mockReturnValue({ listTasks: mockListTasks }),
      getProjectRepository: jest.fn().mockReturnValue({ listProjects: mockListProjects }),
      getSmartFolderRepository: jest
        .fn()
        .mockReturnValue({ getSmartFoldersBySd: mockGetSmartFoldersBySd }),
    };
  });

  afterEach(async () => {
    await fs.rm(testDir, { recursive: true, force: true });
  });

  it('creates the diagnostics directory if it does not exist', async () => {
    await writeSyncManifest(mockDatabase, 'test-sd-id', testDir);

    const stat = await fs.stat(join(testDir, 'diagnostics'));
    expect(stat.isDirectory()).toBe(true);
  });

  it('writes a manifest file with the correct platform field', async () => {
    const filePath = await writeSyncManifest(mockDatabase, 'test-sd-id', testDir);

    const raw = await fs.readFile(filePath, 'utf-8');
    const manifest = JSON.parse(raw);
    expect(manifest.platform).toBe('desktop');
  });

  it('writes manifest with correct sdId', async () => {
    const filePath = await writeSyncManifest(mockDatabase, 'my-sd-id-123', testDir);

    const raw = await fs.readFile(filePath, 'utf-8');
    const manifest = JSON.parse(raw);
    expect(manifest.sdId).toBe('my-sd-id-123');
  });

  it('writes manifest with version 2', async () => {
    const filePath = await writeSyncManifest(mockDatabase, 'test-sd-id', testDir);

    const raw = await fs.readFile(filePath, 'utf-8');
    const manifest = JSON.parse(raw);
    expect(manifest.version).toBe(2);
  });

  it('includes notes from the database', async () => {
    mockDatabase.getNotesBySd.mockResolvedValue([{ id: 'note1' }, { id: 'note2' }] as any);

    const filePath = await writeSyncManifest(mockDatabase, 'test-sd-id', testDir);

    const raw = await fs.readFile(filePath, 'utf-8');
    const manifest = JSON.parse(raw);
    expect(manifest.notes).toEqual(expect.arrayContaining(['note1', 'note2']));
    expect(manifest.notes).toHaveLength(2);
  });

  it('includes tasks from the database with stateId and projectId', async () => {
    mockListTasks.mockResolvedValue([
      { id: 'task1', stateId: 'state-a', projectId: 'proj-1' },
      { id: 'task2', stateId: 'state-b', projectId: 'proj-1' },
    ]);

    const filePath = await writeSyncManifest(mockDatabase, 'test-sd-id', testDir);

    const raw = await fs.readFile(filePath, 'utf-8');
    const manifest = JSON.parse(raw);
    expect(manifest.tasks).toEqual(
      expect.arrayContaining([
        { id: 'task1', stateId: 'state-a', projectId: 'proj-1' },
        { id: 'task2', stateId: 'state-b', projectId: 'proj-1' },
      ])
    );
  });

  it('includes folders from the database', async () => {
    mockDatabase.getFoldersBySd.mockResolvedValue([{ id: 'folder1' }] as any);

    const filePath = await writeSyncManifest(mockDatabase, 'test-sd-id', testDir);

    const raw = await fs.readFile(filePath, 'utf-8');
    const manifest = JSON.parse(raw);
    expect(manifest.folders).toEqual(['folder1']);
  });

  it('includes projects from the database', async () => {
    mockListProjects.mockResolvedValue([{ id: 'proj1' }]);

    const filePath = await writeSyncManifest(mockDatabase, 'test-sd-id', testDir);

    const raw = await fs.readFile(filePath, 'utf-8');
    const manifest = JSON.parse(raw);
    expect(manifest.projects).toEqual(['proj1']);
  });

  it('includes virtualFolders from the database', async () => {
    mockGetSmartFoldersBySd.mockResolvedValue([{ id: 'vf1' }, { id: 'vf2' }]);

    const filePath = await writeSyncManifest(mockDatabase, 'test-sd-id', testDir);

    const raw = await fs.readFile(filePath, 'utf-8');
    const manifest = JSON.parse(raw);
    expect(manifest.virtualFolders).toEqual(expect.arrayContaining(['vf1', 'vf2']));
  });

  it('includes attachments grouped by parent note (enumerated from filesystem)', async () => {
    // Simulate the notes/{a}/{b}/{noteId}/attachments/ structure on disk
    const notesDir = join(testDir, 'notes', 'n', 'o');
    await fs.mkdir(join(notesDir, 'note1', 'attachments'), { recursive: true });
    await fs.mkdir(join(notesDir, 'note2', 'attachments'), { recursive: true });
    await fs.writeFile(join(notesDir, 'note1', 'attachments', 'att1'), '');
    await fs.writeFile(join(notesDir, 'note1', 'attachments', 'att2'), '');
    await fs.writeFile(join(notesDir, 'note2', 'attachments', 'att3'), '');

    const filePath = await writeSyncManifest(mockDatabase, 'test-sd-id', testDir);

    const raw = await fs.readFile(filePath, 'utf-8');
    const manifest = JSON.parse(raw);
    expect(manifest.attachments['note1']).toEqual(expect.arrayContaining(['att1', 'att2']));
    expect(manifest.attachments['note2']).toEqual(['att3']);
  });

  it('queries tasks with the correct sdId filter', async () => {
    await writeSyncManifest(mockDatabase, 'specific-sd-id', testDir);

    expect(mockListTasks).toHaveBeenCalledWith(expect.objectContaining({ sdId: 'specific-sd-id' }));
  });

  it('queries notes with the correct sdId', async () => {
    await writeSyncManifest(mockDatabase, 'specific-sd-id', testDir);

    expect(mockDatabase.getNotesBySd).toHaveBeenCalledWith('specific-sd-id');
  });

  it('writes the file to {sdPath}/diagnostics/desktop.{timestamp}.manifest.json', async () => {
    const filePath = await writeSyncManifest(mockDatabase, 'test-sd-id', testDir);

    expect(filePath).toMatch(/diagnostics[\\/]desktop\.\d+\.manifest\.json$/);
    expect(filePath.startsWith(testDir)).toBe(true);
  });

  it('returns the path to the written file', async () => {
    const filePath = await writeSyncManifest(mockDatabase, 'test-sd-id', testDir);

    // Verify the path exists
    await expect(fs.access(filePath)).resolves.toBeUndefined();
  });
});
