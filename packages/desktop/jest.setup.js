/**
 * Jest setup file
 * Runs before all tests to configure the test environment
 */

// Async utilities (waitFor/findBy*) default to 1s, which is too tight when `pnpm test` runs
// several packages' suites in parallel and jsdom renders get starved of CPU.
try {
  require('@testing-library/dom').configure({ asyncUtilTimeout: 5000 });
} catch {
  // @testing-library/dom not resolvable for this project; nothing to configure
}

// jsdom's document.hasFocus() defaults to false. Several menu-command handlers
// (GH #72) now check it to ignore a safeBroadcast reaching every open window,
// so without this override every existing test for those handlers would need
// to mock focus itself just to keep its prior "this window is the active one"
// assumption. Tests covering the focus guard itself override this per-test.
// This setup file also runs under the main-process (node) test project, which
// has no `document` global, so the override only applies when one exists.
//
// Registered in a beforeEach (not applied once at load time): a test file
// elsewhere in the suite may call jest.restoreAllMocks() in its own
// afterEach/beforeEach, which would silently drop a one-time spy here and
// flip document.hasFocus() back to jsdom's default of false for every test
// file that runs after it. Re-applying per-test makes this override immune
// to another file's restoreAllMocks().
if (typeof document !== 'undefined') {
  beforeEach(() => {
    jest.spyOn(document, 'hasFocus').mockReturnValue(true);
  });
}

// Polyfill ResizeObserver for jsdom environment (not natively available)
global.ResizeObserver = class ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
};

// Mock @tanstack/react-virtual so all items are rendered in JSDOM tests.
// JSDOM has no layout engine, so the virtualizer can't measure container heights
// and produces 0 virtual items. This mock bypasses layout-based windowing and
// simply renders every item — exactly what tests need.
jest.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: (options) => {
    const count = options.count || 0;
    const estimateSize = options.estimateSize || (() => 50);
    return {
      getTotalSize: () => count * estimateSize(0),
      getVirtualItems: () =>
        Array.from({ length: count }, (_, i) => ({
          key: i,
          index: i,
          start: i * estimateSize(i),
          end: (i + 1) * estimateSize(i),
          size: estimateSize(i),
          lane: 0,
        })),
      measureElement: () => {},
      scrollToOffset: () => {},
      scrollToIndex: () => {},
    };
  },
}));

// Polyfill TextEncoder/TextDecoder for jsdom environment
const { TextEncoder, TextDecoder } = require('util');
global.TextEncoder = TextEncoder;
global.TextDecoder = TextDecoder;

// Polyfill crypto.randomUUID for jsdom environment
const crypto = require('crypto');
if (!global.crypto) {
  global.crypto = crypto;
}
if (!global.crypto.randomUUID) {
  global.crypto.randomUUID = () => crypto.randomUUID();
}

// Mock i18next
jest.mock('i18next', () => ({
  use: jest.fn().mockReturnThis(),
  init: jest.fn().mockReturnThis(),
}));

// Mock react-i18next
jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key) => key,
    i18n: {
      changeLanguage: jest.fn(),
      language: 'en',
    },
  }),
  initReactI18next: {
    type: '3rdParty',
    init: jest.fn(),
  },
}));

// Mock react-resizable-panels (v4 API). v4 exports Group, Panel, Separator.
// Panel accepts panelRef prop (not React ref). Tests that need the imperative handle
// should override this with a per-file jest.mock().
jest.mock('react-resizable-panels', () => {
  const React = require('react');
  return {
    Panel: ({ children }) => React.createElement('div', { 'data-testid': 'panel' }, children),
    Group: ({ children }) => React.createElement('div', { 'data-testid': 'panel-group' }, children),
    Separator: ({ children }) =>
      React.createElement('div', { 'data-testid': 'resize-handle' }, children),
    usePanelRef: () => ({ current: null }),
  };
});

// Mock MUI TreeView components
jest.mock('@mui/x-tree-view/RichTreeView', () => {
  const React = require('react');
  return {
    RichTreeView: ({ items, slots, slotProps, ...props }) => {
      const TreeItem = slots?.item || require('@mui/x-tree-view/TreeItem').TreeItem;
      const renderTree = (nodes) => {
        return nodes.map((node) => {
          const itemProps =
            typeof slotProps?.item === 'function' ? slotProps.item({}) : slotProps?.item || {};
          return React.createElement(
            'div',
            { key: node.id, 'data-testid': `tree-item-${node.id}` },
            [
              React.createElement('div', { key: `label-${node.id}` }, node.label),
              node.children && node.children.length > 0 ? renderTree(node.children) : null,
            ]
          );
        });
      };
      return React.createElement(
        'div',
        { 'data-testid': 'rich-tree-view' },
        renderTree(items || [])
      );
    },
  };
});

jest.mock('@mui/x-tree-view/TreeItem', () => {
  const React = require('react');
  return {
    TreeItem: React.forwardRef(({ itemId, children, ...props }, ref) => {
      return React.createElement(
        'div',
        { ref, 'data-testid': `tree-item-${itemId}`, ...props },
        children
      );
    }),
  };
});

jest.mock('@mui/x-tree-view/models', () => ({
  // Export types as empty objects for Jest
}));

// Mock @minoru/react-dnd-treeview
jest.mock('@minoru/react-dnd-treeview', () => {
  const React = require('react');
  return {
    Tree: ({ tree, rootId, render, initialOpen, ...props }) => {
      const openIds = initialOpen || [];

      const renderNode = (node) => {
        // Create the render context that FolderTree expects
        const renderContext = {
          depth: 0, // Simplified - real depth calculation would be recursive
          isOpen: openIds.includes(node.id),
          onToggle: () => {},
          handleRef: React.createRef(),
          isDropTarget: false,
        };

        // Call the custom render function if provided
        const nodeElement = render
          ? render(node, renderContext)
          : React.createElement('div', {}, node.text);

        // Find children of this node
        const children = (tree || []).filter((n) => n.parent === node.id);
        const isOpen = openIds.includes(node.id);

        return React.createElement('div', { key: node.id, 'data-testid': `tree-node-${node.id}` }, [
          nodeElement,
          isOpen && children.length > 0
            ? React.createElement('div', { key: `children-${node.id}` }, children.map(renderNode))
            : null,
        ]);
      };

      // Render root nodes (nodes with parent === rootId, default 0)
      const root = rootId !== undefined ? rootId : 0;
      const rootNodes = (tree || []).filter((node) => node.parent === root);

      return React.createElement('div', { 'data-testid': 'dnd-tree' }, rootNodes.map(renderNode));
    },
    getDescendants: jest.fn((tree, id) => {
      const descendants = [];
      const findChildren = (parentId) => {
        const children = tree.filter((node) => node.parent === parentId);
        children.forEach((child) => {
          descendants.push(child);
          findChildren(child.id);
        });
      };
      findChildren(id);
      return descendants;
    }),
  };
});
