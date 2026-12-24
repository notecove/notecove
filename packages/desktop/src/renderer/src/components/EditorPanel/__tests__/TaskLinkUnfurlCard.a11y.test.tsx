/**
 * Accessibility tests for TaskLinkUnfurlCard (GH #57, Step 3).
 */

import { render } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ThemeProvider, createTheme } from '@mui/material';
import * as Y from 'yjs';
import { TaskLinkUnfurlCard } from '../TaskLinkUnfurlCard';
import type { TaskCardData } from '../../TaskCard/TaskCard';
import { expectNoA11yViolations } from '../../../__tests__/a11y-test-utils';

// The card now embeds a read-only TaskUnfurlBodyEditor (GH #57, Step 6), which needs
// window.electronAPI.note for its load/sync/unload lifecycle. The resolved value must be a
// real (if content-free) Yjs update - a zero-length Uint8Array is not decodable and would
// otherwise surface as an unhandled rejection in useTaskUnfurlBodySync.
Object.defineProperty(window, 'electronAPI', {
  value: {
    note: {
      loadAndGetState: jest.fn().mockResolvedValue(Y.encodeStateAsUpdate(new Y.Doc())),
      onUpdated: jest.fn().mockReturnValue(() => {}),
      unload: jest.fn().mockResolvedValue(undefined),
    },
  },
  writable: true,
});

// jsdom has no layout; ProseMirror's scrollIntoView/positioning needs these.
const emptyRect = { x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0 };
Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => emptyRect as DOMRect;
(globalThis as unknown as { IntersectionObserver: unknown }).IntersectionObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const theme = createTheme();

const baseTask: TaskCardData = {
  id: 'task-1',
  title: 'Fix the thing',
  projectSlugPrefix: 'CLAU',
  slug: { full: 'CLAU-abc:123', short: 'CLAU-abc', uniquePrefix: 'abc', rest: '123' },
  stateId: 'doing',
  stateName: 'Doing',
  stateColor: '#3B82F6',
  priority: 2,
  typeNames: ['bug'],
  hasUncompletedBlockers: true,
  childCount: 3,
  modified: Date.now(),
  isTerminal: false,
  pinned: true,
  hasDescription: true,
  folderPath: 'Projects / Work',
  tags: [{ id: 't1', name: 'urgent' }],
  commentCount: 5,
};

const renderCard = (task: TaskCardData | null) =>
  render(
    <ThemeProvider theme={theme}>
      <TaskLinkUnfurlCard
        task={task}
        taskId="task-1"
        onGoToTicket={jest.fn()}
        onCollapse={jest.fn()}
      />
    </ThemeProvider>
  );

describe('TaskLinkUnfurlCard accessibility', () => {
  it('has no axe violations for a normal task', async () => {
    const { container } = renderCard(baseTask);
    await expectNoA11yViolations(container);
  });

  it('has no axe violations for the deleted-task placeholder', async () => {
    const { container } = renderCard(null);
    await expectNoA11yViolations(container);
  });
});
