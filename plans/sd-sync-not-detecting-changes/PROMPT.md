# Original Prompt

I've got two profiles c7E4npjzRWiqvjSQPSo4_A and oZqkv1nKTkWAa8ZueMJydA which share a common SD /Users/drew/ncxxx that they can write to. They both do, but they're not seeing each other's notes. There is the common welcome note that they both can see, but the edits in one profile are not seen by the other.

I've looked at the SD via the storage inspector (via Tools>Advanced>Storage Inspector) and I see both activity logs, the three notes (one created on one profile, one on the other , and the welcome note).

I looked at the note info (via Tools>Advanced>Note Info) for the welcome note on both, and on the one profile where I edited it, it has a vector clock that shows both profiles sequence #'s for it, but on the other where those edits haven't been seen, it doesn't have the vector clock entry for the other profile.

This makes me fairly confident that whatever is supposed to be watching the SD for updates isn't working properly. Also, there have been changes in that code in the last couple of days. I expect that some of the e2e tests that have been failing are likely due to this. some candidate tests that might be showing it would be the failing tests that were logged in ~/devel/notecove-3/testout.log-1
