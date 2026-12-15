import { StaffLayout } from '../../../components/layout/StaffLayout';
import { ManageReservations } from '../../../features/manage-reservations/components/ManageReservations';

export default function ReservationsPage() {
  return (
    <StaffLayout
      title="Reservations"
      subtitle="Find a hiker to see their upcoming reservations and change them until their slot starts."
    >
      <div className="max-w-3xl">
        <ManageReservations />
      </div>
    </StaffLayout>
  );
}