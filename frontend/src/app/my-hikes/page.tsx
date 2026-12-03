import { Header } from '../../components/layout/Header';
import { MyHikes } from '../../features/confirm-arrival/components/myHikes';

export default function MyHikesPage() {
  return (
    <div className="min-h-screen bg-[#FDFBF7] flex flex-col font-sans">
      <Header />

      <main className="flex-1 w-full px-6 py-12">
        <MyHikes />
      </main>
    </div>
  );
}