/**
 * E2E tests for moving tasks between projects
 *
 * Tests the moveToProject feature: state/type mapping, subtask handling, etc.
 */

import { test, expect, _electron as electron } from '@playwright/test';
import { ElectronApplication, Page } from 'playwright';
import { join, resolve } from 'path';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';

let electronApp: ElectronApplication;
let page: Page;
let testUserDataDir: string;

test.beforeEach(async () => {
  const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');
  testUserDataDir = mkdtempSync(join(tmpdir(), 'notecove-e2e-move-task-'));

  electronApp = await electron.launch({
    args: [mainPath, `--user-data-dir=${testUserDataDir}`],
    env: {
      ...process.env,
      NODE_ENV: 'test',
    },
    timeout: 60000,
  });

  page = await electronApp.firstWindow();
  await page.waitForSelector('.ProseMirror', { timeout: 15000 });
  await page.waitForTimeout(1000);
}, 60000);

test.afterEach(async () => {
  try {
    await Promise.race([
      electronApp.close(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Close timeout')), 5000)),
    ]);
  } catch (err) {
    console.error('[E2E] Error closing app:', err);
  }

  try {
    rmSync(testUserDataDir, { recursive: true, force: true });
  } catch (err) {
    console.error('[E2E] Failed to clean up:', err);
  }
});

// Helper: get default SD
async function getSdId(): Promise<string> {
  return page.evaluate(async () => {
    const sds = await (
      window as unknown as { electronAPI: { sd: { list: () => Promise<{ id: string }[]> } } }
    ).electronAPI.sd.list();
    return sds[0]!.id;
  });
}

// Helper: create project
async function createProject(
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
  return page.evaluate(async (id) => {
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
async function listTasks(
  projectId: string
): Promise<{ id: string; title: string }[]> {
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
  taskId: string,
  parentTaskId: string | null
): Promise<void> {
  await page.evaluate(
    async ({ taskId, parentTaskId }) => {
      return (
        window as unknown as {
          electronAPI: {
            task: {
              update: (
                id: string,
                updates: { parentTaskId: string | null }
              ) => Promise<unknown>;
            };
          };
        }
      ).electronAPI.task.update(taskId, { parentTaskId });
    },
    { taskId, parentTaskId }
  );
}

test.describe('Move Task to Project', () => {
  test('moves task to another project with state mapped by name', async () => {
    const sdId = await getSdId();

    // Create two projects
    const projectA = await createProject(sdId, 'Source Project', 'SRC');
    const projectB = await createProject(sdId, 'Target Project', 'TGT');

    // Both get default states (Triage, Doing, Done). Get their states.
    const statesA = await getProjectStates(projectA.id);
    const statesB = await getProjectStates(projectB.id);
    expect(statesA.length).toBeGreaterThanOrEqual(3);
    expect(statesB.length).toBeGreaterThanOrEqual(3);

    // Create task in project A
    const task = await createTask(projectA.id, 'Task to Move');
    const taskBefore = await getTask(task.id);
    expect(taskBefore).not.toBeNull();
    expect(taskBefore!.projectId).toBe(projectA.id);
    expect(taskBefore!.projectSlugPrefix).toBe('SRC');

    // Move task to project B (no overrides - should auto-map state by name)
    await moveTaskToProject(task.id, projectB.id);

    // Verify task is now in project B with updated slug prefix
    const taskAfter = await getTask(task.id);
    expect(taskAfter).not.toBeNull();
    expect(taskAfter!.projectId).toBe(projectB.id);
    expect(taskAfter!.projectSlugPrefix).toBe('TGT');

    // State should be mapped to the same-named state in project B
    const matchedState = statesB.find((s) => s.name === taskBefore!.stateName);
    expect(matchedState).toBeTruthy();
    expect(taskAfter!.stateId).toBe(matchedState!.id);

    // Verify task no longer listed in project A, now in project B
    const tasksInA = await listTasks(projectA.id);
    expect(tasksInA.find((t) => t.id === task.id)).toBeFalsy();

    const tasksInB = await listTasks(projectB.id);
    expect(tasksInB.find((t) => t.id === task.id)).toBeTruthy();
  });

  test('maps state to override when no matching state name', async () => {
    const sdId = await getSdId();

    const projectA = await createProject(sdId, 'Project Alpha', 'ALP');
    const projectB = await createProject(sdId, 'Project Beta', 'BET');

    // Add a custom state to project A that doesn't exist in B
    const customState = await addProjectState(projectA.id, {
      name: 'In Review',
      color: '#FF9800',
      isTerminal: false,
    });

    // Create task in project A and set it to the custom state
    const task = await createTask(projectA.id, 'Custom State Task');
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
    const statesB = await getProjectStates(projectB.id);
    const targetState = statesB.find((s) => !s.isTerminal)!;

    // Move with explicit state override
    await moveTaskToProject(task.id, projectB.id, { stateId: targetState.id });

    const taskAfter = await getTask(task.id);
    expect(taskAfter!.projectId).toBe(projectB.id);
    expect(taskAfter!.stateId).toBe(targetState.id);
  });

  test('clears parentTaskId when moving task with a parent', async () => {
    const sdId = await getSdId();

    const projectA = await createProject(sdId, 'Parent Project', 'PAR');
    const projectB = await createProject(sdId, 'Other Project', 'OTH');

    // Create parent and child in project A
    const parent = await createTask(projectA.id, 'Parent Task');
    const child = await createTask(projectA.id, 'Child Task');

    // Set parent
    await setTaskParent(child.id, parent.id);

    const childBefore = await getTask(child.id);
    expect(childBefore!.parentTaskId).toBe(parent.id);

    // Move child to project B
    await moveTaskToProject(child.id, projectB.id);

    // Parent should be cleared (parent is in different project now)
    const childAfter = await getTask(child.id);
    expect(childAfter!.projectId).toBe(projectB.id);
    expect(childAfter!.parentTaskId).toBeNull();
  });

  test('subtasks stay in original project when parent is moved', async () => {
    const sdId = await getSdId();

    const projectA = await createProject(sdId, 'Subtask Project', 'SUB');
    const projectB = await createProject(sdId, 'Destination', 'DST');

    // Create parent and subtask in project A
    const parent = await createTask(projectA.id, 'Parent');
    const subtask = await createTask(projectA.id, 'Subtask');

    await setTaskParent(subtask.id, parent.id);

    // Move parent to project B
    await moveTaskToProject(parent.id, projectB.id);

    // Parent moved
    const parentAfter = await getTask(parent.id);
    expect(parentAfter!.projectId).toBe(projectB.id);

    // Subtask stays in project A with cleared parent
    const subtaskAfter = await getTask(subtask.id);
    expect(subtaskAfter!.projectId).toBe(projectA.id);
    expect(subtaskAfter!.parentTaskId).toBeNull();
  });

  test('maps type by name when target has matching type', async () => {
    const sdId = await getSdId();

    const projectA = await createProject(sdId, 'Typed Source', 'TYS');
    const projectB = await createProject(sdId, 'Typed Target', 'TYT');

    // Add same type name to both projects
    const typeA = await addProjectType(projectA.id, { name: 'Bug', icon: 'bug' });
    await addProjectType(projectB.id, { name: 'Bug', icon: 'bug' });

    // Create task with type in project A
    const task = await createTask(projectA.id, 'Typed Task');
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
    await moveTaskToProject(task.id, projectB.id);

    const taskAfter = await getTask(task.id);
    expect(taskAfter!.projectId).toBe(projectB.id);
    expect(taskAfter!.typeName).toBe('Bug');
  });

  test('clears type when target has no matching type', async () => {
    const sdId = await getSdId();

    const projectA = await createProject(sdId, 'Has Types', 'HAS');
    const projectB = await createProject(sdId, 'No Match Types', 'NOM');

    // Add a unique type to project A only
    const typeA = await addProjectType(projectA.id, { name: 'Epic', icon: 'star' });

    const task = await createTask(projectA.id, 'Epic Task');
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
    await moveTaskToProject(task.id, projectB.id);

    const taskAfter = await getTask(task.id);
    expect(taskAfter!.projectId).toBe(projectB.id);
    expect(taskAfter!.typeId).toBeNull();
  });

  test('broadcast task:updated event includes new projectSlugPrefix', async () => {
    const sdId = await getSdId();

    const projectA = await createProject(sdId, 'Broadcast Source', 'BSR');
    const projectB = await createProject(sdId, 'Broadcast Target', 'BTG');

    const task = await createTask(projectA.id, 'Broadcast Test Task');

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
                  moveToProject: (
                    taskId: string,
                    targetProjectId: string
                  ) => Promise<unknown>;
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
