/**
 * Attachment Repository Tests
 * Tests for bulk mark/unmark operations used in note/task deletion
 */

import { AttachmentRepository } from '../attachment-repository';
import { createMockDatabaseAdapter } from '../../__tests__/test-utils';

// Mock database adapter
const mockAdapter = createMockDatabaseAdapter();

describe('AttachmentRepository', () => {
  let repo: AttachmentRepository;

  beforeEach(() => {
    jest.clearAllMocks();
    repo = new AttachmentRepository(mockAdapter);
  });

  describe('markAttachmentsDeleted', () => {
    it('marks multiple attachments for deletion', async () => {
      const attachmentIds = ['att1', 'att2', 'att3'];

      (mockAdapter.run as jest.Mock).mockResolvedValue({ changes: 3 });

      const count = await repo.markAttachmentsDeleted(attachmentIds);

      expect(count).toBe(3);
      expect(mockAdapter.run).toHaveBeenCalledWith(
        expect.stringContaining('UPDATE attachments SET deleted_at = ?'),
        expect.arrayContaining([expect.any(Number), ...attachmentIds])
      );
    });

    it('returns 0 when no attachments provided', async () => {
      const count = await repo.markAttachmentsDeleted([]);

      expect(count).toBe(0);
      expect(mockAdapter.run).not.toHaveBeenCalled();
    });

    it('only marks attachments that are not already deleted', async () => {
      const attachmentIds = ['att1', 'att2'];

      (mockAdapter.run as jest.Mock).mockResolvedValue({ changes: 2 });

      await repo.markAttachmentsDeleted(attachmentIds);

      expect(mockAdapter.run).toHaveBeenCalledWith(
        expect.stringContaining('AND deleted_at IS NULL'),
        expect.any(Array)
      );
    });
  });

  describe('unmarkAttachmentsDeleted', () => {
    it('unmarks multiple attachments', async () => {
      const attachmentIds = ['att1', 'att2', 'att3'];

      (mockAdapter.run as jest.Mock).mockResolvedValue({ changes: 3 });

      const count = await repo.unmarkAttachmentsDeleted(attachmentIds);

      expect(count).toBe(3);
      expect(mockAdapter.run).toHaveBeenCalledWith(
        expect.stringContaining('UPDATE attachments SET deleted_at = NULL'),
        attachmentIds
      );
    });

    it('returns 0 when no attachments provided', async () => {
      const count = await repo.unmarkAttachmentsDeleted([]);

      expect(count).toBe(0);
      expect(mockAdapter.run).not.toHaveBeenCalled();
    });

    it('only unmarks attachments that are currently deleted', async () => {
      const attachmentIds = ['att1', 'att2'];

      (mockAdapter.run as jest.Mock).mockResolvedValue({ changes: 2 });

      await repo.unmarkAttachmentsDeleted(attachmentIds);

      expect(mockAdapter.run).toHaveBeenCalledWith(
        expect.stringContaining('AND deleted_at IS NOT NULL'),
        expect.any(Array)
      );
    });
  });

  describe('setExtractedText', () => {
    it('updates extracted_text for an attachment', async () => {
      (mockAdapter.exec as jest.Mock).mockResolvedValue(undefined);

      await repo.setExtractedText('att-123', 'quantum entanglement results');

      expect(mockAdapter.exec).toHaveBeenCalledWith(
        expect.stringContaining('UPDATE attachments SET extracted_text = ?'),
        ['quantum entanglement results', 'att-123']
      );
    });

    it('can set extracted_text to empty string', async () => {
      (mockAdapter.exec as jest.Mock).mockResolvedValue(undefined);

      await repo.setExtractedText('att-456', '');

      expect(mockAdapter.exec).toHaveBeenCalledWith(expect.any(String), ['', 'att-456']);
    });
  });
});
