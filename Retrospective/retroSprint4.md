RETROSPECTIVE SPRINT 4 (Team 11)
=====================================

- [process measures](#process-measures)
- [quality measures](#quality-measures)
- [general assessment](#assessment)

## PROCESS MEASURES

### Macro statistics

- Number of stories committed vs done : 7 vs 7 (6 committed at planning + 1 added during the sprint)
  - Done: Identify overdue hikers (MH-24), Register party members (MH-23), Change a reservation (MH-13), Receive updates (MH-14), Access emergency details (MH-25), Cancel a reservation (MH-15), Join a waiting list (MH-16)
  - Not done: None
- Total points committed vs done : 37 committed / 37 done (24 at planning + 13 for MH-16, added during the sprint)
- Nr of hours planned vs spent (as a team) : 106h 00m estimated / 97h 13m spent

> **MH-14 "Receive updates".** During the sprint we found that the behaviour of this story had already been built, bit by bit, while working on earlier stories. No task had been created for it, so we could not know this at planning time. Its tasks became **verification** work: we reviewed the existing controller, route and UI against the story, and added the missing tests. The story meets the Definition of Done.
>
> **MH-16 "Join a waiting list".** Because MH-14 needed much less work than planned, we consulted the scrum master and added MH-16 to the sprint..

### Definitions of Done

- Unit tested
- Integration tested
- E2E tested
- Code reviewed (at least one teammate approval on the PR)
- SonarCloud quality gate passed
- Code pushed on GitHub and merged into `dev` -> `main` with CI passing (lint, type-check, Vitest, Playwright)

### Detailed statistics

| Story                                 | # Tasks | Points | Hours est. | Hours actual |
| ------------------------------------- | ------- | ------ | ---------- | ------------ |
| #0 Technical tasks                    | 15      | -      | 38h 45m    | 35h 11m      |
| 24 Identify overdue hikers (MH-24)    | 14      | 8      | 12h 30m    | 12h 56m      |
| 23 Register party members (MH-23)     | 12      | 3      | 10h 30m    | 12h 19m      |
| 13 Change a reservation (MH-13)       | 11      | 5      | 9h 30m     | 8h 55m       |
| 14 Receive updates (MH-14)            | 5       | 3      | 3h 30m     | 0h 50m       |
| 25 Access emergency details (MH-25)   | 11      | 3      | 9h 00m     | 6h 40m       |
| 15 Cancel a reservation (MH-15)       | 10      | 2      | 8h 30m     | 8h 19m       |
| 16 Join a waiting list (MH-16)        | 13      | 13     | 13h 45m    | 12h 03m      |
| **Total**                             | 91      | 37     | 106h 00m   | 97h 13m      |

> Note: In this table we have considered only the tasks that follow DoD.

- Hours per task per person (average, standard deviation)

|            | Mean   | StDev  |
| ---------- | ------ | ------ |
| Estimation | 1h 10m | 1h 27m |
| Actual     | 1h 04m | 1h 25m |

> Note: The mean and standard deviation are computed over a total of 91 tasks/subtasks, counting each task without subtasks individually and, for tasks with subtasks, counting only their subtasks.

- Total task estimation error ratio: **0.09**

- Absolute relative task estimation error: **0.35**

- Flow efficiency: **31.55%**

> Calculated from the YouTrack state history for 60 of the 91 tasks. Time in `In Progress` counted as active. Cycle time ran from the first entry into `In Progress` to the final `Done`.

- Velocity stability: **24.57%**

> Based on 24, 19, 27 and 37 story points completed in Sprints 1, 2, 3 and 4.
> The mean velocity was 26.75 points and the population standard deviation was 6.57 points. The coefficient of variation is above the 20% threshold.
> The jump comes from MH-16 (13 points), which was added during the sprint. 

## QUALITY MEASURES

> Estimated hours come from the tasks of each type. Spent hours come from the time logged per work type, because a task can log time under more than one type (for example, review time logged on a unit test task).

- Unit Testing:
  - Total hours estimated: 10h 15m
  - Total hours spent: 7h 43m
  - Nr of automated unit test cases: 412
  - Coverage: 57.37%

- Integration testing:
  - Total hours estimated: 6h 00m
  - Total hours spent: 5h 43m
  - Nr of automated integration test cases: 674
  - Coverage: 87.93%

- E2E testing:
  - Total hours estimated: 7h 30m
  - Total hours spent: 6h 16m

- Total test coverage: 93.38%

- Code review:
  - Total hours estimated: 14h 15m
  - Total hours spent: 15h 58m

- Technical Debt management:
  - Strategy adopted: SonarQube Cloud checks on every PR, and one planned task to fix selected findings. We also did a maintenance tasks: replacing `docs/api.md` with an OpenAPI 3.1 spec (`docs/api.json`).
  - Total hours estimated at sprint planning: 2h 00m
  - Total hours spent: 1h 45m

## ASSESSMENT

- What caused your errors in estimation (if any)?

  - MH-14 was planned as full implementation but was already built (3h 30m estimated, 50m spent).

- What lessons did you learn (both positive and negative) in this sprint?

  - Check new stories thoroughly against existing code before planning to avoid estimation errors.

- Which improvement goals set in the previous retrospective were you able to achieve?

  - We wanted to refine the project in order to be ready for the second release and we successfully refined API documented as an OpenAPI spec focused on tech debt resolution, and extended test coverage.

- Which ones you were not able to achieve? Why?

  - We wanted to spend more time estimating to make it more accurate. The total estimate was close, but the absolute error per task is similar to Sprint 3.

- Improvement goals for the next sprint and how to achieve them (technical tasks, team coordination, etc.)

  -  Focus on each new story to nake sure the code doesn't exist before planning
  
  - Use past actual times to plan

  - move every task to "In Progress" when starting it.

- One thing you are proud of as a Team!!

  - With spare capacity we found mid sprint, we consulted the scrum master in a timely manner and pulled in MH-16 and still finished every story.
