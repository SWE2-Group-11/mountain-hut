TEMPLATE FOR RETROSPECTIVE (Team ##)
=====================================

The retrospective should include _at least_ the following
sections:

- [process measures](#process-measures)
- [quality measures](#quality-measures)
- [general assessment](#assessment)

## PROCESS MEASURES

### Macro statistics

- Number of stories committed vs done :
- Total points committed vs done :
- Nr of hours planned vs spent (as a team) :

**Remember**  a story is done ONLY if it fits the Definition of Done:

- Unit Tests passing
- Code review completed
- Code present on VCS
- End-to-End tests performed

> Please refine your DoD

### Detailed statistics

| Story  | # Tasks | Points | Hours est. | Hours actual |
|--------|---------|--------|------------|--------------|
| _#0_   |         |    -   |            |              |
| n      |         |        |            |              |


> place technical tasks corresponding to story `#0` and leave out story points (not applicable in this case)

- Hours per task <span style="color:red">per person</span> (average, standard deviation)
- Total task estimation error ratio: sum of total hours estimation / sum of total hours spent -1
- flow efficiency
- velocity stability


## QUALITY MEASURES

- Unit Testing:
  - Total hours estimated
  - Total hours spent
  - Nr of automated unit test cases
  - Coverage (if available)
- Integration testing:
  - Total hours estimated
  - Total hours spent
- E2E testing:
  - Total hours estimated
  - Total hours spent
- Code review:
  - Total hours estimated
  - Total hours spent
- Technical Debt management:
  - Strategy adopted (summary)
  - Total hours estimated estimated at sprint planning
  - Total hours spent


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
