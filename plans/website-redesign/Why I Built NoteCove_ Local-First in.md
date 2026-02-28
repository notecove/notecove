---
created: 1772212977607
folder: /notecove/Business/Marketing _ Publicity
modified: 1772220555494
pinned: false
---

# Why I Built NoteCove: Local-First in 2026

I spent years working on collaborative editing infrastructure. First at Google on Docs, Spreadsheets & Apps Script for Google Docs, then at Dropbox where I moved Paper's backend across continents. I know exactly what it takes to run real-time collaborative editing at scale: servers, replication, monitoring, operational complexity, and substantial ongoing cost.

I also know who owns your data in that model: not you.

With modern concerns about privacy and AI training on user data, I wanted something different. I wanted control over where my notes live. And I definitely didn't want to run another server.

## The Immediate Problem

The origin story was simple: I wanted to use Apple Notes at work. Clean interface, works great on Mac and iPhone, does what I need. But at work, we can't use iCloud. No iCloud means no sync between my work laptop and personal devices. My notes were stuck.

I looked at alternatives. Every option had problems.

**Evernote?** Will the company even exist tomorrow? They've been struggling for years.

**Notion?** Great product, but your data lives on their servers. When I last checked, they were still doing paragraph-level sync, not true real-time like Paper had. And what are they doing with your data? Training their AI on it?

**Obsidian?** Closer to what I wanted with local-first principles, but it never fit me. Markdown is nice for some things, but I wanted rich editing without having to think in markdown. I wanted to just write.

**Google Docs?** I worked there. I know how much infrastructure is behind those documents. And again: their servers, their AI training, their terms.

The pattern was clear: either there's no sync, or you sign up for a service and hope they stay in business, respect your privacy, and don't do things with your data you'd rather they didn't.

## Why Local-First Makes Sense Now

Could I have built NoteCove back in 2015-2016 when I was at Dropbox? Probably not in any reasonable timeframe. Three things have changed:

- AI-assisted coding is real**.** I built NoteCove primarily using Claude Code. What would have taken months of grinding through boilerplate now takes weeks. This was partly an experiment to understand agentic coding at scale - where it works, where it doesn't, what the gaps are.
- CRDT libraries matured. Back in 2018, CRDT existed (it was invented in 2011), but widely available CRDT implementations barely existed. Now we have well performing CRDT libraries like Yjs, Automerge, and rich text editors like Tiptap built on top of them. The primitives are there.
- Cloud storage APIs are ubiquitous. iCloud, Google Drive, Dropbox, OneDrive - everyone has these. The APIs are stable and well-documented. Why run my own storage infrastructure when users already have storage they trust?

Also, honestly, when I was at Dropbox I had Dropbox Paper. I didn't need to build a note-taking tool - I had one. But now, looking at the landscape in 2026, I see a gap.

## What NoteCove Is

NoteCove gives you notes and tasks where you control where your data lives, while still getting reliable sync across devices. Think of it as a personal Atlassian Confluence and Jira if you like; but one you'd _want_ to use.

Your data can live in iCloud, Google Drive, OneDrive, Dropbox, or if you don't need sync, on your own drive. Not on my servers. Not in some startup's database that might disappear tomorrow. But rather in storage you already have and already pay for. Since it just stores files on disk, really any sync mechanism can work like rclone or unison, for desktop anyway. Mobile is always a bit different.

Sync happens through CRDTs - the same conflict-free replication technology that powers modern collaborative editing. Your devices sync through your cloud storage. Offline-first, works without internet, no servers required.

The editor is inspired by Dropbox Paper - rich formatting, clean interface, with embeds, comments, emojis, and all the stuff you need. Just write. I wanted the experience of Apple Notes with the reliability and control of local-first architecture.

## Who It's For?

I built NoteCove for myself first. I needed something that worked the way I wanted to work. I think it can work for quite a number of people, but I had some specific groups in mind:

- Writers: My daughter is a novelist with an MFA. Writers have specific needs: scratch pads for timelines, character studies, research notes alongside their manuscript. Tools like Scrivener feel dated. Tools like Dabble charge monthly rent. Google Docs doesn't give you the structure you need. In talking with my daughter, what she needed mostly overlapped with what I'd already planned. The things she specifically wanted - like choosing her own body font size, something Dabble wouldn't let her do - were easy additions.
- Small workgroups: While I originally wrote it for me, I realized that it would work for small work groups to share notes, tasks, and so forth with ease. If you're using something like iCloud or Google Drive while connected to the network, sync happens in a few seconds.
- Creatives and Academics: another angle I'm thinking about: proving human authorship. In the age of AI, writers and academics and other creatives might need to show they actually wrote something over time, not just dumped it from ChatGPT. NoteCove tracks document history naturally as part of its CRDT sync. The data is there to prove "I typed this over three weeks" if you need it. That feature isn't built yet, but the foundation and the data already needed to power it is. Not only that, I _think_ I can even provide the ability for someone to prove that _they themselves_ even typed it.
- People who want to pair with AI Agents: NoteCove has a CLI specifically so humans and AI agents can collaborate naturally. Your AI assistant can create and update tasks and notes alongside you, all stored in your own cloud storage. In particular: I've used NoteCove to help build NoteCove.

## Why Spend Nights, Weekends, and _Vacation_ on This?

I'm a Staff IC at Datadog. I could spend my free time doing other things. I collect fountain pens. I could learn Gregg shorthand better. I could play more video games. But I get to use NoteCove myself every day. In building NoteCove I'm learning how agentic coding works at a real project scale. Most any process works when things are small, and don't at all once things get big. I wanted to work out what the processes would look like when dealing with something large (ok 238k isn't _huge_, but it's substantial, and larger than most context windows), that had some complexities where it was important that things got done correctly.

And I'm building something that fits exactly what I need from a system like this - which means I'm not the only one who needs it. Also, frankly, it helps me build my brand. After years in infrastructure roles, I wanted to build something people could see and use. Something with my name on it.

## Where It's Going

NoteCove is approaching public beta this month. Right now there is only a free tier and it uses your own cloud storage and costs me almost nothing to support. When you need real-time collaboration features or integrations with tools like Google Workspace or Jira, that's when a) I'd have to build it, and b) for you to pay - because that's when I'm actually running infrastructure for you. But that day isn't today, and may never actually be needed. Once I have some users other than me, I'll find out.

The writer features are coming: progress tracking, timeline visualization, ways to prove your authorship. The task management is there but still being refined. The AI agent collaboration is functional but early.

If you're interested in trying NoteCove, sign up at [https://notecove.ai](https://notecove.ai){.link} for beta access. I'd especially love to hear from writers, knowledge workers frustrated with existing tools, and people who care about data ownership.

I spent a half a decade in centralized collaboration infrastructure. Now I want to see what's possible when we build local-first instead.
