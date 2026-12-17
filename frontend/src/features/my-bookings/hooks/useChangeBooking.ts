import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiClient, ApiError } from '../../../api/client';
import { formatLocalDate } from '../../reservation/hooks/useReservation';
import { peopleMentioned, rowError, toRequirements } from '../../reservation/utils/requirements';
import type { Reservation, Requirement, Slot } from '../../reservation/types/reservation.types';
import { slotHasStarted, slotOptionsFor } from '../utils/changeWindow';
import { rowsFromRequirements } from '../utils/foodNeeds';
import { useFoodNeedRows } from './useFoodNeedRows';

// What PATCH /reservations/:id accepts: only what the hiker changed is sent
interface ChangeBody {
  date?: string;
  slot?: string;
  partySize?: number;
  requirements?: Requirement[];
}

// The times offered for a day. The staff can change a reservation until its slot starts, so for them
// the slots that have already started or are full are not offered (the server refuses them anyway).
// The hiker's own slot stays in the list: its seats are added back by slotOptionsFor.
const optionsFor = (slots: Slot[], booking: Reservation, dateKey: string, staff: boolean): Slot[] => {
  const options = slotOptionsFor(slots, booking, dateKey);
  return staff
    ? options.filter((slot) => !slotHasStarted(dateKey, slot.start_time) && slot.available_seats > 0)
    : options;
};

export function useChangeBooking(
  booking: Reservation,
  onSaved: (updated: Reservation) => void,
  { staff = false }: { staff?: boolean } = {}
) {
  const [selectedDate, setSelectedDateState] = useState<Date>(() => new Date(`${booking.date}T00:00:00`));
  const [selectedTime, setSelectedTime] = useState<string | null>(booking.slot);
  const [chosenPartySize, setPartySizeState] = useState(booking.partySize);

  // Food needs: left as they are, or being edited (the form starts with the current ones; empty = remove all)
  const [editingRequirements, setEditingRequirements] = useState(false);
  const requirementRows = useFoodNeedRows();

  const [slots, setSlots] = useState<Slot[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [slotsError, setSlotsError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dateKey = formatLocalDate(selectedDate);
  const slotOptions = useMemo(() => optionsFor(slots, booking, dateKey, staff), [slots, booking, dateKey, staff]);
  const selectedSlot = slotOptions.find((slot) => slot.start_time === selectedTime) ?? null;
  const maxSeats = selectedSlot?.available_seats ?? 0;
  // Never more people than the seats of the chosen time, even when the free seats shrink after a reload
  const partySize = selectedSlot ? Math.max(1, Math.min(chosenPartySize, maxSeats)) : chosenPartySize;

  // Load the slots of the chosen day
  useEffect(() => {
    let cancelled = false;
    async function load() {
      setSlotsLoading(true);
      setSlotsError(null);
      try {
        // The public list hides the slots that start in less than 2 hours; the staff can still choose them,
        // so they read the occupancy of the day, which lists every slot
        const data: Slot[] = await apiClient.get(`${staff ? '/slots/occupancy' : '/slots'}?date=${dateKey}`);
        if (cancelled) return;
        setSlots(data);
        // Keep the choice only while it is still possible
        const options = optionsFor(data, booking, dateKey, staff);
        setSelectedTime((prev) => (prev && options.some((s) => s.start_time === prev) ? prev : null));
      } catch (err) {
        if (cancelled) return;
        setSlots([]);
        setSlotsError(
          err instanceof ApiError && err.status === 400
            ? 'Please choose a valid date.'
            : 'Could not load the available times. Please try again.'
        );
      } finally {
        if (!cancelled) setSlotsLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [dateKey, refreshKey, booking, staff]);

  const setSelectedDate = useCallback((date: Date) => {
    setSelectedDateState(date);
    setSelectedTime(null);
    setError(null);
  }, []);

  const chooseTime = useCallback(
    (time: string) => {
      const option = slotOptions.find((slot) => slot.start_time === time);
      setSelectedTime(time);
      setPartySizeState((prev) => Math.max(1, Math.min(prev, option?.available_seats ?? 1)));
      setError(null);
    },
    [slotOptions]
  );

  const setPartySize = useCallback(
    (size: number) => {
      setPartySizeState(Math.max(1, Math.min(size, maxSeats || 1)));
      setError(null);
    },
    [maxSeats]
  );

  const editRequirements = useCallback(() => {
    requirementRows.load(rowsFromRequirements(booking.requirements ?? []));
    setEditingRequirements(true);
    setError(null);
  }, [requirementRows, booking.requirements]);

  // Back to the food needs of the booking, forgetting what was edited
  const cancelRequirementsEdit = useCallback(() => {
    requirementRows.reset();
    setEditingRequirements(false);
    setError(null);
  }, [requirementRows]);

  // Edited food needs: every allergy is described, and the notes do not cover more people than the party
  const requirementsValid =
    !editingRequirements ||
    (requirementRows.rows.every((row) => rowError(row) === null) &&
      peopleMentioned(requirementRows.rows) <= partySize);

  // Only what is different from the booking is sent
  const body: ChangeBody = {};
  if (dateKey !== booking.date) body.date = dateKey;
  if (selectedTime && selectedTime !== booking.slot) body.slot = selectedTime;
  if (partySize !== booking.partySize) body.partySize = partySize;
  if (editingRequirements) {
    const requirements = toRequirements(requirementRows.rows);
    const current = (booking.requirements ?? []).map(({ hasAllergies, details }) => ({ hasAllergies, details }));
    // Opening the editor and changing nothing is not a change
    if (JSON.stringify(requirements) !== JSON.stringify(current)) body.requirements = requirements;
  }
  const hasChanges = Object.keys(body).length > 0;

  const canSave = Boolean(
    hasChanges && selectedTime && partySize >= 1 && partySize <= maxSeats && requirementsValid && !saving
  );

  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    setError(null);
    try {
      const updated: Reservation = await apiClient.patch(`/reservations/${booking.id}`, body);
      onSaved(updated);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setError(`Please log in again to change ${staff ? 'the reservation' : 'your booking'}.`);
      } else if (err instanceof ApiError && (err.status === 400 || err.status === 404 || err.status === 409)) {
        // The server says why: too late to change, no room, already booked in that slot...
        setError(err.message);
        setRefreshKey((k) => k + 1); // the free seats may have changed
      } else {
        setError(`Something went wrong. ${staff ? 'The reservation was' : 'Your booking was'} not changed. Please try again.`);
      }
    } finally {
      setSaving(false);
    }
  };

  return {
    selectedDate,
    selectedTime,
    partySize,
    slotOptions,
    slotsLoading,
    slotsError,
    maxSeats,
    editingRequirements,
    requirementRows,
    requirementsValid,
    hasChanges,
    canSave,
    saving,
    error,
    setSelectedDate,
    chooseTime,
    setPartySize,
    editRequirements,
    cancelRequirementsEdit,
    save,
  };
}