import { useState } from 'react';
import { ApiError } from '../../../api/client';
import type { PartyMember, RegisteredHikeWithParty } from '../../register-hike/types/hike.types';
import { addPartyMember, removePartyMember, updatePartyMember } from '../api/partyApi';
import { splitFullName } from '../utils/partyName';

/** What the hiker is doing with the party: nothing, adding a person, changing one, or being asked to remove one. */
export type PartyMode =
  | { kind: 'idle' }
  | { kind: 'add' }
  | { kind: 'edit'; member: PartyMember }
  | { kind: 'remove'; member: PartyMember };

export interface PartyFormErrors {
  firstName?: string;
  lastName?: string;
}

const failureText = (err: unknown): string => {
  if (err instanceof ApiError) {
    if (err.status === 401) return 'Your session has expired. Please sign in again.';
    if (err.status === 403) return 'This hike cannot be changed with this account.';
    if (err.status === 400) return err.message;
  }
  return 'The party could not be changed. Please try again.';
};

// The party of a hike that has not started: add a person, change one, remove one.
// Each change is one request that answers with the hike and its party as they are now.
export function usePartyEditor(
  hikeId: number,
  onChanged: (updated: RegisteredHikeWithParty) => void,
  onOutdated: (notice: string) => void,
) {
  const [mode, setMode] = useState<PartyMode>({ kind: 'idle' });
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const errors: PartyFormErrors = {};
  if (!firstName.trim()) errors.firstName = 'Enter the first name.';
  if (!lastName.trim()) errors.lastName = 'Enter the last name.';

  const open = (next: PartyMode, first = '', last = '', mobile = '') => {
    setMode(next);
    setFirstName(first);
    setLastName(last);
    setPhone(mobile);
    setSubmitted(false);
    setError(null);
  };

  const startAdd = () => open({ kind: 'add' });
  const startEdit = (member: PartyMember) => {
    const { firstName: first, lastName: last } = splitFullName(member.fullName);
    open({ kind: 'edit', member }, first, last, member.mobileNumber ?? '');
  };
  const startRemove = (member: PartyMember) => open({ kind: 'remove', member });
  const cancel = () => open({ kind: 'idle' });

  // The hike changed while the hiker was deciding (it started, or the party is full): show it again
  const fail = (err: unknown) => {
    setSaving(false);
    if (err instanceof ApiError && (err.status === 404 || err.status === 409)) {
      setMode({ kind: 'idle' });
      onOutdated(`The party of this hike could not be changed: ${err.message} The list has been refreshed.`);
      return;
    }
    setError(failureText(err));
  };

  const succeed = (updated: RegisteredHikeWithParty) => {
    setSaving(false);
    open({ kind: 'idle' });
    onChanged(updated);
  };

  const save = () => {
    if (saving || (mode.kind !== 'add' && mode.kind !== 'edit')) return;
    setSubmitted(true);
    if (errors.firstName || errors.lastName) return;
    setSaving(true);
    setError(null);
    const member = {
      fullName: `${firstName.trim()} ${lastName.trim()}`,
      mobileNumber: phone.trim() || null,
    };
    const request =
      mode.kind === 'add' ? addPartyMember(hikeId, member) : updatePartyMember(hikeId, mode.member.id, member);
    request.then(succeed, fail);
  };

  const confirmRemove = () => {
    if (saving || mode.kind !== 'remove') return;
    setSaving(true);
    setError(null);
    removePartyMember(hikeId, mode.member.id).then(succeed, fail);
  };

  return {
    mode,
    firstName,
    lastName,
    phone,
    errors: submitted ? errors : {},
    saving,
    error,
    setFirstName,
    setLastName,
    setPhone,
    startAdd,
    startEdit,
    startRemove,
    cancel,
    save,
    confirmRemove,
  };
}