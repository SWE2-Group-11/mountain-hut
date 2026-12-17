import React from 'react';
import { AlertCircle, Loader2, Pencil, Phone, Trash2, UserPlus } from 'lucide-react';
import type { MyHike } from '../../confirm-arrival/types/myHikes.types';
import type { RegisteredHikeWithParty } from '../../register-hike/types/hike.types';
import { usePartyEditor } from '../hooks/usePartyEditor';

interface PartyEditorProps {
  hike: MyHike;
  onChanged: (updated: RegisteredHikeWithParty) => void;
  onOutdated: (notice: string) => void;
}

const inputClass =
  'w-full px-3 py-2 bg-white border border-[#D4CDBA] rounded-xl text-sm text-[#1C2826] focus:outline-none focus:ring-2 focus:ring-[#234E39]/30';
const smallButton =
  'flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#D4CDBA] text-[#1C2826] rounded-xl text-xs font-medium hover:bg-[#F3EEDF] disabled:opacity-50 cursor-pointer transition-colors';
const editButton =
  'flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium text-[#234E39] hover:bg-[#EEF3F0] disabled:opacity-50 cursor-pointer transition-colors';
const removeButton =
  'flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium text-[#B00020] hover:bg-[#FDECEE] disabled:opacity-50 cursor-pointer transition-colors';

/** The first letters of the first and the last word of a name, for the round badge. */
const initialsOf = (fullName: string): string => {
  const words = fullName.trim().split(/\s+/);
  const letters = words.length > 1 ? words[0][0] + words[words.length - 1][0] : words[0].slice(0, 2);
  return letters.toUpperCase();
};

/** The people of a hike that has not started: the hiker can add one, change the details of one, or remove one. */
export const PartyEditor: React.FC<PartyEditorProps> = ({ hike, onChanged, onOutdated }) => {
  const p = usePartyEditor(hike.id, onChanged, onOutdated);
  const members = hike.partyMembers;
  // The registering hiker is not listed: a declared party of N has N - 1 other people
  const hasRoom = hike.partySize === null || members.length < hike.partySize - 1;
  const formOpen = p.mode.kind === 'add' || p.mode.kind === 'edit';

  return (
    <div className="mt-2 rounded-2xl border border-[#EFEADF] bg-white p-4 space-y-3" aria-label="Party of this hike">
      {hike.partySize !== null && hike.partySize > 1 && (
        <p className="text-xs font-medium text-[#7C8885]">
          {members.length} of {hike.partySize - 1} listed
        </p>
      )}
      {members.length > 0 && (
        <ul className="divide-y divide-[#EFEADF]">
          {members.map((m) => (
            <li
              key={m.id}
              className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
            >
              <span className="flex items-center gap-3 min-w-0">
                <span
                  aria-hidden="true"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#EEF3F0] text-xs font-semibold text-[#234E39]"
                >
                  {initialsOf(m.fullName)}
                </span>
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  <span className="block text-sm font-semibold text-[#1C2826]">{m.fullName}</span>
                  {m.mobileNumber && (
                    <span className="flex items-center gap-1 text-xs text-[#7C8885]">
                      <Phone className="w-3 h-3" aria-hidden="true" />
                      {m.mobileNumber}
                    </span>
                  )}
                </span>
              </span>
              <span className="flex gap-1">
                <button
                  type="button"
                  onClick={() => p.startEdit(m)}
                  disabled={p.saving}
                  aria-label={`Edit ${m.fullName}`}
                  className={editButton}
                >
                  <Pencil className="w-3.5 h-3.5" />
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() => p.startRemove(m)}
                  disabled={p.saving}
                  aria-label={`Remove ${m.fullName}`}
                  className={removeButton}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Remove
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}

      {p.mode.kind === 'idle' && hasRoom && (
        <button
          type="button"
          onClick={p.startAdd}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-[#B9C9BF] px-3 py-2.5 text-sm font-medium text-[#234E39] hover:bg-[#EEF3F0] cursor-pointer transition-colors"
        >
          <UserPlus className="w-4 h-4" />
          Add a person
        </button>
      )}
      {p.mode.kind === 'idle' && !hasRoom && members.length > 0 && (
        <p className="text-xs text-[#7C8885]">Everyone in your party is listed.</p>
      )}

      {p.mode.kind === 'remove' && (
        <div
          role="alertdialog"
          aria-label={`Remove ${p.mode.member.fullName}`}
          className="border border-[#D4CDBA] bg-white rounded-2xl p-4 space-y-3 shadow-sm"
        >
          <p className="text-sm text-[#5A6865]">
            Remove {p.mode.member.fullName} from the list? The party size stays the same, only the details are removed.
          </p>
          {p.error && <PartyError text={p.error} />}
          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={p.cancel} disabled={p.saving} className={smallButton}>
              Go back
            </button>
            <button
              type="button"
              onClick={p.confirmRemove}
              disabled={p.saving}
              className="flex items-center gap-2 px-4 py-1.5 bg-[#234E39] text-white rounded-xl text-xs font-medium hover:bg-[#1C3E2E] disabled:opacity-50 cursor-pointer"
            >
              {p.saving ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Saving...
                </>
              ) : (
                'Yes, remove'
              )}
            </button>
          </div>
        </div>
      )}

      {formOpen && (
        <form
          noValidate
          aria-label={p.mode.kind === 'add' ? 'Add a person' : 'Edit a person'}
          onSubmit={(e) => {
            e.preventDefault();
            p.save();
          }}
          className="border border-[#D4CDBA] bg-white rounded-2xl p-4 space-y-3 shadow-sm"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label htmlFor={`party-first-${hike.id}`} className="text-xs font-medium text-[#1C2826]">
                First name
              </label>
              <input
                id={`party-first-${hike.id}`}
                type="text"
                value={p.firstName}
                onChange={(e) => p.setFirstName(e.target.value)}
                aria-invalid={p.errors.firstName ? true : undefined}
                className={inputClass}
              />
              {p.errors.firstName && <p className="text-xs text-red-700">{p.errors.firstName}</p>}
            </div>
            <div className="space-y-1">
              <label htmlFor={`party-last-${hike.id}`} className="text-xs font-medium text-[#1C2826]">
                Last name
              </label>
              <input
                id={`party-last-${hike.id}`}
                type="text"
                value={p.lastName}
                onChange={(e) => p.setLastName(e.target.value)}
                aria-invalid={p.errors.lastName ? true : undefined}
                className={inputClass}
              />
              {p.errors.lastName && <p className="text-xs text-red-700">{p.errors.lastName}</p>}
            </div>
          </div>
          <div className="space-y-1">
            <label htmlFor={`party-phone-${hike.id}`} className="text-xs font-medium text-[#1C2826]">
              Phone number (optional)
            </label>
            <input
              id={`party-phone-${hike.id}`}
              type="tel"
              value={p.phone}
              onChange={(e) => p.setPhone(e.target.value)}
              className={inputClass}
            />
          </div>
          {p.error && <PartyError text={p.error} />}
          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={p.cancel} disabled={p.saving} className={smallButton}>
              Cancel
            </button>
            <button
              type="submit"
              disabled={p.saving}
              className="flex items-center gap-2 px-4 py-1.5 bg-[#234E39] text-white rounded-xl text-xs font-medium hover:bg-[#1C3E2E] disabled:opacity-50 cursor-pointer"
            >
              {p.saving ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Saving...
                </>
              ) : p.mode.kind === 'add' ? (
                'Add person'
              ) : (
                'Save changes'
              )}
            </button>
          </div>
        </form>
      )}
    </div>
  );
};

const PartyError: React.FC<{ text: string }> = ({ text }) => (
  <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-xl flex items-start gap-2 text-red-700 text-xs">
    <AlertCircle className="w-4 h-4 shrink-0 text-red-500 mt-0.5" />
    <div>{text}</div>
  </div>
);