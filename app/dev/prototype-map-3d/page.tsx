import { notFound } from 'next/navigation';
import PrototypeMap3DExperimentView from '@/components/dev/PrototypeMap3DExperimentView';

export const metadata = {
  title: 'ทดลองโมเดลบ้านต้นแบบ 3D | BuildTrack',
  robots: { index: false, follow: false },
};

export default function PrototypeMap3DExperimentPage() {
  // Strictly isolated development-only visual inspection sandbox.
  if (process.env.NODE_ENV !== 'development') notFound();
  return <PrototypeMap3DExperimentView />;
}
