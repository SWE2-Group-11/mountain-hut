import React from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, Receipt, Calendar, Clock, Hourglass, Users } from 'lucide-react';
import { useReservation } from '../hooks/useReservation';
import { DatePickerStep } from './DatePickerStep';
import { TimeSlotStep } from './TimeSlotStep';
import { PartySizeStep } from './PartySizeStep';
import { SummaryBox } from './SummaryBox';
import { RequirementsStep } from './RequirementsStep';
import { MealMenu } from '../../meal-menu/components/MealMenu';
import { WaitingSteps } from '../../my-bookings/components/WaitingSteps';

const formatLongDate = (date: Date) =>
  date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

export const ReservationCard: React.FC = () => {
  const navigate = useNavigate();
  const {
    selectedDate,
    selectedTime,
    partySize,
    slots,
    selectedSlot,
    slotsLoading,
    slotsError,
    setSelectedDate,
    setSelectedTime,
    maxAvailableSeats,
    maxPartySize,
    joinsWaitingList,
    setPartySize,
    requirementRows,
    addRequirement,
    removeRequirement,
    updateRequirement,
    isFormValid,
    isSubmitting,
    bookingError,
    reservation,
     prefillNotice,
    confirmReservation,
    clearError,
   
  } = useReservation();

  // The receipt shows what the server confirmed, not what the form held
  const onWaitingList = reservation?.status === 'waiting';
  const receiptDate = reservation
    ? formatLongDate(new Date(`${reservation.date}T00:00:00`))
    : '';

  return (
    <div className="w-full max-w-2xl mx-auto bg-white rounded-[32px] p-10 shadow-xl border border-[#EFEADF] relative -mt-20 space-y-6">
      {/* ERROR MODAL POPUP */}
      {bookingError && (
        <div
          role="alertdialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4"
        >
          <div className="bg-white w-full max-w-md rounded-3xl p-6 shadow-2xl border border-red-100 space-y-4 relative">
            <div className="w-12 h-12 bg-red-50 text-red-600 rounded-2xl flex items-center justify-center mx-auto">
              <AlertCircle className="w-6 h-6" />
            </div>
            <div className="text-center space-y-1">
              <h3 className="font-serif font-bold text-lg text-[#1C2826]">Booking not completed</h3>
              <p className="text-xs text-[#5A6865] leading-relaxed">{bookingError}</p>
            </div>
            <button
              type="button"
              onClick={clearError}
              autoFocus
              className="w-full py-3 bg-[#1C2826] text-white rounded-xl font-medium text-xs hover:bg-black transition-colors cursor-pointer"
            >
              Got it
            </button>
          </div>
        </div>
      )}

      {/* SUCCESS RECEIPT VIEW (replaces the form after a successful booking) */}
      {reservation ? (
        <div className="bg-[#FAF6EE] border-2 border-dashed border-[#D4CDBA] rounded-3xl p-8 space-y-6 text-[#1C2826] relative">
          {/* Header */}
          <div className="text-center border-b border-[#EFEADF] pb-6 space-y-2">
            <div className={`w-12 h-12 text-white rounded-2xl flex items-center justify-center mx-auto shadow-sm ${onWaitingList ? 'bg-[#B45309]' : 'bg-[#234E39]'}`}>
              {onWaitingList ? <Hourglass className="w-6 h-6" /> : <Receipt className="w-6 h-6" />}
            </div>
            <span className="text-[10px] uppercase font-bold tracking-widest text-[#7C8885]">
              Reservation Voucher
            </span>
            <h2 className="text-2xl font-serif font-bold">Mountain Hut Refuge</h2>
            <p className="text-xs text-[#5A6865]">
              {onWaitingList ? `Waiting list request #${reservation.id} received` : `Booking #${reservation.id} confirmed`}
            </p>
          </div>

          {/* Details */}
          <div className="space-y-4 text-xs">
            <div className="flex justify-between items-center py-2 border-b border-[#EFEADF]">
              <span className="text-[#7C8885] flex items-center gap-1.5">
                <Calendar className="w-4 h-4 text-[#234E39]" /> Date
              </span>
              <span className="font-semibold text-[#1C2826]">{receiptDate}</span>
            </div>
            <div className="flex justify-between items-center py-2 border-b border-[#EFEADF]">
              <span className="text-[#7C8885] flex items-center gap-1.5">
                <Clock className="w-4 h-4 text-[#234E39]" /> Time Slot
              </span>
              <span className="font-semibold text-[#1C2826]">{reservation.slot}</span>
            </div>
            <div className="flex justify-between items-center py-2 border-b border-[#EFEADF]">
              <span className="text-[#7C8885] flex items-center gap-1.5">
                <Users className="w-4 h-4 text-[#234E39]" /> Party Size
              </span>
              <span className="font-semibold text-[#1C2826]">
                {reservation.partySize} {reservation.partySize === 1 ? 'Guest' : 'Guests'}
              </span>
            </div>
                        {/* Dietary requirements, as the server saved them */}
            {reservation.requirements && reservation.requirements.length > 0 && (
              <div className="bg-white rounded-2xl p-4 border border-[#EFEADF] space-y-2">
                <span className="font-bold text-[#234E39] block uppercase tracking-wider text-[10px]">
                  Dietary needs
                </span>
                <ul className="space-y-1.5">
                  {reservation.requirements.map((requirement, index) => (
                    <li
                      key={index}
                      className={`px-3 py-1.5 rounded-xl ${
                        requirement.hasAllergies ? 'bg-[#FDECEC] text-[#B00020] font-semibold' : 'bg-[#FAF6EE] text-[#1C2826]'
                      }`}
                    >
                      {requirement.hasAllergies && 'Allergy: '}
                      {requirement.details}
                    </li>
                  ))}
                </ul>
              </div>
            )}
{/* The menu of the booked meal (the booking answer does not carry it: it comes from the slot list) */}
{selectedSlot && selectedSlot.start_time === reservation.slot && (
  <MealMenu menu={selectedSlot.menu} title={`Menu at ${reservation.slot}`} className="bg-white" />
)}
            {onWaitingList && (
              <div className="bg-[#FDF6E3] rounded-2xl p-5 border-2 border-[#E0B84A] space-y-4 text-[#6B5200]">
                <span className="font-bold flex items-center gap-2 uppercase tracking-wider text-[10px]">
                  <Hourglass className="w-4 h-4" />
                  On the waiting list
                </span>
                <div className="bg-white/70 rounded-xl px-3 py-4 text-[#1C2826]">
                  <WaitingSteps status="waiting" />
                </div>
                <p>
                  No table is booked yet. If seats free up, we offer them to you by email. You then have 6 hours (and
                  not later than the start of the meal) to accept.
                </p>
                <p>You can find or withdraw this request in My bookings.</p>
              </div>
            )}
            {/* Table assignment decided by the server */}
            {!onWaitingList && (
            <div className="bg-white rounded-2xl p-4 border border-[#EFEADF] space-y-2">
              <span className="font-bold text-[#234E39] block uppercase tracking-wider text-[10px]">
                Assigned Seating
              </span>
              <p className="text-[#5A6865]">
                {reservation.seatings.length > 1
                  ? 'Your party is seated across the following shared tables:'
                  : 'Your party is seated together at:'}
              </p>
              <ul className="space-y-1 font-medium pt-1">
                {reservation.seatings.map((seating) => (
                  <li
                    key={seating.table_number}
                    className="flex justify-between items-center bg-[#FAF6EE] px-3 py-1.5 rounded-xl"
                  >
                    <span className="text-[#1C2826]">Table {seating.table_number}</span>
                    <span className="text-[#234E39] font-bold">{seating.assigned_seats} seats</span>
                  </li>
                ))}
              </ul>
            </div>
            )}
          </div>

          {/* Footer */}
          <div className="text-center pt-2">
            <p className="text-[10px] text-[#7C8885]">
              {onWaitingList
                ? 'Nothing else to do: we write to you if a table becomes available.'
                : 'Please show this confirmation on arrival. Tables are shared with other guests.'}
            </p>
            <button
              type="button"
              onClick={() => navigate('/')}
              className="mt-4 px-6 py-2.5 bg-[#234E39] text-white rounded-xl font-medium text-xs hover:bg-[#1C3E2E] transition-colors cursor-pointer"
            >
              Go Back Home
            </button>
          </div>
        </div>
      ) : (
        /* STANDARD FORM VIEW */
        <>
          <div className="mb-2">
            <h2 className="text-3xl font-serif font-bold text-[#1C2826] mb-2">Reserve your table</h2>
            <p className="text-[#5A6865] text-sm">Choose your meal time and party size.</p>
          </div>
          {prefillNotice && (
            <div role="status" className="p-4 bg-[#FDF6E3] border border-[#EBD9A8] rounded-2xl text-xs text-[#6B5200]">
              {prefillNotice}
            </div>
          )}
          <DatePickerStep selectedDate={selectedDate} onSelectDate={setSelectedDate} />

          <TimeSlotStep
            selectedDate={selectedDate}
            selectedTime={selectedTime}
            slots={slots}
            loading={slotsLoading}
            error={slotsError}
            onSelectTime={setSelectedTime}
          />

          <PartySizeStep
            partySize={partySize}
            onUpdatePartySize={setPartySize}
            maxSeats={maxPartySize}
            availableSeats={selectedSlot ? maxAvailableSeats : null}
          />
          <RequirementsStep
            rows={requirementRows}
            partySize={partySize}
            onAdd={addRequirement}
            onRemove={removeRequirement}
            onChange={updateRequirement}
          />
          <SummaryBox
            selectedDate={selectedDate}
            selectedTime={selectedTime}
            partySize={partySize}
            isFormValid={isFormValid}
            isSubmitting={isSubmitting}
            maxSeats={maxAvailableSeats}
            joinsWaitingList={joinsWaitingList}
            onBookTable={confirmReservation}
          />
        </>
      )}
    </div>
  );
};