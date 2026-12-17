import React from 'react';
import { AlertCircle, CalendarClock, CheckCircle2, Mountain, Plus, Route, Undo2, Users, X } from 'lucide-react';
import { useRegisterHike } from '../hooks/useRegisterHike';
import { formatDuration, formatMoment } from '../utils/hikeTime';
import { partySizeText } from '../utils/partyText';
import { PartyMembersList } from './PartySummary';

const inputClass =
  'w-full rounded-xl border border-[#D4CDBA] bg-white px-4 py-2.5 text-sm text-[#1C2826] placeholder:text-[#9AA5A2] focus:outline-none focus:ring-2 focus:ring-[#234E39]/30 focus:border-[#234E39] disabled:opacity-50';
const labelClass = 'block text-sm font-medium text-[#1C2826] mb-1.5';

const StepTitle: React.FC<{ n: number; icon: React.ReactNode; children: React.ReactNode }> = ({ n, icon, children }) => (
  <h2 className="flex items-center gap-3 font-serif font-bold text-lg text-[#1C2826]">
    <span className="w-7 h-7 shrink-0 rounded-full bg-[#234E39] text-white text-sm font-sans font-bold flex items-center justify-center">
      {n}
    </span>
    {children}
    <span className="text-[#234E39] ml-auto">{icon}</span>
  </h2>
);

const FieldError: React.FC<{ id: string; message?: string }> = ({ id, message }) =>
  message ? (
    <p id={id} role="alert" className="mt-1.5 text-xs text-red-700">
      {message}
    </p>
  ) : null;

export const RegisterHikeCard: React.FC = () => {
  const h = useRegisterHike();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void h.submit();
  };

  // After the hike is registered, show what was saved instead of the form
  if (h.registered) {
    const hike = h.registered;
    return (
      <div className="w-full bg-white rounded-[32px] p-6 sm:p-8 md:p-10 shadow-xl border border-[#EFEADF] space-y-6">
        <div role="status" className="flex items-start gap-3">
          <CheckCircle2 className="w-7 h-7 shrink-0 text-[#234E39]" />
          <div>
            <h2 className="font-serif font-bold text-xl text-[#1C2826]">Hike registered</h2>
            <p className="text-sm text-[#5A6865]">
              The hut now knows about your hike. Remember to tell the hut when you are back.
            </p>
          </div>
        </div>

        <dl className="grid sm:grid-cols-[9rem_minmax(0,1fr)] gap-x-4 gap-y-3 rounded-2xl border border-[#EFEADF] bg-[#FAF6EE] p-5 text-sm">
          <dt className="text-[#7C8885]">Destination</dt>
          <dd className="font-semibold text-[#1C2826]">{hike.destination}</dd>
          <dt className="text-[#7C8885]">Route</dt>
          <dd className="text-[#1C2826]">{hike.route}</dd>
          <dt className="text-[#7C8885]">Passage points</dt>
          <dd className="text-[#1C2826]">
            {hike.passagePoints.length === 0 ? 'None' : hike.passagePoints.map((p, i) => `${i + 1}. ${p}`).join('  ·  ')}
          </dd>
          <dt className="text-[#7C8885]">Departure</dt>
          <dd className="text-[#1C2826]">{formatMoment(hike.plannedDepartureAt)}</dd>
          <dt className="text-[#7C8885]">Back by</dt>
          <dd className="text-[#1C2826]">{formatMoment(hike.expectedReturnAt)}</dd>
          <dt className="text-[#7C8885]">Party</dt>
          <dd className="text-[#1C2826]">{partySizeText(hike.partySize)}</dd>
          <dt className="text-[#7C8885]">Other people</dt>
          <dd className="text-[#1C2826]">
            <PartyMembersList members={hike.partyMembers} />
          </dd>
        </dl>

        <button
          type="button"
          onClick={h.startAnother}
          className="px-5 py-2.5 bg-[#234E39] text-white rounded-xl text-sm font-medium hover:bg-[#1C3E2E] transition-colors cursor-pointer"
        >
          Register another hike
        </button>
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="w-full bg-white rounded-[32px] p-6 sm:p-8 md:p-10 shadow-xl border border-[#EFEADF] space-y-8"
    >
      {/* SERVER ERROR POPUP */}
      {h.submitError && (
        <div
          role="alertdialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4"
        >
          <div className="bg-white w-full max-w-md rounded-3xl p-6 shadow-2xl border border-red-100 space-y-4">
            <div className="w-12 h-12 bg-red-50 text-red-600 rounded-2xl flex items-center justify-center mx-auto">
              <AlertCircle className="w-6 h-6" />
            </div>
            <div className="text-center space-y-1">
              <h3 className="font-serif font-bold text-lg text-[#1C2826]">Hike not registered</h3>
              <p className="text-xs text-[#5A6865] leading-relaxed">{h.submitError}</p>
            </div>
            <button
              type="button"
              autoFocus
              onClick={h.clearSubmitError}
              className="w-full py-3 bg-[#1C2826] text-white rounded-xl font-medium text-xs hover:bg-black transition-colors cursor-pointer"
            >
              Got it
            </button>
          </div>
        </div>
      )}

      {/* STEP 1: A POPULAR HIKE, OPTIONAL */}
      <section className="space-y-3">
        <StepTitle n={1} icon={<Mountain className="w-5 h-5" />}>
          Start from a popular hike
        </StepTitle>
        <p className="text-sm text-[#5A6865]">Pick one to fill in the form below, or skip this and write your own. Pick it again, or use Undo, to take it back.</p>
        {h.popularLoading ? (
          <p className="text-xs text-[#7C8885]">Loading the popular hikes...</p>
        ) : h.popularFailed ? (
          <p className="text-xs text-red-700">Could not load the popular hikes. You can still fill in your hike below.</p>
        ) : h.popular.length === 0 ? (
          <p className="text-xs text-[#7C8885]">There are no popular hikes to choose from yet.</p>
        ) : (
          <ul aria-label="Popular hikes" className="grid sm:grid-cols-2 gap-2">
            {h.popular.map((hike) => {
              const active = hike.id === h.activePopularId;
              return (
                <li key={hike.id}>
                  <button
                    type="button"
                    aria-pressed={active}
                    onClick={() => (active ? h.undoPopular() : h.selectPopular(hike))}
                    className={`w-full text-left rounded-2xl border px-4 py-3 transition-colors cursor-pointer ${
                      active
                        ? 'border-[#234E39] bg-[#EAF3EE]'
                        : 'border-[#EFEADF] bg-[#FAF6EE] hover:bg-[#EAF3EE]'
                    }`}
                  >
                    <span className="block text-sm font-semibold text-[#1C2826]">{hike.destination}</span>
                    <span className="block text-xs text-[#5A6865]">{hike.route}</span>
                    {hike.passagePoints.length > 0 && (
                      <span className="block mt-1 text-[11px] text-[#7C8885]">
                        via {hike.passagePoints.join(', ')}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {h.activePopularId !== null && (
          <button
            type="button"
            onClick={h.undoPopular}
            className="flex items-center gap-1.5 text-sm font-medium text-[#234E39] underline cursor-pointer"
          >
            <Undo2 className="w-4 h-4" />
            Undo this choice
          </button>
        )}
      </section>

      {/* STEP 2: THE ITINERARY */}
      <section className="space-y-4">
        <StepTitle n={2} icon={<Route className="w-5 h-5" />}>
          Where are you going?
        </StepTitle>

        <div>
          <label htmlFor="hike-destination" className={labelClass}>
            Destination
          </label>
          <input
            id="hike-destination"
            type="text"
            value={h.destination}
            onChange={(e) => h.setDestination(e.target.value)}
            placeholder="e.g. Viso Mozzo"
            aria-invalid={Boolean(h.errors.destination)}
            aria-describedby={h.errors.destination ? 'hike-destination-error' : undefined}
            disabled={h.isSubmitting}
            className={inputClass}
          />
          <FieldError id="hike-destination-error" message={h.errors.destination} />
        </div>

        <div>
          <label htmlFor="hike-route" className={labelClass}>
            Route
          </label>
          <textarea
            id="hike-route"
            rows={2}
            value={h.route}
            onChange={(e) => h.setRoute(e.target.value)}
            placeholder="e.g. via the Chiaretto lake"
            aria-invalid={Boolean(h.errors.route)}
            aria-describedby={h.errors.route ? 'hike-route-error' : undefined}
            disabled={h.isSubmitting}
            className={inputClass}
          />
          <FieldError id="hike-route-error" message={h.errors.route} />
        </div>

        <div className="space-y-2">
          <p className={labelClass.replace('mb-1.5', 'mb-0')}>
            Passage points <span className="font-normal text-[#7C8885]">(optional, in the order you pass them)</span>
          </p>
          {h.points.map((point, i) => (
            <div key={point.id} className="flex items-center gap-2">
              <span className="w-6 text-xs text-[#7C8885] text-right">{i + 1}.</span>
              <input
                type="text"
                aria-label={`Passage point ${i + 1}`}
                value={point.name}
                onChange={(e) => h.updatePoint(point.id, e.target.value)}
                placeholder="e.g. Pian del Re"
                disabled={h.isSubmitting}
                className={inputClass}
              />
              <button
                type="button"
                aria-label={`Remove passage point ${i + 1}`}
                onClick={() => h.removePoint(point.id)}
                disabled={h.isSubmitting}
                className="p-2 rounded-lg text-[#5A6865] hover:bg-[#FAF6EE] disabled:opacity-50 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={h.addPoint}
            disabled={h.isSubmitting}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D4CDBA] bg-white text-xs font-medium text-[#1C2826] hover:bg-[#FAF6EE] disabled:opacity-50 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Add a passage point
          </button>
        </div>
      </section>

      {/* STEP 3: WHEN */}
      <section className="space-y-4">
        <StepTitle n={3} icon={<CalendarClock className="w-5 h-5" />}>
          When?
        </StepTitle>

        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="hike-departure" className={labelClass}>
              Planned departure
            </label>
            <input
              id="hike-departure"
              type="datetime-local"
              value={h.plannedDeparture}
              min={h.minDateTime}
              onChange={(e) => h.setPlannedDeparture(e.target.value)}
              aria-invalid={Boolean(h.errors.plannedDepartureAt)}
              aria-describedby={h.errors.plannedDepartureAt ? 'hike-departure-error' : undefined}
              disabled={h.isSubmitting}
              className={inputClass}
            />
            <FieldError id="hike-departure-error" message={h.errors.plannedDepartureAt} />
          </div>
          <div>
            <label htmlFor="hike-return" className={labelClass}>
              Expected return
            </label>
            <input
              id="hike-return"
              type="datetime-local"
              value={h.expectedReturn}
              min={h.plannedDeparture || h.minDateTime}
              onChange={(e) => h.setExpectedReturn(e.target.value)}
              aria-invalid={Boolean(h.errors.expectedReturnAt)}
              aria-describedby={h.errors.expectedReturnAt ? 'hike-return-error' : undefined}
              disabled={h.isSubmitting}
              className={inputClass}
            />
            <FieldError id="hike-return-error" message={h.errors.expectedReturnAt} />
          </div>
        </div>

        {h.departure && h.returnAt && h.returnAt > h.departure && (
          <p className="text-sm text-[#5A6865]">
            You will be out for <span className="font-semibold text-[#1C2826]">{formatDuration(h.departure, h.returnAt)}</span>.
          </p>
        )}
      </section>

      {/* STEP 4: THE PARTY, OPTIONAL */}
      <section className="space-y-4">
        <StepTitle n={4} icon={<Users className="w-5 h-5" />}>
          Who is coming with you?
        </StepTitle>
        <p className="text-sm text-[#5A6865]">
          Optional. Tell the hut how many people go and who they are. You can give the details of only some of them.
        </p>

        <div className="max-w-xs">
          <label htmlFor="hike-party-size" className={labelClass}>
            Number of people <span className="font-normal text-[#7C8885]">(you included)</span>
          </label>
          <input
            id="hike-party-size"
            type="text"
            inputMode="numeric"
            value={h.partySize}
            onChange={(e) => h.setPartySize(e.target.value)}
            placeholder="e.g. 4"
            aria-invalid={Boolean(h.errors.partySize)}
            aria-describedby={h.errors.partySize ? 'hike-party-size-error' : undefined}
            disabled={h.isSubmitting}
            className={inputClass}
          />
          <FieldError id="hike-party-size-error" message={h.errors.partySize} />
        </div>

        <div className="space-y-3">
          <p className={labelClass.replace('mb-1.5', 'mb-0')}>
            The other people{' '}
            <span className="font-normal text-[#7C8885]">
              {h.maxMembers === null
                ? '(the ones you know)'
                : h.maxMembers === 0
                  ? '(you go alone)'
                  : `(you can add up to ${h.maxMembers})`}
            </span>
          </p>

          {h.members.map((member, i) => {
            const rowErrors = h.memberErrors[member.id];
            return (
              <div key={member.id} className="rounded-2xl border border-[#EFEADF] bg-[#FAF6EE] p-3">
                <div className="flex items-start gap-2">
                  <span className="w-6 pt-2.5 text-xs text-[#7C8885] text-right">{i + 1}.</span>
                  <div className="grid sm:grid-cols-3 sm:items-start gap-2 flex-1">
                    <div>
                      <input
                        type="text"
                        aria-label={`Person ${i + 1} first name`}
                        value={member.firstName}
                        onChange={(e) => h.updateMember(member.id, 'firstName', e.target.value)}
                        placeholder="First name"
                        aria-invalid={Boolean(rowErrors?.firstName)}
                        aria-describedby={rowErrors?.firstName ? `member-${member.id}-first-error` : undefined}
                        autoFocus
                        disabled={h.isSubmitting}
                        className={inputClass}
                      />
                      <FieldError id={`member-${member.id}-first-error`} message={rowErrors?.firstName} />
                    </div>
                    <div>
                      <input
                        type="text"
                        aria-label={`Person ${i + 1} last name`}
                        value={member.lastName}
                        onChange={(e) => h.updateMember(member.id, 'lastName', e.target.value)}
                        placeholder="Last name"
                        aria-invalid={Boolean(rowErrors?.lastName)}
                        aria-describedby={rowErrors?.lastName ? `member-${member.id}-last-error` : undefined}
                        disabled={h.isSubmitting}
                        className={inputClass}
                      />
                      <FieldError id={`member-${member.id}-last-error`} message={rowErrors?.lastName} />
                    </div>
                    <input
                      type="tel"
                      aria-label={`Person ${i + 1} phone number`}
                      value={member.phone}
                      onChange={(e) => h.updateMember(member.id, 'phone', e.target.value)}
                      placeholder="Phone (optional)"
                      disabled={h.isSubmitting}
                      className={inputClass}
                    />
                  </div>
                  <button
                    type="button"
                    aria-label={`Remove person ${i + 1}`}
                    onClick={() => h.removeMember(member.id)}
                    disabled={h.isSubmitting}
                    className="p-2 rounded-lg text-[#5A6865] hover:bg-white disabled:opacity-50 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}

          <FieldError id="hike-members-error" message={h.errors.members} />

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={h.addMember}
              disabled={h.isSubmitting || !h.canAddMember}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D4CDBA] bg-white text-xs font-medium text-[#1C2826] hover:bg-[#FAF6EE] disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
            >
              <Plus className="w-3.5 h-3.5" />
              Add a person
            </button>
            {!h.canAddMember && (
              <p className="text-xs text-[#7C8885]">
                {h.maxMembers === 0
                  ? 'You go alone, so there is nobody else to add. Raise the number of people to add more.'
                  : 'All the other places are listed. Raise the number of people to add more.'}
              </p>
            )}
          </div>
        </div>
      </section>

      <button
        type="submit"
        disabled={h.isSubmitting}
        className="w-full sm:w-auto px-6 py-3 bg-[#234E39] text-white rounded-xl text-sm font-medium hover:bg-[#1C3E2E] transition-colors disabled:opacity-50 cursor-pointer"
      >
        {h.isSubmitting ? 'Registering...' : 'Register hike'}
      </button>
    </form>
  );
};