import type { HousingStatus } from '../types';
import { STATUS_LABEL } from '../lib/format';

const STYLES: Record<HousingStatus, string> = {
  available: 'bg-green-100 text-green-800',
  unavailable: 'bg-amber-100 text-amber-800',
  disappeared: 'bg-gray-200 text-gray-600',
};

export default function StatusBadge({ status }: { status: HousingStatus }) {
  return (
    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STYLES[status]}`}>
      {STATUS_LABEL[status] ?? status}
    </span>
  );
}
