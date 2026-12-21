import { LoadingSkeleton } from '@acme/app/components';

export default function Loading() {
  return <LoadingSkeleton count={6} className="m-inset" />;
}
