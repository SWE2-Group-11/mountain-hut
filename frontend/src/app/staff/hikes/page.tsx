import { StaffLayout } from '../../../components/layout/StaffLayout';
import { ActiveHikesBoard } from '../../../features/active-hikes/components/ActiveHikesBoard';

export default function ActiveHikesPage() {
  return (
    <StaffLayout
      title="Active hikes"
      subtitle="Hikers who have set off and are not back yet, with the time they are expected to return. Overdue hikes come first."
    >
      <ActiveHikesBoard />
    </StaffLayout>
  );
}