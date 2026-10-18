---
title: 'Agent Workflows'
description: 'Practical patterns for working with AI agents through NoteCove: plans, comments, task tracking, and more.'
order: 12
---

Once you have an AI agent connected to NoteCove (see [Connect any AI agent](/docs/tutorials/agent-setup)), here are practical workflows for getting the most out of the integration.

## Have the agent comment on your plans

Write a plan in a NoteCove note, then ask the agent to review it:

> "Read my note titled 'Q2 Roadmap' and add comments on anything that seems risky or underspecified."

The agent uses `notecove note show` to read the note and `notecove note comments add` to leave feedback. You see the comments as threaded annotations on the highlighted text — reply inline to continue the discussion.

## Ask the agent questions in a document

Create a note with questions and ask the agent to answer them:

> "I've written questions in the note 'Architecture Questions'. Read them and reply to each comment thread with your analysis."

The agent reads comment threads with `notecove note comments list`, then replies to each with `notecove note comments reply`. This keeps the Q&A attached to the relevant text.

## Have the agent mark up your writing

Ask the agent to review a draft:

> "Read 'Blog Draft' and add comments suggesting improvements to clarity and structure."

The agent can reference specific passages and leave targeted feedback, similar to a human reviewer in Google Docs.

## Track development progress with tasks

Set up a project for your work, then let the agent manage tasks:

> "Create a task 'Implement auth middleware' in the BACK project with priority P1."

> "What tasks are ready to work on in BACK?" (uses `notecove task ready`)

> "Mark BACK-42 as Done."

The agent can also create subtasks, add blockers, and update priorities as work progresses.

## Tell the agent to pick up a ticket

If you use NoteCove tasks as your ticket system, point the agent at a task:

> "Pick up PROJ-15 and start working on it. Read the task description for context."

The agent reads the task with `notecove task show PROJ-15 --json`, changes its state to In Progress, and uses the description as its work brief.

## Daily standup notes

Ask the agent to summarize what changed:

> "List all tasks that moved to Done in the NOTE project this week and create a note summarizing the progress."

The agent queries tasks, compiles a summary, and creates a new note with `notecove note create`.

## Weekly planning

Have the agent help you plan the week:

> "List all tasks in Backlog for PROJ, prioritize them, and move the top 5 to To Do. Create a note with the sprint plan."

## Tips for effective agent workflows

- **Scope access appropriately**: grant the agent access to specific projects and folders rather than everything
- **Use comments for conversation**: comments keep discussion attached to context, making it easy to review later. Agents can use markdown in comments (lists, links, code) and it renders as rich text
- **Create dedicated folders**: use a folder like "Agent Notes" to keep agent-generated content organized
- **Check the agent's work**: review comments and task changes in NoteCove's UI — the agent's actions appear the same as any other user's
