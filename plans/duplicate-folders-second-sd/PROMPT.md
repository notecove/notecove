when adding a second SD that's new, it creates the work and personal folders with their subfolders. For now _that's_ not the problem. The problem is, if you look at the folder tree after this, you'll see duplicates in the original SD.

Write an e2e test for this, starting with a fresh default and then add a second new one to reproduce it. These folders should be distinct from one another and is indicative that perhaps the query to populate the folder list isn't divvying up by sdid if I had to guess, but look and see, don't just take my word for this.

After having written the e2e, fix the underlying code so it passes the test.
