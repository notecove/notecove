---
title: 'Reverse Centaur Mode: Running a Fleet of Claude Code Agents Through NoteCove'
description: 'Chess centaurs let a human direct a computer. I run the opposite: a fleet of Claude Code agents directing me, relaying everything that needs my judgment through NoteCove tickets instead of a pile of chat windows.'
date: '2026-10-19'
author: 'Riley Csillag'
image: '/images/blog/reverse-centaur-mode-cover.png'
---

In chess, a "centaur" is a human-plus-computer pairing where the human makes the final calls and the engine does the grunt work of calculating lines. I've been running the inverse of that for a few months now: a fleet of Claude Code agents doing the grunt work of actual feature development, and me doing the grunt work they can't — approving plans, running production deployments, answering the occasional judgment call. The computer directs; I follow orders. Reverse centaur mode.

It didn't start that way. It started with one Claude Code session in one terminal tab, which is a fine way to work right up until it isn't.

## The problem with one terminal tab

This didn't start on NoteCove, and it didn't start with a plan. It started at something like a dozen parallel worktrees, running feature workflows against a much bigger codebase I work in during the day — a scale where, for a while, things were genuinely fine. Each worktree stayed in its own lane, and "keeping tabs" was just a matter of glancing at whichever terminal tab seemed to be asking for something.

Then one day four of those worktrees converged on the same part of the codebase at once. My first fix was to have the agents talk directly to each other — reasonable for one collision, unworkable once crossovers started happening more than occasionally. That was the moment the actual problem became obvious: it wasn't any one conflict, it was that nothing was tracking the whole fleet. I needed a manager.

## A manager, and a queue of tickets

My first attempt at a manager was two notes: one tracking which worktree had which ticket, a second tracking everything that needed me. It didn't work — a note is a blob of text, and two agents editing the same blob is just a smaller version of the problem I was trying to solve.

Around then someone showed me something they called "Puppeteer" — not the browser-automation tool of the same name; I've never managed to find whatever they actually meant again — built around the idea of a feed. That was the "duh" moment: I didn't need better notes, I needed a stream of discrete items. So I pointed the manager at a plain ticket stream instead.

That lasted about five minutes. A raw stream is fine until you actually have forty-plus open PRs, plus a pile of applies, decisions, and messages to other people mixed in — at that volume an undifferentiated feed is just a new kind of overwhelming. So I had the manager add a type to every ticket (apply, merge, decide, message, review) and built a NoteCove board arranged by type, so I could see what kind of attention something wanted before I opened it.

The next gap was reacting to what I did. NoteCove already had an event stream — I'd added it speculatively, months earlier, for a plugin interface that still doesn't exist — so I had the manager listen to it for ticket state changes. Mark something Done, and the manager goes and tells the right worktree's agent to do the next thing.

Then came the back-and-forth problem. I'd be following a runbook the manager had written, the actual result wouldn't match what it predicted, and I'd want to just reply on the ticket and have it respond — not re-explain everything in a chat window I'd long since lost track of. Watching for comments directly turned out to be the wrong trigger: I'd drop a comment and then, ten seconds later, realize I'd left something out or gotten it wrong. So instead I added a dedicated "Waiting for response" state the manager watches for, and it answers in the comments once I actually land there.

This is also where the manager pays for itself twice over: because every ticket points back at the plan it belongs to, the context is already there when I reply. I'm not just relaying an answer — I'm answering against the ticket's own history. And more than once, that context has let the manager catch something I wouldn't have: an ordering problem around merges or production applies, or one agent discovering a bug while investigating that actually belongs to a completely different agent's work, not its own.

That's what the manager settled into: one more Claude agent in the mix, running continuously rather than as an experiment. It doesn't write code. Its only job is to watch the other agents' worktrees and turn everything that needs me into a ticket in a NoteCove project I think of as "To Me" — TM for short. Every `/feature-nc` session that used to interrupt me directly now writes to TM instead: a question that's blocking it, a plan ready for review, a PR that needs a second pair of eyes. The manager also watches TM for _my_ answers, dispatches backlog tickets into whichever worktree just freed up, and keeps a running tally of what's ready to merge.

It helps that there's already a ticket hierarchy inside a single `/feature-nc` session, and TM sits a level above it rather than replacing it. I file a NOTE ticket to tell an agent what to build — that's me driving Claude. The agent then creates its own CLAU tickets underneath it to track its own plan, phases and steps included — that's Claude managing Claude, entirely self-contained within that one session's folder. TM is neither of those: it's the fleet-wide layer, where the manager tells me about anything, from any session, that needs my attention — the reverse direction, zoomed out to "everything running right now," not just one ticket's plan.

The result is that even my ordinary `/feature-nc` interactions — the questions phase, plan approval, "continue" — now happen over tickets, not over a chat window I have to keep open and watch. I read through TM the way I'd read through any other backlog: when I have time, in priority order, not whenever an agent happens to need me.

That matters more than it sounds like it should, because a meaningful chunk of what agents hand back to me isn't code review — it's things only I can actually do. I run a lot of production deployments by hand; if an agent could do them itself I'd have it do that instead, but it can't, so the ticket comes with a runbook attached that I copy-paste from. The manager doesn't just flag that something needs me — it hands me the exact commands.

Reviews get the same treatment but with sharper triage: the manager scores pull requests by what's actually blocking merge (CI status, who's reviewed, what's stale) rather than by whoever shouted loudest, and the oldest "ready to merge, just needs a look" PR surfaces to the top of what I see first.

TM runs on a small, fixed set of task states and ticket types — the states track where a thing actually is (waiting on me, blocked, on hold) rather than where I wish it were, and the types (an apply, a merge, a decision, a plain message, a review ping) tell me at a glance what kind of attention a ticket wants before I even open it. For the rare case where a ticket isn't enough and I need to actually talk to one of the agents — not relay through a ticket, just ask it something directly — I keep a tmux session per worktree, so dropping into one is a pane switch away.

## What NoteCove already gave me for free

None of this needed new machinery, because the pieces were already there. Notes and tasks can link to each other (`[[T:id|...]]`, `[[F:id|...]]`), so a ticket can point straight at the worktree folder behind it. The event stream the manager watches for state changes is the same one mentioned above. And `notecove serve --ssh` lets a CLI on a remote box treat my Mac's desktop app as its backend over a reverse-forwarded socket — which is how agents running on machines other than my laptop get to use NoteCove at all, today, already.

My own `/feature-nc` skill — the one that drives the actual feature work, phase by phase, question by question — didn't need to be rewritten for any of this either. It just needed a place to send the things it used to ask me directly.

## What this workflow drove back into NoteCove

Running this many agents against NoteCove all day is its own kind of dogfooding, and it's fed back into the product in ways that weren't abstractly "AI features" so much as "the CLI finally doing what an agent actually needs." In [1.2.0](/changelog), `note show` started returning the content an agent actually wants instead of forcing a second call, `note list --json` stopped shipping empty `contentText` and bloated heading data, and `task show <ID>` stopped demanding `--project` when you already had an ID from search output. [1.3.0](/changelog) added rich-text comments (so a ticket can carry formatting, not just flat text) and the ability to configure project boards — including custom hashtag filter columns — straight from the CLI. The event system the manager leans on to watch TM is older than either release, but it's exactly the kind of thing that stays a curiosity until you're running enough agents to actually need it. None of this shipped _because_ I was writing a blog post about agent orchestration; it shipped because an agent kept running into the rough edge first.

## What's coming because of it

Two things this workflow wants that don't exist yet, but are far enough along to talk about.

The first is **headless mode**. Right now, `notecove serve --ssh` works well connected, but a remote agent has no local storage and simply stops when the SSH link drops. The architecture for fixing that — letting a remote machine keep operating disconnected and catching up when it reconnects — is designed, not shipped. Getting `notecove note open` to behave sanely when there's no desktop app in the loop is going to be the interesting part.

The second is **syncing a storage directory over SSH** directly, instead of routing everything through my Mac's live desktop process. Both of these exist today because this fleet-of-agents way of working made the gaps obvious before most people would ever hit them.

## Am I reinventing Gas Town?

Steve Yegge has been writing about [Gas Town and Gas City](https://yegge.ai/gastown) — an orchestration layer for fleets of coding agents built around a version-controlled ledger ("Beads") and named roles: a Polecat does the actual work, a Witness patrols and monitors, a Refinery processes the merge queue, a Mayor coordinates across rigs. The explicit end state is a ["Dark Factory"](https://yegge.ai/listings/welcome-to-gas-city) — agents merging, releasing, and running production with the human mostly out of the loop.

There's real overlap: both setups exist to let one person run more agents than they could personally supervise, and both use a durable, inspectable record as the coordination substrate instead of ad hoc chat — Beads for Gas Town, a TM project full of NoteCove tickets for me. But the shape is different. Yegge describes Gas Town as an early example of a "Dark Factory," a system where agents work together autonomously in the background. What I've built does the opposite on purpose: the manager's entire job is to _find_ the things that need me — a production deploy, a merge decision, a review — and put them in front of me faster, not to route around me. I don't want a dark factory. I want a backlog I can actually keep up with.

## The sanitized skill

The manager is itself a Claude Code skill — `wt-manager` — and I've written up a generic version of it, stripped of anything specific to where I work, alongside the background scripts it runs (a TM event watcher, a PR-review scanner, a "ready to merge" section writer) and a bootstrap script that sets up the TM project and its states for you. It lives in the same public repo as the `/daily` and `/feature-nc` skills it was built to support — [github.com/notecove/notecove](https://github.com/notecove/notecove) — alongside its own installation skill.

If you're already running more than one Claude Code agent at a time, you've probably felt the exact problem this solves. Turn the tickets into the interface, and you stop being the bottleneck for noticing — you just become the bottleneck for deciding, which is the only part that was ever actually yours to do.

There's a certain ouroboros to the whole thing, if you squint. I built NoteCove. Now a fleet of Claude agents builds NoteCove, tracking their own work in NoteCove tickets as they go. And the loop closes through TM: Claude tells me what to do, in the very ticket system I built so that I could tell Claude what to do. The snake isn't eating its tail to disappear — it's eating its tail to keep going.
