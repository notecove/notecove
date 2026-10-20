/**
 * Accessibility tests for TaskLinkUnfurlCard (GH #57, Step 3).
 */

import { render } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ThemeProvider, createTheme } from '@mui/material';
import { TaskLinkUnfurlCard } from '../TaskLinkUnfurlCard';
import type { TaskCardData } from '../../TaskCard/TaskCard';
import { expectNoA11yViolations } from '../../../__tests__/a11y-test-utils';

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
      <TaskLinkUnfurlCard task={task} onGoToTicket={jest.fn()} onCollapse={jest.fn()} />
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
