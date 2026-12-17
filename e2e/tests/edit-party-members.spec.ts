import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { API, dayFromToday, expect, loginAs, test, type Hiker } from './helpers';

// User story MH-23 - Register party members.
// The details of the people of a party can be given partially, and changed until the hike starts.
// The hiker does it from My hikes: they add a person, edit one, or remove one (the declared size stays).
//
// These tests work on today + 411. Hikes belong to a hiker registered for the test, so the tests
// of this spec can use the same day and times.

const DAY = dayFromToday(411);

type Member = { id: number; fullName: string; mobileNumber: string | null };
type Hike = { id: number; partySize: number | null; partyMembers: Member[] };

/** A local day and time ("08:30") as the API expects it: UTC, "2027-02-11T07:30:00Z". */
const utc = (day: string, time: string) => new Date(`${day}T${time}`).toISOString().replace(/\.\d{3}Z$/, 'Z');

/** Registers a hike on the test day for the hiker, with a party of `partySize` and the listed people. */
const registerHike = async (hiker: Hiker, partySize: number, partyMembers: { fullName: string; mobileNumber?: string }[]) => {
  const response = await hiker.api.post(`${API}/hikes`, {
    data: {
      destination: 'Colle delle Traversette',
      route: 'via the Po springs and the Fiorenza lake',
      plannedDepartureAt: utc(DAY, '08:00'),
      expectedReturnAt: utc(DAY, '16:00'),
      partySize,
      partyMembers,
    },
  });
  expect(response.status()).toBe(201);
  return ((await response.json()) as Hike).id;
};

/** The hike of the logged-in hiker, as the server has it now. */
const hikeOf = async (api: APIRequestContext, id: number): Promise<Hike> => {
  const response = await api.get(`${API}/hikes`);
  expect(response.ok()).toBeTruthy();
  const hike = ((await response.json()) as Hike[]).find((h) => h.id === id);
  expect(hike, `hike ${id}`).toBeDefined();
  return hike!;
};

/** The card of the hike in My hikes. */
const hikeCard = (page: Page) =>
  page.getByRole('listitem').filter({ has: page.getByRole('heading', { level: 2, name: 'Colle delle Traversette', exact: true }) });

/** One person of the party on the card. */
const personOn = (card: Locator, fullName: string) => card.getByRole('button', { name: `Edit ${fullName}`, exact: true });

const openMyHikes = async (page: Page, hiker: Hiker) => {
  await loginAs(page, hiker.email);
  await page.goto('/my-hikes');
};

test.describe('Edit the party of a hike', () => {
  test('a hiker adds a person, changes their details and removes them, and the hut has what the page shows', async ({ page, newHiker }) => {
    // Why: the hiker may not know everyone when registering, and plans change before the departure.
    // Arrange: a party of 4 with one person listed
    const hiker = await newHiker();
    const id = await registerHike(hiker, 4, [{ fullName: 'Anna Rossi', mobileNumber: '+39 333 111 2222' }]);
    await openMyHikes(page, hiker);
    const card = hikeCard(page);
    await expect(card).toContainText('1 of 3 listed');

    // Act: add a person with the first and last name only
    await card.getByRole('button', { name: 'Add a person' }).click();
    await card.getByLabel('First name').fill('Luca');
    await card.getByLabel('Last name').fill('Bianchi');
    await card.getByRole('button', { name: 'Add person' }).click();

    // Assert: shown right away, and saved without a phone number
    await expect(personOn(card, 'Luca Bianchi')).toBeVisible();
    await expect(card).toContainText('2 of 3 listed');
    expect((await hikeOf(hiker.api, id)).partyMembers).toEqual([
      { id: expect.any(Number), fullName: 'Anna Rossi', mobileNumber: '+39 333 111 2222' },
      { id: expect.any(Number), fullName: 'Luca Bianchi', mobileNumber: null },
    ]);

    // Act: change a name and take away the phone number of the first person
    await personOn(card, 'Anna Rossi').click();
    await expect(card.getByLabel('First name')).toHaveValue('Anna');
    await expect(card.getByLabel('Last name')).toHaveValue('Rossi');
    await card.getByLabel('Last name').fill('Neri');
    await card.getByLabel('Phone number (optional)').fill('');
    await card.getByRole('button', { name: 'Save changes' }).click();

    // Assert
    await expect(personOn(card, 'Anna Neri')).toBeVisible();
    await expect(card).not.toContainText('+39 333 111 2222');
    expect((await hikeOf(hiker.api, id)).partyMembers).toEqual([
      { id: expect.any(Number), fullName: 'Anna Neri', mobileNumber: null },
      { id: expect.any(Number), fullName: 'Luca Bianchi', mobileNumber: null },
    ]);

    // Act: remove the second person, after being asked
    await card.getByRole('button', { name: 'Remove Luca Bianchi' }).click();
    const question = card.getByRole('alertdialog', { name: 'Remove Luca Bianchi' });
    await expect(question).toContainText('The party size stays the same');
    await question.getByRole('button', { name: 'Yes, remove' }).click();

    // Assert: gone from the page and from the hut, the declared size is the same, also after a reload
    await expect(card.getByText('Luca Bianchi')).toHaveCount(0);
    await page.reload();
    await expect(card).toContainText('4 people, you included');
    await expect(card).toContainText('1 of 3 listed');
    expect(await hikeOf(hiker.api, id)).toEqual(
      expect.objectContaining({ partySize: 4, partyMembers: [{ id: expect.any(Number), fullName: 'Anna Neri', mobileNumber: null }] }),
    );
  });

  test('the form asks for the first and last name, a question can be left, and a full party cannot get more people', async ({ page, newHiker }) => {
    // Why: only the declared people can be listed (the size minus the hiker), and a name needs both parts.
    // Arrange: a party of 3 with one person listed, so there is room for one more
    const hiker = await newHiker();
    const id = await registerHike(hiker, 3, [{ fullName: 'Anna Rossi' }]);
    await openMyHikes(page, hiker);
    const card = hikeCard(page);

    // Act + Assert: the first and the last name are both needed, and nothing is saved
    await card.getByRole('button', { name: 'Add a person' }).click();
    await card.getByRole('button', { name: 'Add person' }).click();
    await expect(card.getByText('Enter the first name.')).toBeVisible();
    await expect(card.getByText('Enter the last name.')).toBeVisible();
    await card.getByLabel('First name').fill('Luca');
    await card.getByRole('button', { name: 'Add person' }).click();
    await expect(card.getByText('Enter the last name.')).toBeVisible();
    expect((await hikeOf(hiker.api, id)).partyMembers).toHaveLength(1);

    // Act + Assert: the form can be left without saving
    await card.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(card.getByRole('form')).toHaveCount(0);
    await expect(card.getByRole('button', { name: 'Add a person' })).toBeVisible();

    // Act + Assert: the question before removing can be left too
    await card.getByRole('button', { name: 'Remove Anna Rossi' }).click();
    await card.getByRole('alertdialog', { name: 'Remove Anna Rossi' }).getByRole('button', { name: 'Go back' }).click();
    await expect(card.getByRole('alertdialog')).toHaveCount(0);
    expect((await hikeOf(hiker.api, id)).partyMembers).toHaveLength(1);

    // Act: list the last person of the party
    await card.getByRole('button', { name: 'Add a person' }).click();
    await card.getByLabel('First name').fill('Luca');
    await card.getByLabel('Last name').fill('Bianchi');
    await card.getByRole('button', { name: 'Add person' }).click();

    // Assert: everyone is listed, so there is nobody left to add
    await expect(personOn(card, 'Luca Bianchi')).toBeVisible();
    await expect(card.getByText('Everyone in your party is listed.')).toBeVisible();
    await expect(card.getByRole('button', { name: 'Add a person' })).toHaveCount(0);
  });

  test('a person already removed elsewhere: the hiker is told, and the list is shown again as the hut has it', async ({ page, newHiker }) => {
    // Why: the hiker may use two devices; the page must not pretend the removal worked.
    // Arrange: the person is removed through the API after the page has been opened
    const hiker = await newHiker();
    const id = await registerHike(hiker, 3, [{ fullName: 'Anna Rossi' }, { fullName: 'Luca Bianchi' }]);
    await openMyHikes(page, hiker);
    const card = hikeCard(page);
    await expect(personOn(card, 'Luca Bianchi')).toBeVisible();
    const { partyMembers } = await hikeOf(hiker.api, id);
    const luca = partyMembers.find((m) => m.fullName === 'Luca Bianchi')!;
    const removed = await hiker.api.delete(`${API}/hikes/${id}/party-members/${luca.id}`);
    expect(removed.ok()).toBeTruthy();

    // Act: the page still shows the person, and the hiker asks to remove them
    await card.getByRole('button', { name: 'Remove Luca Bianchi' }).click();
    await card.getByRole('alertdialog', { name: 'Remove Luca Bianchi' }).getByRole('button', { name: 'Yes, remove' }).click();

    // Assert: a message, and the list as the hut has it
    await expect(page.getByRole('status').filter({ hasText: 'The party of this hike could not be changed' })).toBeVisible();
    await expect(card.getByText('Luca Bianchi')).toHaveCount(0);
    await expect(personOn(card, 'Anna Rossi')).toBeVisible();
  });
});