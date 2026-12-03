RETROSPECTIVE SPRINT 3 (Team 11)
=====================================

- [process measures](#process-measures)
- [quality measures](#quality-measures)
- [general assessment](#assessment)

## PROCESS MEASURES

### Macro statistics

- Number of stories committed vs done : 6 vs 6
  - Done: Define menus (MH-10), View meal details (MH-11), Monitor occupancy (MH-12), Register a hike (MH-20), View active hikes (MH-21), Confirm safe arrival (MH-22)
  - Not done: None
- Total points committed vs done : 27 commited / 27 done
- Nr of hours planned vs spent (as a team) : 89h 30m estimated / 89h 55m spent

**Sprint 3 burndown chart**

![Sprint 3 burndown chart showing remaining tasks and the ideal burndown line](images/Burndown-sprint-3.png)
> At the time of writing, all six committed stories were Done. The only open tasks were demo preparation and this retrospective.

**Sprint 3 cumulative flow diagram**

![Sprint 3 tasks by status over time](images/Burndown-cumulative-sprint-3.png)
> At the time of writing, all six committed stories were Done. The only open tasks were demo preparation and this retrospective.

### Definitions of Done

- Unit tested
- Integration tested
- E2E tested
- Code reviewed (at least one teammate approval on the PR)
- Code pushed on GitHub and merged through `dev` -> `main` with CI passing (lint, type-check, Vitest, Playwright)

### Detailed statistics

| Story                           | # Tasks | Points | Hours est. | Hours actual |
| ------------------------------- | ------- | ------ | ---------- | ------------ |
| #0 Technical tasks              | 13      | -      | 33h 00m    | 37h 28m      |
| 10 Define menus (MH-10)         | 6       | 5      | 9h 30m     | 10h 02m      |
| 11 View meal details (MH-11)    | 5       | 3      | 6h 00m     | 6h 08m       |
| 12 Monitor occupancy (MH-12)    | 6       | 5      | 9h 30m     | 7h 25m       |
| 20 Register a hike (MH-20)      | 7       | 8      | 15h 30m    | 14h 32m      |
| 21 View active hikes (MH-21)    | 6       | 3      | 7h 30m     | 7h 01m       |
| 22 Confirm safe arrival (MH-22) | 6       | 3      | 8h 30m     | 7h 19m       |
| **Total**                       | 49      | 27     | 89h 30m    | 89h 55m      |

> Note: In this table we have considered only the tasks that follow DoD.

- Hours per task per person (average, standard deviation)

|            | Mean   | StDev  |
| ---------- | ------ | ------ |
| Estimation | 1h 50m | 1h 53m |
| Actual     | 1h 50m | 2h 05m |

> Note: The mean and standard deviation are computed over a total of 49 tasks/subtasks, counting each task without subtasks individually and, for tasks with subtasks, counting only their subtasks.


- Total task estimation error ratio: sum of total hours spent / sum of total hours estimation - 1

$$0.0047$$

- Absolute relative task estimation error:

$$0.32$$

- Flow efficiency: **21.12%**

> Calculated from YouTrack state history for 47 of the 49 tasks. Time in
> `In Progress` counted as active. Cycle time ran from the first entry into
> `In Progress` to the final `Done`, including the full cycle of one task
> started before the sprint. Two tasks lacked a recorded start time.

- Velocity stability: **14.14%**

> Based on 24, 19, and 27 story points completed in Sprints 1, 2, and 3.
> The mean velocity was 23.33 points and the population standard deviation
> was 3.30 points. The coefficient of variation is below the 20% threshold.

## QUALITY MEASURES

- Unit Testing:
  - Total hours estimated: 13h 00m
  - Total hours spent: 6h 27m
  - Nr of automated unit test cases: 188
  - Coverage: 45.51%

- Integration testing:
  - Total hours estimated: 13h 00m
  - Total hours spent: 9h 17m
  - Nr of automated integration test cases: 493
  - Coverage: 95.45%

- E2E testing:
  - Total hours estimated: 12h 00m
  - Total hours spent: 5h 15m

- Total test coverage: 96.53%

- Code review:
  - Total hours estimated: 35h 45m
  - Total hours spent: 16h 12m

- Technical Debt management:
  - Strategy adopted: use SonarQube Cloud checks to identify maintainability issues and address selected findings.
  - Total hours estimated at sprint planning: 2h 00m
  - Total hours spent: 0h 40m

## ASSESSMENT

- What caused your errors in estimation (if any)?
  - The new testing strategy shifted our approach significantly, so most of our errors were caused by that.
  - We used the same baseline of time estimation for all the tasks.

- What lessons did you learn (both positive and negative) in this sprint?
  - We should probably spend more time understanding what's needed in each task.
  - At the beginning of the project we should have a clear strategy in mind in order to not complicate the work later.

- Which improvement goals set in the previous retrospective were you able to achieve?
  - We reduced some of the technical debt by resolving some of the issues on SonarQube.
  - we changed the testing strategy in order to lower the number of tests and increase the coverage.

- Which ones you were not able to achieve? Why?
  - We achieved both, but we could improve the technical debt resolution.

- Improvement goals for the next sprint and how to achieve them (technical tasks, team coordination, etc.)
  - Spend more time estimating time for all tasks.
  - Refine the project in order to be ready for the second release.

- One thing you are proud of as a Team!!
  - The feedbacks and reviews are always valuable and on point.
  - Even if we changed the testing strategy mid sprint we still managed to finish all the tasks.
