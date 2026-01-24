# Original Prompt

I want to write an architecture description doc for future-us with respect to how we do client ids and doc ids with respect to yjs as it has its own notions of these separate from our profiles/instances/noteid/taskids. And with respect to how in the case of the desktop app how the renderer and main processes handle these and how they're currently managed. Mainly because I need to understand it as there have been some issues with managing it properly and inadvertently duplicating edits or whole doc entries in the crdtlogs. Also I'm not 100% sure we're doing this correctly even now. From the user perspective it's at worst noticeable as last modified timestamps on notes changing when they're loaded and confusion between renderer and main about this sort of thing.

So ideally, we get to: what this should look like, and what fixes we need to make in order for timestamps not to be updated spuriously on note load.

You'll probably need to look at the yjs and tiptap docs on the subject.
