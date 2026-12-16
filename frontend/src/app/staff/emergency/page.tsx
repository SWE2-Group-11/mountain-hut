import { StaffLayout } from '../../../components/layout/StaffLayout';
import { EmergencyDetailsBoard } from '../../../features/emergency-details/components/EmergencyDetailsBoard';

export default function EmergencyDetailsPage() {
  return (
    <StaffLayout
      title="Emergency details"
      subtitle="The route, party and emergency information of the hikers who are missing, to pass to the rescue services. A hike is missing when it is 2 hours or more past its expected return."
    >
      <EmergencyDetailsBoard />
    </StaffLayout>
  );
}