I want you to write some e2e tests, and then make them pass regarding note lists:

1. have some tasks and notes in a folder, rename the folder. Verify that in note lists that they folder that is shown in the note and task chips show the new folder name -- in smart and regular folder lists
2. have some notes and tasks in a folder, and have the tasks and notes intermixed in that list, as opposed to the way it shows today where there are notes, and then tasks.
3. In smart folders, it should show the tasks and notes in the same way as they show in regular folders. Similarly, in smart folders, the same controls ([all, notes, tasks] buttons, sort and modified, as well as search), should be present for smart folders, and work similarly (e.g. cmd-shift-f activates the search input box. These controls should be tested to ensure they do what they do in normal folders.
