For all of the below, write an e2e test that fails that implementing things will cause the test to pass. These all apply to the iOS app, not the desktop

- The pin button doesn't (un)pin the note. The pin button should optimistically pin the note locally and update the state of the pin button that's above the editor. Add a context menu option to pin/unpin the note in the note list. Do not proceed until the user has confirmed it's working properly. Then commit.

- When creating a note, focus the editor and the first line should be a Heading 1. Do not proceed until the user has confirmed it working. Then commit.

- There's a blue border around the editor, that I'm not sure is good to retain.

- It would be good if we can improve the scribble abilities of the editor. Like being able to scribble below where the editor ends. And when doing certain scribble gestures, it's not doing it in the right place. It does it in the right place on the first line. On the second line it's off one character to the left. On the third line it's off two characters to the left, on fourth, three and so on. There's something in the document that the handling isn't accounting for

- Please check that the ui only reads from the DB. There are times when it seems like it's doing more work than should be necessary if we have database snapshots to load from. Better question: are we making database snapshots when initially starting with an SD?
