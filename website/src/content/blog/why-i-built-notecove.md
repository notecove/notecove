---
title: 'Why I Built NoteCove: Local-First in 2026'
description: "From Google Docs to Dropbox Paper to building my own local-first notes app. Why I spent nights and weekends building something that doesn't need a server."
date: '2026-02-27'
author: 'Drew Csillag'
---

In my career, I have spent years working on collaborative editing infrastructure. First at Google on Docs, Spreadsheets & Apps Script, then at Dropbox working on Dropbox Paper. I know exactly what it takes to run real-time collaborative editing at scale: servers, replication, monitoring, operational complexity, and substantial ongoing cost.

I wanted a tool that I'd be able to use at whatever company I worked at. This means data storage and sharing would be on their terms. If I spun up a service, it'd be subject to all sorts of compliance concerns. But if I use storage they've already approved, well then that's a much simpler situation. And especially in 2026, any company I work at will have _some_ form of cloud storage; be it Google Drive, iCloud Drive, Dropbox, and so on.

And also, with modern concerns about privacy and AI training on user data, I wanted something different. I wanted control over where my notes live. But I definitely didn't want to run another server.

## The Immediate Problem

In my case, the origin story was simple: I wanted to use Apple Notes at work. Clean interface, works great on Mac and iPhone, did most of what I need. But at work, we can't use iCloud. No iCloud means no sync between my work laptop and work phone, no less having the things I want accessible in both work and personal devices. My notes were stuck.

I looked at alternatives. Every option had problems.

**Evernote?** Will the company even exist tomorrow? They've been struggling for years.

**Notion?** Great product, but your data lives on their servers. When I last checked, they were still doing paragraph-level sync, not true real-time like Paper had. And what are they doing with your data? Training their AI on it?

**Obsidian?** Closer to what I wanted with local-first principles, but it never fit me. Markdown is nice for some things, but I wanted rich editing without having to think in markdown. I wanted to just write.

**Google Keep?** Google Keep is awful. And Google Docs don't give me everything I want.

The pattern was clear: either there's no sync, or you sign up for a service and hope they stay in business, respect your privacy, and don't do things with your data you'd rather they didn't, if they even provided what I wanted at all.

## Why Local-First Makes Sense Now in 2026 of all places

Could I have built NoteCove back in 2015-2016 when I was at Dropbox? Probably not in any reasonable timeframe. Three things have changed:

- **AI-assisted coding is real.** I built NoteCove primarily using Claude Code. What would have taken months of grinding through boilerplate now takes weeks. This was partly an experiment to understand agentic coding at scale — where it works, where it doesn't, what the gaps are.
- **CRDT libraries matured.** Back in 2018, CRDT existed (it was invented in 2011), but widely available CRDT implementations barely existed. Now we have well performing CRDT libraries like Yjs, Automerge, and rich text editors like Tiptap built on top of them. The primitives are there. The alternative would have been to write my own Operational Transform code which while I could, was way more effort than I wanted to put in.
- **Cloud storage APIs are ubiquitous.** iCloud, Google Drive, Dropbox, OneDrive — everyone has these. The APIs are stable and well-documented. Why run my own storage infrastructure when users already have storage they trust?

Also, honestly, when I was at Dropbox I had Dropbox Paper. I didn't need to build a note-taking tool — I had one. It didn't have everything, but had a lot. But now, looking at the landscape in 2026, I see a gap.

## What NoteCove Is

NoteCove gives you notes and tasks where you control where your data lives, while still getting reliable sync across devices. Think of it as a personal Atlassian Confluence and Jira if you like; but one you'd _want_ to use.

Your data can live in iCloud, Google Drive, OneDrive, Dropbox, or if you don't need sync, on your own drive. Not on my servers. Not in some startup's database that might disappear tomorrow. But rather in storage you already have and already pay for. Since it just stores files on disk, really any sync mechanism can work: like rclone or unison sync, for desktop anyway. Mobile is always a bit different.

Sync happens through CRDTs — the same conflict-free replication technology that powers modern collaborative editing. Your devices sync through your cloud storage. Offline-first, works without internet, no servers required.

The editor is inspired by Dropbox Paper — rich formatting, clean interface, with embeds, comments, emojis, and all the stuff you need. Just write. I wanted the experience of Apple Notes with the reliability and control of local-first architecture.

## Who It's For

I built NoteCove for myself first. I needed something that worked the way I wanted to work. I think it can work for quite a number of people, but I had some specific groups in mind:

- **Writers:** My daughter is a novelist with an MFA. Writers have specific needs: scratch pads for timelines, character studies, research notes alongside their manuscript. Tools like Scrivener feel dated. Tools like Dabble charge monthly rent. Google Docs doesn't give you the structure you need. In talking with my daughter, what she needed mostly overlapped with what I'd already planned. And there are things that Dabble may never add that for me shoulnd't be a heavy lift to implement, but also won't clutter the UI.
- **Small workgroups:** While I originally wrote it for me, I realized that it would work for small work groups to share notes, tasks, and so forth with ease. If you're using something like iCloud or Google Drive while connected to the network, sync happens in a few seconds.
- **Creatives and Academics:** Another angle I'm thinking about: proving human authorship. In the age of AI, writers and academics and other creatives might need to show they actually wrote something over time, not just dumped it from ChatGPT. NoteCove tracks document history naturally as part of its CRDT sync. The data is there to prove "I typed this over three weeks" if you need it. That feature isn't built yet, but the foundation and the data already needed to power it is.
- **People who want to pair with AI Agents:** NoteCove has a CLI specifically so humans and AI agents can collaborate naturally.
  Your AI assistant can create and update tasks and notes alongside you, all stored in your own cloud storage.
  In particular: I've used NoteCove to help build NoteCove.
  But I want to enable people to use agents with NoteCove, but not feel forced to.
  And when NoteCove grows better AI interactions, you'll get to use your model and agent that you already know and pay for (or if you're using ollama or lmstudio, etc. you don't pay for).
- **People who need a solid organziation tool:** Like I said before, it started because that's what I needed, and what I had didn't cut it.

## Why Spend Nights, Weekends, and _Vacation_ on This?

I'm a Staff IC at Datadog, I could spend my free time doing other things.
The thing is: I get to use NoteCove myself every day, and can adapt NoteCove to needs I have.
I'm certain that the things I need are things you do too.
It's also been fun and very useful learning how agentic coding works at a real project scale on something that's not just a toy:
Most any process works when things are small, and don't at all once things get big. This helps me to teach others as well.

## Where It's Going

NoteCove is approaching public beta this month. Right now there is only a free tier and it uses your own cloud storage and costs me almost nothing to support. When you need real-time collaboration features or integrations with tools like Google Workspace or Jira, that's when a) I'd have to build it, and b) for you to pay — because that's when I'm actually running infrastructure for you. But that day isn't today, and may never actually be needed. Once I have some users other than me, I'll find out.

The writer features are coming: progress tracking, timeline visualization, ways to prove your authorship. The task management is there but still being refined. The AI agent collaboration is functional but early. There is an iOS app, but nothing for Android yet. I've got binaries for Mac and Linux, but not Windows (I don't have access to a windows box right now).

If you're interested in trying NoteCove, sign up at [https://notecove.io](https://notecove.io) for beta access. I'd especially love to hear from writers, knowledge workers frustrated with existing tools, and people who care about data ownership.

I spent a half a decade in centralized collaboration infrastructure. Now I want to see what's possible when we build local-first instead.
