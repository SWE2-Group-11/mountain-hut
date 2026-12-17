import { formatMoment, formatSpan } from '../../active-hikes/utils/activeHikes.utils';
import type { EmergencyHike } from '../types/emergencyDetails.types';

const orNone = (value: string | null) => value || 'not provided';

/** How many people of the party are not named: the party size says more than the members known. */
export const unnamedPeople = (hike: Pick<EmergencyHike, 'partySize' | 'partyMembers'>): number =>
  hike.partySize === null ? 0 : Math.max(0, hike.partySize - 1 - hike.partyMembers.length);

/** The party as one line: "Party of 4, 2 not named", "Party of 3", "Party size not given". */
export const partyLine = (hike: Pick<EmergencyHike, 'partySize' | 'partyMembers'>): string => {
  if (hike.partySize === null) return 'Party size not given';
  const unnamed = unnamedPeople(hike);
  return `Party of ${hike.partySize}${unnamed > 0 ? `, ${unnamed} not named` : ''}`;
};

/**
 * The details of a missing hike as plain text, to paste into a message or read to the rescue services.
 * The times are the hut's time, as on the page.
 */
export const emergencySummary = (hike: EmergencyHike): string => {
  const { hiker } = hike;
  const lines = [
    `MISSING HIKER: ${hiker.fullname}`,
    `Overdue by ${formatSpan(hike.overdueMinutes)} (expected back ${formatMoment(hike.expectedReturnAt)})`,
    `Destination: ${hike.destination}`,
    `Route: ${hike.route}`,
    `Passage points: ${hike.passagePoints.length > 0 ? hike.passagePoints.map((p, i) => `${i + 1}. ${p}`).join(', ') : 'none'}`,
    `Left at: ${formatMoment(hike.plannedDepartureAt)}`,
    '',
    `Hiker: ${hiker.fullname}`,
    `Mobile: ${orNone(hiker.mobileNumber)}`,
    `Email: ${hiker.email}`,
    `Emergency contact: ${orNone(hiker.emergencyContact)}`,
    `Notes: ${orNone(hiker.notes)}`,
    '',
    partyLine(hike),
    ...hike.partyMembers.map((m) => `- ${m.fullName}, mobile ${orNone(m.mobileNumber)}`),
  ];
  return lines.join('\n');
};