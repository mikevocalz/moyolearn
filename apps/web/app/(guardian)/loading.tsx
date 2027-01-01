import { skeletonPulse } from '@acme/app/components';
import { LoadingSkeleton } from '@nyc-tron/ui/components/feedback/LoadingSkeleton';

export default function Loading() {
  return <LoadingSkeleton className={`${skeletonPulse} ${'m-inset'}`} count={6} />;
}
