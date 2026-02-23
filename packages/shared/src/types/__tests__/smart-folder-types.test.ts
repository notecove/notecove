import {
  SMART_FOLDER_ICONS,
  SORT_FIELDS,
  SMART_FOLDER_PREFIX,
  DEFAULT_FILTER_CONFIG,
  DEFAULT_SORT_CONFIG,
  validateFilterConfig,
  validateSortConfig,
  validateSmartFolderName,
  isValidSmartFolderIcon,
  isValidSortField,
  isSmartFolderId,
  getSmartFolderId,
  toSmartFolderFolderId,
  type SmartFolder,
  type SmartFolderIcon,
  type FilterConfig,
  type SortConfig,
  type SortField,
  type TaskFilterConfig,
  type CreateSmartFolderInput,
  type UpdateSmartFolderInput,
} from '../smart-folder-types.js';

describe('smart-folder-types', () => {
  describe('SMART_FOLDER_ICONS', () => {
    it('should contain all expected icon IDs', () => {
      const expectedIds = [
        'folder',
        'star',
        'flag',
        'clock',
        'archive',
        'inbox',
        'tag',
        'bookmark',
        'lightning',
        'filter',
      ];
      for (const id of expectedIds) {
        expect(SMART_FOLDER_ICONS).toContain(id);
      }
    });

    it('should contain only string values', () => {
      for (const icon of SMART_FOLDER_ICONS) {
        expect(typeof icon).toBe('string');
      }
    });
  });

  describe('SORT_FIELDS', () => {
    it('should contain all expected sort fields', () => {
      const expectedFields = [
        'title',
        'created',
        'modified',
        'state',
        'priority',
        'type',
        'project',
        'manual',
      ];
      for (const field of expectedFields) {
        expect(SORT_FIELDS).toContain(field);
      }
    });
  });

  describe('DEFAULT_FILTER_CONFIG', () => {
    it('should have version 1', () => {
      expect(DEFAULT_FILTER_CONFIG.version).toBe(1);
    });

    it('should include both notes and tasks by default', () => {
      expect(DEFAULT_FILTER_CONFIG.itemTypes).toEqual(['note', 'task']);
    });

    it('should have null folder scope (all folders)', () => {
      expect(DEFAULT_FILTER_CONFIG.folderIds).toBeNull();
    });

    it('should include subfolders by default', () => {
      expect(DEFAULT_FILTER_CONFIG.includeSubfolders).toBe(true);
    });

    it('should have no tag filter by default', () => {
      expect(DEFAULT_FILTER_CONFIG.tagFilter).toBeNull();
    });

    it('should have no task filter by default', () => {
      expect(DEFAULT_FILTER_CONFIG.task).toBeUndefined();
    });

    it('should have no text search by default', () => {
      expect(DEFAULT_FILTER_CONFIG.textSearch).toBeNull();
    });

    it('should have no date filters by default', () => {
      expect(DEFAULT_FILTER_CONFIG.createdAfter).toBeNull();
      expect(DEFAULT_FILTER_CONFIG.createdBefore).toBeNull();
      expect(DEFAULT_FILTER_CONFIG.modifiedAfter).toBeNull();
      expect(DEFAULT_FILTER_CONFIG.modifiedBefore).toBeNull();
    });

    it('should use AND combine mode by default', () => {
      expect(DEFAULT_FILTER_CONFIG.combineMode).toBe('and');
    });
  });

  describe('DEFAULT_SORT_CONFIG', () => {
    it('should sort by modified descending by default', () => {
      expect(DEFAULT_SORT_CONFIG.field).toBe('modified');
      expect(DEFAULT_SORT_CONFIG.direction).toBe('desc');
    });

    it('should have no secondary sort by default', () => {
      expect(DEFAULT_SORT_CONFIG.secondaryField).toBeUndefined();
      expect(DEFAULT_SORT_CONFIG.secondaryDirection).toBeUndefined();
    });
  });

  describe('validateSmartFolderName', () => {
    it('should accept valid names', () => {
      expect(validateSmartFolderName('My Folder')).toBeNull();
      expect(validateSmartFolderName('a')).toBeNull();
      expect(validateSmartFolderName('Important Tasks')).toBeNull();
    });

    it('should reject empty name', () => {
      expect(validateSmartFolderName('')).toBe('Smart folder name is required');
    });

    it('should reject whitespace-only name', () => {
      expect(validateSmartFolderName('   ')).toBe('Smart folder name is required');
    });

    it('should reject names longer than 100 characters', () => {
      const longName = 'a'.repeat(101);
      expect(validateSmartFolderName(longName)).toBe(
        'Smart folder name must be at most 100 characters'
      );
    });

    it('should accept name at exactly 100 characters', () => {
      const maxName = 'a'.repeat(100);
      expect(validateSmartFolderName(maxName)).toBeNull();
    });
  });

  describe('isValidSmartFolderIcon', () => {
    it('should accept all valid icons', () => {
      for (const icon of SMART_FOLDER_ICONS) {
        expect(isValidSmartFolderIcon(icon)).toBe(true);
      }
    });

    it('should reject invalid icon strings', () => {
      expect(isValidSmartFolderIcon('invalid')).toBe(false);
      expect(isValidSmartFolderIcon('')).toBe(false);
      expect(isValidSmartFolderIcon('FOLDER')).toBe(false);
    });
  });

  describe('isValidSortField', () => {
    it('should accept all valid sort fields', () => {
      for (const field of SORT_FIELDS) {
        expect(isValidSortField(field)).toBe(true);
      }
    });

    it('should reject invalid sort fields', () => {
      expect(isValidSortField('invalid')).toBe(false);
      expect(isValidSortField('')).toBe(false);
      expect(isValidSortField('TITLE')).toBe(false);
    });
  });

  describe('validateFilterConfig', () => {
    it('should accept valid default filter config', () => {
      expect(validateFilterConfig(DEFAULT_FILTER_CONFIG)).toBeNull();
    });

    it('should reject empty itemTypes', () => {
      const config: FilterConfig = { ...DEFAULT_FILTER_CONFIG, itemTypes: [] };
      expect(validateFilterConfig(config)).toBe('At least one item type must be selected');
    });

    it('should reject invalid itemTypes values', () => {
      const config = {
        ...DEFAULT_FILTER_CONFIG,
        itemTypes: ['note', 'invalid'] as FilterConfig['itemTypes'],
      };
      expect(validateFilterConfig(config)).toBe(
        'Invalid item type: invalid. Must be "note" or "task"'
      );
    });

    it('should accept filter with specific folders', () => {
      const config: FilterConfig = {
        ...DEFAULT_FILTER_CONFIG,
        folderIds: ['abc12345678901234567890123', 'def12345678901234567890123'],
      };
      expect(validateFilterConfig(config)).toBeNull();
    });

    it('should accept filter with tag includes', () => {
      const config: FilterConfig = {
        ...DEFAULT_FILTER_CONFIG,
        tagFilter: {
          includeTagIds: ['tag1', 'tag2'],
          excludeTagIds: null,
        },
      };
      expect(validateFilterConfig(config)).toBeNull();
    });

    it('should accept filter with date ranges', () => {
      const config: FilterConfig = {
        ...DEFAULT_FILTER_CONFIG,
        createdAfter: 1000000,
        createdBefore: 2000000,
      };
      expect(validateFilterConfig(config)).toBeNull();
    });

    it('should reject created date range where after > before', () => {
      const config: FilterConfig = {
        ...DEFAULT_FILTER_CONFIG,
        createdAfter: 2000000,
        createdBefore: 1000000,
      };
      expect(validateFilterConfig(config)).toBe(
        'Created "after" date must be before "before" date'
      );
    });

    it('should reject modified date range where after > before', () => {
      const config: FilterConfig = {
        ...DEFAULT_FILTER_CONFIG,
        modifiedAfter: 2000000,
        modifiedBefore: 1000000,
      };
      expect(validateFilterConfig(config)).toBe(
        'Modified "after" date must be before "before" date'
      );
    });

    it('should accept filter with task-specific filters', () => {
      const config: FilterConfig = {
        ...DEFAULT_FILTER_CONFIG,
        itemTypes: ['task'],
        task: {
          projectIds: null,
          stateIds: ['todo', 'doing'],
          isTerminal: false,
          typeIds: null,
          minPriority: null,
          maxPriority: null,
          hasParent: null,
          hasChildren: null,
          hasBlockers: null,
          hasUncompletedBlockers: null,
          colors: null,
        },
      };
      expect(validateFilterConfig(config)).toBeNull();
    });

    it('should reject task filter with invalid priority range', () => {
      const config: FilterConfig = {
        ...DEFAULT_FILTER_CONFIG,
        itemTypes: ['task'],
        task: {
          projectIds: null,
          stateIds: null,
          isTerminal: null,
          typeIds: null,
          minPriority: 5,
          maxPriority: 1,
          hasParent: null,
          hasChildren: null,
          hasBlockers: null,
          hasUncompletedBlockers: null,
          colors: null,
        },
      };
      expect(validateFilterConfig(config)).toBe(
        'Minimum priority must be less than or equal to maximum priority'
      );
    });

    it('should accept OR combine mode', () => {
      const config: FilterConfig = { ...DEFAULT_FILTER_CONFIG, combineMode: 'or' };
      expect(validateFilterConfig(config)).toBeNull();
    });

    it('should reject invalid version', () => {
      const config = { ...DEFAULT_FILTER_CONFIG, version: 2 as 1 };
      expect(validateFilterConfig(config)).toBe('Unsupported filter config version: 2');
    });
  });

  describe('validateSortConfig', () => {
    it('should accept valid default sort config', () => {
      expect(validateSortConfig(DEFAULT_SORT_CONFIG)).toBeNull();
    });

    it('should accept all valid sort fields', () => {
      for (const field of SORT_FIELDS) {
        const config: SortConfig = { field: field as SortField, direction: 'asc' };
        expect(validateSortConfig(config)).toBeNull();
      }
    });

    it('should accept valid secondary sort', () => {
      const config: SortConfig = {
        field: 'modified',
        direction: 'desc',
        secondaryField: 'title',
        secondaryDirection: 'asc',
      };
      expect(validateSortConfig(config)).toBeNull();
    });

    it('should reject secondary direction without secondary field', () => {
      const config: SortConfig = {
        field: 'modified',
        direction: 'desc',
        secondaryDirection: 'asc',
      };
      expect(validateSortConfig(config)).toBe(
        'Secondary direction requires a secondary sort field'
      );
    });

    it('should reject manual as secondary sort field', () => {
      const config: SortConfig = {
        field: 'modified',
        direction: 'desc',
        secondaryField: 'manual',
        secondaryDirection: 'asc',
      };
      expect(validateSortConfig(config)).toBe(
        'Manual sorting cannot be used as a secondary sort field'
      );
    });
  });

  describe('type structure (compile-time checks)', () => {
    it('should allow creating a SmartFolder object', () => {
      const folder: SmartFolder = {
        id: 'abc12345678901234567890123',
        name: 'My Smart Folder',
        icon: 'star',
        filter: DEFAULT_FILTER_CONFIG,
        sort: DEFAULT_SORT_CONFIG,
        sdId: 'def12345678901234567890123',
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
      };
      expect(folder.id).toBeTruthy();
      expect(folder.name).toBe('My Smart Folder');
      expect(folder.icon).toBe('star');
      expect(folder.deleted).toBe(false);
    });

    it('should allow creating a CreateSmartFolderInput', () => {
      const input: CreateSmartFolderInput = {
        name: 'New Folder',
        icon: 'filter',
        sdId: 'abc12345678901234567890123',
      };
      expect(input.name).toBe('New Folder');
    });

    it('should allow creating a CreateSmartFolderInput with all options', () => {
      const input: CreateSmartFolderInput = {
        name: 'Full Folder',
        icon: 'star',
        sdId: 'abc12345678901234567890123',
        filter: DEFAULT_FILTER_CONFIG,
        sort: DEFAULT_SORT_CONFIG,
      };
      expect(input.filter).toBeDefined();
      expect(input.sort).toBeDefined();
    });

    it('should allow creating an UpdateSmartFolderInput', () => {
      const input: UpdateSmartFolderInput = {
        name: 'Renamed',
      };
      expect(input.name).toBe('Renamed');
    });

    it('should allow partial UpdateSmartFolderInput', () => {
      const input: UpdateSmartFolderInput = {
        icon: 'clock',
        sort: { field: 'title', direction: 'asc' },
      };
      expect(input.icon).toBe('clock');
    });

    it('should enforce TaskFilterConfig structure', () => {
      const taskFilter: TaskFilterConfig = {
        projectIds: null,
        stateIds: null,
        isTerminal: null,
        typeIds: null,
        minPriority: null,
        maxPriority: null,
        hasParent: null,
        hasChildren: null,
        hasBlockers: null,
        hasUncompletedBlockers: null,
        colors: null,
      };
      expect(taskFilter.projectIds).toBeNull();
    });
  });

  describe('Navigation Routing Helpers', () => {
    describe('SMART_FOLDER_PREFIX', () => {
      it('should be "smart-folder:"', () => {
        expect(SMART_FOLDER_PREFIX).toBe('smart-folder:');
      });
    });

    describe('isSmartFolderId', () => {
      it('should return true for smart folder IDs', () => {
        expect(isSmartFolderId('smart-folder:abc123')).toBe(true);
        expect(isSmartFolderId('smart-folder:sf-1')).toBe(true);
      });

      it('should return false for null', () => {
        expect(isSmartFolderId(null)).toBe(false);
      });

      it('should return false for regular folder IDs', () => {
        expect(isSmartFolderId('folder-123')).toBe(false);
        expect(isSmartFolderId('all-notes')).toBe(false);
        expect(isSmartFolderId('recently-deleted')).toBe(false);
      });

      it('should return false for just the prefix', () => {
        expect(isSmartFolderId('smart-folder:')).toBe(false);
      });

      it('should return false for empty string', () => {
        expect(isSmartFolderId('')).toBe(false);
      });
    });

    describe('getSmartFolderId', () => {
      it('should extract the smart folder ID from a folder ID', () => {
        expect(getSmartFolderId('smart-folder:abc123')).toBe('abc123');
        expect(getSmartFolderId('smart-folder:sf-1')).toBe('sf-1');
      });

      it('should return null for non-smart-folder IDs', () => {
        expect(getSmartFolderId('folder-123')).toBeNull();
        expect(getSmartFolderId(null)).toBeNull();
        expect(getSmartFolderId('')).toBeNull();
      });

      it('should return null for just the prefix', () => {
        expect(getSmartFolderId('smart-folder:')).toBeNull();
      });
    });

    describe('toSmartFolderFolderId', () => {
      it('should construct a folder ID from a smart folder ID', () => {
        expect(toSmartFolderFolderId('abc123')).toBe('smart-folder:abc123');
        expect(toSmartFolderFolderId('sf-1')).toBe('smart-folder:sf-1');
      });
    });
  });
});
