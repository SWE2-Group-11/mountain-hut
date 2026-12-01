import { Header } from '../../components/layout/Header';
import { RegisterHikeCard } from '../../features/register-hike/components/RegisterHikeCard';

export default function RegisterHikePage() {
  return (
    <div className="min-h-screen bg-[#FDFBF7] flex flex-col font-sans">
      <Header />

      <main className="flex-1 max-w-3xl w-full mx-auto px-6 py-12">
        <div className="mb-8">
          <h1 className="text-4xl font-serif font-bold text-[#1C2826] mb-2">Register your hike</h1>
          <p className="text-[#5A6865]">
            Tell the hut where you are going and when you expect to be back, so they can act if you do not return as expected.
          </p>
        </div>
        <RegisterHikeCard />
      </main>
    </div>
  );
}