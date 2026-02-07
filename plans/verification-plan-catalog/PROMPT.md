# Original Prompt

I want to update the feature command to ask about a verification plan. It should suggest reasonable strategies.

For this, we should have a catalog of testing strategies that we have already. Obviously unit tests are part of the fact we do TDD. But we already have some approaches, like running two electron instances, the sloppy sync mechanism, recently there's the ability in another branch (ios-deletion-discovery) to programatically manipulate the SD more directly. There should be a testing strategy "directory" to point at them and describe them. for each there should be pointers to existing code.

The overall goal is to minimize what the user needs to do to verify that the change actually does what the user wanted. Given also what you know, you might suggest other new techniques, including things like possibly formal verification, or other things. Be creative!

If we add new ones, they should be added to the directory.
