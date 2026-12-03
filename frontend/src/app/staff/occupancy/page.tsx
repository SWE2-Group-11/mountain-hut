import { StaffLayout } from '../../../components/layout/StaffLayout';
import { OccupancyBoard } from '../../../features/monitor-occupancy/components/OccupancyBoard';

export default function OccupancyPage() {
  return (
    <StaffLayout
      title="Occupancy"
      subtitle="See how many seats are booked and how many are left in every slot of a day, to follow the demand and prepare accordingly."
    >
      <OccupancyBoard />
    </StaffLayout>
  );
}