There are a number of CLI tweaks I want to see:

1. when showing note slugs in the CLI human output, it should use the version with the colon
   for example, for a task with id h9xhd6nvwgzn5bx47sbhfhf118, it should render as `PROJ-h9x:hd6nvwgzn5bx47sbhfhf118` (assuming PROJ is the the project slug)
2. if a project window is open, when running `notecove init`, the auth window doesn't pop up. if I close the project window, leaving just a regular window, it work. I saw this in the log
   [59433:0220/155700.371480:ERROR:CONSOLE:1] "Request Autofill.enable failed. {"code":-32601,"message":"'Autofill.enable' wasn't found"}", source: devtools://devtools/bundled/core/protocol_client/protocol_client.js (1)
   [59433:0220/155700.371549:ERROR:CONSOLE:1] "Request Autofill.setAddresses failed. {"code":-32601,"message":"'Autofill.setAddresses' wasn't found"}", source: devtools://devtools/bundled/core/protocol_client/protocol_client.js (1)
   But I don't know that it's relevant

3. when doing `notecove task list --state=STATE` for states like `Won't Do` or `Next Up` I can't just provide that as the state which I'd like to be able to (maybe mangled, but that's ok). For example, currently:

```
$ notecove task list --state "Won\'t\ do"
No tasks found.
```

but

```
$ notecove task list --state "kpc7j6s414s45p4e3v0sc9sq96"

Tasks (2):

● NOTE-h9x        ■■■□□ Fix claude code hooks
● NOTE-wyv        ■■■□□ Importing markdown should import into current folder
```

And the only way right now to discover the state id is by knowing of a task which has that state id.

4. for `notecove project show` in the configuration section, it should list the states and the types with their ids (in the --json form also), not just the counts
