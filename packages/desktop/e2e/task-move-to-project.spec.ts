/**
 * E2E tests for moving tasks between projects
 *
 * Tests the moveToProject feature: state/type mapping, subtask handling, etc.
 */

import { test, expect, type Page } from './fixtures';
import { waitForEditorReady } from './utils/e2e-wait-helpers';

test.beforeEach(async ({ page }) => {
  await waitForEditorReady(page, { timeout: 15000 });
});

// Helper: get default SD
async function getSdId(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const sds = await (
      window as unknown as { electronAPI: { sd: { list: () => Promise<{ id: string }[]> } } }
    ).electronAPI.sd.list();
    return sds[0]!.id;
  });
}

// Helper: create project
async function createProject(
  page: Page,
  sdId: string,
  name: string,
  slugPrefix: string
): Promise<{ id: string; name: string; slugPrefix: string }> {
  return page.evaluate(
    async ({ sdId, name, slugPrefix }) => {
      return (
        window as unknown as {
          electronAPI: {
            project: {
              create: (input: {
                sdId: string;
                name: string;
                slugPrefix: string;
              }) => Promise<{ id: string; name: string; slugPrefix: string }>;
            };
          };
        }
      ).electronAPI.project.create({ sdId, name, slugPrefix });
    },
    { sdId, name, slugPrefix }
  );
}

// Helper: get project states
async function getProjectStates(
  page: Page,
  projectId: string
): Promise<{ id: string; name: string; isTerminal: boolean; color: string }[]> {
  return page.evaluate(async (pid) => {
    return (
      window as unknown as {
        electronAPI: {
          project: {
            getStates: (
              id: string
            ) => Promise<{ id: string; name: string; isTerminal: boolean; color: string }[]>;
          };
        };
      }
    ).electronAPI.project.getStates(pid);
  }, projectId);
}

// Helper: get project types
async function getProjectTypes(
  page: Page,
  projectId: string
): Promise<{ id: string; name: string }[]> {
  return page.evaluate(async (pid) => {
    return (
      window as unknown as {
        electronAPI: {
          project: {
            getTypes: (id: string) => Promise<{ id: string; name: string }[]>;
          };
        };
      }
    ).electronAPI.project.getTypes(pid);
  }, projectId);
}

// Helper: add project state
async function addProjectState(
  page: Page,
  projectId: string,
  state: { name: string; color: string; isTerminal: boolean }
): Promise<{ id: string; name: string }> {
  return page.evaluate(
    async ({ pid, state }) => {
      const stateWithId = { ...state, id: crypto.randomUUID() };
      return (
        window as unknown as {
          electronAPI: {
            project: {
              addState: (
                id: string,
                state: { id: string; name: string; color: string; isTerminal: boolean }
              ) => Promise<{ id: string; name: string }>;
            };
          };
        }
      ).electronAPI.project.addState(pid, stateWithId);
    },
    { pid: projectId, state }
  );
}

// Helper: add project type
async function addProjectType(
  page: Page,
  projectId: string,
  type: { name: string; icon?: string }
): Promise<{ id: string; name: string }> {
  return page.evaluate(
    async ({ pid, type }) => {
      const typeWithId = { ...type, id: crypto.randomUUID() };
      return (
        window as unknown as {
          electronAPI: {
            project: {
              addType: (
                id: string,
                type: { id: string; name: string; icon?: string }
              ) => Promise<{ id: string; name: string }>;
            };
          };
        }
      ).electronAPI.project.addType(pid, typeWithId);
    },
    { pid: projectId, type }
  );
}

// Helper: create task
async function createTask(
  page: Page,
  projectId: string,
  title: string
): Promise<{ id: string; title: string; projectId: string }> {
  return page.evaluate(
    async ({ projectId, title }) => {
      return (
        window as unknown as {
          electronAPI: {
            task: {
              create: (input: {
                projectId: string;
                title: string;
              }) => Promise<{ id: string; title: string; projectId: string }>;
            };
          };
        }
      ).electronAPI.task.create({ projectId, title });
    },
    { projectId, title }
  );
}

// Helper: get task
async function getTask(
  page: Page,
  taskId: string
): Promise<{
  id: string;
  projectId: string;
  projectSlugPrefix: string;
  stateId: string;
  typeId: string | null;
  parentTaskId: string | null;
  stateName: string;
  typeName: string | null;
} | null> {
  return page.evaluate(async (id: string) => {
    return (
      window as unknown as {
        electronAPI: {
          task: {
            get: (id: string) => Promise<{
              id: string;
              projectId: string;
              projectSlugPrefix: string;
              stateId: string;
              typeId: string | null;
              parentTaskId: string | null;
              stateName: string;
              typeName: string | null;
            } | null>;
          };
        };
      }
    ).electronAPI.task.get(id);
  }, taskId);
}

// Helper: move task to project
async function moveTaskToProject(
  page: Page,
  taskId: string,
  targetProjectId: string,
  overrides?: { stateId?: string; typeId?: string | null }
): Promise<void> {
  await page.evaluate(
    async ({ taskId, targetProjectId, overrides }) => {
      return (
        window as unknown as {
          electronAPI: {
            task: {
              moveToProject: (
                taskId: string,
                targetProjectId: string,
                overrides?: { stateId?: string; typeId?: string | null }
              ) => Promise<unknown>;
            };
          };
        }
      ).electronAPI.task.moveToProject(taskId, targetProjectId, overrides);
    },
    { taskId, targetProjectId, overrides }
  );
}

// Helper: list tasks in project
async function listTasks(page: Page, projectId: string): Promise<{ id: string; title: string }[]> {
  return page.evaluate(async (pid) => {
    return (
      window as unknown as {
        electronAPI: {
          task: {
            listByProject: (projectId: string) => Promise<{ id: string; title: string }[]>;
          };
        };
      }
    ).electronAPI.task.listByProject(pid);
  }, projectId);
}

// Helper: set task parent
async function setTaskParent(
  page: Page,
  taskId: string,
  parentTaskId: string | null
): Promise<void> {
  await page.evaluate(
    async ({ taskId, parentTaskId }) => {
      return (
        window as unknown as {
          electronAPI: {
            task: {
              update: (id: string, updates: { parentTaskId: string | null }) => Promise<unknown>;
            };
          };
        }
      ).electronAPI.task.update(taskId, { parentTaskId });
    },
    { taskId, parentTaskId }
  );
}

test.describe('Move Task to Project', () => {
  test('moves task to another project with state mapped by name', async ({ page }) => {
    const sdId = await getSdId(page);

    // Create two projects
    const projectA = await createProject(page, sdId, 'Source Project', 'SRC');
    const projectB = await createProject(page, sdId, 'Target Project', 'TGT');

    // Both get default states (Triage, Doing, Done). Get their states.
    const statesA = await getProjectStates(page, projectA.id);
    const statesB = await getProjectStates(page, projectB.id);
    expect(statesA.length).toBeGreaterThanOrEqual(3);
    expect(statesB.length).toBeGreaterThanOrEqual(3);

    // Create task in project A
    const task = await createTask(page, projectA.id, 'Task to Move');
    const taskBefore = await getTask(page, task.id);
    expect(taskBefore).not.toBeNull();
    expect(taskBefore!.projectId).toBe(projectA.id);
    expect(taskBefore!.projectSlugPrefix).toBe('SRC');

    // Move task to project B (no overrides - should auto-map state by name)
    await moveTaskToProject(page, task.id, projectB.id);

    // Verify task is now in project B with updated slug prefix
    const taskAfter = await getTask(page, task.id);
    expect(taskAfter).not.toBeNull();
    expect(taskAfter!.projectId).toBe(projectB.id);
    expect(taskAfter!.projectSlugPrefix).toBe('TGT');

    // State should be mapped to the same-named state in project B
    const matchedState = statesB.find((s) => s.name === taskBefore!.stateName);
    expect(matchedState).toBeTruthy();
    expect(taskAfter!.stateId).toBe(matchedState!.id);

    // Verify task no longer listed in project A, now in project B
    const tasksInA = await listTasks(page, projectA.id);
    expect(tasksInA.find((t) => t.id === task.id)).toBeFalsy();

    const tasksInB = await listTasks(page, projectB.id);
    expect(tasksInB.find((t) => t.id === task.id)).toBeTruthy();
  });

  test('maps state to override when no matching state name', async ({ page }) => {
    const sdId = await getSdId(page);

    const projectA = await createProject(page, sdId, 'Project Alpha', 'ALP');
    const projectB = await createProject(page, sdId, 'Project Beta', 'BET');

    // Add a custom state to project A that doesn't exist in B
    const customState = await addProjectState(page, projectA.id, {
      name: 'In Review',
      color: '#FF9800',
      isTerminal: false,
    });

    // Create task in project A and set it to the custom state
    const task = await createTask(page, projectA.id, 'Custom State Task');
    await page.evaluate(
      async ({ taskId, stateId }) => {
        return (
          window as unknown as {
            electronAPI: {
              task: { updateState: (id: string, stateId: string) => Promise<unknown> };
            };
          }
        ).electronAPI.task.updateState(taskId, stateId);
      },
      { taskId: task.id, stateId: customState.id }
    );

    // Get target project's states for the override
    const statesB = await getProjectStates(page, projectB.id);
    const targetState = statesB.find((s) => !s.isTerminal)!;

    // Move with explicit state override
    await moveTaskToProject(page, task.id, projectB.id, { stateId: targetState.id });

    const taskAfter = await getTask(page, task.id);
    expect(taskAfter!.projectId).toBe(projectB.id);
    expect(taskAfter!.stateId).toBe(targetState.id);
  });

  test('clears parentTaskId when moving task with a parent', async ({ page }) => {
    const sdId = await getSdId(page);

    const projectA = await createProject(page, sdId, 'Parent Project', 'PAR');
    const projectB = await createProject(page, sdId, 'Other Project', 'OTH');

    // Create parent and child in project A
    const parent = await createTask(page, projectA.id, 'Parent Task');
    const child = await createTask(page, projectA.id, 'Child Task');

    // Set parent
    await setTaskParent(page, child.id, parent.id);

    const childBefore = await getTask(page, child.id);
    expect(childBefore!.parentTaskId).toBe(parent.id);

    // Move child to project B
    await moveTaskToProject(page, child.id, projectB.id);

    // Parent should be cleared (parent is in different project now)
    const childAfter = await getTask(page, child.id);
    expect(childAfter!.projectId).toBe(projectB.id);
    expect(childAfter!.parentTaskId).toBeNull();
  });

  test('subtasks stay in original project when parent is moved', async ({ page }) => {
    const sdId = await getSdId(page);

    const projectA = await createProject(page, sdId, 'Subtask Project', 'SUB');
    const projectB = await createProject(page, sdId, 'Destination', 'DST');

    // Create parent and subtask in project A
    const parent = await createTask(page, projectA.id, 'Parent');
    const subtask = await createTask(page, projectA.id, 'Subtask');

    await setTaskParent(page, subtask.id, parent.id);

    // Move parent to project B
    await moveTaskToProject(page, parent.id, projectB.id);

    // Parent moved
    const parentAfter = await getTask(page, parent.id);
    expect(parentAfter!.projectId).toBe(projectB.id);

    // Subtask stays in project A with cleared parent
    const subtaskAfter = await getTask(page, subtask.id);
    expect(subtaskAfter!.projectId).toBe(projectA.id);
    expect(subtaskAfter!.parentTaskId).toBeNull();
  });

  test('maps type by name when target has matching type', async ({ page }) => {
    const sdId = await getSdId(page);

    const projectA = await createProject(page, sdId, 'Typed Source', 'TYS');
    const projectB = await createProject(page, sdId, 'Typed Target', 'TYT');

    // Add same type name to both projects
    const typeA = await addProjectType(page, projectA.id, { name: 'Bug', icon: 'bug' });
    await addProjectType(page, projectB.id, { name: 'Bug', icon: 'bug' });

    // Create task with type in project A
    const task = await createTask(page, projectA.id, 'Typed Task');
    await page.evaluate(
      async ({ taskId, typeId }) => {
        return (
          window as unknown as {
            electronAPI: {
              task: {
                update: (id: string, updates: { typeId: string }) => Promise<unknown>;
              };
            };
          }
        ).electronAPI.task.update(taskId, { typeId });
      },
      { taskId: task.id, typeId: typeA.id }
    );

    // Move to project B - type should auto-map
    await moveTaskToProject(page, task.id, projectB.id);

    const taskAfter = await getTask(page, task.id);
    expect(taskAfter!.projectId).toBe(projectB.id);
    expect(taskAfter!.typeName).toBe('Bug');
  });

  test('clears type when target has no matching type', async ({ page }) => {
    const sdId = await getSdId(page);

    const projectA = await createProject(page, sdId, 'Has Types', 'HAS');
    const projectB = await createProject(page, sdId, 'No Match Types', 'NOM');

    // Add a unique type to project A only
    const typeA = await addProjectType(page, projectA.id, { name: 'Epic', icon: 'star' });

    const task = await createTask(page, projectA.id, 'Epic Task');
    await page.evaluate(
      async ({ taskId, typeId }) => {
        return (
          window as unknown as {
            electronAPI: {
              task: {
                update: (id: string, updates: { typeId: string }) => Promise<unknown>;
              };
            };
          }
        ).electronAPI.task.update(taskId, { typeId });
      },
      { taskId: task.id, typeId: typeA.id }
    );

    // Move - type should be cleared (no matching name)
    await moveTaskToProject(page, task.id, projectB.id);

    const taskAfter = await getTask(page, task.id);
    expect(taskAfter!.projectId).toBe(projectB.id);
    expect(taskAfter!.typeId).toBeNull();
  });

  test('broadcast task:updated event includes new projectSlugPrefix', async ({ page }) => {
    const sdId = await getSdId(page);

    const projectA = await createProject(page, sdId, 'Broadcast Source', 'BSR');
    const projectB = await createProject(page, sdId, 'Broadcast Target', 'BTG');

    const task = await createTask(page, projectA.id, 'Broadcast Test Task');

    // Set up a listener for task:updated before moving
    const updatedTask = await page.evaluate(
      async ({ taskId, targetProjectId }) => {
        return new Promise<{
          id: string;
          projectId: string;
          projectSlugPrefix: string;
          stateName: string;
        }>((resolve) => {
          const api = (
            window as unknown as {
              electronAPI: {
                task: {
                  onUpdated: (
                    cb: (data: {
                      task: {
                        id: string;
                        projectId: string;
                        projectSlugPrefix: string;
                        stateName: string;
                      };
                    }) => void
                  ) => () => void;
                  moveToProject: (taskId: string, targetProjectId: string) => Promise<unknown>;
                };
              };
            }
          ).electronAPI;

          // Subscribe to updates
          const cleanup = api.task.onUpdated((data) => {
            if (data.task.id === taskId) {
              cleanup();
              resolve(data.task);
            }
          });

          // Trigger the move
          void api.task.moveToProject(taskId, targetProjectId);
        });
      },
      { taskId: task.id, targetProjectId: projectB.id }
    );

    // The broadcast data should have the NEW project slug prefix
    expect(updatedTask.projectId).toBe(projectB.id);
    expect(updatedTask.projectSlugPrefix).toBe('BTG');
  });
});
